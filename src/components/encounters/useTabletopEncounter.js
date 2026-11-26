import {useCallback,useEffect,useRef,useState} from 'react'
import {queryClient} from '../../lib/query-cache.js'
import {encounterListQuery,encounterRpc,patchEncounterCard} from '../../lib/encounters.js'
import {errorMessage} from '../../lib/utils'

const empty={encounter:null,signal_revision:0}
export function useTabletopEncounter({client,scope,campaignId,userId,master}){
 const state=useRef(empty),notify=useRef(()=>{})
 const [encounter,setEncounter]=useState(null),[error,setError]=useState(''),[loading,setLoading]=useState(true)
 const commit=useCallback(next=>{
  state.current=next
  setEncounter(next.encounter)
 },[])
 const patchCard=useCallback(row=>{
  const current=state.current
  const updated=patchEncounterCard(current.encounter,row)
  if(updated!==current.encounter)commit({...current,encounter:updated})
 },[commit])
 const patchEncounter=useCallback(patch=>{
  const current=state.current
  if(current.encounter)commit({...current,encounter:patch(current.encounter)})
 },[commit])
 const refresh=useCallback(()=>notify.current(),[])
 useEffect(()=>{
  let alive=true,joined=false,controller,timer,fallback,version=0,lastRead=0
  const listKey=encounterListQuery(client,scope,campaignId).queryKey
  async function read(){
   clearTimeout(timer)
   controller?.abort()
   controller=new AbortController()
   const currentVersion=++version
   try{
    const incoming=await encounterRpc(client,'read_encounter_v2',{p_campaign:campaignId},controller.signal)
    if(!alive||currentVersion!==version)return null
    lastRead=Date.now()
    const current=state.current
    if(Number(incoming.signal_revision)<Number(current.signal_revision))return current.encounter
    if(incoming.encounter?.id===current.encounter?.id&&incoming.encounter){
     if(master&&Number(incoming.encounter.revision)<Number(current.encounter.revision))return current.encounter
     const previous=new Map(current.encounter.participants.map(row=>[row.id,row]))
     incoming.encounter.participants=incoming.encounter.participants.map(item=>{
      const cached=previous.get(item.id)
      return cached&&Number(cached.card_revision)>Number(item.card_revision)?
       {...item,card:cached.card,card_revision:cached.card_revision}:item
     })
    }
    commit(incoming);setError('')
    return incoming.encounter
   }catch(cause){
    if(alive&&currentVersion===version){
     if(cause.code==='42501')commit(empty)
     setError(errorMessage(cause))
    }
    return null
   }finally{if(alive&&currentVersion===version)setLoading(false)}
  }
  function changed(){
   clearTimeout(timer)
   timer=setTimeout(()=>{if(alive)void read()},90)
  }
  notify.current=read
  const options={event:'*',schema:'public',filter:`campaign_id=eq.${campaignId}`}
  const channel=client.channel(`mesa-encounter-${campaignId}-${userId}-${crypto.randomUUID()}`,{config:{postgres_changes_options:{wait:true}}})
   .on('postgres_changes',{...options,table:'encounter_live_state'},event=>{
    if(!alive)return
    const row=event.new
    if(row?.campaign_id===campaignId&&Number(row.revision)>Number(state.current.signal_revision)){
     if(!row.encounter_id){version++;controller?.abort();commit({encounter:null,signal_revision:row.revision});setLoading(false)}
     else changed()
    }else if(!row?.revision)changed()
   })
   .on('postgres_changes',{...options,table:'encounter_live_cards'},event=>{
    if(!alive)return
    if(event.new?.campaign_id===campaignId&&event.new.card&&event.new.revision)patchCard(event.new)
   })
  if(master)channel.on('postgres_changes',{...options,table:'campaign_encounters'},event=>{
   if(!alive)return
   const current=state.current.encounter,row=event.new
   if(current&&row?.id===current.id&&Number(row.revision)>Number(current.revision))changed()
   if(!current||row?.status==='prepared')void queryClient.invalidateQueries({queryKey:listKey})
  })
  channel.subscribe(status=>{
   if(status!=='SUBSCRIBED'||!alive)return
   clearTimeout(fallback)
   if(joined||lastRead)changed()
   else void read()
   joined=true
  })
  fallback=setTimeout(()=>{if(alive&&!joined)void read()},220)
  const focus=()=>{if(Date.now()-lastRead>15_000)changed()}
  window.addEventListener('focus',focus)
  window.addEventListener('online',changed)
  return()=>{
   alive=false;notify.current=()=>{};controller?.abort();clearTimeout(timer);clearTimeout(fallback)
   window.removeEventListener('focus',focus);window.removeEventListener('online',changed)
   void client.removeChannel(channel)
  }
 },[client,scope,campaignId,userId,master,commit,patchCard])
 return {encounter,error,loading,refresh,patchCard,patchEncounter}
}
