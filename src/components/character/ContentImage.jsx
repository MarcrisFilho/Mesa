import { useEffect,useState } from 'react'
export default function ContentImage({client,creationId}) {
 const [url,setUrl]=useState('')
 useEffect(()=>{
  let active=true;setUrl('')
  if(!creationId)return
  async function refresh(){
   try{
    const {data,error}=await client.from('media_assets').select('*').eq('creation_id',creationId).order('created_at',{ascending:false})
    if(error||!data?.length){if(active)setUrl('');return}
    const signed=await client.storage.from('mesa-images').createSignedUrl(data[0].object_path,60)
    if(active)setUrl(signed.error?'':signed.data.signedUrl)
   }catch{if(active)setUrl('')}
  }
  refresh();const interval=setInterval(refresh,45000)
  return()=>{active=false;clearInterval(interval)}
 },[client,creationId])
 return url?<figure className="content-image"><img src={url} alt="Imagem do modelo associado" loading="lazy"/><figcaption>Imagem atual do modelo; mecânica congelada na instância.</figcaption></figure>:null
}
