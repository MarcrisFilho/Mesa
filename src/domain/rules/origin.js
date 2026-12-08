// Small, explicit origin configuration. Does not execute generic legacy effects.
export function originData(sheet) {
  return sheet.modules?.origin_v1 ?? {}
}
export function originTraining(sheet, skill) {
  const origin = originData(sheet)
  return [origin.skill_1, origin.skill_2].includes(skill.id)
}
export function originEffects(sheet) {
  const raw = originData(sheet).effects
  if (!raw) return []
  let values
  try {
    values = JSON.parse(raw)
  } catch {
    throw new Error('Configuração mecânica da origem inválida.')
  }
  if (
    !Array.isArray(values) ||
    values.length > 10 ||
    values.some(
      e =>
        !e ||
        typeof e.id !== 'string' ||
        !['skill', 'attribute_test', 'melee_damage'].includes(e.kind) ||
        typeof e.target !== 'string' ||
        !Number.isFinite(e.value) ||
        Math.abs(e.value) > 1000 ||
        typeof e.context !== 'string' ||
        e.context.length > 120
    )
  )
    throw new Error('Revise os modificadores da origem (até 10, valores de −1000 a 1000).')
  if (new Set(values.map(e => e.id)).size !== values.length)
    throw new Error('Modificadores da origem com identificadores repetidos.')
  return values
}
export function applicableOriginEffects(sheet, skill) {
  return originEffects(sheet).filter(
    e => (e.kind === 'skill' && e.target === skill.id) || (e.kind === 'attribute_test' && e.target === skill.attribute)
  )
}
export function originBonuses(sheet, skill, contexts = []) {
  return applicableOriginEffects(sheet, skill).filter(e => !e.context || contexts.includes(e.id))
}
