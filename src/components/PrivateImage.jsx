import {useEffect,useRef,useState} from 'react'
import {useAuth} from '../context/AuthContext'
import {supabase} from '../lib/supabase'
import {acquirePrivateImage,imageThumbnail,markImageVariantFailed,renewSignedImage,watchPrivateImage} from '../lib/private-image-cache'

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

export default function PrivateImage({asset,variant='full',compact=false,mediaScope='',alt='',fallback=null,pendingBlob=null,onPreviewLoaded,...props}){
 const {user,account}=useAuth(),userId=user?.id,authorized=Boolean(userId&&account?.active&&!account.must_change_password)
 const identity=JSON.stringify([userId,account?.role,authorized,mediaScope,asset?.id,asset?.object_path,asset?.byte_size,asset?.mime_type,variant,compact])
 const [state,setState]=useState(null),[preview,setPreview]=useState(null)
 const attempt=useRef(null),marker=useRef(null),visible=useNearImage(marker,props.loading==='lazy')
 const current=state?.identity===identity&&state.thumbnail===asset?.thumbnail_data?state:null
 const url=current?.url??''
 const previewUrl=authorized&&current?.revoked!==true&&preview?.blob===pendingBlob&&preview?.identity===identity?preview.url:''

 useEffect(()=>{
  if(!pendingBlob||!authorized||!visible)return
  if(typeof URL.createObjectURL!=='function')return
  const url=URL.createObjectURL(pendingBlob)
  setPreview({identity,blob:pendingBlob,url})
  return()=>URL.revokeObjectURL(url)
 },[identity,pendingBlob,authorized,visible])

 useEffect(()=>{
  if(!asset||!authorized||!visible)return
  const controller=new AbortController()
  const request={identity,url:''}
  attempt.current=request
  function show(next,revoked=false){
   if(attempt.current!==request||controller.signal.aborted&&!revoked)return
   request.url=next
   setState({identity,thumbnail:asset.thumbnail_data,url:next,revoked})
  }
  function invalidate(){
   controller.abort()
   request.release?.()
   show('',true)
  }
  async function load(){
   if(request.loading||controller.signal.aborted)return
   request.loading=true
   try{
    const result=await acquirePrivateImage(supabase,userId,mediaScope,asset,{
     cachedOnly:compact,signal:controller.signal,onInvalidated:invalidate
    })
    if(controller.signal.aborted){result?.release?.();return}
    request.release=result?.release
    if(result?.retry&&!compact){
     request.renewed=true
     show(await renewSignedImage(supabase,userId,asset,result.url,mediaScope))
    }else show(result?.url??'')
   }catch{show('')}
   finally{request.loading=false}
  }
  request.recover=async failedUrl=>{
   if(request.url!==failedUrl||request.recovering||controller.signal.aborted)return
   request.recovering=true
   try{
    if(failedUrl.startsWith('data:')){
     markImageVariantFailed(asset,variant)
     await load()
    }else if(compact||request.renewed)show('')
    else{
     request.renewed=true
     request.release?.()
     show(await renewSignedImage(supabase,userId,asset,failedUrl,mediaScope))
    }
   }catch{show('')}
   finally{request.recovering=false}
  }

  const stop=watchPrivateImage(userId,mediaScope,asset.id,invalidate,()=>{if(compact&&!request.url)void load()})
  const thumbnail=imageThumbnail(asset,variant)
  show(thumbnail)
  if(!thumbnail)void load()
  return()=>{
   stop()
   controller.abort()
   request.release?.()
   if(attempt.current===request)attempt.current=null
  }
 },[identity,userId,authorized,mediaScope,asset?.id,asset?.object_path,asset?.thumbnail_data,variant,compact,visible])

 useEffect(()=>{
  if(!previewUrl||!url||!authorized||!visible)return
  let active=true
  const image=new Image()
  if(props.fetchPriority)image.fetchPriority=props.fetchPriority
  image.onload=()=>{if(active){setPreview(null);onPreviewLoaded?.()}}
  image.onerror=()=>{if(active)void attempt.current?.recover(url)}
  image.src=url
  return()=>{active=false;image.onload=null;image.onerror=null}
 },[previewUrl,url,identity,authorized,visible])

 if(!visible)return <span ref={marker} className="private-image-pending">{fallback}</span>
 if(previewUrl)return <img {...props} src={previewUrl} alt={alt} onError={()=>setPreview(null)}/>
 if(!authorized||!asset||!url)return fallback
 return <img {...props} src={url} alt={alt} onError={()=>void attempt.current?.recover(url)}/>
}
