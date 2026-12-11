// Valores digitados à mão por cima do que a ficha calcula sozinha.
// Ficam em módulos planos da ficha (o contrato só aceita valores simples):
//   attack_override_v1: {"<id do ataque>.<campo>": valor}
//   sheet_override_v1: {defense, dodge, block, ritual_dc}
// Campo vazio ou ausente = valor automático.

export const ATTACK_OVERRIDE_MODULE = 'attack_override_v1'
export const SHEET_OVERRIDE_MODULE = 'sheet_override_v1'

export const ATTACK_OVERRIDE_LABELS = {
  damage: 'Dano',
  critical_threshold: 'Margem de crítico',
  critical_multiplier: 'Multiplicador de crítico',
  range: 'Alcance',
  damage_type: 'Tipo de dano',
  attack_bonus: 'Bônus de ataque',
}
export const ATTACK_OVERRIDE_FIELDS = Object.keys(ATTACK_OVERRIDE_LABELS)

export const SHEET_OVERRIDE_LABELS = {
  defense: 'Defesa',
  dodge: 'Esquiva',
  block: 'Bloqueio',
  ritual_dc: 'DT de rituais',
}

const blank = value => value === undefined || value === null || (typeof value === 'string' && value.trim() === '')

export const attackOverrideKey = (attackId, field) => `${attackId}.${field}`

export function attackOverrideValues(sheet, attackId) {
  const module = sheet?.modules?.[ATTACK_OVERRIDE_MODULE]
  if (!module || !attackId) return {}
  return Object.fromEntries(
    ATTACK_OVERRIDE_FIELDS.map(field => [field, module[attackOverrideKey(attackId, field)]]).filter(
      ([, value]) => !blank(value)
    )
  )
}

// "2d10+1d8+1d6+5" -> [{2d10}, {1d8}, {1d6 +5}]. Números soltos somam no
// modificador do primeiro dado, que não é multiplicado no crítico.
export function parseDamageOverride(value) {
  if (typeof value !== 'string') return null
  const text = value.replace(/\s+/g, '').replaceAll('−', '-').toLowerCase()
  if (!text || text.length > 200 || !/^[+-]?(\d+(d\d+)?)([+-]\d+(d\d+)?)*$/.test(text)) return null
  const dice = []
  let flat = 0
  for (const [, sign, term] of text.matchAll(/([+-]?)(\d+(?:d\d+)?)/g)) {
    if (term.includes('d')) {
      const [count, sides] = term.split('d').map(Number)
      if (sign === '-' || count < 1 || count > 100 || sides < 2 || sides > 1000) return null
      dice.push({count, sides, modifier: 0})
    } else flat += (sign === '-' ? -1 : 1) * Number(term)
  }
  if (!dice.length || dice.length > 20 || !Number.isSafeInteger(flat) || Math.abs(flat) > 1000000) return null
  dice[0].modifier = flat
  return dice
}

export const diceText = dice =>
  (dice ?? [])
    .map(die => `${die.count}d${die.sides}${die.modifier ? (die.modifier > 0 ? '+' : '') + die.modifier : ''}`)
    .join('+')

const integerIn = (value, min, max) => {
  const number = typeof value === 'string' ? Number(value.trim()) : value
  return Number.isInteger(number) && number >= min && number <= max ? number : null
}

// Aplica as edições manuais depois de todos os cálculos automáticos.
// Guarda o valor original para a ficha e a personalização avisarem.
export function applyAttackOverrides(sheet, attack) {
  const values = attackOverrideValues(sheet, attack?.id)
  if (!Object.keys(values).length) return attack
  const original = {
    damage: diceText(attack.damage) + (attack.extraDamage?.length ? '+' + diceText(attack.extraDamage) : ''),
    critical_threshold: attack.critical?.threshold ?? null,
    critical_multiplier: attack.critical?.multiplier ?? null,
    range: attack.range ?? '',
    damage_type: attack.damage_type ?? '',
    attack_bonus: attack.attackBonus ?? 0,
  }
  const fields = [],
    invalid = []
  const result = {...attack, critical: attack.critical ? {...attack.critical} : {threshold: 20, multiplier: 2}}
  if (values.damage !== undefined) {
    const dice = parseDamageOverride(values.damage)
    if (dice) {
      result.damage = dice
      result.extraDamage = []
      fields.push('damage')
    } else invalid.push('damage')
  }
  for (const [field, key, min, max] of [
    ['critical_threshold', 'threshold', 2, 20],
    ['critical_multiplier', 'multiplier', 2, 10],
  ])
    if (values[field] !== undefined) {
      const number = integerIn(values[field], min, max)
      if (number === null) invalid.push(field)
      else {
        result.critical[key] = number
        fields.push(field)
      }
    }
  for (const field of ['range', 'damage_type'])
    if (values[field] !== undefined) {
      result[field] = String(values[field]).trim().slice(0, 120)
      fields.push(field)
    }
  if (values.attack_bonus !== undefined) {
    const number = integerIn(values.attack_bonus, -1000, 1000)
    if (number === null) invalid.push('attack_bonus')
    else {
      result.attackBonus = number
      fields.push('attack_bonus')
    }
  }
  if (!fields.length && !invalid.length) return attack
  result.overrides = {fields, invalid, original}
  return result
}

export const attackOverridden = (attack, field) => Boolean(attack?.overrides?.fields?.includes(field))

export function sheetOverride(sheet, key) {
  const value = sheet?.modules?.[SHEET_OVERRIDE_MODULE]?.[key]
  if (blank(value)) return null
  return integerIn(value, -1000, 1000)
}

// Lista legível para avisos: "Dano (original 1d10+3)".
export function attackOverrideSummary(attack) {
  const overrides = attack?.overrides
  if (!overrides?.fields?.length) return []
  return overrides.fields.map(field => {
    const original = overrides.original[field]
    return {
      field,
      label: ATTACK_OVERRIDE_LABELS[field],
      original: original === '' || original === null || original === undefined ? '—' : String(original),
    }
  })
}

// Valores automáticos do ataque, para mostrar como referência nos campos.
export function attackAutomaticValues(attack) {
  if (attack?.overrides) return attack.overrides.original
  return {
    damage: attack?.damage?.length
      ? diceText(attack.damage) + (attack.extraDamage?.length ? '+' + diceText(attack.extraDamage) : '')
      : '',
    critical_threshold: attack?.critical?.threshold ?? null,
    critical_multiplier: attack?.critical?.multiplier ?? null,
    range: attack?.range ?? '',
    damage_type: attack?.damage_type ?? '',
    attack_bonus: attack?.attackBonus ?? 0,
  }
}
