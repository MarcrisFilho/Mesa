import { CLASS_RESOURCES, RESOURCE_RULE, TRAINING } from './registry.js'
import { originTraining,originBonuses } from './origin.js'
export const LIMIT = 1000000000
export function finite(value) { return typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= LIMIT }
export function parseNumber(text, { nullable=true, min=-LIMIT, max=LIMIT }={}) {
 if (text === '' && nullable) return null
 if (typeof text !== 'number' && (typeof text !== 'string' || !text.trim())) throw new Error('Informe um número válido.')
 const value=Number(text)
 if (!finite(value) || value<min || value>max) throw new Error(`Valor fora do intervalo ${min} a ${max}.`)
 return value
}
export const editorOptions = sheet => sheet.modules?.mesa_editor_v1 ?? {}
export function effectiveAttribute(sheet,key) {
 const base=sheet.attributes?.[key]?.base
 if (!finite(base)) return null
 const adjustment=sheet.modules?.attribute_adjustments?.[key] ?? 0
 return finite(adjustment) && finite(base+adjustment) ? base+adjustment : null
}
export function progressionSteps(sheet) {
 const options=editorOptions(sheet)
 if (options.progression_mode === 'level') return Number.isInteger(options.level) && options.level>=1 ? options.level : null
 if (options.progression_mode === 'manual') return Number.isInteger(options.steps) && options.steps>=1 ? options.steps : null
 const nex=sheet.identity?.nex
 // Public sources do not certify NEX 0/99 or supplementary exceptions: no extrapolation.
 return finite(nex) && nex>=5 && nex<=95 && nex%5===0 ? nex/5 : null
}
export function calculateResource(sheet,key) {
 const resource=sheet.resources?.[key] ?? {current:null,max:null}
 const options=editorOptions(sheet), config=sheet.modules?.[`resource_${key}`] ?? {}
 const adjustment=config.adjustment ?? 0
 const steps=progressionSteps(sheet)
 let initial=Object.hasOwn(config,'manual_base') ? config.manual_base : resource.max, growth=0, attribute=0, reason='', mode=config.mode ?? 'manual'
 if (mode==='automatic') {
  const rule=CLASS_RESOURCES[sheet.identity?.class?.id]?.[key]
  if (options.resource_rules!==RESOURCE_RULE.id || !['nex',undefined].includes(options.progression_mode) || !rule || steps===null) {
   reason='Sem fórmula verificada para esta classe, progressão ou versão. Selecione o modo manual.'; initial=null
  } else {
   const value=rule[2] ? effectiveAttribute(sheet,rule[2]) : 0
   if (value===null) { initial=null; reason='Preencha o atributo utilizado no cálculo.' }
   else { initial=rule[0]; growth=(steps-1)*rule[1]; attribute=steps*value }
  }
 } else if (mode==='custom') {
  const value=config.attribute ? effectiveAttribute(sheet,config.attribute) : 0
  if (steps===null || !finite(config.initial) || !finite(config.gain) || value===null) { initial=null; reason='Configure início, ganho, progressão e atributo da fórmula personalizada.' }
  else { initial=config.initial; growth=(steps-1)*config.gain; attribute=value*(config.attribute_per_step ? steps : 1) }
 }
 const calculated=finite(initial) && finite(growth) && finite(attribute) ? initial+growth+attribute : null
 const effective=calculated!==null && finite(adjustment) && finite(calculated+adjustment) && calculated+adjustment>=0 ? calculated+adjustment : null
 if(effective===null && !reason) reason='Máximo não configurado ou inválido.'
 return { mode,initial,growth,attribute,adjustment,calculated,effective,steps,reason,current:resource.current,temporary:resource.temporary ?? null }
}
export function changeCurrent(sheet,key,amount,{absolute=false}={}) {
 if(!finite(amount)) throw new Error('Quantidade inválida.')
 const resource=sheet.resources[key], config=sheet.modules?.[`resource_${key}`] ?? {}
 if(!absolute && !finite(resource.current)) throw new Error('Defina o valor atual antes de aplicar uma alteração.')
 let current=absolute ? amount : resource.current+amount
 if(!config.allow_negative) current=Math.max(0,current)
 const max=calculateResource(sheet,key).effective
 if(config.limit_current && max!==null) current=Math.min(max,current)
 if(!finite(current)) throw new Error('Resultado inválido.')
 return {...sheet,resources:{...sheet.resources,[key]:{...resource,current}}}
}
export function materializeResources(sheet) {
 const result=structuredClone(sheet)
 for(const [key,resource] of Object.entries(result.resources)) {
  if((result.modules?.[`resource_${key}`]?.mode??'manual')==='manual' && result.modules?.[`resource_${key}`]?.manual_base===undefined) {
   result.modules[`resource_${key}`]={...result.modules[`resource_${key}`],manual_base:resource.max}
  }
  const calc=calculateResource(result,key), config=result.modules?.[`resource_${key}`] ?? {}
  if(calc.reason && (config.mode==='automatic' || config.mode==='custom')) throw new Error(`${resource.label || key}: ${calc.reason}`)
  if(calc.effective===null && config.manual_base!=null) throw new Error(`${key}: máximo inválido.`)
  resource.max=calc.effective
  // Current is never increased by recalculation. Clamp only by explicit opt-in.
  if(config.limit_current && finite(resource.current) && calc.effective!==null) resource.current=Math.min(resource.current,calc.effective)
 }
 return result
}
export function skillTotal(sheet,skill,contexts=[]) {
 const configured=editorOptions(sheet).skill_rules==='community-training-2026-11' ? TRAINING[skill.training]?.[1] ?? 0 : 0
 const training=originTraining(sheet,skill)?Math.max(5,configured):configured
 const manual=sheet.modules?.skill_adjustments?.[skill.id] ?? 0
 const sources=originBonuses(sheet,skill,contexts),origin=sources.reduce((sum,e)=>sum+e.value,0)
 return {training,manual,origin,sources,total:training+skill.bonus+manual+origin-skill.penalty}
}
export function defense(sheet) {
 const config=sheet.modules?.combat_config ?? {}, base=config.automatic_defense ? 10 : sheet.combat.defense
 const attribute=config.automatic_defense ? effectiveAttribute(sheet,'agility') : 0
 const adjustment=config.defense_adjustment ?? 0
 return {base,attribute,adjustment,total:finite(base)&&finite(attribute)&&finite(adjustment)?base+attribute+adjustment:null}
}
