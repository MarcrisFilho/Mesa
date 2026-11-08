import {useEffect,useState} from 'react'
import ImageUploadEditor from '../ImageUploadEditor'
import {loadCreationImages,signedCreationImage,uploadCreationImage,removeCreationImage} from '../../lib/creation-images'

export default function CreationImage({client,row,editable}){
 const [assets,setAssets]=useState([]),[url,setUrl]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false)
 async function load(){try{setAssets(await loadCreationImages(client,row.id))}catch(cause){setError(cause.message)}}
 useEffect(()=>{void load()},[row.id])
 useEffect(()=>{let active=true,timer;async function refresh(){const asset=assets[0];if(!asset){setUrl('');return}
  try{const next=await signedCreationImage(client,asset);if(active)setUrl(next)}catch(cause){if(active)setError(cause.message)}}
  void refresh();timer=setInterval(refresh,45000);return()=>{active=false;clearInterval(timer)}
 },[assets,client])
 async function upload({blob}){setBusy(true);setError('')
  try{await uploadCreationImage(client,row.id,blob,{prepared:true});await load()}
  catch(cause){setError(cause.message);throw cause}finally{setBusy(false)}
 }
 async function remove(asset){if(!window.confirm('Remover esta imagem? A Criação continuará salva.'))return;setBusy(true);setError('')
  try{await removeCreationImage(client,asset);await load()}catch(cause){setError(cause.message)}finally{setBusy(false)}
 }
 return <section className="creation-image"><div className="creation-image-frame">{url?<img src={url} alt={'Imagem de '+row.document.name}/>:<span>Sem imagem</span>}</div>
  {error&&<p role="alert" className="notice notice-error">{error}</p>}
  {editable&&<><ImageUploadEditor profile="creation" label="Selecionar imagem" disabled={busy} onConfirm={upload}/>
   <details><summary>Imagens anteriores ({assets.length})</summary><button type="button" className="btn btn-outline" disabled={busy} onClick={load}>Recarregar imagens</button>
    {assets.map(asset=><div className="creation-image-entry" key={asset.id}><span>{asset.id===assets[0]?.id?'Imagem atual':'Imagem anterior'} · {Math.ceil(asset.byte_size/1024)} KiB</span><button type="button" className="btn btn-outline" disabled={busy} onClick={()=>void remove(asset)}>Remover arquivo</button></div>)}
   </details></>}
 </section>
}
