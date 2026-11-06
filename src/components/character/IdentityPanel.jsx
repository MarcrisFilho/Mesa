import OriginEditor from './OriginEditor'
import { ATTRIBUTES, CLASSES } from '../../domain/rules/registry'
import { effectiveAttribute } from '../../domain/rules/character-calculations'
import { TextField,NumberField,SelectField,moduleValue } from './Fields'
export function IdentityPanel({draft,change}) {
 const s=draft.sheet_data
 const identity=(key,value)=>change(d=>{d.sheet_data.identity[key]=value})
 const reference=(key,value)=>identity(key,{id:value||'manual',label:value,version:'manual-1'})
 return <section className="sheet-section"><h2>Identidade</h2>
  <TextField label="Nome" value={draft.name} maxLength={90} required onChange={v=>change(d=>{d.name=v})}/>
  <TextField label="Conceito" value={draft.concept} maxLength={1000} onChange={v=>change(d=>{d.concept=v})}/>
  <div className="sheet-pair"><SelectField label="Classe" value={s.identity.class?.id??''} onChange={v=>identity('class',{id:v||'manual',label:CLASSES[v]??v,version:'manual-1'})}><option value="">Não definida</option>{Object.entries(CLASSES).map(([id,name])=><option key={id} value={id}>{name}</option>)}{s.identity.class&&!CLASSES[s.identity.class.id]&&<option value={s.identity.class.id}>{s.identity.class.label||s.identity.class.id}</option>}</SelectField><NumberField label="NEX (%)" value={s.identity.nex} min={0} max={100} onChange={v=>identity('nex',v)}/></div>
  <details><summary>Identidade e origem</summary><TextField label="Classe personalizada / nome" value={s.identity.class?.label} maxLength={120} onChange={v=>identity('class',{id:s.identity.class?.id||'manual',label:v,version:s.identity.class?.version||'manual-1'})}/>
  <OriginEditor sheet={s} change={change}/><div className="sheet-pair"><TextField label="Trilha" value={s.identity.path?.label??s.identity.path?.id} maxLength={120} onChange={v=>reference('path',v)}/></div>
  <div className="sheet-pair"><TextField label="Patente" value={s.identity.rank} onChange={v=>identity('rank',v)}/><SelectField label="Afinidade" value={s.identity.affinity??''} onChange={v=>change(d=>{if(v)d.sheet_data.identity.affinity=v;else delete d.sheet_data.identity.affinity})}><option value="">Não definida</option>{['realidade','morte','sangue','conhecimento','energia','medo'].map(e=><option key={e} value={e}>{e}</option>)}</SelectField></div>
 </details></section>
}
export function AttributePanel({sheet,change,instances=[]}) {
 return <section className="sheet-section"><h2>Atributos</h2><div className="attribute-grid">{ATTRIBUTES.map(([key,abbr,name])=><div key={key} title={name}>
  <NumberField label={abbr} value={sheet.attributes[key]?.base} step={1} onChange={v=>change(d=>{d.sheet_data.attributes[key]={...d.sheet_data.attributes[key],base:v,modifiers:d.sheet_data.attributes[key]?.modifiers??[]}})}/>
  <span className="effective-value" aria-label={`${name} efetivo`}>{effectiveAttribute(sheet,key,instances)??'—'}</span>
 </div>)}</div><details><summary>Ajustes manuais de atributos</summary>{ATTRIBUTES.map(([key,,name])=><NumberField key={key} label={name} value={sheet.modules.attribute_adjustments?.[key]??0} onChange={v=>change(d=>moduleValue(d.sheet_data,'attribute_adjustments',{[key]:v??0}))}/>)}<p className="hint">Base, ajuste e efeitos aplicáveis são calculados sem alterar o valor-base.</p></details></section>
}
