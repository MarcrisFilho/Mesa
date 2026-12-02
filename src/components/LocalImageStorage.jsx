import {useEffect,useState,useSyncExternalStore} from 'react'
import {clearPrivateImageDisk,persistentImagesEnabled,privateImageDiskStats,setImagePersistenceEnabled,subscribeImagePersistence} from '../lib/private-image-cache'

const formatBytes=value=>new Intl.NumberFormat('pt-BR',{maximumFractionDigits:2}).format(value/1_000_000)+' MB'

export default function LocalImageStorage({userId}){
 const enabled=useSyncExternalStore(subscribeImagePersistence,persistentImagesEnabled)
 const [open,setOpen]=useState(false),[stats,setStats]=useState(null),[revision,reload]=useState(0),[busy,setBusy]=useState(false),[message,setMessage]=useState('')
 useEffect(()=>{
  if(!open)return
  let active=true
  void privateImageDiskStats(userId).then(result=>{if(active)setStats(result)})
  return()=>{active=false}
 },[userId,open,revision,enabled])
 async function clear(){
  setBusy(true);setMessage('')
  const cleared=await clearPrivateImageDisk(userId)
  setMessage(cleared?'Cache persistente limpo.':'Não foi possível acessar o armazenamento local.')
  reload(value=>value+1);setBusy(false)
 }
 return <details className="account-local-storage" onToggle={event=>{setOpen(event.currentTarget.open);setMessage('')}}>
  <summary>Armazenamento local</summary>
  {open&&<div className="account-storage-controls">
   <small>{!stats?'Consultando cache…':stats.available?`${formatBytes(stats.bytes)} de ${formatBytes(stats.maxBytes)} · ${stats.objects} ${stats.objects===1?'imagem':'imagens'}`:'Armazenamento local indisponível.'}</small>
   <label><input type="checkbox" checked={enabled} disabled={!stats?.flag} onChange={event=>setImagePersistenceEnabled(event.target.checked)}/> Cache persistente neste dispositivo</label>
   <button type="button" className="btn btn-outline" disabled={!stats?.available||busy} onClick={()=>void clear()}>Limpar cache local</button>
   {message&&<small role="status">{message}</small>}
  </div>}
 </details>
}
