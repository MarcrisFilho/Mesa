import { useCallback,useEffect,useRef,useState } from 'react'
import { ChevronDown,Plus,RotateCcw,Trash2 } from 'lucide-react'
import { validateDocument } from '../../domain/contracts'
import { createCharacterRepository } from '../../lib/character-repository'
import { CheckField,NumberField,SelectField,TextField } from './Fields'
import { ElementTag } from '../UI'
import ContentImage from './ContentImage'
import { collectEffectSources } from '../../domain/effects/sources.js'
import { transitionEffectState } from '../../domain/effects/engine.js'
import { officialItemSnapshot, officialModificationAllowed, officialModificationSnapshot } from '../../domain/rules/official-item.js'
import { chosenSkill } from '../../domain/rules/official-item-effects.js'
import { INVENTORY_CATEGORIES, inventoryItemSummary, inventoryOverview } from '../../domain/rules/inventory-overview.js'
import { manualCatalogInstance } from '../../domain/rules/manual-catalog-content.js'
import OfficialItemCatalog from './OfficialItemCatalog'
import OfficialAbilityCatalog from './OfficialAbilityCatalog'
import OfficialRitualCatalog, { RitualVersion } from './OfficialRitualCatalog'
import { ownedAbilityIds } from '../../domain/rules/official-ability-effects.js'
const TYPES={inventory:['weapon','equipment','item'],abilities:['ability','power'],rituals:['ritual']}
const LABELS={weapon:'Arma',equipment:'Equipamento',item:'Item',ability:'Habilidade',power:'Poder',ritual:'Ritual'}
function newInstance(snapshot) {return {schema_version:1,snapshot,quantity:1,equipped:false,state:{},modifications:[],curses:[],adjustments:[],notes:''}}
function InstanceEditor({row,client,editable,onSave,onRemove,busy,models,officialMods,rules,kind,sheet,rows,rituals}) {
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
 const catalogItem=(()=>{try{return ['weapon','equipment','item'].includes(content.type)?JSON.parse(content.mechanics.extensions?.catalog_json??'null'):null}catch{return null}})()
 const item=kind==='inventory'?inventoryItemSummary({...row,data},sheet,rows):null
 const eligibleMods=officialMods.filter(mod=>officialModificationAllowed(catalogItem,mod.data,data.modifications))
 const effects=collectEffectSources({rules:content.rules,identity:{},attributes:{},skills:[],effects:[],modules:{}},[{...row,data}]).filter(source=>source.type!=='adjustment'||source.effect)
 const control=(source,kind)=>{
  const type=kind==='remaining'?'advance':kind==='ended'?'end':source.active?'deactivate':'activate'
  update({state:transitionEffectState(data.state,{id:source.stateId,type,amount:1,initialAmount:source.effect.duration.amount},'effect_')})
 }
 return <details className="sheet-entry content-entry" data-unsaved-content={dirty?'true':undefined}><summary className="content-summary"><strong title={content.name}>{content.name}</strong>{item?<span className="content-summary-meta">{item.weapon&&item.damage&&<span>{item.damage}</span>}{item.weapon&&item.critical&&<span>Crít. {item.critical}</span>}{item.weapon&&item.range&&<span>{item.range}</span>}{item.category&&<span>Cat. {item.category}</span>}{Number.isFinite(item.slots)&&<span>Espaço {item.slots}{item.assumedSlots?'*':''}</span>}</span>:<span className="content-summary-meta">{content.element&&<ElementTag element={content.element}/>}<span>{LABELS[content.type]??content.type}</span></span>}<ChevronDown size={14} aria-hidden="true"/></summary><div className="content-detail"><div className="content-detail-heading"><h3>{content.name}</h3>{content.element&&<ElementTag element={content.element}/>}</div><ContentImage client={client} creationId={row.source_creation_id}/>
  {item&&<dl className="inventory-detail-grid"><div><dt>Categoria</dt><dd>{item.category??'—'}</dd></div><div><dt>Espaço</dt><dd>{item.slots}{item.assumedSlots?' (padrão)':''}</dd></div>{item.damage&&<div><dt>Dano</dt><dd>{item.damage}</dd></div>}{item.critical&&<div><dt>Crítico</dt><dd>{item.critical}</dd></div>}{item.range&&<div><dt>Alcance</dt><dd>{item.range}</dd></div>}<div><dt>Tipo</dt><dd>{item.type}{item.damageType?` · ${item.damageType}`:''}</dd></div><div><dt>Quantidade</dt><dd>{data.quantity}</dd></div></dl>}
  {content.description&&<p className="content-description-full">{content.description}</p>}
  {content.type==='ritual'&&(()=>{const catalogId=content.mechanics?.properties?.catalog_id ?? content.origin?.id?.replace(/^(official-ritual:|manual-catalog-ritual:)/,'');const record=rituals.find(entry=>entry.id===catalogId)?.data;let stored=null;try{stored=JSON.parse(content.mechanics?.extensions?.catalog_json??'null')}catch{}const ritual=record??stored;return ritual?<div className="ritual-versions"><RitualVersion name="Padrão" data={ritual} base/><RitualVersion name="Discente" data={ritual.discente}/><RitualVersion name="Verdadeira" data={ritual.verdadeiro}/></div>:<p className="hint">Versões do ritual indisponíveis no catálogo local.</p>})()}

  {catalogItem?.formas_dano&&<SelectField label="Forma de uso em combate" disabled={!editable} value={data.state.choice_attack_form??''} onChange={value=>update({state:{...data.state,choice_attack_form:value}})}><option value="">Selecione para rolar dano</option>{Object.entries(catalogItem.formas_dano).map(([key,value])=><option key={key} value={key}>{key.replaceAll('_',' ')} · {value}</option>)}</SelectField>}
  {['utensilio','vestimenta'].includes(catalogItem?.id)&&<SelectField label="Perícia beneficiada" disabled={!editable} value={chosenSkill(sheet,data.state.choice_pericia)?.id??''} onChange={value=>update({state:{...data.state,choice_pericia:value}})}><option value="">Selecione</option>{sheet.skills.filter(skill=>!['luta','pontaria'].includes(skill.id)).map(skill=><option key={skill.id} value={skill.id}>{skill.name}</option>)}</SelectField>}
  {['utensilio','escudo'].includes(catalogItem?.id)&&<CheckField label="Empunhado" disabled={!editable} value={data.state.in_hand===true} onChange={value=>update({state:{...data.state,in_hand:value}})}/>}
  {catalogItem&&Object.entries(data.state).filter(([key])=>key.startsWith('choice_')&&key!=='choice_attack_form').map(([key,value])=><p className="hint" key={key}>{key.slice(7)}: {value}</p>)}
  {content.origin&&<p className="hint">Origem: {content.origin.label??content.origin.id} · {content.origin.version}</p>}
  {Object.keys(content.mechanics.costs??{}).length>0&&<p>Custo: {Object.entries(content.mechanics.costs).map(([k,v])=>`${v} ${k}`).join(', ')}</p>}
  {content.mechanics.properties?.prerequisites_text&&<p>Pré-requisitos: {content.mechanics.properties.prerequisites_text}</p>}
  {(content.mechanics.prerequisites?.length??0)>0&&<details><summary>Pré-requisitos estruturados</summary><pre>{JSON.stringify(content.mechanics.prerequisites,null,2)}</pre></details>}
  <fieldset disabled={!editable}>{content.origin?.id?.startsWith('manual-catalog-')&&<><TextField label="Nome nesta ficha" maxLength={120} value={content.name} onChange={value=>update({snapshot:{...content,name:value}})}/><TextField multiline label="Descrição nesta ficha" maxLength={10000} value={content.description} onChange={value=>update({snapshot:{...content,description:value}})}/></>}<div className="sheet-pair"><NumberField label="Quantidade" min={0} max={1000000} step={1} value={data.quantity} onChange={v=>update({quantity:v})}/><CheckField label="Equipado" value={data.equipped} onChange={v=>update({equipped:v})}/></div><TextField label="Estado" maxLength={2000} value={data.state.description} onChange={v=>update({state:{...data.state,description:v}})}/><TextField multiline label="Observações da instância" value={data.notes} onChange={v=>update({notes:v})}/>
   {editable&&<div className="btn-row">{saveError&&<button type="button" className="btn btn-outline" onClick={()=>setSaveError('')}>Tentar novamente</button>}<button type="button" className="btn btn-outline" disabled={!dirty} onClick={()=>{setData(row.data);setDirty(false);setSaveError('')}}>Descartar alterações</button><button type="button" className="icon-action" title={`Remover ${content.name}`} aria-label={`Remover ${content.name}`} onClick={()=>onRemove(row)}><Trash2 size={16}/></button></div>}
  </fieldset>
  {dirty&&<p className="hint" role="status">{saveError?saveError:'Salvando item…'}</p>}
  {[['modifications','Modificações'],['curses','Maldições']].filter(([key])=>data[key].length>0).map(([k,label])=><p className="hint" key={k}>{label}: {data[k].map(c=>c.name).join(', ')}</p>)}
  {editable&&['weapon','equipment','item'].includes(content.type)&&<details><summary>Modificações e maldições da instância</summary><select aria-label="Criação a incorporar ao item" value={addition} onChange={e=>setAddition(e.target.value)}><option value="">Selecione uma Criação autorizada ou modificação oficial</option>{models.filter(m=>['modification','curse'].includes(m.document.type)&&(m.document.type!=='modification'||!m.document.mechanics.compatible_equipment?.length||m.document.mechanics.compatible_equipment.includes(content.type))).map(m=><option key={m.id} value={m.id}>{m.document.name} · {m.document.type}</option>)}{eligibleMods.map(mod=><option key={mod.id} value={`official:${mod.id}`}>{mod.name} · oficial</option>)}</select><button type="button" className="btn btn-outline" disabled={!addition} onClick={()=>{const mod=addition.startsWith('official:')?eligibleMods.find(item=>item.id===addition.slice(9)):null;const model=mod?officialModificationSnapshot(mod,rules):models.find(m=>m.id===addition)?.document;if(!model)return;const field=model.type==='curse'?'curses':'modifications';update({[field]:[...data[field],structuredClone(model)]});setAddition('')}}>Incorporar cópia</button>{['modifications','curses'].map(field=>data[field].map((model,i)=><div className="sheet-entry" key={`${field}-${i}`}>{model.name}<button type="button" className="btn btn-outline" onClick={()=>update({[field]:data[field].filter((_,j)=>i!==j)})}>Remover</button></div>))}</details>}
  {effects.length>0&&<details><summary>Efeitos ({effects.length})</summary>{effects.map((source,i)=><div className="sheet-entry" key={`${source.instanceId}:${source.effect.id}:${i}`}><p className="hint">{source.name} · {source.effect.target.kind}:{source.effect.target.key} · {source.effect.operation} {source.effect.value??'dados'} · {source.active?'ativo':'inativo'}{source.remaining!=null?` · ${source.remaining} restantes`:''}</p>{editable&&<div className="btn-row"><button type="button" className="btn btn-outline" disabled={busy||source.ended||source.remaining===0} onClick={()=>control(source,'active')}>{source.active?'Desativar':'Ativar'}</button>{['round','turn'].includes(source.effect.duration.unit)&&<button type="button" className="btn btn-outline" disabled={busy||source.ended||source.remaining===0||!Number.isInteger(source.remaining??source.effect.duration.amount)} onClick={()=>control(source,'remaining')}>Avançar duração</button>}<button type="button" className="btn btn-outline" disabled={busy||source.ended} onClick={()=>control(source,'ended')}>Encerrar</button></div>}</div>)}</details>}
  <details><summary>Origem e mecânica preservadas</summary><p className="hint">Snapshot independente · {row.source_creation_id?'modelo vinculado':'cadastro manual ou cópia'} · revisão {row.revision}</p><pre>{JSON.stringify(content.mechanics,null,2)}</pre></details>
 </div></details>
}
export default function ContentPanel({client,target,campaignId,kind,rules,sheet,change,editable,onChanged,beforeWrite}) {
 const [rows,setRows]=useState([]),[models,setModels]=useState([]),[catalog,setCatalog]=useState([]),[officialMods,setOfficialMods]=useState([]),[abilities,setAbilities]=useState([]),[origins,setOrigins]=useState([]),[rituals,setRituals]=useState([]),[catalogError,setCatalogError]=useState(''),[view,setView]=useState('mine'),[busy,setBusy]=useState(false),[error,setError]=useState(''),[modelId,setModelId]=useState(''),[uncertain,setUncertain]=useState(false),[loading,setLoading]=useState(true)
 const [draft,setDraft]=useState({name:'',type:TYPES[kind][0],description:'',element:'',cost:null,prerequisites:''})
 const lock=useRef(false),[column,id]=Object.entries(target)[0]
 const load=useCallback(async()=>{
  const repo=createCharacterRepository(client),items=await repo.list('content_instances',column,id)
  let query=client.from('creations').select('id,document').order('created_at')
  query=campaignId?query.eq('campaign_id',campaignId):query.is('campaign_id',null)
  const {data,error}=await query;if(error)throw error
  setRows(items);setModels(data??[]);setUncertain(false)
  if(kind==='inventory') {
   const [result,extras]=await Promise.all([client.from('official_items').select('id,section,subgroup,name,category,slots,data').order('name'),client.from('official_item_supplements').select('id,kind,section,name,data').eq('kind','modification').order('name')])
   if(result.error||extras.error){setCatalogError('Catálogo oficial indisponível. O inventário existente continua acessível.');setCatalog([]);setOfficialMods([])}
   else {setCatalog(result.data??[]);setOfficialMods(extras.data??[]);setCatalogError('')}
  }
  if(kind==='abilities') {
   const [result,originResult]=await Promise.all([client.from('official_abilities').select('id,family,group_name,track,element,nex,name,data').order('name'),client.from('official_origins').select('id,name,description,trained_skills,power_name,power_description').order('name')])
   if(result.error||originResult.error){setCatalogError('Catálogo de habilidades indisponível. Seus poderes existentes continuam acessíveis.');setAbilities([]);setOrigins([])}
   else {setAbilities(result.data??[]);setOrigins(originResult.data??[]);setCatalogError('')}
  }
  if(kind==='rituals') {
   const {data:result,error:ritualError}=await client.from('official_rituals').select('id,name,circle,element,data').order('name')
   if(ritualError){setCatalogError('Catálogo de rituais indisponível. Seus rituais existentes continuam acessíveis.');setRituals([])}
   else {setRituals(result??[]);setCatalogError('')}
  }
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
 async function addOfficial(row, choices) {
  try {
   const required=[...(row.data.requer_escolha??[]),...(row.data.mecanicas?.categoria_por_circulo?['circulo']:[])]
   if(required.some(key=>!choices[key]?.trim()))throw new Error('Preencha as escolhas obrigatórias do item.')
   if(['utensilio','vestimenta'].includes(row.id)&&!chosenSkill(sheet,choices.pericia))throw new Error('Escolha uma perícia válida, exceto Luta e Pontaria.')
   if(row.data.elementos&&choices.elemento&&!row.data.elementos.includes(choices.elemento))throw new Error('Elemento inválido para o item.')
   if(row.data.mecanicas?.categoria_por_circulo&&!row.data.mecanicas.categoria_por_circulo[choices.circulo])throw new Error('Círculo inválido para o selo.')
   const data=newInstance(officialItemSnapshot(row,rules))
   data.state=Object.fromEntries(Object.entries(choices).map(([key,value])=>[`choice_${key}`,value.trim()]))
   if(!validateDocument('instance',data))throw new Error('Item oficial inválido para o inventário.')
   await run(async()=>{const added=await createCharacterRepository(client).insert('content_instances',{...target,data});setRows(current=>[...current,added]);setView('mine')},{insert:true})
  } catch(cause){setError(cause.message)}
 }
 async function claimRitual(row, element) {
  const ok=await run(async()=>{
   const {data,error:claimError}=await client.rpc('claim_official_ritual',{p_personal:column==='character_id'?id:null,p_campaign_character:column==='campaign_character_id'?id:null,p_ritual_id:row.id,p_element:element})
   if(claimError)throw claimError
   if(!data)throw new Error('Seleção do ritual não confirmada. Confira a ficha antes de repetir.')
  },{insert:true,reload:true})
  if(ok)setView('mine')
 }
 async function addManualCatalog(row, family, element) {
  let data
  try{data=manualCatalogInstance(row,family,element,rules)}catch(cause){setError(cause.message);return}
  await run(async()=>{const added=await createCharacterRepository(client).insert('content_instances',{...target,data});setRows(current=>[...current,added]);setView('mine')},{insert:true})
 }
 const visible=rows.filter(r=>TYPES[kind].includes(r.data.snapshot.type)||kind==='inventory'&&!['ability','power','ritual'].includes(r.data.snapshot.type))
 const inventory=kind==='inventory'?inventoryOverview(sheet,visible):null
 const selectedOfficial=ownedAbilityIds(sheet,rows)
 const ownedOfficial=kind==='abilities'?abilities.filter(row=>selectedOfficial.has(row.id)||(row.family===sheet?.identity.class?.id&&row.nex<=(sheet?.identity.nex??0)&&(row.group_name==='classe'||row.group_name==='trilha'&&row.track===sheet?.identity.path?.label))):[]
 return <section className="sheet-section content-panel"><div className="section-heading-inline"><h2>{kind==='inventory'?'Inventário':kind==='rituals'?'Rituais':'Habilidades e poderes'}</h2>{editable&&kind!=='inventory'&&<button type="button" className="btn btn-outline" onClick={()=>setView(view==='catalog'?'mine':'catalog')}>+ Adicionar</button>}</div>
  {error&&<div role="alert" className="notice notice-error">{error}</div>}
  {['inventory','abilities','rituals'].includes(kind)&&<div className="item-catalog-tabs" role="group" aria-label={kind==='inventory'?'Itens do inventário':kind==='rituals'?'Rituais da ficha':'Habilidades da ficha'}><button type="button" aria-pressed={view==='catalog'} onClick={()=>setView('catalog')}>{kind==='inventory'?'Itens':'Catálogo'}</button><button type="button" aria-pressed={view==='mine'} onClick={()=>setView('mine')}>{kind==='inventory'?'Meus Itens':kind==='rituals'?'Meus Rituais':'Minhas Habilidades'}</button></div>}
  {kind==='inventory'&&view==='catalog'&&<>{catalogError&&<p role="status" className="notice">{catalogError}</p>}<OfficialItemCatalog items={catalog} skills={sheet.skills} editable={editable} busy={busy||loading||uncertain} onAdd={addOfficial}/></>}
  {kind==='abilities'&&view==='catalog'&&<>{catalogError&&<p role="status" className="notice">{catalogError}</p>}<OfficialAbilityCatalog abilities={abilities} origins={origins} sheet={sheet} editable={editable} busy={busy||loading||uncertain} onAdd={addManualCatalog}/></>}
  {kind==='rituals'&&view==='catalog'&&<>{catalogError&&<p role="status" className="notice">{catalogError}</p>}<OfficialRitualCatalog rows={rituals} sheet={sheet} instances={rows} editable={editable} busy={busy||loading||uncertain} onClaim={claimRitual} onManual={(row,element)=>addManualCatalog(row,'rituals',element)}/></>}
  {(!['inventory','abilities','rituals'].includes(kind)||view==='mine')&&<>
  {kind==='abilities'&&selectedOfficial.has('combatente_trilha_a_favorita')&&<label className="favorite-weapon-choice">Arma favorita <select disabled={!editable} value={sheet.modules?.ability_settings_v1?.favorite_weapon??''} onChange={event=>change(d=>{d.sheet_data.modules.ability_settings_v1={...d.sheet_data.modules.ability_settings_v1,favorite_weapon:event.target.value}})}><option value="">Escolher arma</option>{rows.filter(row=>row.data?.snapshot?.type==='weapon'&&row.data.quantity>0).map(row=><option value={row.id} key={row.id}>{row.data.snapshot.name}</option>)}</select></label>}
  {kind==='abilities'&&ownedOfficial.length>0&&<div className="official-ability-owned"><h3>Habilidades oficiais da ficha</h3>{ownedOfficial.map(row=><details className="item-catalog-entry" key={row.id}><summary><strong>{row.name}</strong><small>{selectedOfficial.has(row.id)?'Escolhido':`NEX ${row.nex}%`}</small></summary><p>{row.data.efeito??row.data.efeito_resumido}</p>{row.data.afinidade_efeito&&<p>Afinidade: {row.data.afinidade_efeito}</p>}</details>)}</div>}
  {inventory&&!loading&&<div className={`inventory-overview${inventory.overloaded?' is-overloaded':''}`}><div className="inventory-categories" aria-label="Itens por categoria"><span>Itens por categoria</span>{INVENTORY_CATEGORIES.map(category=><span className="inventory-category" key={category}>Cat. {category} <strong>{inventory.counts[category]}</strong></span>)}{inventory.uncategorized>0&&<span className="inventory-category">Sem cat. <strong>{inventory.uncategorized}</strong></span>}</div><div className="inventory-load"><span>Carga <strong>{inventory.used} / {inventory.maximum??'—'}</strong></span>{inventory.maximum!==null&&<div className="inventory-load-track" role="progressbar" aria-label="Carga do personagem" aria-valuenow={Math.min(inventory.used,inventory.maximum)} aria-valuemin={0} aria-valuemax={inventory.maximum}><span style={{width:`${Math.min(100,inventory.used/inventory.maximum*100)}%`}}/></div>}{inventory.overloaded&&<strong className="inventory-overload-label">Sobrecarregado</strong>}</div>{inventory.assumed>0&&<small>* {inventory.assumed} item(ns) sem espaço registrado usam 1 espaço padrão.</small>}</div>}
  {loading?<p role="status">Carregando conteúdos…</p>:!visible.length&&!ownedOfficial.length&&<p className="hint">Nenhum conteúdo associado.</p>}
  {uncertain&&<p className="notice">Resultado da inclusão não confirmado. Recarregue e confira a lista antes de repetir.</p>}
  <div className="content-actions"><button type="button" className="icon-action" title="Recarregar lista" aria-label="Recarregar lista" disabled={busy} onClick={()=>{if(window.confirm('Recarregar itens? Alterações locais de itens serão descartadas.'))run(async()=>{},{reload:true})}}><RotateCcw size={16}/></button>{editable&&<details className="content-add"><summary aria-label="Adicionar conteúdo" title="Adicionar conteúdo"><Plus size={17} aria-hidden="true"/></summary><div className="content-add-body">
  <fieldset disabled={busy||uncertain||loading}><details><summary>Associar Criação existente</summary><SelectField label="Modelo autorizado" value={modelId} onChange={setModelId}><option value="">Selecione</option>{models.filter(m=>TYPES[kind].includes(m.document.type)).map(m=><option key={m.id} value={m.id}>{m.document.name}</option>)}</SelectField><button type="button" className="btn btn-outline" disabled={!modelId} onClick={()=>{const model=models.find(m=>m.id===modelId);if(model)add(model)}}>Associar cópia</button></details>
   <details><summary>Cadastro manual simples</summary><TextField label="Nome do conteúdo" maxLength={120} value={draft.name} onChange={v=>setDraft(d=>({...d,name:v}))}/><SelectField label="Tipo" value={draft.type} onChange={v=>setDraft(d=>({...d,type:v}))}>{TYPES[kind].map(t=><option key={t} value={t}>{LABELS[t]}</option>)}</SelectField><TextField multiline label="Descrição" value={draft.description} onChange={v=>setDraft(d=>({...d,description:v}))}/><SelectField label="Elemento" value={draft.element} onChange={v=>setDraft(d=>({...d,element:v}))}><option value="">Nenhum</option>{['morte','sangue','conhecimento','energia','medo','realidade'].map(e=><option key={e} value={e}>{e}</option>)}</SelectField>
    {kind!=='inventory'&&<><NumberField label="Custo PE manual" min={0} value={draft.cost} onChange={v=>setDraft(d=>({...d,cost:v}))}/><TextField label="Pré-requisitos (anotação)" maxLength={2000} value={draft.prerequisites} onChange={v=>setDraft(d=>({...d,prerequisites:v}))}/></>}
    <button type="button" className="btn btn-accent" onClick={()=>add()}>Adicionar à ficha</button>
   </details></fieldset></div></details>}</div>
  {visible.map(row=><InstanceEditor key={row.id} row={row} client={client} editable={editable} busy={busy} models={models} officialMods={officialMods} rules={rules} kind={kind} sheet={sheet} rows={rows} rituals={rituals} onSave={(r,data)=>{
   if(!validateDocument('instance',data)){setError('Dados inválidos. Rascunho do item preservado.');return false}
   return run(async()=>{const saved=await createCharacterRepository(client).save('content_instances',r,{data});setRows(rows=>rows.map(row=>row.id===saved.id?saved:row))})
  }} onRemove={r=>{if(window.confirm('Remover esta instância? O modelo original será preservado.'))run(async()=>{await createCharacterRepository(client).remove('content_instances',r);setRows(rows=>rows.filter(row=>row.id!==r.id))})}}/>)}
  </>}
 </section>
}
