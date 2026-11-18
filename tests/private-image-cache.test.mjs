import test from 'node:test'
import assert from 'node:assert/strict'
import {assetsById,clearPrivateImageCache,invalidateLibrarySnapshot,invalidatePrivateAsset,latestAsset,latestAssets,librarySnapshot,markImageVariantFailed,peekSignedImage,preloadPrivateImage,saveLibrarySnapshot,setPrivateImageScope,signedImage} from '../src/lib/private-image-cache.js'

const rows=[
 {id:'cover-old',campaign_id:'campaign',slot:'cover',object_path:'user/cover-old.webp',created_at:'2026-01-01'},
 {id:'cover-new',campaign_id:'campaign',slot:'cover',object_path:'user/cover-new.webp',created_at:'2026-01-02'},
 {id:'portrait',character_id:'character',slot:'portrait',object_path:'user/portrait.png',created_at:'2026-01-01'}
]
function fakeClient(){
 const calls={metadata:0,sign:0,options:[]}
 const client={calls,from(table){assert.equal(table,'media_assets');calls.metadata++
  const filters=[];let limit=Infinity,descending=false
  const query={select(){return query},eq(column,value){filters.push(row=>row[column]===value);return query},in(column,values){filters.push(row=>values.includes(row[column]));return query},order(_,options){descending=options?.ascending===false;return query},limit(value){limit=value;return query},then(resolve,reject){let found=rows.filter(row=>filters.every(filter=>filter(row)));if(descending)found.sort((a,b)=>b.created_at.localeCompare(a.created_at));return Promise.resolve({data:found.slice(0,limit),error:null}).then(resolve,reject)}}
  return query
 },storage:{from(bucket){assert.equal(bucket,'mesa-images');return {async createSignedUrl(path,seconds,options){calls.sign++;calls.options.push(options);assert.equal(seconds,120);return {data:{signedUrl:`/signed/${calls.sign}/${path}`},error:null}}}}}}
 return client
}

test('primeira visita consulta metadados; miniatura não pede URL e original é deduplicado',async()=>{
 setPrivateImageScope('user')
 const client=fakeClient()
 const [a,b]=await Promise.all([latestAsset(client,'user','campaign_id','campaign','cover'),latestAsset(client,'user','campaign_id','campaign','cover')])
 assert.equal(a.id,'cover-new');assert.equal(b.id,a.id);assert.equal(client.calls.metadata,1)
 const thumbnail={...a,thumbnail_data:Buffer.from('RIFF____WEBP').toString('base64')}
 assert.equal(await signedImage(client,'user',thumbnail,'cover'),`data:image/webp;base64,${thumbnail.thumbnail_data}`)
 assert.equal(client.calls.sign,0)
 const [first,second]=await Promise.all([signedImage(client,'user',a,'cover'),signedImage(client,'user',a,'cover')])
 assert.equal(first,second);assert.equal(client.calls.sign,1)
 assert.equal(client.calls.options[0],undefined)
 assert.equal(await signedImage(client,'user',a,'cover'),first)
 assert.equal(client.calls.sign,1)
})

test('miniaturas em lote evitam N consultas; retrato pessoal usa o asset selecionado',async()=>{
 setPrivateImageScope('batch')
 const client=fakeClient()
 const covers=await latestAssets(client,'batch','campaign_id',['campaign','missing'],'cover')
 assert.equal(covers.campaign.id,'cover-new');assert.equal(covers.missing,null)
 assert.equal(client.calls.metadata,1)
 await latestAssets(client,'batch','campaign_id',['campaign','missing'],'cover')
 assert.equal(client.calls.metadata,1)
 const portraits=await assetsById(client,'batch',['portrait'])
 assert.equal(portraits.portrait.object_path,'user/portrait.png')
 assert.equal(client.calls.metadata,2)
})

test('lotes de metadados simultâneos compartilham uma consulta',async()=>{
 setPrivateImageScope('parallel-batch')
 const client=fakeClient()
 const [first,second]=await Promise.all([
  latestAssets(client,'parallel-batch','campaign_id',['campaign'],'cover'),
  latestAssets(client,'parallel-batch','campaign_id',['campaign'],'cover')
 ])
 assert.equal(first.campaign.id,'cover-new')
 assert.equal(second.campaign.id,'cover-new')
 assert.equal(client.calls.metadata,1)
 const [a,b]=await Promise.all([assetsById(client,'parallel-batch',['portrait']),assetsById(client,'parallel-batch',['portrait'])])
 assert.equal(a.portrait.id,b.portrait.id)
 assert.equal(client.calls.metadata,2)
})

