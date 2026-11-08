import test from 'node:test'
import assert from 'node:assert/strict'
import {createSceneRequestGate,readActiveSceneId,subscribeSceneChanges} from '../src/lib/tabletop-scene-sync.js'

function channelClient(){
 const registrations=[];let callback,removed=0,channelOptions
 const channel={on(_type,filter,handler){registrations.push({filter,handler});return channel},subscribe(handler){callback=handler;return channel}}
 return {registrations,get removed(){return removed},get channelOptions(){return channelOptions},status:value=>callback(value),emit:(table,event)=>{for(const row of registrations)if(row.filter.table===table&&row.filter.event===event)row.handler()},client:{channel(_name,options){channelOptions=options;return channel},removeChannel(value){assert.equal(value,channel);removed++;return Promise.resolve()}}}
}

test('jogador escuta alterações de cenas e campanhas; aviso consulta o banco, sem usar payload',async()=>{
 const fake=channelClient(),seen=[]
 const stop=subscribeSceneChanges(fake.client,{campaignId:'mesa-a',userId:'player',master:false,onChange:()=>seen.push('refresh'),onStatus:value=>seen.push(value)})
 assert.deepEqual(fake.registrations.map(row=>row.filter.table),['campaigns','tabletop_scenes'])
 assert.deepEqual(fake.channelOptions,{config:{postgres_changes_options:{wait:true}}})
 assert.ok(fake.registrations.every(row=>row.filter.filter==='campaign_id=eq.mesa-a'||row.filter.filter==='id=eq.mesa-a'))
 fake.status('SUBSCRIBED');fake.emit('tabletop_scenes','UPDATE');fake.emit('campaigns','UPDATE')
 assert.deepEqual(seen,['SUBSCRIBED','refresh','refresh'])
 stop();assert.equal(fake.removed,1)
})

test('mestre mantém evento de criação; troca de campanha cria filtro correto',()=>{
 const first=channelClient(),second=channelClient()
 const stopFirst=subscribeSceneChanges(first.client,{campaignId:'a',userId:'master',master:true,onChange(){},onStatus(){}})
 assert.equal(first.registrations.filter(row=>row.filter.event==='INSERT').length,1)
 stopFirst()
 subscribeSceneChanges(second.client,{campaignId:'b',userId:'master',master:true,onChange(){},onStatus(){}})
 assert.ok(second.registrations.every(row=>row.filter.filter.endsWith('eq.b')))
})

test('consulta mínima retorna só ID ativo autorizado e propaga erro de RLS/rede',async()=>{
 const calls=[]
 const query={select(column){calls.push(['select',column]);return query},eq(column,value){calls.push(['eq',column,value]);return query},async maybeSingle(){return {data:{id:'laboratorio'},error:null}}}
 const client={from(table){calls.push(['from',table]);return query}}
 assert.equal(await readActiveSceneId(client,'campanha'),'laboratorio')
 assert.deepEqual(calls,[['from','tabletop_scenes'],['select','id'],['eq','campaign_id','campanha'],['eq','status','active']])
 query.maybeSingle=async()=>({data:null,error:null})
 assert.equal(await readActiveSceneId(client,'campanha'),'')
 query.maybeSingle=async()=>({data:null,error:new Error('RLS denied')})
 await assert.rejects(readActiveSceneId(client,'campanha'),/RLS denied/)
})

test('respostas fora de ordem, duplicadas e de campanha desmontada não voltam à cena antiga',async()=>{
 const gate=createSceneRequestGate(),applied=[]
 let finishOld,finishNew
 const old=new Promise(resolve=>{finishOld=resolve}),newer=new Promise(resolve=>{finishNew=resolve})
 const apply=async(promise)=>{const request=gate.next(),scene=await promise;if(gate.isCurrent(request))applied.push(scene)}
 const first=apply(old),second=apply(newer)
 finishNew('Laboratório');await second
 finishOld('Floresta');await first
 assert.deepEqual(applied,['Laboratório'])
 const duplicate=gate.next();gate.invalidate();assert.equal(gate.isCurrent(duplicate),false)
})
