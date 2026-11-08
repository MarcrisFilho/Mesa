import { useEffect,useRef,useState } from 'react'
import { Link } from 'react-router-dom'
import { adaptSheet,prepareSheetSave } from '../../domain/character-sheet'
import { createCharacterRepository } from '../../lib/character-repository'
import { IdentityPanel,AttributePanel } from './IdentityPanel'
import ResourceTracker from './ResourceTracker'
import SkillsTable from './SkillsTable'
import CharacterPortrait from './CharacterPortrait'
import ContentPanel from './ContentPanel'
import { CombatPanel,ConditionsPanel,DescriptionPanel,ProgressionPanel } from './DetailPanels'
import { transitionEffectState } from '../../domain/effects/engine.js'
import DicePanel from './DicePanel.jsx'
import {invalidateLibrarySnapshot} from '../../lib/private-image-cache'
import './character-sheet.css'
const TABS=[['combat','Combate'],['abilities','Habilidades'],['rituals','Rituais'],['inventory','Inventário'],['conditions','Condições'],['description','Descrição'],['progression','Evolução']]
function makeDraft(row) {const adapted=adaptSheet(row.sheet_data);return {...adapted,draft:adapted.sheet?{name:row.name,concept:row.concept??row.notes??'',sheet_data:adapted.sheet}:null}}
export default function CharacterSheet({row,table,client,editable,canAct=editable,onReload,onDeleted,backTo,campaignId}) {
 const initial=makeDraft(row),[base,setBase]=useState(row),[draft,setDraft]=useState(initial.draft),[history,setHistory]=useState([]),[dirty,setDirty]=useState(false),[busy,setBusy]=useState(false),[resourceBusy,setResourceBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState(''),[tab,setTab]=useState('combat'),[conflict,setConflict]=useState(false)
 const [instances,setInstances]=useState([])
 const current=useRef(initial.draft),lock=useRef(false),resourceLock=useRef(false),form=useRef(null)
 const live=useRef({revision:row.revision,dirty:false,busy:false})
 live.current={revision:base.revision,dirty,busy:busy||resourceBusy}
 const target=table==='characters'?{character_id:row.id}:{campaign_character_id:row.id}
 async function refreshInstances(){const [column,id]=Object.entries(target)[0];setInstances(await createCharacterRepository(client).list('content_instances',column,id))}
 async function commitResource(key,delta,reason){
  if(resourceLock.current||lock.current)throw new Error('Aguarde a operação anterior terminar.')
  resourceLock.current=true;setResourceBusy(true)
  try {
  const {data,error:callError}=await client.functions.invoke('game-action',{body:{command_id:crypto.randomUUID(),...target,resource:key,delta,reason}})
  if(callError||!data?.id)throw new Error(callError?.message??'Ação não confirmada. Consulte o histórico antes de repetir.')
  let saved
  try{saved=await createCharacterRepository(client).load(table,row.id)}catch{throw new Error('Ação confirmada, mas a ficha não pôde ser atualizada. Recarregue e confira o histórico antes de repetir.')}
  const next=makeDraft(saved).draft;if(!next)throw new Error('Ação confirmada, mas a ficha não pôde ser reaberta.')
  setBase(saved);current.current=next;setDraft(next);setMessage(`${key.toUpperCase()}: ${data.before_value} → ${data.after_value}. Operação confirmada.`)
  return data
  } finally {resourceLock.current=false;setResourceBusy(false)}
 }
 useEffect(()=>{refreshInstances().catch(e=>setError(e.message))},[client,row.id,table])
 useEffect(()=>{if(!campaignId)return;let timer,closed=false
  const check=async()=>{try{const {data,error}=await client.from('campaign_characters').select('revision').eq('id',row.id).maybeSingle();if(closed||error||!data||data.revision<=live.current.revision)return
   if(live.current.busy)return
   if(live.current.dirty||form.current?.querySelector('[data-unsaved-content="true"]')){setConflict(true);setError('A ficha foi alterada em outra sessão. Salve ou exporte os rascunhos da ficha e dos itens antes de recarregar.');return}
   onReload()
  }catch{/* A consulta autorizada é repetida ao reconectar ou focar a janela. */}}
  const refresh=()=>{clearTimeout(timer);timer=setTimeout(check,250)}
  const channel=client.channel(`mesa-sheet-${row.id}`).on('postgres_changes',{event:'UPDATE',schema:'public',table:'campaign_characters',filter:`id=eq.${row.id}`},refresh).subscribe(status=>{if(status==='SUBSCRIBED')refresh()})
  window.addEventListener('focus',refresh)
  return()=>{closed=true;clearTimeout(timer);window.removeEventListener('focus',refresh);client.removeChannel(channel)}
 },[campaignId,client,row.id,onReload])
 function change(fn) {
  if(!editable||lock.current||resourceLock.current)return
  const previous=structuredClone(current.current),next=structuredClone(previous);fn(next)
  setHistory(h=>[...h.slice(-19),previous]);current.current=next;setDraft(next);setDirty(true);setMessage('')
 }
 function controlSheetEffect(effect,type){change(d=>{d.sheet_data.modules.effect_state_v1=transitionEffectState(d.sheet_data.modules.effect_state_v1??{},{id:effect.id,type,amount:1,initialAmount:effect.duration.amount})})}
 useEffect(()=>{
  const hasChanges=()=>dirty||Boolean(form.current?.querySelector('[data-unsaved-content="true"]'))
  const before=e=>{if(hasChanges()){e.preventDefault();e.returnValue=''}}
  const navigate=e=>{const link=e.target.closest?.('a[href]');if(hasChanges()&&link&&!link.target&&!link.download&&new URL(link.href).origin===location.origin&&!window.confirm('Sair sem salvar as alterações da ficha ou dos conteúdos?')){e.preventDefault();e.stopPropagation()}}
  window.addEventListener('beforeunload',before);document.addEventListener('click',navigate,true)
  return()=>{window.removeEventListener('beforeunload',before);document.removeEventListener('click',navigate,true)}
 },[dirty])
 function exportDraft() {const blob=new Blob([JSON.stringify({saved:base,draft:current.current},null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='mesa-rascunho.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
 async function save(e) {
  e.preventDefault();if(lock.current||resourceLock.current||!editable)return
  if(!form.current.reportValidity())return
  lock.current=true;setBusy(true);setError('');setMessage('')
  try {
   if(initial.legacy&&!base.sheet_data.schema_version&&!window.confirm('Salvar no formato v1? Todos os dados legados serão preservados em um backup dentro da ficha.'))return
   const prepared=prepareSheetSave(current.current,base),payload={name:prepared.name,sheet_data:prepared.sheet_data,[table==='characters'?'concept':'notes']:prepared.concept}
   const saved=await createCharacterRepository(client).save(table,base,payload)
   if(table==='characters')invalidateLibrarySnapshot(row.owner_id,'jogador')
   setBase(saved);const next=makeDraft(saved).draft;current.current=next;setDraft(next);setDirty(false);setConflict(false);setMessage('Ficha salva e confirmada pelo banco.')
  }catch(err){setError(err.message);setConflict(err.name==='RevisionConflict')}finally{lock.current=false;setBusy(false)}
 }
 async function remove(){if(lock.current||resourceLock.current||!editable||!window.confirm('Excluir este personagem pessoal? As cópias de campanha serão preservadas.'))return;lock.current=true;setBusy(true);try{await createCharacterRepository(client).remove(table,base);if(table==='characters')invalidateLibrarySnapshot(row.owner_id,'jogador');onDeleted()}catch(e){setError(e.message)}finally{lock.current=false;setBusy(false)}}
 const occupied=busy||resourceBusy
 if(!draft)return <section><Link to={backTo}>Voltar</Link><p role="alert" className="notice notice-error">{initial.error}</p><button className="btn btn-outline" onClick={exportDraft}>Exportar dados preservados</button></section>
 const s=draft.sheet_data,panels={combat:CombatPanel,conditions:ConditionsPanel,description:DescriptionPanel,progression:ProgressionPanel},Panel=panels[tab]
 return <div className="full-sheet"><div className="sheet-title"><div><Link className="back-link" to={backTo}>← Voltar</Link><div className="eyebrow">{table==='characters'?'ORIGINAL PESSOAL':'INSTÂNCIA DA CAMPANHA'} · {editable?'EDIÇÃO':'CONSULTA'}</div><h1>{base.name}</h1></div><div className="sheet-status" role="status">{busy?'Salvando…':resourceBusy?'Confirmando ação…':dirty?'Alterações não salvas':`Revisão ${base.revision}`}</div></div>
  <div className="sheet-toolbar">{editable&&<><button form="character-sheet-form" type="submit" className="btn btn-accent" disabled={occupied||!dirty}>Salvar ficha</button><button type="button" className="btn btn-outline" disabled={occupied||!history.length} onClick={()=>{const previous=history.at(-1);setHistory(h=>h.slice(0,-1));current.current=previous;setDraft(previous);setDirty(true);setMessage('')}}>Desfazer edição</button></>}<details className="sheet-tools"><summary>Mais opções</summary><button type="button" className="btn btn-outline" onClick={exportDraft}>Exportar rascunho</button><button type="button" disabled={occupied} className="btn btn-outline" onClick={()=>{if((!dirty&&!form.current?.querySelector('[data-unsaved-content="true"]'))||window.confirm('Recarregar e descartar o rascunho? Exporte-o antes se precisar comparar.'))onReload()}}>Recarregar ficha</button>{editable&&table==='characters'&&<button type="button" className="btn btn-danger-outline" disabled={occupied} onClick={remove}>Excluir original</button>}</details></div>
  <div className="sheet-utilities"><DicePanel client={client} campaignId={campaignId} master={Boolean(campaignId&&editable)}/>
  {s.effects.length>0&&<details className="sheet-tools"><summary>Efeitos da ficha ({s.effects.length})</summary>{s.effects.map(effect=>{const state=s.modules.effect_state_v1??{},active=state[`active_${effect.id}`]===undefined?effect.active:state[`active_${effect.id}`]===true,ended=state[`ended_${effect.id}`]===true||state[`remaining_${effect.id}`]===0;return <div className="sheet-entry" key={effect.id}><p>{effect.source.label??effect.source.id} · {effect.target.kind}:{effect.target.key} · {effect.operation} {effect.value??'dados'} · {active&&!ended?'ativo':'inativo'}{state[`remaining_${effect.id}`]!=null?` · ${state[`remaining_${effect.id}`]} restantes`:''}</p>{editable&&<div className="btn-row"><button type="button" className="btn btn-outline" disabled={ended} onClick={()=>controlSheetEffect(effect,active?'deactivate':'activate')}>{active?'Desativar':'Ativar'}</button>{['round','turn'].includes(effect.duration.unit)&&<button type="button" className="btn btn-outline" disabled={ended||!Number.isInteger(state[`remaining_${effect.id}`]??effect.duration.amount)} onClick={()=>controlSheetEffect(effect,'advance')}>Avançar duração</button>}<button type="button" className="btn btn-outline" disabled={ended} onClick={()=>controlSheetEffect(effect,'end')}>Encerrar</button></div>}</div>})}</details>}
  </div>
  {initial.legacy&&!base.sheet_data.schema_version&&<p className="notice">Ficha legada carregada sem apagar dados. A conversão será confirmada no primeiro salvamento; o conteúdo original permanece em backup.</p>}
  {!editable&&<p className="hint-box">Consulta da cópia vinculada. Alterações são feitas pelo mestre desta campanha.</p>}
  {error&&<div className="notice notice-error" role="alert">{error}{conflict&&<p>Exporte o rascunho e recarregue para comparar antes de editar novamente.</p>}</div>}{message&&<div className="notice notice-success" role="status">{message}</div>}
  <nav className="sheet-region-nav" aria-label="Regiões da ficha">{[['identity','Personagem'],['skills','Perícias'],['content','Conteúdo']].map(([key,label])=><button type="button" key={key} onClick={()=>{const region=document.getElementById(`region-${key}`);region?.scrollIntoView({block:'start'});region?.focus({preventScroll:true})}}>{label}</button>)}</nav>
  <form id="character-sheet-form" ref={form} onSubmit={save}><div className="sheet-regions">
   <div className="sheet-left" id="region-identity" tabIndex={-1}><CharacterPortrait client={client} target={target} editable={editable&&!occupied} selectedId={s.modules.mesa_editor_v1?.portrait_asset_id} committedId={base.sheet_data.modules?.mesa_editor_v1?.portrait_asset_id} change={change}/><fieldset disabled={!editable||occupied}><IdentityPanel draft={draft} change={change} instances={instances}/><AttributePanel sheet={s} change={change} instances={instances} editable={editable&&!occupied}/></fieldset><ResourceTracker sheet={s} change={change} report={setError} instances={instances} onAction={commitResource} actionEnabled={canAct&&!dirty&&!occupied} configEditable={editable&&!occupied}/></div>
   <div className="sheet-center" id="region-skills" tabIndex={-1}><SkillsTable sheet={s} change={change} editable={editable&&!occupied} instances={instances} client={client} target={target} campaignId={campaignId}/></div>
   <div className="sheet-right" id="region-content" tabIndex={-1}><div className="sheet-tabs" role="tablist" aria-label="Conteúdo da ficha">{TABS.map(([key,label],i)=><button type="button" role="tab" id={`tab-${key}`} aria-controls={`panel-${key}`} aria-selected={tab===key} tabIndex={tab===key?0:-1} key={key} onClick={()=>setTab(key)} onKeyDown={e=>{let next;if(e.key==='ArrowRight')next=(i+1)%TABS.length;if(e.key==='ArrowLeft')next=(i+TABS.length-1)%TABS.length;if(e.key==='Home')next=0;if(e.key==='End')next=TABS.length-1;if(next!==undefined){e.preventDefault();setTab(TABS[next][0]);document.getElementById(`tab-${TABS[next][0]}`).focus()}}}>{label}</button>)}</div>
    {TABS.map(([key])=><div key={key} role="tabpanel" id={`panel-${key}`} aria-labelledby={`tab-${key}`} hidden={tab!==key}>
     {['inventory','abilities','rituals'].includes(key)?<ContentPanel client={client} target={target} campaignId={campaignId} kind={key} rules={s.rules} editable={editable&&!occupied} onChanged={refreshInstances}/>:key===tab&&<fieldset disabled={!editable||occupied}><Panel sheet={s} change={change} instances={instances} client={client} target={target} campaignId={campaignId} onProgressed={onReload} canProgress={!dirty&&!occupied}/></fieldset>}
    </div>)}
   </div>
  </div></form>
 </div>
}