test('expiração, substituição, logout e troca de conta invalidam URLs e listas',async()=>{
 const original=Date.now;let now=1000;Date.now=()=>now
 try{
  setPrivateImageScope('first')
  const client=fakeClient(),asset=await latestAsset(client,'first','campaign_id','campaign','cover')
  const first=await signedImage(client,'first',asset)
  saveLibrarySnapshot('first','mestre',{campaigns:[{id:'campaign'}]})
  invalidateLibrarySnapshot('first','mestre')
  assert.equal(librarySnapshot('first','mestre'),null)
  now+=106_000
  const second=await signedImage(client,'first',asset)
  assert.notEqual(second,first);assert.equal(client.calls.sign,2)
  invalidatePrivateAsset(asset,{column:'campaign_id',id:'campaign',slot:'cover'})
  await latestAsset(client,'first','campaign_id','campaign','cover')
  assert.equal(client.calls.metadata,2)
  setPrivateImageScope('second')
  assert.equal(librarySnapshot('first','mestre'),null)
  assert.equal(peekSignedImage('second',asset),'')
  await signedImage(client,'second',asset)
  assert.equal(client.calls.sign,3)
  setPrivateImageScope('')
  assert.equal(peekSignedImage('first',asset),'')
 }finally{Date.now=original;clearPrivateImageCache()}
})

test('falha de rede não fica pendente no cache e uma nova tentativa pode funcionar',async()=>{
 setPrivateImageScope('retry')
 let calls=0
 const client={storage:{from:()=>({async createSignedUrl(){calls++;return calls===1?{data:null,error:new Error('offline')}:{data:{signedUrl:'/ok'},error:null}}})}}
 await assert.rejects(signedImage(client,'retry',rows[0]),/offline/)
 assert.equal(await signedImage(client,'retry',rows[0]),'/ok')
 assert.equal(calls,2)
})

test('resposta atrasada de outra conta não repovoa o cache privado',async()=>{
 setPrivateImageScope('old-user')
 let release
 const client={storage:{from:()=>({createSignedUrl:()=>new Promise(resolve=>{release=resolve})})}}
 const pending=signedImage(client,'old-user',rows[0])
 setPrivateImageScope('new-user')
 release({data:{signedUrl:'/old-private-url'},error:null})
 assert.equal(await pending,'')
 assert.equal(peekSignedImage('new-user',rows[0]),'')
})

test('invalidação durante consulta impede metadados antigos de voltarem ao cache',async()=>{
 setPrivateImageScope('changed-image')
 let release
 const client={from(){const query={select(){return query},in(){return query},then(resolve,reject){return new Promise(done=>{release=done}).then(resolve,reject)}};return query}}
 const pending=assetsById(client,'changed-image',['portrait'])
 await Promise.resolve()
 invalidatePrivateAsset({id:'portrait'})
 release({data:[rows[2]],error:null})
 await pending
 let calls=0
 const next={from(){calls++;return {select(){return this},in(){return this},then(resolve){return Promise.resolve({data:[],error:null}).then(resolve)}}}}
 await assetsById(next,'changed-image',['portrait'])
 assert.equal(calls,1)
})

test('imagem antiga volta à URL integral e pré-carregamento é limitado',async()=>{
 setPrivateImageScope('fallback')
 const client=fakeClient(),asset=rows[0]
 await signedImage(client,'fallback',asset,'cover')
 markImageVariantFailed(asset,'cover')
 const original=await signedImage(client,'fallback',asset,'cover')
 assert.equal(original,peekSignedImage('fallback',asset,'full'))
 assert.equal(client.calls.options[1],undefined)
 const prior=globalThis.Image;let loads=0
 globalThis.Image=class {set src(_value){loads++}}
 try{preloadPrivateImage(original);preloadPrivateImage(original);assert.equal(loads,1)}finally{globalThis.Image=prior}
})
