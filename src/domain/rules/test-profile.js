import {effectiveAttribute, skillTotal} from './character-calculations.js'
import {collectEffectSources} from '../effects/sources.js'
import {creatureTestProfile} from './creature-sheet.js'
import {equipmentTestDicePenalty} from './equipment-effects.js'

// "Vantagens" da ficha: dados extras (ou a menos) em toda rolagem de atributo.
// Não altera o atributo em si (defesa, carga e recursos continuam iguais).
export const ROLL_ADVANTAGE_LIMIT = 20
export function rollAdvantage(sheet) {
  const value = sheet?.modules?.roll_advantage_v1?.value
  return Number.isInteger(value) ? Math.max(-ROLL_ADVANTAGE_LIMIT, Math.min(ROLL_ADVANTAGE_LIMIT, value)) : 0
}
// Atributo + vantagem; 0 ou menos vira 0 (2d20, fica o menor), como o atributo 0 da regra.
export function advantagedAttribute(attribute, advantage, maximum = 20) {
  if (!advantage || !Number.isInteger(attribute)) return attribute
  return Math.max(0, Math.min(maximum, attribute + advantage))
}

export function attributeTestProfile(attribute, maximum = 20) {
  if (!Number.isInteger(attribute) || attribute < 0 || attribute > maximum)
    throw Error('Atributo inválido para a rolagem.')
  return {
    expression: [{kind: 'dice', sign: 1, count: attribute || 2, sides: 20}],
    selection: attribute === 0 ? 'lowest' : 'highest',
  }
}

export function sheetSkillProfile(
  sheet,
  skill,
  contexts,
  instances,
  sources = collectEffectSources(sheet, instances),
  attackDicePenalty = 0
) {
  const baseAttribute = effectiveAttribute(sheet, skill.attribute, instances, true, sources)
  const advantage = Number.isInteger(baseAttribute) ? rollAdvantage(sheet) : 0
  const attribute = advantagedAttribute(baseAttribute, advantage)
  const calculation = skillTotal(sheet, skill, contexts, instances, sources)
  const test = attributeTestProfile(attribute)
  const dicePenalty = equipmentTestDicePenalty(sheet, instances, skill, contexts) + attackDicePenalty
  if (dicePenalty) {
    const remaining = attribute - dicePenalty
    test.expression[0].count = remaining > 0 ? remaining : Math.max(2, attribute + dicePenalty)
    test.selection = remaining > 0 ? 'highest' : 'lowest'
  }
  return {...test, bonus: calculation.total, attribute, baseAttribute, advantage, calculation, dicePenalty}
}

export function creatureSkillProfile(creature, config) {
  const profile = creatureTestProfile(config, creature.attributes)
  return {
    ...profile,
    expression: [{kind: 'dice', sign: 1, count: profile.count, sides: profile.sides}],
    bonus: profile.bonus + profile.modifier,
    skillBase: profile.bonus,
  }
}
