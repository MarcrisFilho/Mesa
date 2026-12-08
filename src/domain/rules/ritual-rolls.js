import {parseDiceExpression} from '../dice/engine.js'

const expression = /(?<![\p{L}\d])([1-9]\d{0,2}\s*d\s*\d{1,4}(?:\s*[+\-−]\s*\d+(?:\s*d\s*\d{1,4})?)*)(?![\p{L}\d])/giu
const variantNames = new Map([
  ['normal', 'Normal'],
  ['padrao', 'Normal'],
  ['discente', 'Discente'],
  ['verdadeiro', 'Verdadeiro'],
])
export const ritualSearchKey = value =>
  String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase()
export const ritualCatalogId = snapshot =>
  snapshot?.mechanics?.properties?.catalog_id ??
  snapshot?.origin?.id?.match(/^(?:official-ritual|manual-catalog-ritual):(.+)$/)?.[1]

export function ritualCatalogData(snapshot, catalogById) {
  const record = catalogById?.get(ritualCatalogId(snapshot))
  if (record) return record
  try {
    return JSON.parse(snapshot?.mechanics?.extensions?.catalog_json ?? 'null')
  } catch {
    return null
  }
}

function diceFromExpression(value) {
  if (typeof value !== 'string') return null
  const label = value.replace(/\s+/g, '').replaceAll('−', '-').toLowerCase()
  try {
    const dice = parseDiceExpression(label).find(term => term.kind === 'dice')
    return dice ? {label, sides: dice.sides} : null
  } catch {
    return null
  }
}

function effectDice(effects) {
  return (effects ?? []).map(effect => {
    if (typeof effect?.dado === 'string') return effect.dado
    if (typeof effect?.valor === 'string') return effect.valor
    const die = effect?.dice
    if (!Number.isInteger(die?.count) || !Number.isInteger(die?.sides)) return null
    const modifier = die.modifier ?? 0
    return `${die.count}d${die.sides}${modifier > 0 ? '+' + modifier : modifier || ''}`
  })
}

function ritualVersion(id, name, description, {cost, extra = false, circle, affinity = false, dice = []} = {}) {
  // The catalog still stores many versions as descriptions. Use them only
  // when the saved version supplies no structured expression.
  const structured = dice.map(diceFromExpression).filter(Boolean)
  const expressions = structured.length
    ? structured
    : Array.from(String(description ?? '').matchAll(expression), match => diceFromExpression(match[1])).filter(Boolean)
  return {
    id,
    name,
    description,
    cost,
    extra,
    circle,
    affinity,
    dice: [...new Map(expressions.map(die => [die.label, die])).values()],
  }
}

export function ritualVersions(record, snapshot) {
  const mechanics = snapshot?.mechanics ?? {}
  const base = ritualVersion('normal', 'Normal', record?.descricao ?? record?.resumo ?? snapshot?.description, {
    cost: record?.custo_pe_base ?? mechanics.costs?.pe,
    dice: [...effectDice(record?.efeitos_estruturados), ...effectDice(snapshot?.effects)],
  })
  const versions = [base]
  for (const [id, name] of [
    ['discente', 'Discente'],
    ['verdadeiro', 'Verdadeiro'],
  ]) {
    const variant = record?.[id]
    if (variant)
      versions.push(
        ritualVersion(id, name, variant.efeito, {
          cost: variant.custo_pe_extra,
          extra: true,
          circle: variant.requer_circulo,
          affinity: variant.requer_afinidade,
          dice: effectDice(variant.efeitos_estruturados),
        })
      )
  }
  for (const [index, variant] of (mechanics.variants ?? []).entries()) {
    const label = variantNames.get(ritualSearchKey(variant.id))
    versions.push(
      ritualVersion(`variant:${index}`, label ?? `Variação ${index + 1}`, variant.description, {
        cost: variant.costs?.pe,
        dice: effectDice(variant.effects),
      })
    )
  }
  return versions
}
