import { useEffect, useState } from 'react'
import { Trash2,Upload } from 'lucide-react'
import ImageUploadEditor from '../ImageUploadEditor.jsx'
import PrivateImage from '../PrivateImage.jsx'
import { uploadCharacterToken } from '../../lib/portrait-storage.js'
import { tokenImageId, tokenVariant } from '../../domain/rules/character-token.js'

const variants = [['normal','Normal'],['armed','Armado'],['down','Caído / Morrendo']]

export default function TokenPanel({client,target,sheet,canEdit,onSetting}) {
 const [assets,setAssets] = useState([]), [error,setError] = useState(''), [busy,setBusy] = useState(false)
 const [combat,setCombat] = useState(sheet.modules?.token_state_v1?.in_combat === true)
 const [column,id] = Object.entries(target)[0]
 useEffect(() => { setCombat(sheet.modules?.token_state_v1?.in_combat === true) }, [sheet.modules?.token_state_v1?.in_combat])
 useEffect(() => {
  let active=true
  client.from('media_assets').select('*').eq(column,id).eq('slot','token').order('created_at',{ascending:false})
   .then(({data,error:loadError}) => { if (!active) return; if (loadError) setError(loadError.message); else setAssets(data??[]) })
   .catch(cause => { if (active) setError(cause.message) })
  return () => { active=false }
 },[client,column,id])
 const selected=sheet.modules?.token_state_v1 ?? {}
 async function upload(variant,blob) {
  setBusy(true);setError('')
  try {
   const asset=await uploadCharacterToken(client,target,blob)
   setAssets(rows=>[asset,...rows])
   await onSetting(`${variant}_asset_id`,asset.id)
  } catch(cause) { setError(cause.message); throw cause }
  finally { setBusy(false) }
 }
 async function choose(variant,id) {
  setBusy(true);setError('')
  try { await onSetting(`${variant}_asset_id`,id) }
  catch(cause) { setError(cause.message) }
  finally { setBusy(false) }
 }
 async function toggle(value) {
  setCombat(value);setError('')
  try { await onSetting('in_combat',value) }
  catch(cause) { setCombat(!value);setError(cause.message) }
 }
 const previewSheet={...sheet,modules:{...sheet.modules,token_state_v1:{...selected,in_combat:combat}}}
 const activeId=tokenImageId(previewSheet)
 const activeAsset=assets.find(asset=>asset.id===activeId)
 return <section className="sheet-section token-panel"><h2>Tokens</h2>
  <div className="token-active"><div className="token-active-image"><PrivateImage asset={activeAsset} variant="token" alt="Token ativo" fallback={<span>Sem imagem</span>}/></div><div><strong>Imagem ativa</strong><p>{variants.find(([key])=>key===tokenVariant(previewSheet))?.[1]}</p></div></div>
  <label className="sheet-check"><input type="checkbox" checked={combat} disabled={!canEdit||busy} onChange={e=>void toggle(e.target.checked)}/>Em combate</label>
  {error&&<p className="notice notice-error" role="alert">{error}</p>}
  <div className="token-variants">{variants.map(([key,label])=>{
   const assetId=selected[`${key}_asset_id`],asset=assets.find(row=>row.id===assetId)
   return <div className="token-variant" key={key}><div className="token-variant-image"><PrivateImage asset={asset} variant="token" alt={`Token ${label}`} fallback={<span>{key==='normal'?'Sem imagem':'Usa Normal'}</span>}/></div><div><strong>{label}</strong>{!asset&&<p>{key==='normal'?'Sem imagem':'Usa Normal'}</p>}{canEdit&&<div className="btn-row"><ImageUploadEditor profile="token" label={<><Upload size={15} aria-hidden="true"/><span className="visually-hidden">Enviar {label}</span></>} disabled={busy} onConfirm={({blob})=>upload(key,blob)}/>{assetId&&<button type="button" className="icon-action" title={`Desvincular ${label}`} aria-label={`Desvincular ${label}`} disabled={busy} onClick={()=>void choose(key,null)}><Trash2 size={15}/></button>}</div>}</div></div>
  })}</div>
 </section>
}
