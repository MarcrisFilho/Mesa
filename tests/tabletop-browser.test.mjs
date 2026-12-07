import test from 'node:test'
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {existsSync} from 'node:fs'
import {mkdtemp,mkdir,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {dirname,join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {build,normalizePath,preview} from 'vite'

const chromium=[process.env.MESA_CHROMIUM,'C:/Program Files/Google/Chrome/Application/chrome.exe',
 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe','/usr/bin/chromium','/usr/bin/google-chrome'].find(path=>path&&existsSync(path))
const wait=ms=>new Promise(resolveWait=>setTimeout(resolveWait,ms))

async function pageClient(port,url,width,height){
 const response=await fetch(`http://127.0.0.1:${port}/json/new?about:blank`,{method:'PUT',signal:AbortSignal.timeout(5000)})
 const target=await response.json()
 const socket=new WebSocket(target.webSocketDebuggerUrl)
 await new Promise((resolveOpen,reject)=>{
  const timeout=setTimeout(()=>reject(Error('Não conectou ao navegador de teste.')),5000)
  socket.addEventListener('open',()=>{clearTimeout(timeout);resolveOpen()},{once:true})
  socket.addEventListener('error',()=>{clearTimeout(timeout);reject(Error('WebSocket local indisponível.'))},{once:true})
 })
 let sequence=0
 const pending=new Map(),errors=[]
 socket.addEventListener('message',event=>{
  const reply=JSON.parse(event.data);pending.get(reply.id)?.(reply)
  if(reply.method==='Runtime.exceptionThrown')errors.push(reply.params.exceptionDetails.exception?.description??reply.params.exceptionDetails.text)
  if(reply.method==='Log.entryAdded'&&reply.params.entry.level==='error')errors.push(reply.params.entry.text)
 })
 const send=(method,params={})=>new Promise((resolveRequest,reject)=>{
  const id=++sequence,timeout=setTimeout(()=>{pending.delete(id);reject(Error(`Chromium não respondeu a ${method}.`))},8000)
  pending.set(id,reply=>{clearTimeout(timeout);pending.delete(id);reply.error?reject(Error(reply.error.message)):resolveRequest(reply.result)})
  socket.send(JSON.stringify({id,method,params}))
 })
 async function evaluate(fn,args,awaitPromise=false){
  const output=await send('Runtime.evaluate',{expression:`(${fn})(${args.map(value=>JSON.stringify(value)).join(',')})`,returnByValue:true,awaitPromise})
  if(output.exceptionDetails)throw Error(output.exceptionDetails.exception?.description??output.exceptionDetails.text)
  return output.result.value
 }
 const read=(fn,...args)=>evaluate(fn,args)
 async function until(label,fn,...args){
  const value=await evaluate(async(source,params)=>{
   const predicate=Function('return ('+source+')')()
   const timeout=Date.now()+5000
   do{const result=predicate(...params);if(result)return result;await new Promise(resolve=>setTimeout(resolve,65))}while(Date.now()<timeout)
   return null
  },[fn.toString(),args],true)
  if(value)return value
  const diagnostic=await read(()=>({url:location.href,ready:document.readyState,body:document.body?.innerText.slice(-850),calls:window.mesaFixture?.calls.slice(-10)}))
  throw Error(`${label} não ficou disponível. ${JSON.stringify(diagnostic)}\n${errors.slice(-6).join('\n')}`)
 }
 function buttonPoint(text,scope){
  const element=[...document.querySelectorAll(`${scope} button`)].find(button=>button.textContent.trim()===text||button.getAttribute('aria-label')===text)
  if(!element||element.disabled||!element.getClientRects().length)return null
  element.scrollIntoView({block:'nearest',inline:'nearest'})
  const rect=element.getBoundingClientRect()
  return [rect.x+rect.width/2,rect.y+rect.height/2]
 }
 const mouse=(type,point,button='none',buttons=0)=>send('Input.dispatchMouseEvent',{type,x:point[0],y:point[1],button,buttons,clickCount:1})
 const press=async point=>{await send('Page.bringToFront');await mouse('mouseMoved',point);await mouse('mousePressed',point,'left',1);await mouse('mouseReleased',point,'left')}
 await send('Runtime.enable');await send('Log.enable')
 await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false})
 await send('Page.enable')
 const navigation=await send('Page.navigate',{url})
 if(navigation.errorText)throw Error(`${url}: ${navigation.errorText}`)
 return {read,until,press,
  close:async()=>{socket.close();await fetch(`http://127.0.0.1:${port}/json/close/${target.id}`,{signal:AbortSignal.timeout(3000)}).catch(()=>{})},
  async click(text,scope='body'){await press(await until(text,buttonPoint,text,scope))},
  async drag(from,to){await send('Page.bringToFront');await mouse('mouseMoved',from);await mouse('mousePressed',from,'left',1)
   for(let i=1;i<=5;i++)await mouse('mouseMoved',[from[0]+(to[0]-from[0])*i/5,from[1]+(to[1]-from[1])*i/5],'left',1)
   await mouse('mouseReleased',to,'left')},
  async screenshot(name){
   if(!process.env.MESA_VISUAL_EVIDENCE)return
   await mkdir(process.env.MESA_VISUAL_EVIDENCE,{recursive:true})
   const {data}=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false})
   await writeFile(join(process.env.MESA_VISUAL_EVIDENCE,`${width}x${height}-${name}.png`),Buffer.from(data,'base64'))
  }}
}

