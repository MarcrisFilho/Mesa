import {useEffect,useState} from 'react'
import CharacterTokenVariants from '../character/CharacterTokenVariants.jsx'
import {listTabletopMasterCharacters} from '../../lib/character-token-variants.js'

export default function TabletopMasterPanel({client,campaign,user,onOpenSheet}){
 const [members,setMembers]=useState(null),[selected,setSelected]=useState(''),[error,setError]=useState('')
 useEffect(()=>{
  let alive=true
  setMembers(null);setSelected('');setError('')
  void listTabletopMasterCharacters(client,campaign).then(rows=>{if(alive)setMembers(rows??[])})
   .catch(cause=>{if(alive)setError(cause.message)})
  return()=>{alive=false}
 },[client,campaign])
 return <div className="tt-master-panel"><h2>Painel do Mestre</h2>
  {error?<p className="notice notice-error" role="alert">{error}</p>:!members?<p role="status">Carregando personagens…</p>:members.length===0?<p>Nenhum personagem vinculado.</p>:<>
   <label>Personagem<select value={selected} onChange={event=>setSelected(event.target.value)}>
    <option value="">Selecione</option>{members.map(member=><option value={member.id} key={member.id}>{member.name} · {member.player}</option>)}
   </select></label>
   {selected&&<><button type="button" className="btn btn-outline" onClick={()=>onOpenSheet(selected)}>Abrir ficha</button>
    <CharacterTokenVariants key={selected} client={client} user={user} link={selected} textOnly master/></>}
  </>}
 </div>
}
