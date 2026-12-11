import {validateDocument} from '../contracts.js'

const LIMIT = 1_000_000_000
const phases = {replace: 0, minimum: 1, maximum: 2, add: 3, subtract: 3, multiply: 4}
const safe = value => typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= LIMIT
const id = value => typeof value === 'string' && /^[a-z][a-z0-9_:-]{0,79}$/.test(value)
const sameRules = (a, b) => a?.system === b?.system && a?.version === b?.version
const reason = (entry, why) => ({...entry, reason: why})

// Unknown context, triggers and incompatible rule sets fail closed. A single pass
// over an immutable base prevents feedback loops between derived statistics.
export function resolveEffects({base, target, rules, sources = [], context = {}, rounding = 'none'}) {
  if (!safe(base) || !target || !id(target.key)) throw new Error('Valor-base ou alvo inválido.')
  if (!['none', 'floor', 'ceil', 'round', 'trunc'].includes(rounding)) throw new Error('Arredondamento inválido.')
  if (!Array.isArray(sources) || sources.length > 500) throw new Error('Fontes de efeitos excedem o limite.')
  const applied = [],
    ignored = [],
    candidates = [],
    seen = new Set()
  for (const source of sources) {
    const effect = source?.effect,
      sourceId = source?.instanceId ?? effect?.source?.id
    const entry = {
      effectId: effect?.id,
      sourceId,
      sourceType: source?.type ?? 'sheet',
      sourceName: source?.name ?? effect?.source?.label ?? sourceId,
      operation: effect?.operation,
      value: effect?.value,
      bonusType: effect?.bonus_type,
      stacking: effect?.stacking,
      priority: effect?.priority ?? 0,
    }
    if (!validateDocument('effect', effect)) {
      ignored.push(reason(entry, 'Contrato de efeito inválido.'))
      continue
    }
    if (typeof sourceId !== 'string' || !sourceId || sourceId.length > 120) {
      ignored.push(reason(entry, 'Identidade de fonte inválida.'))
      continue
    }
    const identity = `${sourceId}:${effect.id}`
    if (seen.has(identity)) {
      ignored.push(reason(entry, 'Fonte e efeito duplicados.'))
      continue
    }
    seen.add(identity)
    if (!sameRules(rules, source.rules ?? rules)) {
      ignored.push(reason(entry, 'Regras incompatíveis.'))
      continue
    }
    if (effect.target.kind !== target.kind || effect.target.key !== target.key) {
      ignored.push(reason(entry, 'Alvo diferente.'))
      continue
    }
    if (effect.operation === 'modify_dice') {
      ignored.push(reason(entry, 'Modificação de dados requer o motor de dados da Etapa 06.'))
      continue
    }
    if (!safe(effect.value) || (effect.operation === 'multiply' && Math.abs(effect.value) > 1000)) {
      ignored.push(reason(entry, 'Valor numérico inseguro.'))
      continue
    }
    if (
      source.remaining != null &&
      (!Number.isInteger(source.remaining) || source.remaining < 0 || source.remaining > LIMIT)
    ) {
      ignored.push(reason(entry, 'Duração restante inválida.'))
      continue
    }
    if (
      source.active === false ||
      (source.active === undefined && !effect.active) ||
      source.ended ||
      source.remaining === 0
    ) {
      ignored.push(reason(entry, 'Fonte inativa ou encerrada.'))
      continue
    }
    if (source.equipment && !source.equipped) {
      ignored.push(reason(entry, 'Item desequipado.'))
      continue
    }
    if (
      effect.trigger !== 'always' &&
      !(effect.trigger === 'equipped' && source.equipment && source.equipped) &&
      !(effect.trigger === 'active' && source.active) &&
      !context.triggers?.includes(effect.trigger)
    ) {
      ignored.push(reason(entry, 'Gatilho não confirmado.'))
      continue
    }
    if (source.context && !context.tags?.includes(source.context)) {
      ignored.push(reason(entry, 'Contexto não confirmado.'))
      continue
    }
    if (effect.conditions.some(c => c.target.kind === target.kind && c.target.key === target.key)) {
      ignored.push(reason(entry, 'Dependência circular.'))
      continue
    }
    if (
      !effect.conditions.every(c => {
        const value = context.values?.[`${c.target.kind}:${c.target.key}`]
        if (!safe(value)) return false
        return (
          {
            eq: () => value === c.value,
            ne: () => value !== c.value,
            gt: () => value > c.value,
            gte: () => value >= c.value,
            lt: () => value < c.value,
            lte: () => value <= c.value,
          }[c.comparison]?.() ?? false
        )
      })
    ) {
      ignored.push(reason(entry, 'Condição não comprovada.'))
      continue
    }
    candidates.push({...entry, effect})
  }
  candidates.sort(
    (a, b) => b.priority - a.priority || a.sourceId.localeCompare(b.sourceId) || a.effectId.localeCompare(b.effectId)
  )
  const groups = new Map()
  for (const entry of candidates) {
    const key = `${entry.bonusType}:${entry.operation}`
    groups.set(key, [...(groups.get(key) ?? []), entry])
  }
  for (const group of groups.values()) {
    if (new Set(group.map(e => e.stacking)).size > 1) {
      ignored.push(...group.map(e => reason(e, 'Políticas de acumulação conflitantes; configure uma política única.')))
      continue
    }
    if (group[0].stacking === 'stack') {
      applied.push(...group)
      continue
    }
    const ordered =
      group[0].stacking === 'highest'
        ? group.toSorted((a, b) => b.value - a.value || b.priority - a.priority || a.sourceId.localeCompare(b.sourceId))
        : group[0].stacking === 'lowest'
          ? group.toSorted(
              (a, b) => a.value - b.value || b.priority - a.priority || a.sourceId.localeCompare(b.sourceId)
            )
          : group
    applied.push(ordered[0])
    ignored.push(...ordered.slice(1).map(e => reason(e, 'Bônus não acumulado pela política configurada.')))
  }
  applied.sort(
    (a, b) =>
      phases[a.operation] - phases[b.operation] ||
      b.priority - a.priority ||
      a.sourceId.localeCompare(b.sourceId) ||
      a.effectId.localeCompare(b.effectId)
  )
  let value = base
  const steps = []
  for (const entry of applied) {
    const next = {
      replace: () => entry.value,
      minimum: () => Math.max(value, entry.value),
      maximum: () => Math.min(value, entry.value),
      add: () => value + entry.value,
      subtract: () => value - entry.value,
      multiply: () => value * entry.value,
    }[entry.operation]()
    if (!safe(next)) throw new Error('Resultado de efeito fora dos limites seguros.')
    value = next
    steps.push({source: entry.sourceName, operation: entry.operation, value: entry.value, result: value})
  }
  if (rounding !== 'none') value = Math[rounding](value)
  return {
    base,
    value,
    applied: applied.map(({effect, ...rest}) => ({...rest, reason: 'Aplicado.'})),
    ignored,
    target,
    dependencies: applied.flatMap(e => e.effect.conditions.map(c => `${c.target.kind}:${c.target.key}`)),
    explanation: {base, steps, result: value},
  }
}

