import {useEffect,useState} from 'react'
import PrivateImage from '../PrivateImage'
import {useAuth} from '../../context/AuthContext'
import {latestAsset,peekLatestAsset} from '../../lib/private-image-cache'

export default function CreationThumb({client,id,name}){
 const {user}=useAuth(),[asset,setAsset]=useState(()=>peekLatestAsset(user?.id,'creation_id',id,'image'))
 useEffect(()=>{let active=true;void latestAsset(client,user?.id,'creation_id',id,'image').then(next=>{if(active)setAsset(next)}).catch(()=>{if(active)setAsset(null)});return()=>{active=false}},[client,id,user?.id])
 return <span className="creation-thumb"><PrivateImage asset={asset} variant="creation" alt="" loading="lazy" fallback={<span aria-hidden="true">{name?.slice(0,1)?.toLocaleUpperCase()||'◇'}</span>}/></span>
}