test('Tabletop e ficha em Chromium com duas perspectivas e dois viewports',{skip:!chromium,timeout:95_000},async t=>{
 const fixture=normalizePath(fileURLToPath(new URL('./visual/homologacao-supabase.js',import.meta.url)))
 const entry=fileURLToPath(new URL('./visual/homologacao-tabletop.html',import.meta.url))
 const profile=await mkdtemp(join(tmpdir(),'mesa-tabletop-browser-'))
 const outDir=join(profile,'dist')
 let browser,server
 t.after(async()=>{
  if(browser&&browser.exitCode===null){browser.kill();await wait(350)}
  if(server){server.httpServer.closeAllConnections();await new Promise(resolveClose=>server.httpServer.close(resolveClose))}
  if(dirname(resolve(profile))===resolve(tmpdir()))await rm(profile,{recursive:true,force:true,maxRetries:3,retryDelay:150}).catch(()=>{})
 })
 await build({logLevel:'error',build:{outDir,rollupOptions:{input:entry}},plugins:[{
  name:'mesa-homologacao-supabase',enforce:'pre',resolveId(specifier){
   if(specifier==='./homologacao-supabase.js'||/(?:^|\/)lib\/supabase(?:\.js)?$/.test(specifier))return fixture
  },
 }]})
 server=await preview({configFile:false,build:{outDir},preview:{host:'127.0.0.1',port:0,strictPort:true},logLevel:'error'})
 const origin=`http://127.0.0.1:${server.httpServer.address().port}`
 browser=spawn(chromium,['--headless','--no-first-run','--disable-background-networking','--remote-debugging-port=0',
  '--disable-background-timer-throttling','--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows',
  `--user-data-dir=${join(profile,'chrome')}`,'about:blank'],{windowsHide:true,stdio:['ignore','ignore','pipe']})
 const port=await new Promise((resolvePort,reject)=>{
  const timeout=setTimeout(()=>reject(Error('Chromium não iniciou.')),12000)
  browser.once('error',error=>{clearTimeout(timeout);reject(error)})
  browser.stderr.on('data',chunk=>{
   const match=String(chunk).match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/)
   if(match){clearTimeout(timeout);resolvePort(match[1])}
  })
 })
 const name='Sobrevivente de teste'
 const hasToken=()=>Boolean(document.querySelector('.tt-world .tt-token-hit'))
 const scene=name=>document.querySelector('.tt-scene-title')?.textContent.trim()===name
 const rectangle=()=>{const {x,y,width,height}=document.querySelector('.tt-world').getBoundingClientRect();return [x,y,width,height]}
 for(const [width,height] of [[1366,768],[1920,1080]])await t.test(`${width} × ${height}`,async t=>{
  const base=`${origin}/tests/visual/homologacao-tabletop.html?case=${width}`
  const master=await pageClient(port,base+'&role=master',width,height)
  const player=await pageClient(port,base+'&role=player',width,height)
  t.after(async()=>{await player.close();await master.close()})
  for(const page of [master,player]){
   await page.until('token inicial',hasToken)
   assert.deepEqual(await page.read(()=>[innerWidth,innerHeight]),[width,height])
  }
  await master.click('Ferramentas','.tt-right-nav');await master.click('Ocultação de áreas','.tt-drawer')
  const [x,y,w,h]=await master.until('editor de ocultação',()=>{
   const node=document.querySelector('.tt-fog-editor');if(!node)return null
   const {x,y,width,height}=node.getBoundingClientRect();return width&&height?[x,y,width,height]:null
  })
  const point=(u,v)=>[x+w*u,y+h*v]
  await master.drag(point(.42,.27),point(.78,.69))
  await master.until('ocultação gravada',()=>window.mesaFixture.calls.includes('save_tabletop_fog_area'))
  await player.until('máscara do jogador',()=>document.querySelectorAll('.tt-fog-mask>div').length===1)
  assert.equal(await player.read(()=>Boolean(document.querySelector('.tt-fog-editor'))),false)
  await master.click('Editar','.tt-fog-tools');await master.click('Revelar','.tt-fog-tools')
  await player.until('área revelada',()=>document.querySelectorAll('.tt-fog-mask>div').length===0)
  await master.click('Ocultar','.tt-fog-tools')
  await player.until('área ocultada novamente',()=>document.querySelectorAll('.tt-fog-mask>div').length===1)
  const [px,py,pw,ph]=await player.read(rectangle)
  const before=await player.read(()=>window.mesaFixture.calls.filter(name=>name==='move_tabletop_token').length)
  await player.drag([px+.22*pw,py+.45*ph],[px+.61*pw,py+.46*ph])
  await player.until('token atrás da cobertura',()=>!document.querySelector('.tt-world .tt-token-hit'))
  await master.until('posição sincronizada',()=>Number.parseFloat(document.querySelector('.tt-token')?.style.getPropertyValue('--tt-x'))>58)
  assert.equal(await player.read(()=>window.mesaFixture.calls.filter(name=>name==='move_tabletop_token').length),before+1)
  assert.deepEqual(await master.read(()=>{
   const transform=document.querySelector('.tt-token').style
   return ['--tt-size','--tt-rotation','--tt-flipped'].map(property=>transform.getPropertyValue(property))
  }),['1','17deg','-1'])
  await master.screenshot('mestre-ocultacao');await player.screenshot('jogador-ocultacao')
  await master.click('Revelar','.tt-fog-tools');await player.until('token revelado',hasToken)
  await master.click('Ocultar','.tt-fog-tools');await player.until('token ocultado',()=>!document.querySelector('.tt-world .tt-token-hit'))
  await master.click('Cenas','.tt-right-nav');await master.click('Definir como atual','.tt-drawer')
  await player.until('Estação para o jogador',scene,'Estação');assert.equal(await player.read(hasToken),false)
  await master.click('Definir como atual','.tt-drawer');await player.until('Armazém para o jogador',scene,'Armazém')
  await player.until('máscara persistida',()=>document.querySelectorAll('.tt-fog-mask>div').length===1)
  assert.equal(await player.read(hasToken),false)
  const station=await master.until('atalho da Estação',()=>{
   const node=document.querySelector('[title="Visualizar Estação"]');if(!node)return null
   const {x,y,width,height}=node.getBoundingClientRect();return [x+width/2,y+height/2]
  })
  await master.press(station)
  await master.until('Estação para o mestre',scene,'Estação')
  await master.until('personagem fora da cena',()=>!document.querySelector('.tt-world .tt-token-hit'))

  const mapWidth=await master.read(()=>document.querySelector('.tt-viewport').clientWidth)
  const baseline=await master.read(()=>({rpc:window.mesaFixture.calls.length,storage:window.mesaFixture.storageCalls.length}))
  await master.click('Painel do Mestre','.tt-right-nav')
  await master.until('seletor de personagem',()=>document.querySelector('.tt-master-panel select')?.options.length>1)
  await master.read(()=>{const field=document.querySelector('.tt-master-panel select');field.selectedIndex=1;field.dispatchEvent(new Event('change',{bubbles:true}))})
  const switchSelector='[aria-label="Disponibilidade de Traje da galeria"]'
  await master.until('catálogo',selector=>Boolean(document.querySelector(selector)),switchSelector)
  assert.equal(await player.read(()=>document.querySelector('.tt-right-nav').textContent.includes('Painel do Mestre')),false)
  async function toggle(selector,wanted){
   const control=await master.read(loc=>{const node=document.querySelector(loc);node.scrollIntoView({block:'nearest'});const {x,y,width,height}=node.getBoundingClientRect();return [x+width/2,y+height/2]},selector)
   await master.press(control)
   await master.until('interruptor atualizado',(loc,checked)=>{const node=document.querySelector(loc);return node&&node.checked===checked&&!node.disabled},selector,wanted)
  }
  await toggle(switchSelector,false)
  await player.until('galeria fora da campanha',()=>!document.querySelector('.tt-my-variations-list')?.textContent.includes('Traje da galeria'))
  for(const title of ['Token base','Token de combate','Token caído','Traje de campanha','Transformação secreta'])
   assert.equal(await master.read(label=>Boolean(document.querySelector(`[role="switch"][aria-label="Disponibilidade de ${label}"]`)),title),true)
  await toggle('[aria-label="Disponibilidade de Traje de campanha"]',false)
  await toggle('[aria-label="Disponibilidade de Transformação secreta"]',true)
  const impact=await master.read(start=>({calls:window.mesaFixture.calls.slice(start.rpc),storage:window.mesaFixture.storageCalls.length-start.storage,
   images:document.querySelectorAll('.tt-master-panel img').length,width:document.querySelector('.tt-viewport').clientWidth,
   scroll:document.documentElement.scrollWidth>innerWidth}),baseline)
  assert.equal(impact.width,mapWidth);assert.equal(impact.scroll,false);assert.equal(impact.images,0);assert.equal(impact.storage,0)
  assert.ok(impact.calls.includes('set_character_legacy_token_availability'))
  assert.equal(impact.calls.filter(call=>call==='manage_character_token_variant').length,2)
  await master.read(()=>{document.querySelector('.tt-side-content').scrollTop=0})
  await master.screenshot('painel-mestre')

  await master.click('Abrir ficha','.tt-master-panel')
  await master.until('ficha incorporada',text=>document.querySelector('dialog.tt-sheet-modal[open] h1')?.textContent===text,name)
  await master.screenshot('ficha')
  await master.click('Evolução','dialog.tt-sheet-modal');await master.click('Evoluir para NEX 5%','dialog.tt-sheet-modal')
  await master.until('modal de evolução',()=>Boolean(document.querySelector('.nex-modal')))
  assert.ok(await master.read(()=>{
   const modal=document.querySelector('.nex-modal'),rect=modal.getBoundingClientRect()
   return Boolean(modal.closest('dialog[open]'))&&rect.top>=0&&rect.bottom<=innerHeight&&rect.left>=0&&rect.right<=innerWidth
  }))
  async function selectClass(index){
   const card=await master.read(i=>{const node=document.querySelectorAll('.nex-modal .class-card')[i],r=node.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]},index)
   await master.press(card)
  }
  await selectClass(1)
  await master.until('escolha de Perito',()=>[...document.querySelectorAll('.nex-modal legend')].some(node=>node.textContent.startsWith('Perícias de Perito')))
  await selectClass(2)
  await master.until('três escolhas de ritual',()=>document.querySelectorAll('.nex-modal .nex-ritual').length===3)
  await selectClass(0)
  await master.until('escolha clicável dentro da ficha',()=>document.querySelector('.nex-modal .class-card')?.getAttribute('aria-pressed')==='true')
  await master.read(()=>{const fields=[...document.querySelectorAll('.nex-modal select')];for(const [index,value] of ['luta','fortitude'].entries()){
   fields[index].value=value;fields[index].dispatchEvent(new Event('change',{bubbles:true}))
  }})
  await master.until('confirmação habilitada',()=>[...document.querySelectorAll('.nex-modal button')].some(button=>button.textContent==='Confirmar evolução'&&!button.disabled))
  await master.screenshot('evolucao')
  await master.click('Cancelar','.nex-modal')
  assert.equal(await master.read(()=>window.mesaFixture.read().sheet.identity.nex),0)
  await master.click('Evoluir para NEX 5%','dialog.tt-sheet-modal')
  await master.until('evolução reaberta',()=>Boolean(document.querySelector('.nex-modal .class-card')))
  await selectClass(0)
  await master.until('segunda seleção de classe',()=>Boolean(document.querySelector('.nex-modal select')))
  for(const [index,value] of ['luta','fortitude'].entries()){
   await master.read((i,choice)=>{const field=document.querySelectorAll('.nex-modal select')[i];field.value=choice;field.dispatchEvent(new Event('change',{bubbles:true}))},index,value)
  }
  await master.click('Confirmar evolução','.nex-modal')
  await master.until('NEX confirmado na ficha',()=>document.querySelector('.identity-nex strong')?.textContent.trim()==='5%')
  await master.click('Fechar ficha','dialog.tt-sheet-modal')
  assert.equal(await master.read(()=>Boolean(document.querySelector('dialog.tt-sheet-modal[open]'))),false)
  t.diagnostic(JSON.stringify({width,height,views:['master','player'],impact,moves:1,evolution:'combatente confirmado; escolhas de especialista e ocultista exibidas'}))
 })
})
