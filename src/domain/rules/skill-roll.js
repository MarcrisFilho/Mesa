import {effectiveAttribute, skillTotal, finite} from './character-calculations.js'
export const ROLL_RULE = 'mesa-d20-pool-v1'
// Unbiased Web Crypto sampling: values beyond a multiple of 20 are rejected.
export function randomD20(fill = buffer => globalThis.crypto.getRandomValues(buffer)) {
  if (!globalThis.crypto?.getRandomValues) throw new Error('Aleatoriedade segura indisponível neste navegador.')
  const buffer = new Uint32Array(1),
    limit = 4294967280
  do {
    fill(buffer)
  } while (buffer[0] >= limit)
  return (buffer[0] % 20) + 1
}
export function rollSkill(
  sheet,
  skill,
  {contexts = [], instances = [], d20 = randomD20, now = () => new Date().toISOString()} = {}
) {
  const attribute = effectiveAttribute(sheet, skill.attribute, instances),
    calc = skillTotal(sheet, skill, contexts, instances)
  if (!Number.isInteger(attribute) || attribute < 0 || attribute > 20)
    throw new Error('Para rolar, configure o atributo efetivo inteiro entre 0 e 20.')
  if (!finite(calc.total)) throw new Error('Revise os bônus e penalidades antes de rolar.')
  const dice = Array.from({length: attribute === 0 ? 2 : attribute}, () => d20())
  if (dice.some(v => !Number.isInteger(v) || v < 1 || v > 20)) throw new Error('Resultado de dado inválido.')
  const selected = attribute === 0 ? Math.min(...dice) : Math.max(...dice)
  return {
    id: crypto.randomUUID(),
    rule: ROLL_RULE,
    at: now(),
    skillId: skill.id,
    name: skill.name,
    attributeKey: skill.attribute,
    attribute,
    attributeBonus: 0,
    dice,
    selected,
    selection: attribute === 0 ? 'menor' : 'maior',
    training: calc.training,
    base: skill.bonus,
    manual: calc.manual,
    origin: calc.origin,
    sources: structuredClone(calc.sources),
    resolution: structuredClone(calc.resolution),
    penalty: skill.penalty,
    total: selected + calc.total,
  }
}
