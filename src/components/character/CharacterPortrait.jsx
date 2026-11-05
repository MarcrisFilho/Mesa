import { useCallback,useEffect,useRef,useState } from 'react'
import { UserRound } from 'lucide-react'
import { preparePortrait,uploadPortrait,removePortrait } from '../../lib/portrait-storage'
import { moduleValue } from './Fields'
export default function CharacterPortrait({client,target,selectedId,committedId,editable,change}) {
 const [assets,setAssets]=useState([]),[url,setUrl]=useState(''),[preview,setPreview]=useState(''),[blob,setBlob]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState('')
 const lock=useRef(false),selection=useRef(0),[column,id]=Object.entries(target)[0]
 const load=useCallback(async()=>{
  const {data,error}=await client.from('media_assets').select('*').eq(column,id).eq('slot','portrait').order('created_at',{ascending:false})
  if(error)throw error;setAssets(data??[])
 },[client,column,id])
 useEffect(()=>{load().catch(e=>setError(e.message))},[load])
 useEffect(()=>{
  let active=true;setUrl('')
  const asset=assets.find(a=>a.id===selectedId)
  if(!asset)return
  async function refresh(){const {data,error}=await client.storage.from('mesa-images').createSignedUrl(asset.object_path,60);if(active){setUrl(error?'':data.signedUrl);if(error)setError('Retrato indisponível ou sem acesso.')}}
  refresh();const timer=setInterval(refresh,45000)
  return()=>{active=false;clearInterval(timer)}
 },[client,assets,selectedId])
 useEffect(()=>()=>{if(preview)URL.revokeObjectURL(preview)},[preview])
 async function pick(file){if(!file)return;const seq=++selection.current;setBusy(true);setError('');setBlob(null);setPreview('');try{const prepared=await preparePortrait(file);if(seq===selection.current){setBlob(prepared);setPreview(URL.createObjectURL(prepared))}}catch(e){setError(e.message)}finally{if(seq===selection.current)setBusy(false)}}
 async function run(action){if(lock.current)return;lock.current=true;setBusy(true);setError('');try{await action();await load()}catch(e){setError(e.message)}finally{lock.current=false;setBusy(false)}}
 const select=id=>change(d=>moduleValue(d.sheet_data,'mesa_editor_v1',{portrait_asset_id:id}))
 return <section className="character-portrait"><div className="portrait-frame">{preview||url?<img src={preview||url} alt={preview?'Prévia do novo retrato':'Retrato do personagem'}/>:<><UserRound size={54} strokeWidth={1}/><span>Sem retrato</span></>}</div>
  {error&&<p className="notice notice-error" role="alert">{error}</p>}
  {editable&&<><label className="portrait-upload">Selecionar retrato<input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={e=>{pick(e.target.files?.[0]);e.target.value=''}}/></label>
   {blob&&<button type="button" className="btn btn-outline" disabled={busy} onClick={()=>run(async()=>{const asset=await uploadPortrait(client,target,blob);select(asset.id);setBlob(null);setPreview('')})}>Enviar retrato privado</button>}
   <details><summary>Retratos e substituição ({assets.length})</summary><p className="hint">A seleção será persistida ao salvar a ficha. Retratos anteriores permanecem até remoção explícita.</p><button type="button" className="btn btn-outline" onClick={()=>select('')}>Desvincular retrato</button>{assets.map(a=><div className="portrait-entry" key={a.id}><small>{new Date(a.created_at).toLocaleDateString()} · {Math.ceil(a.byte_size/1024)} KiB{selectedId===a.id?' · selecionado':''}</small><div className="btn-row"><button type="button" className="btn btn-outline" disabled={busy} onClick={()=>select(a.id)}>Selecionar</button><button type="button" className="btn btn-outline" disabled={busy} onClick={()=>{
    if(a.id===committedId||a.id===selectedId)return setError('Desvincule o retrato e salve a ficha antes de remover o arquivo.')
    if(window.confirm('Remover permanentemente este arquivo de retrato?'))run(()=>removePortrait(client,a))
   }}>Remover arquivo</button></div></div>)}<button type="button" className="btn btn-outline" disabled={busy} onClick={()=>run(async()=>{})}>Recarregar retratos</button></details>
  </>}
 </section>
}
