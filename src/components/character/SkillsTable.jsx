import { useEffect,useRef,useState } from 'react'
import { ChevronDown,Dices,Settings2,Plus } from 'lucide-react'
import { basicSkills } from '../../domain/character-sheet'
import { ATTRIBUTES,TRAINING,RULE_SOURCES } from '../../domain/rules/registry'
import { skillTotal } from '../../domain/rules/character-calculations'
import { applicableOriginEffects,originTraining } from '../../domain/rules/origin'
import { rollSkill } from '../../domain/rules/skill-roll'
import { NumberField,SelectField,TextField,moduleValue } from './Fields'
export function RollDetail({roll}) {
 return <div className="roll-detail"><p className="roll-total" role="status" aria-live="polite"><strong>{roll.total}</strong><span>{roll.name}<small>{new Date(roll.at).toLocaleTimeString('pt-BR')} · resultado local</small></span></p>
  <div className="dice-results" aria-label="Dados rolados">{roll.dice.map((value,i)=><span className={value===roll.selected?'selected-die':''} key={i}>{value}</span>)}</div>
  <dl className="calculation"><dt>Dado escolhido ({roll.selection})</dt><dd>{roll.selected}</dd><dt>Atributo {roll.attribute} → {roll.dice.length}d20</dt><dd>+0</dd><dt>Treinamento</dt><dd>{roll.training}</dd><dt>Bônus-base</dt><dd>{roll.base}</dd><dt>Ajuste manual</dt><dd>{roll.manual}</dd><dt>Origem</dt><dd>{roll.origin}</dd><dt>Penalidades</dt><dd>−{roll.penalty}</dd><dt>Total</dt><dd>{roll.total}</dd></dl>
  {roll.resolution?.applied.map((e,i)=><p className="hint" key={i}>{e.sourceName} ({e.sourceType}): {e.operation} {e.value}</p>)}{roll.resolution?.ignored.filter(e=>e.reason!=='Alvo diferente.').map((e,i)=><p className="hint" key={i}>Ignorado: {e.sourceName} · {e.reason}</p>)}
  <p className="hint">O atributo define a quantidade de dados, sem bônus somado. Atributo 0: menor de 2d20. Resultado preservado com os valores do momento da rolagem; não é enviado ao servidor.</p>
 </div>
}
export default function SkillsTable({sheet,change,editable,instances=[]}) {
 const [search,setSearch]=useState(''),[expanded,setExpanded]=useState({}),[rolls,setRolls]=useState({}),[rolling,setRolling]=useState(''),[shown,setShown]=useState(''),[contexts,setContexts]=useState({}),[error,setError]=useState('')
 const timer=useRef(),lock=useRef(false)
 useEffect(()=>()=>clearTimeout(timer.current),[])
 const update=(id,patch)=>change(d=>{Object.assign(d.sheet_data.skills.find(s=>s.id===id),patch)})
 function roll(skill){if(lock.current)return;try{const result=rollSkill(sheet,skill,{contexts:contexts[skill.id]??[],instances});lock.current=true;setRolling(skill.id);setError('');timer.current=setTimeout(()=>{setRolls(r=>({...r,[skill.id]:result}));setShown(skill.id);setRolling('');lock.current=false},380)}catch(e){setError(e.message)}}
 const visible=sheet.skills.filter(s=>s.name.toLocaleLowerCase('pt-BR').includes(search.toLocaleLowerCase('pt-BR')))
 return <section className="sheet-section skills-panel"><div className="section-heading-inline"><h2>Perícias <small>{sheet.skills.length}</small></h2><details className="skill-settings"><summary aria-label="Configurar lista de perícias"><Settings2 size={16}/></summary><fieldset disabled={!editable}><SelectField label="Bônus de treinamento" value={sheet.modules.mesa_editor_v1?.skill_rules??'manual'} onChange={v=>change(d=>moduleValue(d.sheet_data,'mesa_editor_v1',{skill_rules:v}))}><option value="manual">Manual · usar bônus-base</option><option value="community-training-2026-11">0 / 5 / 10 / 15 · referência comunitária</option></SelectField>
  <div className="btn-row"><button type="button" className="btn btn-outline" onClick={()=>change(d=>{d.sheet_data.skills=basicSkills(d.sheet_data.skills)})}>Adicionar lista básica</button><button type="button" className="btn btn-outline" onClick={()=>change(d=>{d.sheet_data.skills.push({id:`skill_${crypto.randomUUID().replaceAll('-','')}`,name:'Nova perícia',attribute:'intellect',training:'untrained',bonus:0,penalty:0,modifiers:[]})})}><Plus size={13}/> Personalizada</button></div></fieldset>
  <p className="hint">Rolagem: maior d20 por ponto de atributo; atributo 0 usa o menor de 2d20. Efeitos declarativos válidos usam o mesmo cálculo exibido.</p><a className="hint" href={RULE_SOURCES.sheet} target="_blank" rel="noreferrer">Referência da lista básica</a></details></div>
  <input type="search" className="form-control skill-search" aria-label="Buscar perícia" placeholder="Buscar perícia…" value={search} onChange={e=>setSearch(e.target.value)}/>
  {error&&<p role="alert" className="notice notice-error">{error}</p>}
  {visible.map(skill=>{
   const calc=skillTotal(sheet,skill,contexts[skill.id]??[],instances),trained=originTraining(sheet,skill)||skill.training!=='untrained',last=rolls[skill.id],open=Boolean(expanded[skill.id]),conditional=applicableOriginEffects(sheet,skill).filter(e=>e.context)
   const abbr=ATTRIBUTES.find(([key])=>key===skill.attribute)?.[1]??'?'
   return <div className="skill-item" key={skill.id}>
    <div className="skill-compact"><span role="img" className={`training-dot ${trained?'is-trained':''}`} title={originTraining(sheet,skill)?'Treinada pela origem':TRAINING[skill.training]?.[0]??skill.training} aria-label={trained?'Perícia treinada':'Perícia não treinada'}/><span className="skill-name">{skill.name}</span><span className="attribute-tag">{abbr}</span><output className="skill-value" aria-label={`Bônus final de ${skill.name}`}>{calc.total>=0?'+':''}{calc.total}</output>
     <button type="button" className={`icon-action dice-action ${rolling===skill.id?'is-rolling':''}`} disabled={Boolean(rolling)} aria-label={`Rolar ${skill.name}`} onClick={()=>roll(skill)}><Dices size={18}/></button><button type="button" className="icon-action expand-skill" aria-label={`Configurar ${skill.name}`} aria-expanded={open} aria-controls={`skill-${skill.id}`} onClick={()=>setExpanded(v=>({...v,[skill.id]:!open}))}><ChevronDown size={16}/></button>
    </div>
    <div className="skill-advanced" id={`skill-${skill.id}`} hidden={!open}><fieldset disabled={!editable}>
     <TextField label="Nome da perícia" value={skill.name} maxLength={120} onChange={v=>update(skill.id,{name:v})}/><div className="sheet-pair"><SelectField label={`Atributo de ${skill.name}`} value={skill.attribute} onChange={v=>update(skill.id,{attribute:v})}>{ATTRIBUTES.map(([k,a])=><option key={k} value={k}>{a}</option>)}{!ATTRIBUTES.some(([k])=>k===skill.attribute)&&<option value={skill.attribute}>{skill.attribute}</option>}</SelectField><SelectField label={`Treino de ${skill.name}`} value={skill.training} onChange={v=>update(skill.id,{training:v})}>{Object.entries(TRAINING).map(([k,[name]])=><option key={k} value={k}>{name}</option>)}{!TRAINING[skill.training]&&<option value={skill.training}>{skill.training}</option>}</SelectField></div>
     <div className="sheet-triple"><NumberField label="Base" value={skill.bonus} onChange={v=>update(skill.id,{bonus:v??0})}/><NumberField label="Bônus manual" value={calc.manual} onChange={v=>change(d=>moduleValue(d.sheet_data,'skill_adjustments',{[skill.id]:v??0}))}/><NumberField label="Penalidade" min={0} value={skill.penalty} onChange={v=>update(skill.id,{penalty:v??0})}/></div><TextField multiline label="Observações mecânicas" maxLength={2000} value={sheet.modules.skill_notes?.[skill.id]} onChange={v=>change(d=>moduleValue(d.sheet_data,'skill_notes',{[skill.id]:v}))}/></fieldset>
     <p className="skill-formula">Treino {calc.training} + base {skill.bonus} + manual {calc.manual} − penalidade {skill.penalty}; efeitos {calc.resolution.applied.map(e=>`${e.sourceName} ${e.operation} ${e.value}`).join(', ')||'nenhum'} = <strong>{calc.total}</strong></p><details><summary>Detalhes do cálculo</summary>{calc.resolution.applied.map((e,i)=><p className="hint" key={i}>{e.sourceName} ({e.sourceType}): {e.operation} {e.value} · {e.stacking}</p>)}{calc.resolution.ignored.filter(e=>e.reason!=='Alvo diferente.').map((e,i)=><p className="hint" key={i}>Ignorado: {e.sourceName} · {e.reason}</p>)}</details>
     {originTraining(sheet,skill)&&<p className="hint">Treinamento concedido pela origem: {sheet.identity.origin?.label}.</p>}{calc.sources.map(e=><p className="hint" key={e.id}>Origem: {e.value>=0?'+':''}{e.value} em {e.kind==='skill'?skill.name:`testes de ${abbr}`}.</p>)}
     {conditional.length>0&&<fieldset className="roll-context"><legend>Aplicar na próxima rolagem</legend>{conditional.map(e=><label className="sheet-check" key={e.id}><input type="checkbox" checked={(contexts[skill.id]??[]).includes(e.id)} onChange={event=>setContexts(c=>({...c,[skill.id]:event.target.checked?[...(c[skill.id]??[]),e.id]:(c[skill.id]??[]).filter(id=>id!==e.id)}))}/>{e.context} ({e.value>=0?'+':''}{e.value})</label>)}</fieldset>}
     {skill.modifiers.length>0&&<details><summary>Modificadores registrados ({skill.modifiers.length})</summary>{skill.modifiers.map((m,i)=><p className="hint" key={i}>{m.source?.label??m.source?.id}: {m.operation} {m.value??''}</p>)}</details>}
    </div>
    {rolling===skill.id&&<p className="roll-feedback" role="status">Rolando {skill.name}…</p>}
    {last&&<div className="last-roll"><button type="button" aria-expanded={shown===skill.id} aria-controls={`roll-${skill.id}`} onClick={()=>setShown(shown===skill.id?'':skill.id)}>Última rolagem <strong>{last.total}</strong><ChevronDown size={13}/></button><div id={`roll-${skill.id}`} hidden={shown!==skill.id}><RollDetail roll={last}/></div></div>}
   </div>
  })}
  {!visible.length&&<p className="hint">{sheet.skills.length?'Nenhuma perícia encontrada.':'Adicione perícias nas configurações da lista.'}</p>}
 </section>
}
