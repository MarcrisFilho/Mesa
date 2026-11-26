import {useRef,useState} from 'react'
import {errorMessage} from '../../lib/utils'
import {ConditionMarks} from '../encounters/EncounterUI'

const values=card=>({
 current:card.pv_current==null?'':String(card.pv_current),
 max:card.pv_max==null?'':String(card.pv_max),
 conditions:(card.conditions??[]).map(condition=>condition.label??condition.id).join('\n')
})
const number=raw=>raw.trim()===''?null:Number(raw)

export default function CreatureInstanceResources({instance,onSave}){
 const [draft,setDraft]=useState(null),[saving,setSaving]=useState(false),[error,setError]=useState('')
 const lock=useRef(false)
 const form=draft??values(instance)

 async function save(next,revision){
  if(lock.current)return
  const current=number(next.current),max=number(next.max)
  const conditions=next.conditions.split('\n').map(label=>label.trim()).filter(Boolean)
  if([current,max].some(value=>value!==null&&(!Number.isInteger(value)||value<0||value>1000000))||
    current!==null&&max!==null&&current>max||conditions.length>100||conditions.some(label=>label.length>120)){
   setError('Confira os limites de PV e use uma linha por condição, com até 120 caracteres.')
   return
  }
  lock.current=true;setError('');setSaving(true)
  try{await onSave({revision,current,max,conditions});setDraft(null)}
  catch(cause){setError(errorMessage(cause))}
  finally{setSaving(false);lock.current=false}
 }
 function change(key,value){setDraft(previous=>({...values(instance),revision:instance.instance_revision,...previous,[key]:value}))}
 return <section className="creature-instance" aria-label="Recursos da instância">
  <div className="creature-hp"><span>PV {instance.pv_current??'—'} / {instance.pv_max??'—'}</span>
   {[-5,-1,1,5].map(delta=><button type="button" key={delta} disabled={saving||Boolean(draft)||instance.pv_current==null||instance.pv_max==null}
    aria-label={`${delta>0?'Adicionar':'Remover'} ${Math.abs(delta)} PV`} onClick={()=>{
     const current=Math.max(0,Math.min(Number(instance.pv_max),Number(instance.pv_current)+delta))
     void save({...values(instance),current:String(current)},instance.instance_revision)
    }}>{delta>0?'+':''}{delta}</button>)}
   {saving&&<small className="status-saving" role="status">Salvando…</small>}
  </div>
  <ConditionMarks conditions={instance.conditions}/>
  <details><summary>Editar PV e condições da instância</summary>
   <div className="creature-form-grid">
    <label>PV atual<input className="form-control" type="number" min="0" max="1000000" step="1"
     value={form.current} onChange={event=>change('current',event.target.value)}/></label>
    <label>PV máximo<input className="form-control" type="number" min="0" max="1000000" step="1"
     value={form.max} onChange={event=>change('max',event.target.value)}/></label>
   </div>
   <label>Condições ativas (uma por linha)<textarea className="form-control" rows={3}
    value={form.conditions} onChange={event=>change('conditions',event.target.value)}/></label>
   <div className="btn-row"><button type="button" className="btn btn-outline" disabled={!draft||saving}
    onClick={()=>{setDraft(null);setError('')}}>Descartar alterações</button>
    <button type="button" className="btn btn-accent" disabled={!draft||saving}
     onClick={()=>void save(form,draft.revision)}>Salvar recursos</button></div>
  </details>
  {draft&&<span data-unsaved-content="true" hidden/>}
  {error&&<p className="notice notice-error" role="alert">{error}</p>}
 </section>
}
