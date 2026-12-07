import {useEffect,useRef,useState} from 'react'
import './character-token-variants.css'
import ImageUploadEditor from '../ImageUploadEditor.jsx'
import ScopedCharacterTokenImage from './ScopedCharacterTokenImage.jsx'
import useCharacterTokenCatalogue from './useCharacterTokenCatalogue.js'
import {manageCharacterTokenVariant,uploadCharacterTokenVariant} from '../../lib/character-token-variants.js'

export default function CharacterTokenVariants({client,user,link,character,master=false,textOnly=false,masterPanel=false,catalogue,appearanceKey}){
 const connected=useCharacterTokenCatalogue(client,user,catalogue?null:link,catalogue?null:character,masterPanel)
 const {rows,error:loadError,version,refresh}=catalogue??connected
 const [name,setName]=useState(''),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[error,setError]=useState('')
 const [preview,setPreview]=useState(null), operation=useRef(false)
 const priorAppearance=useRef(appearanceKey)
 useEffect(()=>{setPreview(null)},[version,link,character])
 useEffect(()=>{
  if(priorAppearance.current===appearanceKey)return
  priorAppearance.current=appearanceKey
  refresh()
 },[appearanceKey,refresh])
 const shown=textOnly?rows:rows?.filter(row=>row.kind==='variant')

 async function run(task){
  if(operation.current)return
  operation.current=true;setBusy(true);setError('');setNotice('')
  try{await task();setPreview(null);setNotice('Tokens atualizados.');refresh()}
  catch(cause){setError(cause.message||'Não foi possível atualizar o token.');throw cause}
  finally{operation.current=false;setBusy(false)}
 }
 const mutate=(row,action,value)=>void run(()=>manageCharacterTokenVariant(client,row?.link_id??link,row,action,value)).catch(()=>{})
 const selected=rows?.find(row=>masterPanel?row.selected:row.kind==='variant'&&row.active)
 const active=rows?.find(row=>row.active)
 if(!link&&!character)return null
 return <section className="character-token-variants" aria-label="Gerenciamento de tokens">
  {masterPanel?<div className="tt-master-active-token"><span>Aparência ativa</span><strong>{active?.name??(rows?'Sem imagem configurada':'Consultando…')}</strong></div>:
   <h3>{textOnly?'Gerenciamento de tokens':'Tokens da campanha'}</h3>}
  {(error||loadError)&&<p role="alert" className="notice notice-error">{error||loadError}</p>}{notice&&<p role="status" className="hint">{notice}</p>}
  {!shown?<p role="status">Carregando tokens…</p>:shown.length===0?<p className="hint">Nenhum token adicional disponível.</p>:<ul className="character-token-text-list">{shown.map((row,index)=>
   <li key={row.id??row.legacy_key??`${row.kind}-${index}`}><div className="character-token-row"><span><strong>{row.name}</strong>{!link&&<small>{row.campaign_name}</small>}{row.active&&<small>{masterPanel?'Ativo':'Selecionado'}</small>}
    {masterPanel&&!row.active&&row.selected&&<small>Aparência escolhida · em espera</small>}
    {masterPanel&&row.configured===false&&<small>Imagem pendente</small>}</span>
    {(row.kind==='variant'||row.legacy_key)&&master?<label className="character-token-switch"><input type="checkbox" role="switch" aria-label={`Disponibilidade de ${row.name}`} checked={row.available} disabled={busy} onChange={event=>mutate(row,'availability',event.target.checked)}/>{row.available?'Disponível':row.legacy_key&&!masterPanel?'Fora da campanha':'Secreto'}</label>
     :textOnly&&<span className="hint">Disponível</span>}
   </div>
   {(row.kind==='variant'||masterPanel&&row.legacy_key)&&<div className="btn-row">
    <button type="button" className="btn btn-outline" aria-label={masterPanel?'Usar '+row.name:undefined}
     disabled={busy||(masterPanel?row.selected||row.configured===false||Boolean(row.legacy_key&&!row.available):row.active)} onClick={()=>mutate(row,'select')}>Usar</button>
    {!textOnly&&<button type="button" className="btn btn-outline" disabled={busy} onClick={()=>setPreview(value=>value===row.id?null:row.id)}>{preview===row.id?'Fechar imagem':'Ver imagem'}</button>}
    {row.editable&&<details><summary>Editar</summary><label>Nome <input maxLength={80} defaultValue={row.name} key={row.name} onBlur={event=>{
     const value=event.target.value.trim();if(value&&value!==row.name)mutate(row,'rename',value);else event.target.value=row.name
    }}/></label><div className="btn-row"><ImageUploadEditor profile="token" label="Trocar imagem" disabled={busy}
     onConfirm={prepared=>run(()=>uploadCharacterTokenVariant(client,row.link_id,row,prepared,row.name))}/>
     <button type="button" className="btn btn-danger-outline" disabled={busy} onClick={()=>{if(window.confirm(`Excluir o token “${row.name}”?`))mutate(row,'delete')}}>Excluir</button></div></details>}
   </div>}
   {!textOnly&&preview&&preview===row.id&&<div className="token-variant-image"><ScopedCharacterTokenImage client={client} user={user} variant={row.id} alt={row.name} fallback={<span>Imagem indisponível</span>}/></div>}
   </li>)}</ul>}
  {selected&&<button type="button" className="btn btn-outline" disabled={busy} onClick={()=>mutate(selected,'reset')}>Usar aparência da ficha</button>}
  {link&&rows&&<div className="character-token-add"><label>Nome do novo token <input maxLength={80} value={name} onChange={event=>setName(event.target.value)}/></label>
   <ImageUploadEditor profile="token" label="Adicionar token" disabled={busy||!name.trim()} onConfirm={prepared=>run(async()=>{
    await uploadCharacterTokenVariant(client,link,null,prepared,name.trim());setName('')
   })}/></div>}
 </section>
}
