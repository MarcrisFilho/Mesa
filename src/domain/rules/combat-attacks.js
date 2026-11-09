import { effectiveAttribute } from './character-calculations.js'

const dicePattern = /^(\d{1,3})d(\d{1,4})([+-]\d+)?$/i
const catalogOf = snapshot => {
 try { return JSON.parse(snapshot.mechanics?.extensions?.catalog_json ?? 'null') }
 catch { return null }
}
const diceFrom = value => {
 const match = dicePattern.exec(value ?? '')
 return match ? [{ count: Number(match[1]), sides: Number(match[2]), modifier: Number(match[3] ?? 0) }] : []
}

export function criticalProfile(value, fallback = {}) {
 if (typeof value === 'string') {
  const match = /^(?:(1[0-9]|20)(?:\s*\/\s*)?)?(?:x([2-9]))?$/i.exec(value.trim())
  if (match && (match[1] || match[2])) return { threshold: Number(match[1] ?? 20), multiplier: Number(match[2] ?? 2) }
 }
 const threshold = Number(fallback?.threshold ?? 20), multiplier = Number(fallback?.multiplier ?? 2)
 return { threshold: Number.isInteger(threshold) && threshold >= 2 && threshold <= 20 ? threshold : 20,
  multiplier: Number.isInteger(multiplier) && multiplier >= 2 && multiplier <= 10 ? multiplier : 2 }
}

export function combatAttacks(sheet, instances = []) {
 const weapons = instances.filter(row => row?.data?.snapshot?.type === 'weapon' && row.data.quantity > 0).map(row => {
  const snapshot = row.data.snapshot, catalog = catalogOf(snapshot), mechanics = snapshot.mechanics ?? {}
  const forms = catalog?.formas_dano, form = row.data.state?.choice_attack_form
  const damage = forms ? diceFrom(forms[form] ?? '') : diceFrom(catalog?.dano)
  const fallbackDamage = Array.isArray(mechanics.damage) ? mechanics.damage : []
  const subgroup = catalog?.subgrupo ?? ''
  const inferred = /^(corpo_a_corpo)/.test(subgroup) ? 'melee' : /^(disparo|fogo)/.test(subgroup) ? 'ranged' : null
  const override = sheet?.modules?.attack_context_v1?.[`weapon:${row.id}`]
  const kind = ['melee', 'ranged'].includes(override) ? override : inferred
  const baseDamage = damage.length ? damage : forms ? [] : fallbackDamage
  const strength = catalog && kind === 'melee' ? effectiveAttribute(sheet, 'strength', instances) : null
  const effectiveDamage = baseDamage.map((die,index) => index===0 && Number.isFinite(strength) ? { ...die, modifier:(die.modifier??0)+strength } : die)
  return { id: `weapon:${row.id}`, instanceId: row.id, name: snapshot.name, kind,
   damage: effectiveDamage,
   damage_type: mechanics.damage_type ?? catalog?.tipo_dano ?? '', range: mechanics.range ?? catalog?.alcance ?? '',
   critical: criticalProfile(catalog?.critico, mechanics.critical), category: catalog?.categoria ?? mechanics.category,
   slots: catalog?.espacos ?? mechanics.slots, forms: forms ?? null, selectedForm: form ?? '',
   source: 'inventory' }
 })
 const nex = sheet?.identity?.nex ?? 0
 const martial = sheet?.progression?.some(event => event.choices?.some(choice =>
  ['combatente_poder_artista_marcial', 'especialista_poder_artista_marcial'].includes(choice.id)))
 const unarmedSides = martial ? nex >= 70 ? 10 : nex >= 35 ? 8 : 6 : 3
 const strength = effectiveAttribute(sheet, 'strength', instances)
 const unarmed = { id: 'unarmed', name: 'Desarmado', kind: 'melee', damage: [{ count: 1, sides: unarmedSides, modifier: Number.isFinite(strength) ? strength : 0 }],
  damage_type: martial ? 'Impacto' : 'Impacto (não letal)', critical: { threshold: 20, multiplier: 2 }, source: 'unarmed' }
 return [unarmed, ...weapons]
}

export function findCombatAttack(sheet, instances, id) {
 const generated = combatAttacks(sheet, instances).find(attack => attack.id === id)
 if (generated) return generated
 const legacy = sheet?.combat?.attacks?.find(attack => attack.id === id)
 if (!legacy) return null
 const kind = sheet.modules?.attack_context_v1?.[id]
 return { ...legacy, kind, critical: criticalProfile(null, legacy.critical), source: 'legacy' }
}

export function attackSkillId(sheet, attack) {
 const configured = sheet.modules?.attack_skill_v1?.[attack.id]
 if (configured !== undefined) return configured
 const expected = attack.kind === 'melee' ? 'luta' : attack.kind === 'ranged' ? 'pontaria' : ''
 const normalize = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR')
 const matches = sheet.skills.filter(skill => normalize(skill.id) === expected || normalize(skill.name) === expected)
 return matches.length === 1 ? matches[0].id : ''
}

export function isCriticalRoll(result, attack) {
 const natural = result?.dice?.find(die => die.selected)?.value
 return Number.isInteger(natural) && natural >= attack.critical.threshold
}

export function criticalDamageTerms(dice, multiplier) {
 return dice.flatMap(entry => [
  { kind: 'dice', sign: 1, count: entry.count * multiplier, sides: entry.sides },
  { kind: 'number', value: entry.modifier ?? 0 },
 ])
}

export function nextCriticalState(previous, type, attackId, roll = null) {
 if (type === 'attack') return { ...previous, [attackId]: roll?.result?.details?.critical?.isCritical ? roll : null }
 if (type === 'damage') return { ...previous, [attackId]: null }
 return previous
}
