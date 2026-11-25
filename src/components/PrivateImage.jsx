import {useEffect,useRef,useState} from 'react'
import {useAuth} from '../context/AuthContext'
import {supabase} from '../lib/supabase'
import {markImageVariantFailed,peekSignedImage,renewSignedImage,signedImage} from '../lib/private-image-cache'

export function useNearImage(marker,lazy){
 const [visible,setVisible]=useState(!lazy)
 useEffect(()=>{
  if(visible||!lazy)return
  if(typeof IntersectionObserver==='undefined'){setVisible(true);return}
  const observer=new IntersectionObserver(entries=>{
   if(entries.some(entry=>entry.isIntersecting)){setVisible(true);observer.disconnect()}
  },{rootMargin:'200px'})
  if(marker.current)observer.observe(marker.current)
  return()=>observer.disconnect()
 },[marker,visible,lazy])
 return visible||!lazy
}

export default function PrivateImage({asset,variant='full',alt='',fallback=null,pendingBlob=null,onPreviewLoaded,...props}){
 const {user,account}=useAuth(),userId=user?.id,authorized=Boolean(account?.active&&!account.must_change_password)
 const identity=[userId,authorized,asset?.id,asset?.object_path,variant].join(':')
 const [state,setState]=useState(()=>({identity,url:authorized?peekSignedImage(userId,asset,variant):''}))
 const [preview,setPreview]=useState(null),attempt=useRef(null)
 const marker=useRef(null),renderedImage=useRef(null),visible=useNearImage(marker,props.loading==='lazy')
 useEffect(()=>{
  if(!pendingBlob||!authorized||!visible){setPreview(null);return}
  const entry={identity,blob:pendingBlob,url:URL.createObjectURL(pendingBlob)}
  setPreview(entry)
  return()=>URL.revokeObjectURL(entry.url)
 },[identity,pendingBlob,authorized,visible])
 useEffect(()=>{
  const cached=authorized&&visible?peekSignedImage(userId,asset,variant):''
  const request={identity,url:cached}
  attempt.current=request
  setState({identity,url:cached})
  if(asset&&userId&&authorized&&visible&&!cached)
   void signedImage(supabase,userId,asset,variant).then(next=>show(request,next)).catch(()=>show(request,''))
  return()=>{if(attempt.current===request)attempt.current=null}
 },[identity,userId,authorized,visible,asset?.id,asset?.object_path,asset?.thumbnail_data,variant])
 function show(request,url){
  if(attempt.current!==request)return
  request.url=url
  setState({identity:request.identity,url,renewed:request.renewed})
 }
 async function recover(failedUrl){
  const request=attempt.current
  if(!asset||request?.identity!==identity||request.url!==failedUrl||request.recovering)return
  const thumbnail=failedUrl.startsWith('data:')
  if(!thumbnail&&request.renewed){show(request,'');return}
  request.recovering=true
  if(thumbnail)markImageVariantFailed(asset,variant)
  else request.renewed=true
  try{
   const next=await (thumbnail?signedImage(supabase,userId,asset):renewSignedImage(supabase,userId,asset,failedUrl))
   show(request,next)
  }catch{show(request,'')}
  finally{request.recovering=false}
 }
 const url=state.identity===identity?state.url:authorized?peekSignedImage(userId,asset,variant):''
 const renewed=state.identity===identity&&Boolean(state.renewed)
 const previewUrl=preview?.blob===pendingBlob&&preview?.identity===identity?preview.url:''
 useEffect(()=>{
  const image=renderedImage.current
  // A data URL can fail before the effect that registers this request runs.
  if(url&&image?.complete&&!image.naturalWidth&&image.getAttribute('src')===url)void recover(url)
 },[identity,url,renewed,visible,previewUrl,asset?.thumbnail_data])
 useEffect(()=>{
  if(!previewUrl||!url||!asset||!authorized||!visible)return
  let active=true
  const image=new Image()
  if(props.fetchPriority)image.fetchPriority=props.fetchPriority
  image.onload=()=>{if(active){setPreview(null);onPreviewLoaded?.()}}
  image.onerror=()=>{if(active)void recover(url)}
  image.src=url
  return()=>{active=false;image.onload=null;image.onerror=null}
 },[previewUrl,url,identity,authorized,visible,renewed])
 if(!visible)return <span ref={marker} className="private-image-pending">{fallback}</span>
 if(authorized&&previewUrl)return <img {...props} src={previewUrl} alt={alt} onError={()=>setPreview(null)}/>
 if(!authorized||!asset||!url)return fallback
 return <img key={renewed?'renewed':'initial'} {...props} ref={renderedImage} src={url} alt={alt} onError={()=>void recover(url)}/>
}
