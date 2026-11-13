import { useCallback,useEffect,useState } from 'react'
import { useNavigate,useParams } from 'react-router-dom'
import Shell from '../components/Shell'
import { Spinner } from '../components/UI'
import CharacterSheet from '../components/character/CharacterSheet'
import CreatureSheet from '../components/creatures/CreatureSheet'
import { supabase } from '../lib/supabase'
import { createCharacterRepository } from '../lib/character-repository'
import { useAuth } from '../context/AuthContext'
export default function CharacterPage() {
 const {id,campaignId}=useParams(),{user,account}=useAuth(),navigate=useNavigate()
 const [row,setRow]=useState(null),[master,setMaster]=useState(false),[loading,setLoading]=useState(true),[error,setError]=useState(''),[generation,setGeneration]=useState(0)
 const table=campaignId?'campaign_characters':'characters'
 const load=useCallback(async()=>{
  setLoading(true);setError('')
  try {
   const record=await createCharacterRepository(supabase).load(table,id)
   let isMaster=false
   if(campaignId){
    if(record.campaign_id!==campaignId)throw new Error('Ficha não pertence a esta campanha.')
    const {data,error}=await supabase.from('campaigns').select('owner_id').eq('id',campaignId).single()
    if(error)throw error
    isMaster=data.owner_id===user.id&&['admin','master'].includes(account?.role)
   } else if(record.owner_id!==user.id)throw new Error('Personagem indisponível.')
   setRow(record);setMaster(isMaster);setGeneration(g=>g+1)
  }catch(e){setError(e.message);setRow(null)}finally{setLoading(false)}
 },[table,id,campaignId,user.id,account?.role])
 useEffect(()=>{load()},[load])
 return <Shell mode={master?'mestre':'jogador'}>{loading?<Spinner/>:row?<>{row.preserved_from_campaign_id&&<div className="notice" role="status">Ficha preservada de uma campanha excluída. A versão pessoal anterior continua independente.{row.preserved_campaign_notes&&<details><summary>Observações preservadas da campanha</summary><p style={{whiteSpace:'pre-wrap'}}>{row.preserved_campaign_notes}</p></details>}</div>}{row.kind==='creature'?<CreatureSheet key={`${row.id}:${generation}`} row={row} client={supabase} editable={master} campaignId={campaignId}/>:<CharacterSheet key={`${row.id}:${generation}`} row={row} table={table} client={supabase} editable={campaignId?master:row.owner_id===user.id} canAct={master||row.owner_id===user.id} campaignId={campaignId} backTo={campaignId?`/campanhas/${campaignId}`:'/app?modo=jogador'} onReload={load} onDeleted={()=>navigate('/app?modo=jogador')}/>}</>:<div className="notice notice-error" role="alert">{error||'Ficha indisponível.'}<button className="btn btn-outline" onClick={load}>Tentar novamente</button></div>}</Shell>
}
