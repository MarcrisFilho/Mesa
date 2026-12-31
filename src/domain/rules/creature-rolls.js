// Rolagens da ameaça: a prévia da bandeja e a Edge Function `dice-roll` usam estas mesmas contas.
import {parseDiceExpression} from '../dice/engine.js'
import {CREATURE_ATTRIBUTES, CREATURE_TESTS} from './creature-sheet.js'
import {ATTRIBUTES} from './registry.js'
import {attributeTestProfile, creatureSkillProfile} from './test-profile.js'

const MAX_COUNT = 100

/**
 * Margem e multiplicador escritos na ficha ("19/x2", "19-20/x3", "x3", "18"). Em branco vale 20/x2.
 * Devolve null quando a ficha diz que o ataque não tem crítico.
 */
export function creatureCritical(text) {
  const value = String(text ?? '')
    .trim()
    .toLowerCase()
    .replaceAll('×', 'x')
  if (/^(n[ãa]o|nenhum|sem)\b/.test(value)) return null
  // Só o começo do texto conta: em "19/x2 + 2d6", o 2d6 não é margem.
  const margin = Number(/^(\d{2})(?!\d)/.exec(value)?.[1] ?? /^(\d)(?=\s*(?:[/-]|$))/.exec(value)?.[1])
  const times = Number(/x\s*(\d{1,2})/.exec(value)?.[1] ?? /^(\d)\s*x|\/\s*(\d)$/.exec(value)?.slice(1).find(Boolean))
  return {
    threshold: margin >= 2 && margin <= 20 ? margin : 20,
    multiplier: times >= 2 && times <= 10 ? times : 2,
  }
}

/** Ataque pelo ID ou, em fichas antigas sem ID, pela posição. */
export function creatureAttack(creature, id) {
  if (typeof id !== 'string' || !id) return null
  return (
    creature.attacks.find(item => item.id === id) ??
    (/^\d{1,2}$/.test(id) ? (creature.attacks[Number(id)] ?? null) : null)
  )
}

/** Margem que vale para este teste. Só o d20 tem crítico. */
export const creatureAttackCritical = attack => (attack.sides === 20 ? creatureCritical(attack.critical) : null)

/** O crítico multiplica os dados; os valores fixos entram uma vez, como no ataque dos jogadores. */
export const creatureDamageTerms = (attack, multiplier = 1) =>
  parseDiceExpression(attack.damage).map(term =>
    term.kind === 'dice' ? {...term, count: Math.min(MAX_COUNT, term.count * multiplier)} : term
  )

const test = (label, terms, selection, bonus) => ({key: 'test', label, terms, selection, bonus})

export function creatureAttributePlan(creature, key) {
  if (!CREATURE_ATTRIBUTES.includes(key) || !ATTRIBUTES.some(([, short]) => short.toLowerCase() === key))
    throw Error('Atributo indisponível.')
  const {expression, selection} = attributeTestProfile(creature.attributes[key], 100)
  return {groups: [test('Teste', expression, selection, 0)], notes: []}
}

const testGroup = (label, creature, config) => {
  const {expression, selection, bonus} = creatureSkillProfile(creature, config)
  return test(label, expression, selection, bonus)
}

export function creatureSkillPlan(creature, name) {
  const config = CREATURE_TESTS.includes(name)
    ? creature.tests[name]
    : creature.extraSkills.find(item => item.name === name)
  if (!config) throw Error('Perícia indisponível.')
  return {groups: [testGroup('Teste', creature, config)], notes: []}
}

const damageGroup = (attack, multiplier) => test('Dano', creatureDamageTerms(attack, multiplier), 'all', 0)

export function creatureDamagePlan(creature, id) {
  const attack = creatureAttack(creature, id)
  if (!attack?.damage) throw Error('Dano deste ataque não configurado.')
  return {groups: [damageGroup(attack, 1)], notes: []}
}

/** Primeiro só o acerto. `follow` traz os dados que o resultado libera: o dano comum e o do crítico. */
export function creatureAttackPlan(creature, id) {
  const attack = creatureAttack(creature, id)
  if (!attack) throw Error('Ataque indisponível.')
  const critical = creatureAttackCritical(attack)
  return {
    groups: [testGroup('Acerto', creature, attack)],
    follow: attack.damage
      ? {normal: [damageGroup(attack, 1)], critical: [damageGroup(attack, critical?.multiplier ?? 1)]}
      : null,
    notes: critical ? [`Crítico com ${critical.threshold} ou mais no dado · dano ×${critical.multiplier}`] : [],
  }
}
