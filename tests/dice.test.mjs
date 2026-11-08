import test from 'node:test'
import assert from 'node:assert/strict'
import {parseDiceExpression,evaluateDice,secureDie} from '../src/domain/dice/engine.js'
import {createDiceHandler} from '../supabase/functions/dice-roll/handler.js'
import {emptySheet} from '../src/domain/character-sheet.js'

test('dados comuns, personalizados e expressão composta',()=>{
 for(const sides of [4,6,8,10,12,20,100,37]){const terms=parseDiceExpression(`1d${sides}`);assert.equal(evaluateDice(terms,{die:()=>sides}).total,sides)}
 assert.equal(evaluateDice(parseDiceExpression('2d6+1d8-2'),{die:()=>3}).total,7)
 assert.equal(evaluateDice(parseDiceExpression('4d6-2'),{die:()=>1}).total,2)
})
test('maior, menor e todos preservam descartes',()=>{
 const terms=parseDiceExpression('3d20+5'),values=[8,17,12]
 for(const [selection,total,chosen] of [['highest',22,1],['lowest',13,0],['all',42,-1]]){let i=0;const r=evaluateDice(terms,{selection,die:()=>values[i++]});assert.equal(r.total,total);assert.equal(r.dice.filter(d=>d.selected).length,selection==='all'?3:1);if(chosen>=0)assert.equal(r.dice[chosen].selected,true)}
})
test('parser e avaliação recusam abuso, sintaxe e resultados forjados',()=>{
 for(const value of ['', '1d0','0d6','-1d6','201d6','1d1001','1d6+','1d6*2','1e9','a','1d6'.repeat(40)])assert.throws(()=>parseDiceExpression(value))
 assert.throws(()=>evaluateDice(parseDiceExpression('1d6'),{die:()=>7}),/inválido/)
 assert.throws(()=>evaluateDice(parseDiceExpression('1d6'),{bonus:Infinity}),/inválido/)
})
test('rejection sampling descarta faixa enviesada',()=>{
 const draws=[4294967295,0];let i=0
 assert.equal(secureDie(6,b=>{b[0]=draws[i++]}),1);assert.equal(i,2)
})
test('endpoint recusa números e totais enviados pelo cliente',async()=>{
 const actor='00000000-0000-4000-8000-000000000001'
 const admin={auth:{getUser:async()=>({data:{user:{id:actor}}})},from:table=>({select:()=>({eq:()=>({single:async()=>({data:{active:true,must_change_password:false,role:'player'}})})})})}
 const handle=createDiceHandler({admin,allowedOrigins:['https://mesa.test']})
 const req=new Request('https://mesa.test',{method:'POST',headers:{authorization:'Bearer token',origin:'https://mesa.test'},body:JSON.stringify({command_id:crypto.randomUUID(),type:'manual',visibility:'personal',expression:'1d20',total:999})})
 assert.equal((await handle(req)).status,400)
})
test('servidor registra resultado e devolve apenas confirmação persistida',async()=>{
 const actor='00000000-0000-4000-8000-000000000001',command=crypto.randomUUID(),saved=new Map()
 const admin={auth:{getUser:async()=>({data:{user:{id:actor}}})},from:table=>({select:()=>({eq:()=>({single:async()=>({data:{active:true,must_change_password:false,role:'player'}})})})}),rpc:async(name,p)=>{assert.equal(name,'record_dice_roll');assert.equal(p.p_actor,actor);assert.equal(p.p_result.dice.length,2);const old=saved.get(p.p_command);if(old)return {data:old};const row={id:crypto.randomUUID(),actor_id:actor,created_at:'2026-11-06T12:00:00Z',result:p.p_result};saved.set(p.p_command,row);return {data:row}}}
 const handle=createDiceHandler({admin,allowedOrigins:['https://mesa.test']})
 const payload={command_id:command,type:'manual',visibility:'personal',expression:'2d6+3'}
 const request=()=>new Request('https://mesa.test',{method:'POST',headers:{authorization:'Bearer token',origin:'https://mesa.test'},body:JSON.stringify(payload)})
 const first=await handle(request()),second=await handle(request())
 assert.equal(first.status,200);assert.deepEqual(await first.json(),await second.json());assert.equal(saved.size,1)
})
test('endpoint de dados recusa inventário truncado antes de rolar',async()=>{
 const actor='00000000-0000-4000-8000-000000000001',sheet=emptySheet()
 const admin={auth:{getUser:async()=>({data:{user:{id:actor}}})},from:table=>{const query={select(){return query},eq(){return query},single:async()=>({data:table==='managed_accounts'?{active:true,must_change_password:false,role:'player'}:{id:actor,owner_id:actor,revision:1,sheet_data:sheet}}),limit:async n=>{assert.equal(n,501);return {data:Array.from({length:501},(_,i)=>({id:i}))}}};return query}}
 const handle=createDiceHandler({admin,allowedOrigins:['https://mesa.test']})
 const req=new Request('https://mesa.test',{method:'POST',headers:{authorization:'Bearer token',origin:'https://mesa.test'},body:JSON.stringify({command_id:crypto.randomUUID(),type:'skill',character_id:actor,visibility:'personal',skill_id:'fight'})})
 const response=await handle(req)
 assert.equal(response.status,422)
 assert.match((await response.json()).error,/Inventário grande demais/)
})
