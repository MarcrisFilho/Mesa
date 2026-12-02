import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {spawn} from 'node:child_process'
import {existsSync} from 'node:fs'
import {mkdtemp,readFile,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createPrivateImageMemory} from '../src/lib/private-image-memory.js'
import {createPrivateImagePersistence,privateDiskLimits} from '../src/lib/private-image-persistence.js'

const asset={id:'map',object_path:'map.png'}
const mapBlob=new Blob([Uint8Array.of(1,2,3)],{type:'image/png'})
const version={id:'storage-id',version:'v1',size:3,contentType:'image/png',etag:'a'}
const user='account',context='campaign:mesa:scene:open'

test('cache persistente aguarda contexto e versão; acesso negado, offline ou sessão diferente não leem bytes',async()=>{
 const order=[]
 const disk={async begin(){order.push('epoch');return 3},async get(key,account,epoch,current){
  order.push('disk');assert.equal(key,JSON.stringify([user,context,asset.id,asset.object_path,'full']))
  assert.equal(account,user);assert.equal(epoch,3);assert.equal(current.version,JSON.stringify(['storage-id','v1']));return mapBlob
 }}
 const pool=createPrivateImageMemory({disk,createUrl:()=> 'blob:map',revokeUrl:()=>{}})
 const args={user,context,asset,authorize:async()=>{order.push('scene');return true},allowDisk:()=>true,
  storage:{async info(){order.push('info');return {data:version}}},sign(){assert.fail('não deve assinar')}}
 const [one,two]=await Promise.all([pool.acquire(args),pool.acquire(args)])
 assert.equal(one.url,two.url)
 assert.deepEqual(order,['epoch','scene','info','disk'])
 assert.equal(pool.stats().persistentHits,1)
 one.release();two.release()
 order.length=0
 assert.equal(await pool.acquire({...args,authorize:async()=>false}),null)
 assert.deepEqual(order,['epoch'])
 assert.equal(pool.stats().objects,0)
 order.length=0
 const fallback=await pool.acquire({...args,storage:{async info(){throw Error('offline')}}})
 assert.equal(fallback,null)
 assert.deepEqual(order,['epoch','scene'])
})

test('revogação durante uma leitura em disco impede resposta atrasada e publicação de Object URL',async()=>{
 let resolveRead,started
 const reading=new Promise(resolve=>{started=resolve})
 const disk={async begin(){return 0},get:()=>new Promise(resolve=>{resolveRead=resolve;started()})}
 const pool=createPrivateImageMemory({disk,createUrl(){assert.fail('URL depois de revogação')}})
 const loading=pool.acquire({user,context,asset,authorize:async()=>true,allowDisk:()=>true,
  storage:{async info(){return {data:version}}},sign(){assert.fail('assinatura depois de revogação')}})
 await reading
 pool.invalidate(entry=>entry.user===user&&entry.context===context)
 resolveRead(mapBlob)
 assert.equal(await loading,null)
 assert.equal(pool.stats().persistentHits,0)
})

test('falta de IndexedDB mantém a entrega autorizada e flag inativa mantém o pool original',async()=>{
 const disk=createPrivateImagePersistence({indexedDB:null})
 assert.equal(await disk.begin(user),null)
 assert.equal(await disk.stats(user),null)
 assert.deepEqual(privateDiskLimits(4),{maxBytes:40_000_000,maxObjects:80})
 assert.deepEqual(privateDiskLimits(8),{maxBytes:100_000_000,maxObjects:200})
 let fetches=0
 const pool=createPrivateImageMemory({disk,fetchImage:async()=>{fetches++;return new Response(mapBlob,{headers:{etag:'a','content-type':'image/png'}})}})
 const args={user,context,asset,storage:{async info(){return {data:version}}},sign:async()=>'/signed'}
 const initial=await pool.acquire({...args,authorize:async()=>true,allowDisk:()=>true})
 initial.release()
 pool.invalidate(()=>true)
 const [disabled,reopened]=await Promise.all([pool.acquire(args),pool.acquire(args)])
 assert.equal(reopened.url,disabled.url)
 assert.equal(fetches,2)
 reopened.release();disabled.release();pool.invalidate(()=>true)
})

test('mapa com guard de cena não compartilha resultado de pedido iniciado sem esse guard',async()=>{
 let fetched
 const pool=createPrivateImageMemory({fetchImage:()=>new Promise(resolve=>{fetched=resolve})})
 const args={user,context,asset,storage:{async info(){return {data:version}}},sign:async()=>'/signed'}
 const unguarded=pool.acquire(args)
 while(!fetched)await new Promise(resolve=>setImmediate(resolve))
 const guarded=pool.acquire({...args,authorize:async()=>false})
 assert.equal(await guarded,null)
 fetched(new Response(mapBlob,{headers:{etag:'a','content-type':'image/png'}}))
 const visible=await unguarded
 assert.ok(visible.url.startsWith('blob:'))
 visible.release();pool.invalidate(()=>true)
})

test('ETag indisponível não autoriza fallback assinado se a confirmação de versão falhar',async()=>{
 let checks=0
 const pool=createPrivateImageMemory({fetchImage:async()=>new Response(mapBlob,{headers:{'content-type':'image/png'}})})
 const result=await pool.acquire({user,context,asset,authorize:async()=>true,storage:{async info(){
  if(++checks===1)return {data:version}
  throw Error('conexão perdida durante confirmação')
 }},sign:async()=>'/signed'})
 assert.equal(checks,2)
 assert.equal(result,null)
 assert.equal(pool.stats().objects,0)
})

