import { useCallback,useEffect,useRef,useState } from 'react'
import { Plus,RotateCcw,Settings2,Trash2 } from 'lucide-react'
import { validateDocument } from '../../domain/contracts'
import { createCharacterRepository } from '../../lib/character-repository'
import { CheckField,NumberField,SelectField,TextField } from './Fields'
import { ElementTag } from '../UI'
import ContentImage from './ContentImage'
import { collectEffectSources } from '../../domain/effects/sources.js'
import { transitionEffectState } from '../../domain/effects/engine.js'
const TYPES={inventory:['weapon','equipment','item'],abilities:['ability','power'],rituals:['ritual']}
const LABELS={weapon:'Arma',equipment:'Equipamento',item:'Item',ability:'Habilidade',power:'Poder',ritual:'Ritual'}
function newInstance(snapshot) {return {schema_version:1,snapshot,quantity:1,equipped:false,state:{},modifications:[],curses:[],adjustments:[],notes:''}}
function InstanceEditor({row,client,editable,onSave,onRemove,busy,models}) {
 const [data,setData]=useState(row.data),[dirty,setDirty]=useState(false),[saveError,setSaveError]=useState(''),[resave,setResave]=useState(0)
 const [addition,setAddition]=useState('')
 const version=useRef(0),saving=useRef(false),saveRef=useRef(onSave)
 saveRef.current=onSave
 useEffect(()=>{if(saving.current||dirty)return;setData(row.data);setSaveError('')},[row])
 useEffect(()=>{if(!dirty)return;const warn=e=>{e.preventDefault();e.returnValue=''};window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn)},[dirty])
 useEffect(()=>{if(!dirty||busy||saving.current||saveError)return
  const timer=setTimeout(async()=>{if(saving.current)return;saving.current=true;const serial=version.current
   try{const ok=await saveRef.current(row,data);if(ok&&serial===version.current)setDirty(false);else if(!ok)setSaveError('Não foi possível salvar o item. Tente novamente.')}
   catch(cause){setSaveError(cause.message)}finally{saving.current=false;if(serial!==version.current)setResave(value=>value+1)}
  },450)
  return()=>clearTimeout(timer)
 },[data,dirty,busy,saveError,row,resave])
 const update=patch=>{version.current++;setSaveError('');setData(d=>({...d,...patch}));setDirty(true)}
 const content=data.snapshot
 const effects=collectEffectSources({rules:content.rules,identity:{},attributes:{},skills:[],effects:[],modules:{}},[{...row,data}]).filter(source=>source.type!=='adjustment'||source.effect)
 const control=(source,kind)=>{
  const type=kind==='remaining'?'advance':kind==='ended'?'end':source.active?'deactivate':'activate'
  update({state:transitionEffectState(data.state,{id:source.stateId,type,amount:1,initialAmount:source.effect.duration.amount},'effect_')})
 }
 return <article className="sheet-entry content-entry" data-unsaved-content={dirty?'true':undefined}><div className="content-row"><ContentImage client={client} creationId={row.source_creation_id}/><div className="content-row-main"><h3>{content.name} <small>{LABELS[content.type]??content.type}</small></h3>{content.element&&<ElementTag element={content.element}/>}<p className="content-description">{content.description||'Sem descrição.'}</p></div><details className="content-settings"><summary aria-label={`Editar ${content.name}`} title={`Editar ${content.name}`}><Settings2 size={15} aria-hidden="true"/></summary><div className="content-settings-body"><ContentImage client={client} creationId={row.source_creation_id}/><p className="content-description-full">{content.description||'Sem descrição.'}</p>
  {content.origin&&<p className="hint">Origem: {content.origin.label??content.origin.id} · {content.origin.version}</p>}
  {Object.keys(content.mechanics.costs??{}).length>0&&<p>Custo: {Object.entries(content.mechanics.costs).map(([k,v])=>`${v} ${k}`).join(', ')}</p>}
  {content.mechanics.properties?.prerequisites_text&&<p>Pré-requisitos: {content.mechanics.properties.prerequisites_text}</p>}
  {(content.mechanics.prerequisites?.length??0)>0&&<details><summary>Pré-requisitos estruturados</summary><pre>{JSON.stringify(content.mechanics.prerequisites,null,2)}</pre></details>}
  <fieldset disabled={!editable}><div className="sheet-pair"><NumberField label="Quantidade" min={0} max={1000000} step={1} value={data.quantity} onChange={v=>update({quantity:v})}/><CheckField label="Equipado" value={data.equipped} onChange={v=>update({equipped:v})}/></div><TextField label="Estado" maxLength={2000} value={data.state.description} onChange={v=>update({state:{...data.state,description:v}})}/><TextField multiline label="Observações da instância" value={data.notes} onChange={v=>update({notes:v})}/>
   {editable&&<div className="btn-row">{saveError&&<button type="button" className="btn btn-outline" onClick={()=>setSaveError('')}>Tentar novamente</button>}<button type="button" className="btn btn-outline" disabled={!dirty} onClick={()=>{setData(row.data);setDirty(false);setSaveError('')}}>Descartar alterações</button><button type="button" className="icon-action" title={`Remover ${content.name}`} aria-label={`Remover ${content.name}`} onClick={()=>onRemove(row)}><Trash2 size={16}/></button></div>}
  </fieldset>
  {dirty&&<p className="hint" role="status">{saveError?saveError:'Salvando item…'}</p>}
  {[['modifications','Modificações'],['curses','Maldições']].map(([k,label])=><p className="hint" key={k}>{label}: {data[k].map(c=>c.name).join(', ')||'nenhuma'}</p>)}
  {editable&&['weapon','equipment','item'].includes(content.type)&&<details><summary>Modificações e maldições da instância</summary><select aria-label="Criação a incorporar ao item" value={addition} onChange={e=>setAddition(e.target.value)}><option value="">Selecione uma Criação autorizada</option>{models.filter(m=>['modification','curse'].includes(m.document.type)&&(m.document.type!=='modification'||!m.document.mechanics.compatible_equipment?.length||m.document.mechanics.compatible_equipment.includes(content.type))).map(m=><option key={m.id} value={m.id}>{m.document.name} · {m.document.type}</option>)}</select><button type="button" className="btn btn-outline" disabled={!addition} onClick={()=>{const model=models.find(m=>m.id===addition);if(!model)return;const field=model.document.type==='curse'?'curses':'modifications';update({[field]:[...data[field],structuredClone(model.document)]});setAddition('')}}>Incorporar cópia</button>{['modifications','curses'].map(field=>data[field].map((model,i)=><div className="sheet-entry" key={`${field}-${i}`}>{model.name}<button type="button" className="btn btn-outline" onClick={()=>update({[field]:data[field].filter((_,j)=>i!==j)})}>Remover</button></div>))}</details>}
  {effects.length>0&&<details><summary>Efeitos ({effects.length})</summary>{effects.map((source,i)=><div className="sheet-entry" key={`${source.instanceId}:${source.effect.id}:${i}`}><p className="hint">{source.name} · {source.effect.target.kind}:{source.effect.target.key} · {source.effect.operation} {source.effect.value??'dados'} · {source.active?'ativo':'inativo'}{source.remaining!=null?` · ${source.remaining} restantes`:''}</p>{editable&&<div className="btn-row"><button type="button" className="btn btn-outline" disabled={busy||source.ended||source.remaining===0} onClick={()=>control(source,'active')}>{source.active?'Desativar':'Ativar'}</button>{['round','turn'].includes(source.effect.duration.unit)&&<button type="button" className="btn btn-outline" disabled={busy||source.ended||source.remaining===0||!Number.isInteger(source.remaining??source.effect.duration.amount)} onClick={()=>control(source,'remaining')}>Avançar duração</button>}<button type="button" className="btn btn-outline" disabled={busy||source.ended} onClick={()=>control(source,'ended')}>Encerrar</button></div>}</div>)}</details>}
  <details><summary>Origem e mecânica preservadas</summary><p className="hint">Snapshot independente · {row.source_creation_id?'modelo vinculado':'cadastro manual ou cópia'} · revisão {row.revision}</p><pre>{JSON.stringify(content.mechanics,null,2)}</pre></details>
 </div></details></div></article>
}
export default function ContentPanel({client,target,campaignId,kind,rules,editable,onChanged,beforeWrite}) {
 const [rows,setRows]=useState([]),[models,setModels]=useState([]),[busy,setBusy]=useState(false),[error,setError]=useState(''),[modelId,setModelId]=useState(''),[uncertain,setUncertain]=useState(false),[loading,setLoading]=useState(true)
 const [draft,setDraft]=useState({name:'',type:TYPES[kind][0],description:'',element:'',cost:null,prerequisites:''})
 const lock=useRef(false),[column,id]=Object.entries(target)[0]
 const load=useCallback(async()=>{
  const repo=createCharacterRepository(client),items=await repo.list('content_instances',column,id)
  let query=client.from('creations').select('id,document').order('created_at')
  query=campaignId?query.eq('campaign_id',campaignId):query.is('campaign_id',null)
  const {data,error}=await query;if(error)throw error
  setRows(items);setModels(data??[]);setUncertain(false)
 },[client,column,id,campaignId])
 useEffect(()=>{setLoading(true);load().catch(e=>setError(e.message)).finally(()=>setLoading(false))},[load])
 async function run(action,{insert=false,reload=false}={}) {
  if(lock.current)return false;lock.current=true;setBusy(true);setError('')
  let release
  try {release=await beforeWrite?.();await action();if(reload)await load();await onChanged?.();return true}catch(e){setError(e.message);if(insert)setUncertain(true);return false}finally{release?.();setBusy(false);lock.current=false}
 }
 async function add(model) {
  let snapshot=model?.document
  if(!snapshot) {
   snapshot={schema_version:1,name:draft.name.trim(),type:draft.type,description:draft.description,secondary_elements:[],rules,mechanics:{},effects:[]}
   if(draft.element)snapshot.element=draft.element
   if(['power','ability','ritual'].includes(draft.type)) {snapshot.mechanics.costs=draft.cost===null?{}:{pe:draft.cost};snapshot.mechanics.properties={prerequisites_text:draft.prerequisites}}
  }
  const data=newInstance(snapshot)
  if(!validateDocument('instance',data))return setError('Revise nome, descrição, custo e campos do conteúdo.')
  await run(async()=>{const added=await createCharacterRepository(client).insert('content_instances',{...target,source_creation_id:model?.id??null,data});setRows(r=>[...r,added])},{insert:true})
 }
 const visible=rows.filter(r=>TYPES[kind].includes(r.data.snapshot.type)||kind==='inventory'&&!['ability','power','ritual'].includes(r.data.snapshot.type))
 return <section className="sheet-section content-panel"><h2>{kind==='inventory'?'Inventário':kind==='rituals'?'Rituais':'Habilidades e poderes'}</h2>
  {error&&<div role="alert" className="notice notice-error">{error}</div>}
  {loading?<p role="status">Carregando conteúdos…</p>:!visible.length&&<p className="hint">Nenhum conteúdo associado.</p>}
  {uncertain&&<p className="notice">Resultado da inclusão não confirmado. Recarregue e confira a lista antes de repetir.</p>}
  <div className="content-actions"><button type="button" className="icon-action" title="Recarregar lista" aria-label="Recarregar lista" disabled={busy} onClick={()=>{if(window.confirm('Recarregar itens? Alterações locais de itens serão descartadas.'))run(async()=>{},{reload:true})}}><RotateCcw size={16}/></button>{editable&&<details className="content-add"><summary aria-label="Adicionar conteúdo" title="Adicionar conteúdo"><Plus size={17} aria-hidden="true"/></summary><div className="content-add-body">
  <fieldset disabled={busy||uncertain||loading}><details><summary>Associar Criação existente</summary><SelectField label="Modelo autorizado" value={modelId} onChange={setModelId}><option value="">Selecione</option>{models.filter(m=>TYPES[kind].includes(m.document.type)).map(m=><option key={m.id} value={m.id}>{m.document.name}</option>)}</SelectField><button type="button" className="btn btn-outline" disabled={!modelId} onClick={()=>{const model=models.find(m=>m.id===modelId);if(model)add(model)}}>Associar cópia</button></details>
   <details><summary>Cadastro manual simples</summary><TextField label="Nome do conteúdo" maxLength={120} value={draft.name} onChange={v=>setDraft(d=>({...d,name:v}))}/><SelectField label="Tipo" value={draft.type} onChange={v=>setDraft(d=>({...d,type:v}))}>{TYPES[kind].map(t=><option key={t} value={t}>{LABELS[t]}</option>)}</SelectField><TextField multiline label="Descrição" value={draft.description} onChange={v=>setDraft(d=>({...d,description:v}))}/><SelectField label="Elemento" value={draft.element} onChange={v=>setDraft(d=>({...d,element:v}))}><option value="">Nenhum</option>{['morte','sangue','conhecimento','energia','medo','realidade'].map(e=><option key={e} value={e}>{e}</option>)}</SelectField>
    {kind!=='inventory'&&<><NumberField label="Custo PE manual" min={0} value={draft.cost} onChange={v=>setDraft(d=>({...d,cost:v}))}/><TextField label="Pré-requisitos (anotação)" maxLength={2000} value={draft.prerequisites} onChange={v=>setDraft(d=>({...d,prerequisites:v}))}/></>}
    <button type="button" className="btn btn-accent" onClick={()=>add()}>Adicionar à ficha</button>
   </details></fieldset></div></details>}</div>
  {visible.map(row=><InstanceEditor key={row.id} row={row} client={client} editable={editable} busy={busy} models={models} onSave={(r,data)=>{
   if(!validateDocument('instance',data)){setError('Dados inválidos. Rascunho do item preservado.');return false}
   return run(async()=>{const saved=await createCharacterRepository(client).save('content_instances',r,{data});setRows(rows=>rows.map(row=>row.id===saved.id?saved:row))})
  }} onRemove={r=>{if(window.confirm('Remover esta instância? O modelo original será preservado.'))run(async()=>{await createCharacterRepository(client).remove('content_instances',r);setRows(rows=>rows.filter(row=>row.id!==r.id))})}}/>)}
 </section>
}
