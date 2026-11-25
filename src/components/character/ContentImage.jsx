import {useEffect,useRef,useState} from 'react'
import PrivateImage,{useNearImage} from '../PrivateImage'
import {useAuth} from '../../context/AuthContext'
import {latestAsset,peekLatestAsset} from '../../lib/private-image-cache'

export default function ContentImage({client,creationId}){
 const {user}=useAuth(),marker=useRef(null),visible=useNearImage(marker,true)
 const [resolved,setResolved]=useState(null)
 const identity=[user?.id,creationId].join(':')
 useEffect(()=>{
  if(!creationId||!visible)return
  let active=true
  void latestAsset(client,user?.id,'creation_id',creationId,'image')
   .then(asset=>{if(active)setResolved({identity,asset})}).catch(()=>{if(active)setResolved({identity,asset:null})})
  return()=>{active=false}
 },[client,creationId,user?.id,identity,visible])
 if(!creationId)return null
 const asset=resolved?.identity===identity?resolved.asset:peekLatestAsset(user?.id,'creation_id',creationId,'image')
 return <div ref={marker}>{visible&&asset&&<figure className="content-image"><PrivateImage asset={asset} variant="creation" alt="Imagem do modelo associado"/><figcaption>Imagem atual do modelo; mecânica congelada na instância.</figcaption></figure>}</div>
}
