import test from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

test('toast só mostra valores confirmados e histórico exibe ataque e dano juntos',async()=>{
 const vite=await createServer({server:{middlewareMode:true},appType:'custom'})
 try{
  const {RollToast,RollDetail}=await vite.ssrLoadModule('/src/components/character/RollFeedback.jsx')
  const pending=renderToStaticMarkup(createElement(RollToast,{notice:{pending:true,name:'Katana',type:'attack'}}))
  assert.match(pending,/Aguardando confirmação/)
  assert.doesNotMatch(pending,/ATAQUE <b>|DANO <b>/)
  const roll={id:'roll',created_at:'2026-11-11T12:00:00Z',result:{type:'attack_action',name:'Katana',total:30,
   dice:[{sides:20,value:20,selected:true},{sides:20,value:4,selected:false}],
   expression:[{kind:'dice',count:2,sides:20}],selection:'highest',numbers:[],bonus:10,
   details:{critical:{natural:20,threshold:19,multiplier:2,automaticCritical:true},
    damageRoll:{type:'damage',name:'Dano: Katana',total:46,
     dice:[{sides:10,value:8,selected:true}],expression:[{kind:'dice',count:2,sides:10},{kind:'number',value:4}],
     selection:'all',numbers:[4],bonus:0,details:{resolution:{applied:[]}}}}}}
  const toast=renderToStaticMarkup(createElement(RollToast,{notice:{roll}}))
  assert.match(toast,/ATAQUE <b>30/)
  assert.match(toast,/DANO <b>46/)
  assert.match(toast,/CRÍTICO/)
  const history=renderToStaticMarkup(createElement(RollDetail,{roll}))
  assert.match(history,/Dados de ataque/)
  assert.match(history,/Dados de dano/)
  assert.match(history,/descartado/)
  assert.match(history,/margem 19/)
 }finally{await vite.close()}
})
