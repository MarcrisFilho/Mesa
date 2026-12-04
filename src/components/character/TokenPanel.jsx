import {useEffect,useState} from 'react'
import {Eye,Trash2,Upload} from 'lucide-react'
import ImageUploadEditor from '../ImageUploadEditor.jsx'
import PrivateImage from '../PrivateImage.jsx'
import {uploadCharacterToken} from '../../lib/portrait-storage.js'
import {tokenDefaultId,tokenGallery,tokenImageId,isDown} from '../../domain/rules/character-token.js'
import {useAuth} from '../../context/AuthContext.jsx'
import {assetsById,expandedPrivateImagesEnabled,peekAssetById} from '../../lib/private-image-cache.js'

export default function TokenPanel({client,target,mediaScope,sheet,canEdit,onSetting}) {
 const {user}=useAuth(),[column,id]=Object.entries(target)[0]
 const [assets,setAssets]=useState([]),[error,setError]=useState(''),[busy,setBusy]=useState(false),[preview,setPreview]=useState(null),[feedback,setFeedback]=useState('')
 const state=sheet.modules?.token_state_v1??{},gallery=tokenGallery(sheet),defaultId=tokenDefaultId(sheet),activeId=state.active_id??defaultId
 const ids=[...new Set([...gallery.map(item=>item.asset_id),state.down_asset_id].filter(Boolean))].sort().join(',')
 useEffect(()=>{let alive=true
  if(!ids)return
  void assetsById(client,user.id,ids.split(',')).then(rows=>{if(alive)setAssets(Object.values(rows).filter(Boolean))}).catch(cause=>{if(alive)setError(cause.message)})
  return()=>{alive=false}
 },[client,user.id,ids])
 useEffect(()=>{if(!preview)return;const close=event=>{if(event.key==='Escape')setPreview(null)};window.addEventListener('keydown',close);return()=>window.removeEventListener('keydown',close)},[preview])
 async function save(field,value,message='Token salvo na ficha.'){
  setBusy(true);setError('');setFeedback('Salvando…')
  try{await onSetting(field,value);setFeedback(message)}catch(cause){setError(cause.message);setFeedback('')}
  finally{setBusy(false)}
 }
 async function upload(prepared,entry=null,down=false){
  setBusy(true);setError('');setFeedback('Enviando imagem…')
  try{const asset=await uploadCharacterToken(client,target,prepared);setAssets(rows=>[asset,...rows])
   if(down)await onSetting('down_asset_id',asset.id)
   else await onSetting('gallery',entry?gallery.map(item=>item.id===entry.id?{...item,asset_id:asset.id}:item):[...gallery,{id:crypto.randomUUID(),name:`Token ${gallery.length+1}`,asset_id:asset.id}])
   setFeedback('Token salvo na ficha.')
  }catch(cause){setError(cause.message);setFeedback('');throw cause}finally{setBusy(false)}
 }
 const activeAsset=assets.find(asset=>asset.id===tokenImageId(sheet))??peekAssetById(user.id,tokenImageId(sheet))
 const downAsset=assets.find(row=>row.id===state.down_asset_id)??peekAssetById(user.id,state.down_asset_id)
 return <section className="sheet-section token-panel"><div className="token-gallery-head"><div><span className="eyebrow">IDENTIDADE VISUAL</span><h2>Tokens</h2><p>Escolha livremente entre os tokens da sua galeria.</p></div><div className="token-active"><div className="token-active-image"><PrivateImage asset={activeAsset} compact mediaScope={mediaScope} variant="token" alt="Token ativo" fallback={<span>Sem imagem</span>}/></div><div><strong>Em uso</strong><p>{isDown(sheet)?'Caído / Morrendo':gallery.find(item=>item.id===activeId)?.name??'Sem token'}</p></div></div></div>
  {feedback&&<p className="token-feedback" role="status">{feedback}</p>}{error&&<p className="notice notice-error" role="alert">{error}</p>}
  {canEdit&&<ImageUploadEditor profile="token" label={<><Upload size={15}/> Adicionar token</>} disabled={busy} onConfirm={prepared=>upload(prepared)}/>}
  <div className="token-variants">{gallery.map(item=>{const asset=assets.find(row=>row.id===item.asset_id)??peekAssetById(user.id,item.asset_id);return <article className={`token-variant ${activeId===item.id&&!isDown(sheet)?'is-selected':''}`} key={item.id}><div className="token-variant-image"><PrivateImage asset={asset} compact mediaScope={mediaScope} variant="tokenCard" alt={`Token ${item.name}`} fallback={<span>Imagem indisponível</span>}/></div><div className="token-variant-content"><div><strong>{item.name}</strong>{defaultId===item.id&&<span className="token-selected-label">Padrão</span>}</div>{canEdit&&<><label>Nome<input maxLength={80} defaultValue={item.name} key={item.id+item.name} onBlur={event=>{const name=event.target.value.trim();if(name&&name!==item.name)void save('gallery',gallery.map(row=>row.id===item.id?{...row,name}:row),'Nome atualizado.')}}/></label><div className="btn-row"><button type="button" className="btn btn-outline" disabled={busy||isDown(sheet)||activeId===item.id} onClick={()=>void save('active_id',item.id,'Token em uso atualizado.')}>Usar</button><button type="button" className="btn btn-outline" disabled={busy||defaultId===item.id} onClick={()=>void save('default_id',item.id,'Token padrão atualizado.')}>Definir padrão</button><ImageUploadEditor profile="token" label="Trocar imagem" disabled={busy} onConfirm={prepared=>upload(prepared,item)}/><button type="button" className="btn btn-outline" disabled={busy} onClick={()=>setPreview(asset)}><Eye size={15}/> Ver</button><button type="button" className="btn btn-outline" disabled={busy} onClick={()=>void save('gallery',gallery.filter(row=>row.id!==item.id),'Token removido da galeria.')}><Trash2 size={15}/> Excluir</button></div></>}</div></article>})}</div>
  <div className="token-variants"><article className="token-variant"><div className="token-variant-image"><PrivateImage asset={downAsset} compact mediaScope={mediaScope} variant="tokenCard" alt="Token Caído / Morrendo" fallback={<span>Usa o token ativo</span>}/></div><div className="token-variant-content"><strong>Caído / Morrendo</strong><p>Ativado automaticamente quando PV ou SAN chegar a zero. Ao recuperar, volta ao último token usado.</p>{canEdit&&<div className="btn-row"><ImageUploadEditor profile="token" label={state.down_asset_id?'Trocar imagem':'Adicionar imagem'} disabled={busy} onConfirm={prepared=>upload(prepared,null,true)}/>{column==='character_id'&&downAsset&&expandedPrivateImagesEnabled()&&<button type="button" className="btn btn-outline" onClick={()=>setPreview(downAsset)}><Eye size={15}/> Ver</button>}{state.down_asset_id&&<button type="button" className="btn btn-outline" disabled={busy} onClick={()=>void save('down_asset_id',null)}><Trash2 size={15}/> Remover</button>}</div>}</div></article></div>
  {preview&&<div className="token-preview-backdrop" role="presentation" onClick={()=>setPreview(null)}><div className="token-preview-dialog" role="dialog" aria-modal="true" aria-label="Prévia do token" onClick={event=>event.stopPropagation()}><button type="button" className="icon-action" aria-label="Fechar prévia" onClick={()=>setPreview(null)}>×</button><PrivateImage asset={preview} mediaScope={mediaScope} persistentMedia={column==='character_id'?{kind:'token',id}:undefined} alt="Prévia do token" fallback={<span>Imagem indisponível</span>}/></div></div>}
 </section>
}
