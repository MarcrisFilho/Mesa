import test from 'node:test'
import assert from 'node:assert/strict'
import {createElement} from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import {createServer} from 'vite'

const vite=await createServer({server:{middlewareMode:true},appType:'custom',optimizeDeps:{noDiscovery:true}})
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

test.after(async()=>{await vite.close()})
