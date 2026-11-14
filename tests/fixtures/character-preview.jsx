// Explicit local UI fixture. Not imported by the app and never connects to Supabase.
import React,{useState} from 'react'
import {createRoot} from 'react-dom/client'
import {BrowserRouter} from 'react-router-dom'
import CharacterCreator from '../../src/components/character/CharacterCreator'
import CharacterSheet from '../../src/components/character/CharacterSheet'
import {AuthContext} from '../../src/context/AuthContext'
import {emptySheet,basicSkills} from '../../src/domain/character-sheet'
import '../../src/styles.css'
const sheet=emptySheet()
sheet.identity={class:{id:'combatente',version:'manual-1',label:'Combatente'},nex:15}
sheet.skills=basicSkills()
sheet.attributes=Object.fromEntries(['agility','strength','intellect','presence','vigor'].map(k=>[k,{base:2,modifiers:[]}]))
sheet.modules.mesa_editor_v1={progression_mode:'nex',resource_rules:'community-base-2026-11'}
for(const k of ['pv','pe','sanidade']){sheet.resources[k]={current:8,max:20};sheet.modules[`resource_${k}`]={mode:'automatic',adjustment:0}}
let row={id:'00000000-0000-4000-8000-000000000010',owner_id:'fixture',name:'Agente de teste local',concept:'Dados fictícios para revisão visual.',revision:1,sheet_data:sheet}
const tables={media_assets:[],creations:[],content_instances:[]}
const client={
 from(table){
  let op='select',payload,filters=[]
  const q={
   select(){return q},eq(k,v){filters.push([k,v]);return q},is(k,v){filters.push([k,v]);return q},order(){return q},insert(p){op='insert';payload=p;return q},update(p){op='update';payload=p;return q},delete(){op='delete';return q},
   async result(single=false){
    await new Promise(r=>setTimeout(r,80))
    if(table==='characters'){
     if(new URLSearchParams(location.search).has('fail'))return{data:null,error:{message:'Falha de rede simulada localmente'}}
     if(new URLSearchParams(location.search).has('conflict')||filters.some(([k,v])=>row[k]!==v))return{data:null,error:null}
     if(op==='update')row={...row,...structuredClone(payload),revision:row.revision+1}
     return{data:structuredClone(row),error:null}
    }
    const list=tables[table]??[]
    if(op==='insert'){const item={...payload,id:crypto.randomUUID(),revision:1,created_at:new Date().toISOString()};list.push(item);return{data:item,error:null}}
    const found=list.filter(x=>filters.every(([k,v])=>x[k]===v))
    if(op==='update'){const x=found[0];if(x)Object.assign(x,payload,{revision:x.revision+1});return{data:x??null,error:null}}
    if(op==='delete'){tables[table]=list.filter(x=>!found.includes(x));return{data:found[0]??null,error:null}}
    return{data:single?found[0]??null:found,error:null}
   },
   single(){return q.result(true)},maybeSingle(){return q.result(true)},then(resolve,reject){return q.result().then(resolve,reject)},
  }
  return q
 },
 storage:{from(){return{
  createSignedUrl:async()=>({error:{message:'Sem arquivo na fixture'}}),
  upload:async()=>({error:{message:'Uploads desativados na prévia'}}),
  remove:async()=>({error:{message:'Remoção desativada na prévia'}}),
 }}},
}
function Preview(){
 const [generation,setGeneration]=useState(0),[creating,setCreating]=useState(new URLSearchParams(location.search).has('create'))
 return <BrowserRouter><div style={{padding:8,background:'#30353e',textAlign:'center',fontSize:12}}>PRÉVIA LOCAL · DADOS FICTÍCIOS · SEM SUPABASE OU GRAVAÇÕES REMOTAS</div><div className="shell"><aside className="sidebar"><strong>MESA</strong><p className="hint">Prévia da ficha</p></aside><div className="workspace"><main className="workspace-main">{creating?<CharacterCreator player="Jogador de teste local" onCancel={()=>setCreating(false)} onCreate={async draft=>{row={...row,...draft,revision:1};setCreating(false)}}/>:<CharacterSheet key={generation} row={structuredClone(row)} table="characters" client={client} editable={!new URLSearchParams(location.search).has('readonly')} backTo="/" onReload={()=>setGeneration(x=>x+1)} onDeleted={()=>{}}/>}</main></div></div></BrowserRouter>
}
createRoot(document.getElementById('root')).render(<AuthContext.Provider value={{user:{id:'fixture'},account:{active:true,must_change_password:false}}}><Preview/></AuthContext.Provider> )
