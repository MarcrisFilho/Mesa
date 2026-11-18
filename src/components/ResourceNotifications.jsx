import {useEffect,useRef,useState} from 'react'
import {supabase} from '../lib/supabase'
import {useAuth} from '../context/AuthContext'
import './resource-notifications.css'

const labels={pv:'PV',pe:'PE',sanidade:'SAN'}
export default function ResourceNotifications(){
 const {user,account}=useAuth(),[toasts,setToasts]=useState([]),seen=useRef(new Set()),ready=useRef(false)
 useEffect(()=>{setToasts([]);seen.current.clear();ready.current=false},[user?.id])
 useEffect(()=>{if(!user?.id||!account?.active||account.must_change_password||!supabase)return;let alive=true,timer
  const refresh=async()=>{const {data,error}=await supabase.from('game_actions').select('id,resource_key,delta,after_value,created_at').order('created_at',{ascending:false}).limit(20)
   if(!alive||error)return
   if(!ready.current){data?.forEach(row=>seen.current.add(row.id));ready.current=true;return}
   const fresh=(data??[]).filter(row=>!seen.current.has(row.id)).reverse()
   for(const row of data??[])seen.current.add(row.id)
   if(seen.current.size>300)seen.current=new Set((data??[]).map(row=>row.id))
   if(fresh.length)setToasts(old=>[...old,...fresh].slice(-5))}
  const changed=()=>{clearTimeout(timer);timer=setTimeout(refresh,250)}
  const channel=supabase.channel(`mesa-resource-notices-${user.id}`)
   .on('postgres_changes',{event:'INSERT',schema:'public',table:'game_actions'},changed)
   .subscribe(status=>{if(status==='SUBSCRIBED')changed()})
  window.addEventListener('focus',changed);window.addEventListener('online',changed)
  return()=>{alive=false;clearTimeout(timer);window.removeEventListener('focus',changed);window.removeEventListener('online',changed);supabase.removeChannel(channel);ready.current=false;seen.current.clear()}
 },[user?.id,account?.active,account?.must_change_password])
 useEffect(()=>{if(!toasts.length)return;const timer=setTimeout(()=>setToasts(rows=>rows.slice(1)),6500);return()=>clearTimeout(timer)},[toasts])
 if(!toasts.length)return null
 return <div className="resource-toasts" aria-live="polite">{toasts.map(row=><div className="resource-toast" role="status" key={row.id}><span>{labels[row.resource_key]??'Recurso'} {Number(row.delta)>0?'+':''}{row.delta} · atual {row.after_value}</span><button type="button" aria-label="Dispensar notificação" onClick={()=>setToasts(rows=>rows.filter(x=>x.id!==row.id))}>×</button></div>)}</div>
}
