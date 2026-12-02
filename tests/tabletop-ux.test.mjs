import test from 'node:test'
import assert from 'node:assert/strict'
import {createElement,Fragment} from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import TestRenderer,{act} from 'react-test-renderer'
import {createServer} from 'vite'

const storageFixture='mesa-test:storage'
const vite=await createServer({server:{middlewareMode:true},appType:'custom',optimizeDeps:{noDiscovery:true},
 envPrefix:'MESA_TEST_',plugins:[{
  name:'mesa-fixture-storage',
  enforce:'pre',
  resolveId(id){
   if(id===storageFixture||/(?:^|\/)lib\/supabase(?:\.js)?$/.test(id))return '\0'+storageFixture
  },
  load(id){
   if(id!=='\0'+storageFixture)return
   return `
    export const calls=[]
    const signedUrl='data:image/png;base64,AQID'
    export const supabase={
     from(table){calls.push(['table',table]);throw new Error('Consulta inesperada')},
     storage:{from(bucket){
      if(bucket!=='mesa-images')throw new Error('Bucket inesperado')
      return {
       async info(path){
        calls.push(['info',path])
        return {data:{id:path,version:'1',size:3,contentType:'image/png'}}
       },
       async createSignedUrl(path){calls.push(['sign',path]);return {data:{signedUrl}}}
      }
     }}
    }
   `
  }
 }]})
const [{default:DiceGlyph},{default:MyCharacterPanel},{RollToast}]=await Promise.all([
 vite.ssrLoadModule('/src/components/character/DiceGlyph.jsx'),
 vite.ssrLoadModule('/src/components/tabletop/MyCharacterPanel.jsx'),
 vite.ssrLoadModule('/src/components/character/RollFeedback.jsx'),
])
const markup=(component,props)=>renderToStaticMarkup(createElement(component,props))
const asset='00000000-0000-4000-8000-000000000001'
const member={link_id:'character-1',name:'Cauã Vilela'}
const props={members:[member],tokens:[{id:'token-1',campaign_character_id:member.link_id}],entities:[{id:member.link_id,sheet_data:{resources:{pv:{current:10}},modules:{token_state_v1:{gallery:[{id:'normal',name:'Exploração',asset_id:asset},{id:'ritual',name:'Ritual',asset_id:asset}],active_id:'normal'}}}}],scene:{status:'active'},busy:false,onOpenSheet(){},onOpenTokens(){},onSelectToken(){},onRemoveToken(){},onAddToken(){},onChooseToken(){}}

test('D20 facetado é o mesmo no seletor e no resultado confirmado',()=>{
 const die=markup(DiceGlyph,{sides:20,selected:true,value:20})
 const toast=markup(RollToast,{notice:{roll:{result:{name:'Luta',total:20,dice:[],details:{}}}}})
 const facets=die.match(/class="dice-glyph-facets" d="([^"]+)"/)[1]
 assert.match(die,/class="dice-glyph-outline" d="M32 2 60 18 60 46 32 62 4 46 4 18Z"/)
 assert.match(facets,/M32 12 12 43 4 18/)
 assert.ok(facets.split(' M').length>=7)
 assert.match(die,/class="dice-glyph is-selected"/)
 assert.match(die,/class="dice-glyph-value"[^>]*>20<\/text>/)
 assert.ok(toast.includes(`class="dice-glyph-facets" d="${facets}"`))
})

test('Meu personagem agrupa ações e variações; Caído fica separado',()=>{
 const normal=markup(MyCharacterPanel,props)
 for(const label of ['Abrir ficha','Meus tokens','Selecionar token','Remover da cena','Exploração','Ritual'])assert.ok(normal.includes(label))
 assert.match(normal,/aria-pressed="true"[^>]*>Exploração/)
 const down=markup(MyCharacterPanel,{...props,entities:[{...props.entities[0],sheet_data:{...props.entities[0].sheet_data,resources:{pv:{current:0}}}}]})
 assert.match(down,/class="tt-my-down">Caído \/ Morrendo/)
 assert.doesNotMatch(down,/aria-pressed="true"[^>]*>Exploração/)
})

test('lista de cenas pede só a capa e mudanças mecânicas reutilizam o mapa aberto',async()=>{
 const [{TabletopWorld},{SceneList},{AuthContext},cache,{calls}]=await Promise.all([
  vite.ssrLoadModule('/src/components/tabletop/TabletopWorld.jsx'),
  vite.ssrLoadModule('/src/components/tabletop/SceneCards.jsx'),
  vite.ssrLoadModule('/src/context/AuthContext'),
  vite.ssrLoadModule('/src/lib/private-image-cache'),
  vite.ssrLoadModule(storageFixture)
 ])
 const live={id:'active',name:'Em jogo',status:'active',width:1600,height:900,map_asset_id:'map-live'}
 const inactive={id:'prepared',name:'Preparada',status:'prepared',map_asset_id:'map-prepared',cover_asset_id:'cover-prepared'}
 const map={id:live.map_asset_id,object_path:'fixture/active.png'}
 const unused={id:inactive.map_asset_id,object_path:'fixture/prepared.png'}
 const cover={id:inactive.cover_asset_id,object_path:'fixture/cover.webp',thumbnail_data:'UklGRg=='}
 const auth={user:{id:'fixture-master'},account:{active:true,role:'master'}}
 const handlers={current:{}}
 const world={current:null}
 const render=hp=>createElement(AuthContext.Provider,{value:auth},createElement(Fragment,null,
  createElement('output',null,hp),
  createElement(SceneList,{scenes:[live,inactive],sceneId:live.id,
   assets:{[map.id]:map,[unused.id]:unused,[cover.id]:cover},campaignId:'fixture'}),
  createElement(TabletopWorld,{scene:{...live},mapAsset:map,camera:{x:0,y:0,zoom:1},fit:1,
   mediaScope:'campaign:fixture:scene:active',handlers,world,tokenItems:[]})
 ))
 const previousAct=globalThis.IS_REACT_ACT_ENVIRONMENT
 globalThis.IS_REACT_ACT_ENVIRONMENT=true
 cache.setPrivateImageScope(auth.user.id)
 let renderer
 try{
  await act(async()=>{renderer=TestRenderer.create(render(20))})
  await act(async()=>{await new Promise(resolve=>setImmediate(resolve))})
  const images=renderer.root.findAllByType('img')
  const initialMap=images.find(image=>image.props.className==='tt-map')?.props.src
  assert.ok(initialMap?.startsWith('blob:'),JSON.stringify({calls,images:images.length,downloads:cache.privateImageMemoryStats().downloads}))
  assert.ok(images.some(image=>image.props.src?.startsWith('data:image/webp;base64,')))
  const initialCalls=[...calls]
  assert.deepEqual(initialCalls.filter(([action])=>action==='sign'),[['sign',map.object_path]])
  assert.ok(initialCalls.every(([action,path])=>action!=='table'&&path===map.object_path))
  const downloads=cache.privateImageMemoryStats().downloads
  assert.equal(downloads,1)
  for(const hp of [19,18,17])await act(async()=>{renderer.update(render(hp))})
  assert.deepEqual(calls,initialCalls)
  assert.equal(cache.privateImageMemoryStats().downloads,downloads)
  assert.equal(renderer.root.findAllByType('img').find(image=>image.props.className==='tt-map')?.props.src,initialMap)
 }finally{
  if(renderer)await act(async()=>{renderer.unmount()})
  cache.setPrivateImageScope('')
  globalThis.IS_REACT_ACT_ENVIRONMENT=previousAct
 }
})

test.after(async()=>{await vite.close()})
