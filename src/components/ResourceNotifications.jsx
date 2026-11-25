import {useEffect,useState} from 'react'
import {supabase} from '../lib/supabase'
import {useAuth} from '../context/AuthContext'
import {cacheScope} from '../lib/cache-identity.js'
import {publishResourceAction} from '../lib/resource-events.js'
import './resource-notifications.css'

const labels={pv:'PV',pe:'PE',sanidade:'SAN'}
const complete=row=>typeof row?.id==='string'&&typeof row.resource_key==='string'&&row.resource_key.length>0
 &&row.delta!=null&&Number.isFinite(Number(row.delta))&&row.after_value!=null&&Number.isFinite(Number(row.after_value))
 &&Number.isFinite(Date.parse(row.created_at))
export default function ResourceNotifications(){
 const {user,account}=useAuth(),[toasts,setToasts]=useState([])
 const scope=cacheScope(user,account)
 useEffect(()=>{
  setToasts([])
  if(!user?.id||!account?.active||account.must_change_password||!supabase)return
  let alive=true,timer,pending,ready=false,subscribed=false,lastRead=0,lastJoin=0
  const seen=new Set()
  const append=rows=>{
   const fresh=[]
   for(const row of rows){if(!complete(row)||seen.has(row.id))continue;seen.add(row.id);fresh.push(row)}
   while(seen.size>300)seen.delete(seen.values().next().value)
   if(fresh.length)setToasts(old=>[...old,...fresh].slice(-5))
  }
  const refresh=()=>{
   if(!alive||pending)return pending
   lastRead=Date.now()
   pending=(async()=>{
    try{
     const {data,error}=await supabase.from('game_actions').select('id,resource_key,delta,after_value,created_at').order('created_at',{ascending:false}).limit(20)
     if(!alive||error)return
     if(ready)append([...(data??[])].reverse())
     else{for(const row of data??[])seen.add(row.id);ready=true}
    }catch{/* Reconexão e foco repetem a conferência. */}
    finally{pending=null}
   })()
   return pending
  }
  const changed=(delay=250)=>{clearTimeout(timer);timer=setTimeout(refresh,delay)}
  const focus=()=>{if(Date.now()-lastRead>30_000)changed()}
  const online=()=>{if(Date.now()-lastJoin>=1000)changed()}
  const channel=supabase.channel(`mesa-resource-notices-${user.id}-${crypto.randomUUID()}`,{config:{postgres_changes_options:{wait:true}}})
   .on('postgres_changes',{event:'INSERT',schema:'public',table:'game_actions'},event=>{
    if(!alive)return
    if(!event.errors?.length&&complete(event.new)){append([event.new]);publishResourceAction(scope,event.new)}
    else{changed();publishResourceAction(scope,null)}
   })
   .subscribe(status=>{if(status==='SUBSCRIBED'){
    lastJoin=Date.now()
    if(subscribed||pending)void Promise.resolve(pending).then(()=>{if(alive)changed()});else changed()
    subscribed=true
   }else if(['CHANNEL_ERROR','TIMED_OUT','CLOSED'].includes(status)&&alive)changed(1_500)})
  changed()
  window.addEventListener('focus',focus);window.addEventListener('online',online)
  return()=>{alive=false;clearTimeout(timer);window.removeEventListener('focus',focus);window.removeEventListener('online',online);void supabase.removeChannel(channel)}
 },[user?.id,account?.active,account?.must_change_password,scope])
 useEffect(()=>{if(!toasts.length)return;const timer=setTimeout(()=>setToasts(rows=>rows.slice(1)),6500);return()=>clearTimeout(timer)},[toasts])
 if(!toasts.length||!account?.active||account.must_change_password)return null
 return <div className="resource-toasts" aria-live="polite">{toasts.map(row=><div className="resource-toast" role="status" key={row.id}><span>{Object.hasOwn(labels,row.resource_key)?labels[row.resource_key]:'Recurso'} {Number(row.delta)>0?'+':''}{row.delta} · atual {row.after_value}</span><button type="button" aria-label="Dispensar notificação" onClick={()=>setToasts(rows=>rows.filter(x=>x.id!==row.id))}>×</button></div>)}</div>
}
