import { useEffect, useState } from 'react'
import { Eye,Trash2,Upload } from 'lucide-react'
import ImageUploadEditor from '../ImageUploadEditor.jsx'
import PrivateImage from '../PrivateImage.jsx'
import { uploadCharacterToken } from '../../lib/portrait-storage.js'
import { tokenImageId, tokenVariant } from '../../domain/rules/character-token.js'
import {useAuth} from '../../context/AuthContext.jsx'
import {assetsById,peekAssetById} from '../../lib/private-image-cache.js'

const variants = [['normal','Normal','Usado como alternativa para outras variantes.'],['armed','Combate / Armado','Usado durante o combate.'],['down','Caído / Morrendo','Tem prioridade quando o personagem cai.']]

export default function TokenPanel({client,target,sheet,canEdit,onSetting}) {
 const {user}=useAuth()
 const [assets,setAssets] = useState([]), [error,setError] = useState(''), [busy,setBusy] = useState(false),[preview,setPreview]=useState(null),[feedback,setFeedback]=useState('')
 const [combat,setCombat] = useState(sheet.modules?.token_state_v1?.in_combat === true)
 const [column,id] = Object.entries(target)[0]
 useEffect(()=>{if(!preview)return;const close=event=>{if(event.key==='Escape')setPreview(null)};window.addEventListener('keydown',close);return()=>window.removeEventListener('keydown',close)},[preview])
 useEffect(() => { setCombat(sheet.modules?.token_state_v1?.in_combat === true) }, [sheet.modules?.token_state_v1?.in_combat])
 useEffect(() => {
  let active=true
  client.from('media_assets').select('id,object_path,created_at,byte_size,slot').eq(column,id).eq('slot','token').order('created_at',{ascending:false})
   .then(({data,error:loadError}) => { if (!active) return; if (loadError) setError(loadError.message); else setAssets((data??[]).map(row=>peekAssetById(user.id,row.id)??row)) })
   .catch(cause => { if (active) setError(cause.message) })
  return () => { active=false }
 },[client,column,id,user.id])
 const selected=sheet.modules?.token_state_v1 ?? {}
 const selectedIds=[...new Set(['normal','armed','down'].map(key=>selected[`${key}_asset_id`]).filter(Boolean))].sort().join(',')
 useEffect(()=>{if(!selectedIds)return;let active=true
  void assetsById(client,user.id,selectedIds.split(',')).then(rows=>{if(active)setAssets(old=>old.map(row=>rows[row.id]??row))}).catch(()=>{})
  return()=>{active=false}
 },[client,user.id,selectedIds])
 async function upload(variant,prepared) {
  setBusy(true);setError('');setFeedback('Enviando imagem…')
  try {
   const asset=await uploadCharacterToken(client,target,prepared)
   setAssets(rows=>[asset,...rows])
   await onSetting(`${variant}_asset_id`,asset.id);setFeedback('Token salvo na ficha.')
  } catch(cause) { setError(cause.message);setFeedback('');throw cause }
  finally { setBusy(false) }
 }
 async function choose(variant,id) {
  setBusy(true);setError('');setFeedback('Salvando…')
  try { await onSetting(`${variant}_asset_id`,id);setFeedback('Variante atualizada.') }
  catch(cause) { setError(cause.message);setFeedback('') }
  finally { setBusy(false) }
 }
 async function toggle(value) {
  setCombat(value);setError('')
  try { await onSetting('in_combat',value);setFeedback('Estado de combate salvo.') }
  catch(cause) { setCombat(!value);setError(cause.message) }
 }
 const previewSheet={...sheet,modules:{...sheet.modules,token_state_v1:{...selected,in_combat:combat}}}
 const activeId=tokenImageId(previewSheet)
 const activeAsset=assets.find(asset=>asset.id===activeId)
 return <section className="sheet-section token-panel"><div className="token-gallery-head"><div><span className="eyebrow">IDENTIDADE VISUAL</span><h2>Tokens</h2><p>As três variantes acompanham a ficha em todas as campanhas.</p></div><div className="token-active"><div className="token-active-image"><PrivateImage asset={activeAsset} variant="token" alt="Token ativo" fallback={<span>Sem imagem</span>}/></div><div><strong>Em uso</strong><p>{variants.find(([key])=>key===tokenVariant(previewSheet))?.[1]}</p></div></div></div>
  <label className="sheet-check token-combat-toggle"><input type="checkbox" checked={combat} disabled={!canEdit||busy} onChange={e=>void toggle(e.target.checked)}/>Em combate</label>
  {feedback&&<p className="token-feedback" role="status">{feedback}</p>}
  {error&&<p className="notice notice-error" role="alert">{error}</p>}
  <div className="token-variants">{variants.map(([key,label,description])=>{
   const assetId=selected[`${key}_asset_id`],asset=assets.find(row=>row.id===assetId)
   return <article className={`token-variant ${tokenVariant(previewSheet)===key?'is-selected':''}`} key={key}><div className="token-variant-image"><PrivateImage asset={asset} variant="tokenCard" alt={`Token ${label}`} fallback={<span>{key==='normal'?'Adicione um token':'Usa o token Normal'}</span>}/></div><div className="token-variant-content"><div><strong>{label}</strong>{tokenVariant(previewSheet)===key&&<span className="token-selected-label">Em uso</span>}</div><p>{description}</p>{canEdit&&<div className="btn-row"><ImageUploadEditor profile="token" label={<><Upload size={15} aria-hidden="true"/>{asset?'Trocar':'Adicionar'}</>} disabled={busy} onConfirm={prepared=>upload(key,prepared)}/>{asset&&<button type="button" className="btn btn-outline" disabled={busy} onClick={()=>setPreview(asset)}><Eye size={15}/> Ver</button>}{assetId&&<button type="button" className="btn btn-outline" title={`Remover ${label} da ficha`} disabled={busy} onClick={()=>void choose(key,null)}><Trash2 size={15}/> Remover</button>}</div>}</div></article>
  })}</div>
  {preview&&<div className="token-preview-backdrop" role="presentation" onClick={()=>setPreview(null)}><div className="token-preview-dialog" role="dialog" aria-modal="true" aria-label="Prévia do token" onClick={event=>event.stopPropagation()}><button type="button" className="icon-action" aria-label="Fechar prévia" onClick={()=>setPreview(null)}>×</button><PrivateImage asset={preview} alt="Prévia do token" fallback={<span>Imagem indisponível</span>}/></div></div>}
 </section>
}
