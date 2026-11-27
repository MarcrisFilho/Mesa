import { useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import DiceGlyph from './DiceGlyph.jsx'
import WeaponIcon from './WeaponIcon.jsx'
import { Plus, Settings2, Swords, Trash2 } from 'lucide-react'
import { attackSkillId, combatAttacks, findCombatAttack } from '../../domain/rules/combat-attacks.js'
import { collectEffectSources, effectContext } from '../../domain/effects/sources.js'
import { resolveEffects } from '../../domain/effects/engine.js'
import { NumberField, SelectField, TextField, moduleValue } from './Fields'
import { beginRollTrace } from '../../lib/roll-latency.js'

const damageLabel = attack => attack.damage?.map(d => `${d.count}d${d.sides}${d.modifier ? `${d.modifier > 0 ? '+' : ''}${d.modifier}` : ''}`).join(' + ') || 'Dano manual'

export default function CombatPanel({ sheet, calculationKey=sheet, change, instances = [], client, target, campaignId, beforeRoll, onRoll }) {
 const attacks = useMemo(()=>[...combatAttacks(sheet, instances), ...(sheet.combat.attacks ?? []).map(attack => findCombatAttack(sheet, instances, attack.id))],[calculationKey])
 const snapshots=useMemo(()=>new Map(instances.filter(row=>row?.data?.snapshot?.type==='weapon')
  .map(row=>[row.id,row.data.snapshot])),[instances])
 const sources=useMemo(()=>collectEffectSources(sheet,instances),[calculationKey])
 const modifiers=useMemo(()=>Object.fromEntries(attacks.map(attack=>{
  const attackContext=effectContext(sheet,{tags:attack.kind?[attack.kind]:[],triggers:attack.kind?[attack.kind]:[]})
  return [attack.id,{hit:attack.kind?resolveEffects({base:0,target:{kind:'attack',key:attack.kind},rules:sheet.rules,sources,context:attackContext}).value:0,
   damage:attack.kind?resolveEffects({base:0,target:{kind:'damage',key:attack.kind},rules:sheet.rules,sources,context:attackContext}).value:0}]
 })),[attacks,calculationKey,sources])
 const [rolling, setRolling] = useState(''), [error, setError] = useState('')
 const command = useRef({}),rollLock=useRef(false)
 async function roll(type, attack) {
  if (rollLock.current) return
  rollLock.current=true
  const key = attack.id,commandKey=`${type}:${key}`
  const commandId = command.current[commandKey] ?? crypto.randomUUID()
  command.current[commandKey] = commandId
  const trace=beginRollTrace(commandId)
  flushSync(()=>{setRolling(`${type}:${key}`);setError('');onRoll?.({ pending: true, name: attack.name, type })})
  trace.visual()
  try {
   await beforeRoll?.()
   const body = { command_id: commandId, type, ...target, campaign_id: campaignId ?? undefined, visibility: campaignId ? 'campaign' : 'personal', attack_id: key }
   if (type === 'attack') {body.skill_id = attackSkillId(sheet, attack);body.include_damage=true}
   trace.request()
   const { data, error: invokeError, response } = await client.functions.invoke('dice-roll', { body })
   trace.confirmed(response)
   if (invokeError) throw invokeError
   if (!data?.result) throw Error('Resultado não confirmado. Consulte o histórico antes de repetir.')
   delete command.current[commandKey]
   flushSync(()=>onRoll?.({ roll: data }));trace.rendered()
  } catch (cause) {
   const message = cause.message || 'Rolagem não confirmada. Consulte o histórico antes de repetir.'
   setError(message); onRoll?.({ error: message })
  } finally { setRolling('');rollLock.current=false }
 }
 return <section className="sheet-section combat-panel">
  <h2>Combate</h2>
  <div className="section-heading-inline"><h3>Ataques</h3><button type="button" className="icon-action" title="Adicionar ataque personalizado" aria-label="Adicionar ataque personalizado" onClick={()=>change(d=>{(d.sheet_data.combat.attacks??=[]).push({id:`attack_${crypto.randomUUID().replaceAll('-','')}`,name:'Novo ataque'})})}><Plus size={17}/></button></div>{attacks.map(attack => {
   const skillId = attackSkillId(sheet, attack), legacyIndex = attack.source === 'legacy' ? sheet.combat.attacks.findIndex(value => value.id === attack.id) : -1
   const hit=modifiers[attack.id]?.hit??0,damageBonus=modifiers[attack.id]?.damage??0
   return <div className="sheet-entry attack-entry" key={attack.id}><div className="attack-row"><div className="attack-emblem" aria-hidden="true"><WeaponIcon attack={attack} snapshot={snapshots.get(attack.instanceId)}/></div><div className="attack-identity"><strong>{attack.source==='unarmed'?'Ataque Desarmado':attack.name}</strong><small>{attack.kind==='melee'?'Corpo a corpo':attack.kind==='ranged'?'À distância':'Personalizado'}{attack.damage_type&&` · ${attack.damage_type}`}{attack.range&&` · ${attack.range}`}</small></div><div className="attack-stat"><small>Dano</small><strong>{damageLabel(attack)}</strong></div><div className="attack-stat"><small>Crítico</small><strong>{attack.critical?`${attack.critical.threshold} / ×${attack.critical.multiplier}`:'—'}</strong></div>
    <button type="button" className={`attack-button attack-hit dice-action ${rolling === `attack:${attack.id}` ? 'is-rolling' : ''}`} title="Rolar ataque e dano" aria-label={`Rolar ataque e dano de ${attack.name}`} disabled={Boolean(rolling) || !attack.kind || !skillId || !attack.damage?.length} onClick={() => roll('attack', attack)}><DiceGlyph sides={20} size={17}/> Atacar</button>
    <button type="button" className={`attack-button attack-damage ${rolling === `damage:${attack.id}` ? 'is-rolling' : ''}`} title="Rolar dano avulso" aria-label={`Rolar dano avulso de ${attack.name}`} disabled={Boolean(rolling) || !attack.kind || !attack.damage?.length} onClick={() => roll('damage', attack)}><Swords size={17}/> Dano</button></div>
    {(hit!==0||damageBonus!==0)&&<p className="hint">Acerto {hit>=0?'+':''}{hit} · Dano {damageBonus>=0?'+':''}{damageBonus}</p>}
    {attack.forms && <p className="hint">{attack.selectedForm ? `Forma: ${attack.selectedForm.replaceAll('_', ' ')}` : 'Selecione a forma de uso no Inventário para rolar o dano.'}</p>}
    {attack.source === 'inventory' && <details className="attack-settings"><summary aria-label={`Configurar ataque ${attack.name}`} title="Configurar ataque"><Settings2 size={15}/></summary><div className="attack-fields"><SelectField label="Tipo de ataque" value={sheet.modules.attack_context_v1?.[attack.id] ?? ''} onChange={value => change(d => { if(value)moduleValue(d.sheet_data, 'attack_context_v1', { [attack.id]: value });else delete d.sheet_data.modules.attack_context_v1?.[attack.id] })}><option value="">Padrão do item</option><option value="melee">Corpo a corpo</option><option value="ranged">À distância</option></SelectField><SelectField label="Perícia do ataque" value={sheet.modules.attack_skill_v1?.[attack.id] ?? ''} onChange={value => change(d => { if(value)moduleValue(d.sheet_data, 'attack_skill_v1', { [attack.id]: value });else delete d.sheet_data.modules.attack_skill_v1?.[attack.id] })}><option value="">Padrão</option>{sheet.skills.map(skill => <option key={skill.id} value={skill.id}>{skill.name}</option>)}</SelectField></div></details>}
    {legacyIndex >= 0 && <details className="attack-settings"><summary aria-label={`Editar ataque antigo ${attack.name}`} title="Ataque antigo"><Settings2 size={15}/></summary><div className="attack-fields"><TextField label="Nome" value={attack.name} onChange={value => change(d => { d.sheet_data.combat.attacks[legacyIndex].name = value })}/><TextField label="Alcance" value={attack.range} onChange={value => change(d => { d.sheet_data.combat.attacks[legacyIndex].range = value })}/><TextField label="Tipo de dano" value={attack.damage_type} onChange={value => change(d => { d.sheet_data.combat.attacks[legacyIndex].damage_type = value })}/><SelectField label="Contexto" value={attack.kind ?? ''} onChange={value => change(d => moduleValue(d.sheet_data, 'attack_context_v1', { [attack.id]: value }))}><option value="">Manual</option><option value="melee">Corpo a corpo</option><option value="ranged">À distância</option></SelectField><SelectField label="Perícia" value={sheet.modules.attack_skill_v1?.[attack.id] ?? ''} onChange={value => change(d => { if(value)moduleValue(d.sheet_data,'attack_skill_v1',{[attack.id]:value});else delete d.sheet_data.modules.attack_skill_v1?.[attack.id] })}><option value="">Padrão</option>{sheet.skills.map(skill => <option key={skill.id} value={skill.id}>{skill.name}</option>)}</SelectField>
     {(attack.damage??[]).map((die,index)=><div className="sheet-triple" key={index}><NumberField label="Dados" min={1} max={100} value={die.count} onChange={value=>change(d=>{d.sheet_data.combat.attacks[legacyIndex].damage[index].count=value})}/><NumberField label="Faces" min={2} max={1000} value={die.sides} onChange={value=>change(d=>{d.sheet_data.combat.attacks[legacyIndex].damage[index].sides=value})}/><NumberField label="Ajuste" value={die.modifier} onChange={value=>change(d=>{d.sheet_data.combat.attacks[legacyIndex].damage[index].modifier=value??0})}/></div>)}
     <div className="sheet-pair"><NumberField label="Margem de crítico" min={2} max={20} value={sheet.combat.attacks[legacyIndex]?.critical?.threshold} onChange={value=>change(d=>{d.sheet_data.combat.attacks[legacyIndex].critical={...d.sheet_data.combat.attacks[legacyIndex].critical,threshold:value}})}/><NumberField label="Multiplicador de crítico" min={2} max={10} value={sheet.combat.attacks[legacyIndex]?.critical?.multiplier} onChange={value=>change(d=>{d.sheet_data.combat.attacks[legacyIndex].critical={...d.sheet_data.combat.attacks[legacyIndex].critical,multiplier:value}})}/></div>
     <div className="btn-row"><button type="button" className="icon-action" title="Adicionar dados de dano" aria-label="Adicionar dados de dano" onClick={()=>change(d=>{(d.sheet_data.combat.attacks[legacyIndex].damage??=[]).push({count:1,sides:6,modifier:0})})}><Plus size={16}/></button><button type="button" className="icon-action" title="Remover ataque antigo" aria-label={`Remover ataque ${attack.name}`} onClick={() => change(d => { d.sheet_data.combat.attacks.splice(legacyIndex, 1) })}><Trash2 size={16}/></button></div></div></details>}
   </div>
  })}
  {error && <p role="alert" className="notice notice-error">{error}</p>}
 </section>
}
