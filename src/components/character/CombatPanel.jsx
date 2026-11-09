import { useMemo, useRef, useState } from 'react'
import { Dices, Plus, Settings2, Swords, Trash2 } from 'lucide-react'
import { combatIndicators } from './combat-indicators.js'
import { attackSkillId, combatAttacks, findCombatAttack, nextCriticalState } from '../../domain/rules/combat-attacks.js'
import { collectEffectSources, effectContext } from '../../domain/effects/sources.js'
import { resolveEffects } from '../../domain/effects/engine.js'
import { CheckField, NumberField, SelectField, TextField, moduleValue } from './Fields'

const damageLabel = attack => attack.damage?.map(d => `${d.count}d${d.sides}${d.modifier ? `${d.modifier > 0 ? '+' : ''}${d.modifier}` : ''}`).join(' + ') || 'Dano manual'

export default function CombatPanel({ sheet, change, instances = [], client, target, campaignId, beforeRoll, onRoll }) {
 const values = useMemo(()=>combatIndicators(sheet, instances),[sheet,instances])
 const attacks = useMemo(()=>[...combatAttacks(sheet, instances), ...(sheet.combat.attacks ?? []).map(attack => findCombatAttack(sheet, instances, attack.id))],[sheet,instances])
 const sources=useMemo(()=>collectEffectSources(sheet,instances),[sheet,instances]),context=effectContext(sheet)
 const modifiers=useMemo(()=>Object.fromEntries(attacks.map(attack=>{
  const attackContext=effectContext(sheet,{tags:attack.kind?[attack.kind]:[],triggers:attack.kind?[attack.kind]:[]})
  return [attack.id,{hit:attack.kind?resolveEffects({base:0,target:{kind:'attack',key:attack.kind},rules:sheet.rules,sources,context:attackContext}).value:0,
   damage:attack.kind?resolveEffects({base:0,target:{kind:'damage',key:attack.kind},rules:sheet.rules,sources,context:attackContext}).value:0}]
 })),[attacks,sheet,sources])
 const derived=(kind,key,base)=>typeof base==='number'?resolveEffects({base,target:{kind,key},rules:sheet.rules,sources,context}).value:null
 const [pending, setPending] = useState({}), [rolling, setRolling] = useState(''), [error, setError] = useState('')
 const command = useRef({})
 const set = (key, value) => change(d => { d.sheet_data.combat[key] = value })
 async function roll(type, attack) {
  if (rolling) return
  const key = attack.id, source = type === 'damage' ? pending[key] : null
  if (type === 'attack') {
   setPending(previous => nextCriticalState(previous, 'attack', key))
   delete command.current[key]
  }
  const commandId = type === 'damage' && command.current[key] ? command.current[key] : crypto.randomUUID()
  if (type === 'damage') command.current[key] = commandId
  setRolling(`${type}:${key}`); setError(''); onRoll?.({ pending: true, name: attack.name, type })
  try {
   await beforeRoll?.()
   const body = { command_id: commandId, type, ...target, campaign_id: campaignId ?? undefined, visibility: campaignId ? 'campaign' : 'personal', attack_id: key }
   if (type === 'attack') body.skill_id = attackSkillId(sheet, attack)
   if (source) body.critical_attack_roll_id = source.id
   const { data, error: invokeError } = await client.functions.invoke('dice-roll', { body })
   if (invokeError) throw invokeError
   if (!data?.result) throw Error('Resultado não confirmado. Consulte o histórico antes de repetir.')
   if (type === 'attack') setPending(previous => nextCriticalState(previous, 'attack', key, data))
   else { setPending(previous => nextCriticalState(previous, 'damage', key)); delete command.current[key] }
   onRoll?.({ roll: data })
  } catch (cause) {
   const message = cause.message || 'Rolagem não confirmada. Consulte o histórico antes de repetir.'
   setError(message); onRoll?.({ error: message })
  } finally { setRolling('') }
 }
 return <section className="sheet-section combat-panel">
  <div className="section-heading-inline"><h2>Combate</h2><details className="combat-settings section-settings"><summary aria-label="Configurar defesa e proteções" title="Configurar defesa e proteções"><Settings2 size={16}/></summary><div className="section-settings-content">
   <CheckField label="Defesa automática" value={sheet.modules.combat_config?.automatic_defense} onChange={value => change(d => moduleValue(d.sheet_data, 'combat_config', { automatic_defense: value }))}/>
   <NumberField label="Defesa manual" disabled={Boolean(sheet.modules.combat_config?.automatic_defense)} value={sheet.combat.defense} onChange={value => set('defense', value)}/>
   <NumberField label="Ajuste da Defesa" value={sheet.modules.combat_config?.defense_adjustment ?? 0} onChange={value => change(d => moduleValue(d.sheet_data, 'combat_config', { defense_adjustment: value ?? 0 }))}/>
   <div className="sheet-pair"><NumberField label="Bloqueio manual" value={sheet.combat.block} min={0} onChange={value => set('block', value)}/><NumberField label="Esquiva manual" value={sheet.combat.dodge} min={0} onChange={value => set('dodge', value)}/></div>
   <NumberField label="Deslocamento (m)" value={sheet.combat.movement} min={0} onChange={value => set('movement', value)}/>{derived('movement','base',sheet.combat.movement)!=null&&<p>Deslocamento efetivo: {derived('movement','base',sheet.combat.movement)} m</p>}
   <TextField multiline label="Proteções" value={sheet.combat.protections?.join('\n')} onChange={value => set('protections', value.split('\n'))}/><TextField multiline label="Proficiências" value={sheet.combat.proficiencies?.join('\n')} onChange={value => set('proficiencies', value.split('\n'))}/>
  </div></details></div>
  <div className="combat-indicators" aria-label="Defesa e reações"><div><span>Defesa Base</span><strong>{values.base ?? '—'}</strong></div><div><span>Esquiva</span><strong>{values.dodge ?? '—'}</strong></div><div><span>Bloqueio · RD</span><strong>{values.block}</strong></div></div>
  <details className="combat-resistances"><summary>Resistências</summary>{Object.entries(sheet.combat.resistances ?? {}).map(([key, value]) => <div className="sheet-inline" key={key}><NumberField label={key} value={value} onChange={next => set('resistances', { ...sheet.combat.resistances, [key]: next ?? 0 })}/><span>Efetivo: {derived('resistance',key,value)??'—'}</span><button type="button" className="icon-action" title={`Remover resistência ${key}`} aria-label={`Remover resistência ${key}`} onClick={()=>change(d=>{delete d.sheet_data.combat.resistances[key]})}><Trash2 size={15}/></button></div>)}<button type="button" className="icon-action" title="Adicionar resistência" aria-label="Adicionar resistência" onClick={()=>{const name=window.prompt('Nome da resistência');if(name?.trim()&&!['constructor','prototype','__proto__'].includes(name.trim()))set('resistances',{...sheet.combat.resistances,[name.trim()]:0})}}><Plus size={16}/></button></details>
  <div className="section-heading-inline"><h3>Ataques</h3><button type="button" className="icon-action" title="Adicionar ataque personalizado" aria-label="Adicionar ataque personalizado" onClick={()=>change(d=>{(d.sheet_data.combat.attacks??=[]).push({id:`attack_${crypto.randomUUID().replaceAll('-','')}`,name:'Novo ataque'})})}><Plus size={17}/></button></div>{attacks.map(attack => {
   const skillId = attackSkillId(sheet, attack), critical = pending[attack.id], legacyIndex = attack.source === 'legacy' ? sheet.combat.attacks.findIndex(value => value.id === attack.id) : -1
   const hit=modifiers[attack.id]?.hit??0,damageBonus=modifiers[attack.id]?.damage??0
   return <div className="sheet-entry attack-entry" key={attack.id}><div className="attack-row"><Swords size={16} aria-hidden="true"/><strong>{attack.name}</strong><span>{damageLabel(attack)}{attack.critical && ` · ${attack.critical.threshold}/×${attack.critical.multiplier}`}{attack.range && ` · ${attack.range}`}</span>
    <button type="button" className={`icon-action dice-action ${rolling === `attack:${attack.id}` ? 'is-rolling' : ''}`} title="Rolar ataque" aria-label={`Rolar ataque ${attack.name}`} disabled={Boolean(rolling) || !attack.kind || !skillId} onClick={() => roll('attack', attack)}><Dices size={17}/></button>
    <button type="button" className={`icon-action ${critical ? 'critical-ready' : ''} ${rolling === `damage:${attack.id}` ? 'is-rolling' : ''}`} title={critical ? 'Rolar dano crítico' : 'Rolar dano'} aria-label={`Rolar dano ${attack.name}${critical ? ' crítico' : ''}`} disabled={Boolean(rolling) || !attack.kind || !attack.damage?.length} onClick={() => roll('damage', attack)}><Swords size={17}/></button></div>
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
