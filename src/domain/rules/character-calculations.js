import {CLASS_RESOURCES, RESOURCE_RULE, TRAINING} from './registry.js'
import {originTraining} from './origin.js'
import {officialInitialResource, officialResourceBonus} from './official-origin.js'
import {collectEffectSources, effectContext} from '../effects/sources.js'
import {resolveEffects} from '../effects/engine.js'
import {isValidNex, getNexIndex} from './progression.js'
import {survivorSpecializationBonus} from './survivor-specialization.js'
import {sheetOverride} from './sheet-overrides.js'
export const LIMIT = 1000000000
export function finite(value) {
  return typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= LIMIT
}
export function parseNumber(text, {nullable = true, min = -LIMIT, max = LIMIT} = {}) {
  if (text === '' && nullable) return null
  if (typeof text !== 'number' && (typeof text !== 'string' || !text.trim()))
    throw new Error('Informe um número válido.')
  const value = Number(text)
  if (!finite(value) || value < min || value > max) throw new Error(`Valor fora do intervalo ${min} a ${max}.`)
  return value
}
export const editorOptions = sheet => sheet.modules?.mesa_editor_v1 ?? {}
export function attributeBreakdown(sheet, key, instances = [], includeEffects = true, sourceCache = null) {
  const base = sheet.attributes?.[key]?.base
  const adjustment = sheet.modules?.attribute_adjustments?.[key] ?? 0
  if (!finite(base) || !finite(adjustment) || !finite(base + adjustment))
    return {base, adjustment, effective: null, applied: []}
  if (!includeEffects) return {base, adjustment, effective: base + adjustment, applied: []}
  const resolved = resolveEffects({
    base: base + adjustment,
    target: {kind: 'attribute', key},
    rules: sheet.rules,
    sources: sourceCache ?? collectEffectSources(sheet, instances),
    context: effectContext(sheet),
  })
  return {base, adjustment, effective: resolved.value, applied: resolved.applied}
}
export function effectiveAttribute(sheet, key, instances = [], includeEffects = true, sourceCache = null) {
  return attributeBreakdown(sheet, key, instances, includeEffects, sourceCache).effective
}
export function progressionSteps(sheet) {
  const options = editorOptions(sheet)
  if (options.progression_mode === 'level')
    return Number.isInteger(options.level) && options.level >= 1 ? options.level : null
  if (options.progression_mode === 'manual')
    return Number.isInteger(options.steps) && options.steps >= 1 ? options.steps : null
  const nex = sheet.identity?.nex
  // Public sources do not certify NEX 0/99 or supplementary exceptions: no extrapolation.
  return isValidNex(nex) ? getNexIndex(nex) + 1 : null
}
export function calculateResource(sheet, key, instances = [], includeEffects = true) {
  const resource = sheet.resources?.[key] ?? {current: null, max: null}
  const options = editorOptions(sheet),
    config = sheet.modules?.[`resource_${key}`] ?? {}
  const adjustment =
    (config.adjustment ?? 0) + (config.mode === 'automatic' ? (sheet.modules?.survivor_transition_v1?.[key] ?? 0) : 0)
  const steps = progressionSteps(sheet)
  let initial = Object.hasOwn(config, 'manual_base') ? config.manual_base : resource.max,
    growth = 0,
    attribute = 0,
    reason = '',
    mode = config.mode ?? 'manual'
  const sources = includeEffects
    ? collectEffectSources(sheet, instances).filter(source => source.excludeResource !== key)
    : []
  if (mode === 'automatic') {
    const rule = CLASS_RESOURCES[sheet.identity?.class?.id]?.[key]
    const survivor = sheet.identity?.class?.id === 'sobrevivente'
    if (
      options.resource_rules !== RESOURCE_RULE.id ||
      !['nex', undefined].includes(options.progression_mode) ||
      (!survivor && sheet.identity?.nex === 99) ||
      !rule ||
      (!survivor && steps === null)
    ) {
      reason = 'Sem fórmula verificada para esta classe, progressão ou versão. Selecione o modo manual.'
      initial = null
    } else {
      const value = rule[2] ? effectiveAttribute(sheet, rule[2], instances, includeEffects, sources) : 0
      if (value === null) {
        initial = null
        reason = 'Preencha o atributo utilizado no cálculo.'
      } else {
        initial = officialInitialResource(sheet, key, mode, rule[0])
        growth = survivor ? 0 : (steps - 1) * rule[1]
        attribute = (survivor ? 1 : steps) * value
      }
    }
  } else if (mode === 'custom') {
    const value = config.attribute ? effectiveAttribute(sheet, config.attribute, instances, includeEffects, sources) : 0
    if (steps === null || !finite(config.initial) || !finite(config.gain) || value === null) {
      initial = null
      reason = 'Configure início, ganho, progressão e atributo da fórmula personalizada.'
    } else {
      initial = config.initial
      growth = (steps - 1) * config.gain
      attribute = value * (config.attribute_per_step ? steps : 1)
    }
  }
  const originBonus = officialResourceBonus(
    sheet.identity?.class?.id === 'sobrevivente' ? {...sheet, identity: {...sheet.identity, nex: 5}} : sheet,
    key,
    mode
  )
  const specializationBonus = survivorSpecializationBonus(sheet, key, mode)
  const calculated =
    finite(initial) && finite(growth) && finite(attribute)
      ? initial + growth + attribute + originBonus + specializationBonus
      : null
  const preliminary =
    calculated !== null && finite(adjustment) && finite(calculated + adjustment) && calculated + adjustment >= 0
      ? calculated + adjustment
      : null
  const resolution =
    preliminary === null || !includeEffects
      ? null
      : resolveEffects({
          base: preliminary,
          target: {kind: 'resource_max', key},
          rules: sheet.rules,
          sources,
          context: effectContext(sheet),
        })
  const effective = resolution?.value ?? preliminary
  if (effective !== null && effective < 0) reason = 'Máximo efetivo negativo; revise os efeitos.'
  if (effective === null && !reason) reason = 'Máximo não configurado ou inválido.'
  return {
    mode,
    initial,
    growth,
    attribute,
    originBonus,
    specializationBonus,
    adjustment,
    calculated,
    effective: reason && effective < 0 ? null : effective,
    resolution,
    steps,
    reason,
    current: resource.current,
    temporary: resource.temporary ?? null,
  }
}
export function changeCurrent(sheet, key, amount, {absolute = false, instances = []} = {}) {
  if (!finite(amount)) throw new Error('Quantidade inválida.')
  const resource = sheet.resources?.[key],
    config = sheet.modules?.[`resource_${key}`] ?? {}
  if (!resource) throw new Error('Recurso inexistente.')
  if (!absolute && !finite(resource.current)) throw new Error('Defina o valor atual antes de aplicar uma alteração.')
  let current = absolute ? amount : resource.current + amount
  if (!finite(current)) throw new Error('Resultado inválido.')
  if (!config.allow_negative) current = Math.max(0, current)
  if (config.limit_current) {
    const max = calculateResource(sheet, key, instances).effective
    if (max !== null) {
      if (!finite(max)) throw new Error('Máximo inválido.')
      if (absolute) current = Math.min(max, current)
      // Não descartar excedentes no dano. Recuperação acima do máximo não aumenta nem reduz o atual.
      else if (amount > 0) current = Math.min(current, Math.max(resource.current, max))
    }
  }
  if (!finite(current)) throw new Error('Resultado inválido.')
  return {...sheet, resources: {...sheet.resources, [key]: {...resource, current}}}
}
export function materializeResources(sheet) {
  const result = structuredClone(sheet)
  for (const [key, resource] of Object.entries(result.resources)) {
    if (
      (result.modules?.[`resource_${key}`]?.mode ?? 'manual') === 'manual' &&
      result.modules?.[`resource_${key}`]?.manual_base === undefined
    ) {
      result.modules[`resource_${key}`] = {...result.modules[`resource_${key}`], manual_base: resource.max}
    }
    const calc = calculateResource(result, key, [], false),
      config = result.modules?.[`resource_${key}`] ?? {}
    if (calc.reason && (config.mode === 'automatic' || config.mode === 'custom'))
      throw new Error(`${resource.label || key}: ${calc.reason}`)
    if (calc.effective === null && config.manual_base != null) throw new Error(`${key}: máximo inválido.`)
    resource.max = calc.effective
    // Current is never increased by recalculation. Clamp only by explicit opt-in.
    if (config.limit_current && finite(resource.current) && calc.effective !== null)
      resource.current = Math.min(resource.current, calc.effective)
  }
  return result
}
export function skillTotal(sheet, skill, contexts = [], instances = [], sourceCache = null) {
  const configured =
    editorOptions(sheet).skill_rules === 'community-training-2026-11' ? (TRAINING[skill.training]?.[1] ?? 0) : 0
  const training = originTraining(sheet, skill) ? Math.max(5, configured) : configured
  const manual = sheet.modules?.skill_adjustments?.[skill.id] ?? 0
  const base = training + skill.bonus + manual - skill.penalty
  const all = sourceCache ?? collectEffectSources(sheet, instances),
    context = effectContext(sheet, {tags: contexts})
  const direct = resolveEffects({
    base,
    target: {kind: 'skill', key: skill.id},
    rules: sheet.rules,
    sources: all,
    context,
  })
  const tests = resolveEffects({
    base: direct.value,
    target: {kind: 'skill', key: `test:${skill.attribute}`},
    rules: sheet.rules,
    sources: all,
    context,
  })
  const origin = [...direct.applied, ...tests.applied]
    .filter(e => e.sourceType === 'origin')
    .reduce((sum, e) => sum + (e.operation === 'subtract' ? -e.value : e.value), 0)
  return {
    training,
    manual,
    origin,
    sources: [...direct.applied, ...tests.applied]
      .filter(e => e.sourceType === 'origin')
      .map(e => ({id: e.effectId, value: e.operation === 'subtract' ? -e.value : e.value, context: e.reason})),
    total: tests.value,
    resolution: {
      base,
      applied: [...direct.applied, ...tests.applied],
      ignored: [...direct.ignored, ...tests.ignored],
      value: tests.value,
    },
  }
}
export function defense(sheet, instances = []) {
  const config = sheet.modules?.combat_config ?? {},
    base = config.automatic_defense ? 10 : sheet.combat.defense
  const attribute = config.automatic_defense ? effectiveAttribute(sheet, 'agility', instances) : 0
  const adjustment = config.defense_adjustment ?? 0
  const preliminary = finite(base) && finite(attribute) && finite(adjustment) ? base + attribute + adjustment : null
  const resolution =
    preliminary === null
      ? null
      : resolveEffects({
          base: preliminary,
          target: {kind: 'defense', key: 'base'},
          rules: sheet.rules,
          sources: collectEffectSources(sheet, instances),
          context: effectContext(sheet),
        })
  return {base, attribute, adjustment, total: resolution?.value ?? null, resolution}
}

export function paranormalDifficulty(sheet, instances = [], attribute = 'presence') {
  const sources = collectEffectSources(sheet, instances),
    context = effectContext(sheet)
  const adjustment = resolveEffects({
    base: 0,
    target: {kind: 'skill', key: 'equipment_dc'},
    rules: sheet.rules,
    sources,
    context,
  }).value
  const value = effectiveAttribute(sheet, attribute, instances, true, sources)
  const steps =
    sheet.identity?.class?.id === 'sobrevivente' || !['nex', undefined].includes(editorOptions(sheet).progression_mode)
      ? null
      : progressionSteps(sheet)
  const automatic = steps !== null && value !== null ? 10 + steps + value + adjustment : null
  const manual = attribute === 'presence' ? sheetOverride(sheet, 'ritual_dc') : null
  return {adjustment, total: manual ?? automatic, automatic, overridden: manual !== null}
}