const chromium=[process.env.MESA_CHROMIUM,'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
 'C:/Program Files/Google/Chrome/Application/chrome.exe','/usr/bin/chromium','/usr/bin/google-chrome'].find(path=>path&&existsSync(path))

async function nativeCases(create){
 const check=(condition,description)=>{if(!condition)throw Error(description)}
 let time=1
 const config={maxBytes:8,maxObjects:2,clock:()=>++time}
 const disk=create(config),other=create(config)
 const v=(serial=1)=>({version:String(serial),etag:'etag'+serial,bytes:4,mime:'image/png',checkedAt:serial})
 const blob=(byte=1)=>new Blob([new Uint8Array(4).fill(byte)],{type:'image/png'})
 const row=(id,user='a',context='campaign:a:scene:one')=>({user,context,id})
 const gen=await disk.begin('a')
 check(gen===0&&await disk.put('one',row('one'),gen,v(),blob()),'primeiro armazenamento')
 check((await other.get('one','a',gen,v()))?.size===4,'reabertura do banco')
 check(await other.get('one','b',0,v())===null,'isolamento de conta')
 await disk.put('two',row('two'),gen,v(),blob())
 await other.get('one','a',gen,v())
 await disk.put('three',row('three'),gen,v(),blob())
 check(await disk.get('two','a',gen,v())===null&&(await disk.stats('a')).objects===2,'LRU por bytes e quantidade')
 check(await other.get('one','a',gen,v(2))===null,'mesmo caminho e versão nova')
 check(await disk.get('one','a',gen,v())===null,'revisão anterior descartada')
 await disk.put('one',row('one'),gen,v(2),blob(2))
 const db=await new Promise((resolve,reject)=>{
  const req=indexedDB.open('mesa-private-images-v1');req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error)
 })
 await new Promise((resolve,reject)=>{
  const tx=db.transaction('blobs','readwrite');tx.objectStore('blobs').put(blob(9),'one');tx.oncomplete=resolve;tx.onabort=reject
 })
 db.close()
 check(await other.get('one','a',gen,v(2))===null,'hash detecta corrupção de mesmo tamanho')
 const put=IDBObjectStore.prototype.put
 try{
  IDBObjectStore.prototype.put=function(...args){
   if(this.name==='blobs')throw new DOMException('Simulação','QuotaExceededError')
   return put.apply(this,args)
  }
  check(!await disk.put('quota',row('quota'),gen,v(),blob()),'quota excedida')
 }finally{IDBObjectStore.prototype.put=put}
 check((await disk.stats('a')).objects===1,'quota não deixa metadado parcial')
 await other.put('separate',row('separate','a','campaign:b:scene:one'),gen,v(),blob())
 const old=await other.begin('a')
 check(await disk.purge('a',{campaign:'campaign:a'}),'revogação por campanha')
 check(!await other.put('late',row('late'),old,v(),blob()),'aba antiga não pode restaurar bytes')
 const fresh=await disk.begin('a')
 check(fresh>old&&(await disk.get('separate','a',fresh,v()))?.size===4,'outra campanha preservada')
 check(await other.get('separate','a',old,v())===null,'época antiga não lê')
 check(await disk.purge('a')&&(await other.stats('a')).objects===0,'limpeza de conta')
}

test('IndexedDB nativo mantém versão, LRU, quota, integridade e invalidação transacional',{skip:!chromium,timeout:35_000},async t=>{
 const code=await readFile(new URL('../src/lib/private-image-persistence.js',import.meta.url))
 const profile=await mkdtemp(join(tmpdir(),'mesa-indexeddb-test-'))
 let result
 const finished=new Promise(resolve=>{result=resolve})
 const server=createServer(async(req,res)=>{
  if(req.method==='POST'){
   let body='';for await(const chunk of req)body+=chunk
   res.end();result(JSON.parse(body));return
  }
  if(req.url==='/indexeddb.js'){res.setHeader('Content-Type','text/javascript');res.end(code);return}
  res.setHeader('Content-Type','text/html')
  res.end(`<script type="module">import {createPrivateImagePersistence} from './indexeddb.js';
   try{await (${nativeCases})(createPrivateImagePersistence);await fetch('/',{method:'POST',body:'{"ok":true}'})}
   catch(e){await fetch('/',{method:'POST',body:JSON.stringify({ok:false,message:e.message})})}</script>`)
 })
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
 const browser=spawn(chromium,['--headless','--no-first-run','--disable-background-networking',
  '--no-default-browser-check',`--user-data-dir=${profile}`,'http://127.0.0.1:'+server.address().port],{windowsHide:true,stdio:'ignore'})
 t.after(async()=>{
  browser.kill();server.closeAllConnections();server.close()
  await rm(profile,{recursive:true,force:true,maxRetries:5,retryDelay:200}).catch(()=>{})
 })
 browser.once('error',error=>result({ok:false,message:error.message}))
 const timer=setTimeout(()=>result({ok:false,message:'Chromium não concluiu o teste local.'}),25_000)
 try{const status=await finished;assert.equal(status.ok,true,status.message)}finally{clearTimeout(timer)}
})
