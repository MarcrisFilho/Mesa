import test from 'node:test'
import assert from 'node:assert/strict'
import {persistTokenMove} from '../src/lib/tabletop-token-motion.js'

const token={id:'token',revision:3,x:.2,y:.3,size:1}
const origin={x:.2,y:.3},destination={x:.7,y:.8}
const changed={message:'Token revision changed'}
function fake(responses,latest){
 const calls=[]
 return {calls,client:{
  rpc:async(name,args)=>{calls.push({name,args});return responses.shift()},
  from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>({data:latest.shift(),error:null})})})})
 }}
}

test('movimento envia só a posição final e aceita resposta do servidor',async()=>{
 const {client,calls}=fake([{data:{...token,revision:4,x:.7,y:.8},error:null}],[])
 const result=await persistTokenMove(client,token,origin,destination,'command')
 assert.equal(result.conflict,false);assert.equal(result.row.x,.7)
 assert.equal(calls.length,1);assert.equal(calls[0].args.p_x,.7)
})

test('revisão de outra propriedade permite repetir sem perder posição',async()=>{
 const latest={...token,revision:4,size:1.4}
 const {client,calls}=fake([{data:null,error:changed},{data:{...latest,revision:5,x:.7,y:.8},error:null}],[latest])
 const result=await persistTokenMove(client,token,origin,destination,'command')
 assert.equal(result.conflict,false);assert.equal(result.row.size,1.4)
 assert.deepEqual(calls.map(call=>call.args.p_revision),[3,4])
 assert.equal(calls[0].args.p_command,calls[1].args.p_command)
})

test('movimento concorrente mantém posição remota sem sobrescrever',async()=>{
 const latest={...token,revision:4,x:.4,y:.5}
 const {client,calls}=fake([{data:null,error:changed}],[latest])
 const result=await persistTokenMove(client,token,origin,destination,'command')
 assert.equal(result.conflict,true);assert.equal(result.row.x,.4)
 assert.equal(calls.length,1)
})
