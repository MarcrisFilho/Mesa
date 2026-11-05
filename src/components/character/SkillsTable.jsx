import { useState } from 'react'
import { basicSkills } from '../../domain/character-sheet'
import { ATTRIBUTES,TRAINING,RULE_SOURCES } from '../../domain/rules/registry'
import { skillTotal } from '../../domain/rules/character-calculations'
import { NumberField,SelectField,TextField,moduleValue } from './Fields'
export default function SkillsTable({sheet,change,editable}) {
 const [search,setSearch]=useState('')
 const update=(id,patch)=>change(d=>{const skill=d.sheet_data.skills.find(s=>s.id===id);Object.assign(skill,patch)})
 return <section className="sheet-section skills-panel"><h2>Perícias <small>{sheet.skills.length}</small></h2>
  <input className="form-control" aria-label="Buscar perícia" placeholder="Buscar perícia" value={search} onChange={e=>setSearch(e.target.value)}/>
  {editable&&<div className="btn-row"><button type="button" className="btn btn-outline" onClick={()=>change(d=>{d.sheet_data.skills=basicSkills(d.sheet_data.skills)})}>Adicionar lista básica</button><button type="button" className="btn btn-outline" onClick={()=>change(d=>{d.sheet_data.skills.push({id:`skill_${crypto.randomUUID().replaceAll('-','')}`,name:'Nova perícia',attribute:'intellect',training:'untrained',bonus:0,penalty:0,modifiers:[]})})}>Personalizada</button></div>}
  <fieldset disabled={!editable}><SelectField label="Bônus de treinamento" value={sheet.modules.mesa_editor_v1?.skill_rules??'manual'} onChange={v=>change(d=>moduleValue(d.sheet_data,'mesa_editor_v1',{skill_rules:v}))}><option value="manual">Manual · usar bônus-base</option><option value="community-training-2026-11">0 / 5 / 10 / 15 · referência comunitária</option></SelectField>
  <div className="skill-head"><span>Perícia / atributo</span><span>Treino / valores</span><span>Total</span></div>
  {sheet.skills.filter(s=>s.name.toLocaleLowerCase().includes(search.toLocaleLowerCase())).map(skill=>{
   const calc=skillTotal(sheet,skill)
   return <div className="skill-row" key={skill.id}><div><TextField label="Perícia" value={skill.name} maxLength={120} onChange={v=>update(skill.id,{name:v})}/><SelectField label={`Atributo de ${skill.name}`} value={skill.attribute} onChange={v=>update(skill.id,{attribute:v})}>{ATTRIBUTES.map(([k,a])=><option key={k} value={k}>{a}</option>)}{!ATTRIBUTES.some(([k])=>k===skill.attribute)&&<option value={skill.attribute}>{skill.attribute}</option>}</SelectField></div>
    <div><SelectField label={`Treino de ${skill.name}`} value={skill.training} onChange={v=>update(skill.id,{training:v})}>{Object.entries(TRAINING).map(([k,[name]])=><option key={k} value={k}>{name}</option>)}{!TRAINING[skill.training]&&<option value={skill.training}>{skill.training}</option>}</SelectField><div className="skill-numbers"><NumberField label="Base" value={skill.bonus} onChange={v=>update(skill.id,{bonus:v??0})}/><NumberField label="Ajuste" value={calc.manual} onChange={v=>change(d=>moduleValue(d.sheet_data,'skill_adjustments',{[skill.id]:v??0}))}/><NumberField label="Penal." value={skill.penalty} min={0} onChange={v=>update(skill.id,{penalty:v??0})}/></div></div><output title={`Treino ${calc.training} + base ${skill.bonus} + ajuste ${calc.manual} − penalidade ${skill.penalty}`}>{calc.total}</output>
    {skill.modifiers.length>0&&<small>Efeitos preservados, sem aplicação automática.</small>}
   </div>
  })}</fieldset>{!sheet.skills.length&&<p className="hint">Nenhuma perícia cadastrada. A lista básica não concede treinamento automaticamente.</p>}
  <a className="hint" href={RULE_SOURCES.sheet} target="_blank" rel="noreferrer">Lista e atributos: ficha pública da Jambô</a>
 </section>
}