export function transitionEffectState(state = {}, command, activePrefix = 'active_') {
  if (
    typeof command?.id !== 'string' ||
    !command.id ||
    command.id.length > 120 ||
    !['activate', 'deactivate', 'end', 'advance'].includes(command.type)
  )
    throw new Error('Comando de efeito inválido.')
  if (!['active_', 'effect_'].includes(activePrefix)) throw new Error('Estado de efeito inválido.')
  const active = `${activePrefix}${command.id}`,
    ended = `ended_${command.id}`,
    remaining = `remaining_${command.id}`
  if (
    command.type === 'advance' &&
    (!Number.isInteger(command.amount) ||
      command.amount < 1 ||
      command.amount > 1000 ||
      !Number.isInteger(state[remaining] ?? command.initialAmount))
  )
    throw new Error('Avanço de duração inválido.')
  if (command.type === 'activate') {
    if (state[ended] === true || state[remaining] === 0)
      throw new Error('Efeito encerrado; nova aplicação exige uma nova fonte.')
    return {...state, [active]: true, [ended]: false}
  }
  if (command.type === 'deactivate') return {...state, [active]: false}
  if (command.type === 'end') return {...state, [active]: false, [ended]: true, [remaining]: 0}
  const left = Math.max(0, (state[remaining] ?? command.initialAmount) - command.amount)
  return {...state, [remaining]: left, ...(left === 0 ? {[active]: false} : {})}
}

// Structural expression change only. No dice are rolled here. The caller must
// opt into the append policy; official game behavior is not inferred.
export function resolveDiceEffects({expression, target, rules, sources = [], context = {}, policy}) {
  if (policy !== 'append') throw new Error('Configure explicitamente a política dos dados.')
  if (
    !Array.isArray(expression) ||
    expression.length > 20 ||
    expression.some(
      d =>
        !Number.isInteger(d.count) ||
        d.count < 1 ||
        d.count > 100 ||
        !Number.isInteger(d.sides) ||
        d.sides < 2 ||
        d.sides > 1000 ||
        !safe(d.modifier ?? 0)
    )
  )
    throw new Error('Expressão de dados inválida.')
  if (!Array.isArray(sources) || sources.length > 500) throw new Error('Fontes de efeitos excedem o limite.')
  const result = expression.map(d => ({...d})),
    applied = [],
    ignored = [],
    seen = new Set()
  for (const source of sources.toSorted(
    (a, b) =>
      (b.effect?.priority ?? 0) - (a.effect?.priority ?? 0) || String(a.instanceId).localeCompare(String(b.instanceId))
  )) {
    const e = source.effect,
      entry = {
        effectId: e?.id,
        sourceId: source.instanceId,
        sourceName: source.name ?? e?.source?.label ?? e?.source?.id,
      }
    if (!validateDocument('effect', e) || e.operation !== 'modify_dice') {
      ignored.push(reason(entry, 'Efeito de dados inválido.'))
      continue
    }
    const identity = `${source.instanceId}:${e.id}`
    if (seen.has(identity)) {
      ignored.push(reason(entry, 'Fonte e efeito duplicados.'))
      continue
    }
    seen.add(identity)
    if (e.target.kind !== target.kind || e.target.key !== target.key) {
      ignored.push(reason(entry, 'Alvo diferente.'))
      continue
    }
    if (
      !sameRules(rules, source.rules ?? rules) ||
      source.active === false ||
      (source.active === undefined && !e.active) ||
      source.ended ||
      source.remaining === 0 ||
      (source.equipment && !source.equipped) ||
      (e.trigger !== 'always' &&
        !(e.trigger === 'equipped' && source.equipment && source.equipped) &&
        !(e.trigger === 'active' && source.active) &&
        !context.triggers?.includes(e.trigger)) ||
      (source.context && !context.tags?.includes(source.context))
    ) {
      ignored.push(reason(entry, 'Fonte, regra ou contexto inaplicável.'))
      continue
    }
    if (e.conditions.length || e.stacking !== 'stack') {
      ignored.push(reason(entry, 'Condições ou acumulação de dados exigem política específica.'))
      continue
    }
    if (result.length >= 20) throw new Error('Expressão de dados excede 20 parcelas.')
    result.push({...e.dice})
    applied.push({...entry, dice: e.dice})
  }
  return {expression: result, applied, ignored, policy}
}
