import {useEffect,useState} from 'react'
import PrivateImage from '../PrivateImage'
import {useAuth} from '../../context/AuthContext'
import {latestAsset,peekLatestAsset} from '../../lib/private-image-cache'

export default function ContentImage({client,creationId}){
 const {user}=useAuth(),[asset,setAsset]=useState(()=>peekLatestAsset(user?.id,'creation_id',creationId,'image'))
 useEffect(()=>{let active=true
  if(!creationId){setAsset(null);return()=>{active=false}}
  setAsset(peekLatestAsset(user?.id,'creation_id',creationId,'image')??null)
  void latestAsset(client,user?.id,'creation_id',creationId,'image').then(next=>{if(active)setAsset(next)}).catch(()=>{if(active)setAsset(null)})
  return()=>{active=false}
 },[client,creationId,user?.id])
 if(!asset)return null
 return <figure className="content-image"><PrivateImage asset={asset} variant="creation" alt="Imagem do modelo associado" loading="lazy"/><figcaption>Imagem atual do modelo; mecânica congelada na instância.</figcaption></figure>
}
