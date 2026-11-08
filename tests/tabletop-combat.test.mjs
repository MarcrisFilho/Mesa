import test from 'node:test'
import assert from 'node:assert/strict'
import {createTabletopCombatHandler} from '../supabase/functions/tabletop-combat/handler.js'
import {emptySheet} from '../src/domain/character-sheet.js'

const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`
const attackerSheet=emptySheet()
attackerSheet.skills=[{id:'fight',name:'Luta',attribute:'strength',training:'untrained',bonus:0,penalty:0,modifiers:[]}]
attackerSheet.combat.attacks=[{id:'strike',name:'Golpe',damage:[{count:1,sides:6,modifier:0}],damage_type:'sangue'}]
attackerSheet.modules.attack_context_v1={strike:'melee'}
const defenderSheet=emptySheet()
defenderSheet.resources.pv={current:27,max:40}
defenderSheet.combat.resistances={sangue:5}

function mockBackend() {
 const rows={
  managed_accounts:[{user_id:id(1),role:'master',active:true,must_change_password:false},{user_id:id(2),role:'player',active:true,must_change_password:false}],
  tabletop_tokens:[{id:id(20),scene_id:id(10),campaign_character_id:id(30),visibility:'campaign'},{id:id(21),scene_id:id(10),campaign_character_id:id(31),visibility:'campaign'}],
  tabletop_scenes:[{id:id(10),campaign_id:id(40),status:'active',visibility:'campaign'}],
  campaigns:[{id:id(40),owner_id:id(1)}],campaign_members:[{campaign_id:id(40),user_id:id(2)}],
  campaign_characters:[{id:id(30),owner_id:id(2),revision:1,sheet_data:attackerSheet},{id:id(31),owner_id:null,revision:1,sheet_data:defenderSheet}],
  content_instances:[],
  tabletop_attack_requests:[{id:id(50),scene_id:id(10),actor_id:id(2),attacker_token_id:id(20),target_token_id:id(21),attack_id:'strike',status:'pending'}]
 }
 const calls=[]
 const admin={auth:{getUser:async token=>({data:{user:{id:token==='master'?id(1):id(2)}}})},
  from(table){let filtered=rows[table]??[];const query={select(){return query},eq(field,value){filtered=filtered.filter(row=>row[field]===value);return query},single(){return Promise.resolve({data:filtered[0]??null,error:filtered.length?null:{message:'missing'}})},maybeSingle(){return Promise.resolve({data:filtered[0]??null,error:null})},limit(count){return Promise.resolve({data:filtered.slice(0,count),error:null})}};return query},
  rpc(name,args){calls.push({name,args});return Promise.resolve({data:name==='request_tabletop_attack'?rows.tabletop_attack_requests[0]:{...rows.tabletop_attack_requests[0],status:'hit',resolution:{raw:15,resistance:5,effective:10}},error:null})}}
 const diceHandler=async req=>{const body=await req.json();return new Response(JSON.stringify({id:body.type==='attack'?id(60):id(61),result:{name:'Golpe',total:15,details:{attack:'strike',damageType:'sangue',revision:1}}}),{status:200})}
 return {handler:createTabletopCombatHandler({admin,diceHandler}),calls,rows}
}
const request=(token,body)=>new Request('https://mesa.test/tabletop-combat',{method:'POST',headers:{authorization:`Bearer ${token}`},body:JSON.stringify(body)})

test('tabletop combat: jogador só solicita ataque próprio com alvo explícito e sem resultado forjado',async()=>{
 const {handler,calls,rows}=mockBackend()
 const base={mode:'request',command_id:id(70),attacker_token_id:id(20),target_token_id:id(21),attack_id:'strike',skill_id:attackerSheet.skills[0].id}
 assert.equal((await handler(request('player',{...base,damage:999}))).status,400)
 assert.equal(calls.length,0)
 rows.campaign_characters[0].owner_id=id(3)
 assert.equal((await handler(request('player',base))).status,403)
 rows.campaign_characters[0].owner_id=id(2)
 const response=await handler(request('player',base))
 assert.equal(response.status,200)
 assert.equal(calls[0].name,'request_tabletop_attack')
 assert.equal(calls[0].args.p_target,id(21))
 assert.equal(calls[0].args.p_roll,id(60))
})

test('tabletop combat: mestre confirma acerto; resistência vem da ficha do defensor',async()=>{
 const {handler,calls}=mockBackend()
 const body={mode:'resolve',command_id:id(71),request_id:id(50),hit:true}
 assert.equal((await handler(request('player',body))).status,403)
 const response=await handler(request('master',body))
 assert.equal(response.status,200)
 const resolution=calls.find(x=>x.name==='resolve_tabletop_attack').args
 assert.equal(resolution.p_actor,id(1))
 assert.equal(resolution.p_raw,15)
 assert.equal(resolution.p_resistance,5)
 assert.equal(resolution.p_max,40)
 assert.equal(resolution.p_defender_revision,1)
 assert.equal(resolution.p_damage_roll,id(61))
})
test('tabletop combat: resistência ambígua bloqueia dano automático',async()=>{
 const {handler,calls,rows}=mockBackend()
 rows.campaign_characters[1].sheet_data=structuredClone(defenderSheet)
 rows.campaign_characters[1].sheet_data.combat.resistances={Sangue:5}
 const response=await handler(request('master',{mode:'resolve',command_id:id(72),request_id:id(50),hit:true}))
 assert.equal(response.status,422)
 assert.equal(calls.length,0)
})

test('tabletop combat: NPC narrativo não ataca nem recebe dano automático',async()=>{
 const {handler,calls,rows}=mockBackend()
 const requestBody={mode:'request',command_id:id(73),attacker_token_id:id(20),target_token_id:id(21),attack_id:'strike',skill_id:'fight'}
 rows.tabletop_tokens[1].campaign_character_id=null
 rows.tabletop_tokens[1].narrative_npc_id=id(80)
 assert.equal((await handler(request('player',requestBody))).status,422)
 assert.equal((await handler(request('master',{mode:'resolve',command_id:id(74),request_id:id(50),hit:true}))).status,422)
 rows.tabletop_tokens[1].campaign_character_id=id(31)
 rows.tabletop_tokens[1].narrative_npc_id=null
 rows.tabletop_tokens[0].campaign_character_id=null
 rows.tabletop_tokens[0].narrative_npc_id=id(81)
 assert.equal((await handler(request('master',requestBody))).status,422)
 assert.equal(calls.length,0)
})
