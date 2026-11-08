import {useEffect,useRef,useState} from 'react'
import {useAuth} from '../context/AuthContext'
import {supabase} from '../lib/supabase'
import {invalidateSignedVariant,markImageVariantFailed,peekSignedImage,signedImage} from '../lib/private-image-cache'

export default function PrivateImage({asset,variant='full',alt='',fallback=null,pendingBlob=null,onPreviewLoaded,...props}){
 const {user,account}=useAuth(),userId=user?.id,authorized=Boolean(account?.active&&!account.must_change_password)
 const identity=[userId,authorized,asset?.id,asset?.object_path,variant].join(':')
 const [state,setState]=useState(()=>({identity,url:peekSignedImage(userId,asset,variant)}))
 const [failed,setFailed]=useState(false),retry=useRef(false)
 const [preview,setPreview]=useState(''),[ready,setReady]=useState(false)
 const [visible,setVisible]=useState(props.loading!=='lazy'),marker=useRef(null)
 useEffect(()=>{
  if(visible||props.loading!=='lazy')return
  if(typeof IntersectionObserver==='undefined'){setVisible(true);return}
  const observer=new IntersectionObserver(entries=>{if(entries.some(entry=>entry.isIntersecting)){setVisible(true);observer.disconnect()}},{rootMargin:'200px'})
  if(marker.current)observer.observe(marker.current)
  return()=>observer.disconnect()
 },[visible,props.loading])
 useEffect(()=>{
  if(!pendingBlob){setPreview('');return}
  const local=URL.createObjectURL(pendingBlob)
  setPreview(local);setReady(false)
  return()=>URL.revokeObjectURL(local)
 },[pendingBlob])
 useEffect(()=>{
  let active=true;retry.current=false;setFailed(false)
  const cached=authorized?peekSignedImage(userId,asset,variant):''
  setState({identity,url:cached})
  if(asset&&userId&&authorized&&visible&&!cached)void signedImage(supabase,userId,asset,variant).then(next=>{if(active)setState({identity,url:next})}).catch(()=>{if(active)setFailed(true)})
  return()=>{active=false}
 },[userId,authorized,visible,asset?.id,asset?.object_path,variant])
 async function recover(){
  if(!asset||retry.current){setFailed(true);setState({identity,url:''});return}
  retry.current=true
  if(variant!=='full')markImageVariantFailed(asset,variant)
  else invalidateSignedVariant(asset,'full')
  try{setState({identity,url:await signedImage(supabase,userId,asset,'full')})}catch{setFailed(true);setState({identity,url:''})}
 }
 const url=state.identity===identity?state.url:authorized?peekSignedImage(userId,asset,variant):''
 useEffect(()=>{
  if(!pendingBlob||!preview||!url||!asset)return
  let active=true
  const image=new Image()
  image.onload=()=>{if(active){setReady(true);onPreviewLoaded?.()}}
  image.onerror=()=>{if(active)void recover()}
  image.src=url
  return()=>{active=false;image.onload=null;image.onerror=null}
 },[pendingBlob,preview,url,asset?.id])
 if(!visible)return <span ref={marker} className="private-image-pending">{fallback}</span>
 if(authorized&&pendingBlob&&preview&&!ready)return <img {...props} src={preview} alt={alt}/>
 if(!authorized||!asset||failed||!url)return fallback
 return <img {...props} src={url} alt={alt} onError={()=>void recover()}/>
}
