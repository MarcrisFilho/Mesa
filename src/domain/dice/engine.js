const LIMITS = {length: 120, terms: 20, dice: 100, sides: 1000, total: 200, modifier: 1_000_000}
export const DICE_LIMITS = LIMITS
export function parseDiceExpression(input) {
  if (typeof input !== 'string' || input.length > LIMITS.length) throw Error('Expressão longa ou inválida.')
  const text = input.replace(/\s+/g, '')
  if (!text) throw Error('Informe uma expressão de dados.')
  const parts = text.match(/[+-]?[^+-]+/g)
  if (!parts || parts.join('') !== text || parts.length > LIMITS.terms)
    throw Error('Expressão incompleta ou complexa demais.')
  let totalDice = 0
  return parts.map(part => {
    const sign = part[0] === '-' ? -1 : 1,
      body = part.replace(/^[+-]/, '')
    const dice = /^(\d{1,3})d(\d{1,4})$/i.exec(body)
    if (dice) {
      const count = Number(dice[1]),
        sides = Number(dice[2])
      totalDice += count
      if (sign < 0 || count < 1 || count > LIMITS.dice || sides < 2 || sides > LIMITS.sides || totalDice > LIMITS.total)
        throw Error('Dados fora dos limites permitidos.')
      return {kind: 'dice', sign, count, sides}
    }
    if (!/^\d{1,7}$/.test(body) || Number(body) > LIMITS.modifier) throw Error('Parcela inválida na expressão.')
    return {kind: 'number', value: sign * Number(body)}
  })
}
export function secureDie(sides, fill = bytes => crypto.getRandomValues(bytes)) {
  if (!Number.isInteger(sides) || sides < 2 || sides > LIMITS.sides) throw Error('Número de faces inválido.')
  const range = 2 ** 32,
    limit = Math.floor(range / sides) * sides,
    buffer = new Uint32Array(1)
  do {
    fill(buffer)
  } while (buffer[0] >= limit)
  return (buffer[0] % sides) + 1
}
export function evaluateDice(terms, {selection = 'all', die = secureDie, bonus = 0} = {}) {
  if (!['all', 'highest', 'lowest'].includes(selection) || !Number.isFinite(bonus) || Math.abs(bonus) > LIMITS.modifier)
    throw Error('Política ou bônus inválido.')
  if (!Array.isArray(terms) || terms.length < 1 || terms.length > LIMITS.terms) throw Error('Expressão inválida.')
  const dice = [],
    numbers = []
  let count = 0
  for (const term of terms) {
    if (term.kind === 'number') {
      if (!Number.isInteger(term.value) || Math.abs(term.value) > LIMITS.modifier) throw Error('Modificador inválido.')
      numbers.push(term.value)
      continue
    }
    if (
      term.kind !== 'dice' ||
      !Number.isInteger(term.count) ||
      !Number.isInteger(term.sides) ||
      term.count < 1 ||
      term.count > LIMITS.dice ||
      term.sides < 2 ||
      term.sides > LIMITS.sides ||
      (count += term.count) > LIMITS.total
    )
      throw Error('Dados inválidos.')
    for (let i = 0; i < term.count; i++) {
      const value = die(term.sides)
      if (!Number.isInteger(value) || value < 1 || value > term.sides) throw Error('Resultado de dado inválido.')
      dice.push({sides: term.sides, value, sign: term.sign, selected: selection === 'all'})
    }
  }
  if (selection !== 'all') {
    if (!dice.length || dice.some(d => d.sign < 0)) throw Error('Seleção exige dados positivos.')
    const chosen = selection === 'highest' ? Math.max(...dice.map(d => d.value)) : Math.min(...dice.map(d => d.value))
    const index = dice.findIndex(d => d.value === chosen)
    dice.forEach((d, i) => {
      d.selected = i === index
    })
  }
  const total =
    dice.reduce((n, d) => n + (d.selected ? d.sign * d.value : 0), 0) + numbers.reduce((a, b) => a + b, 0) + bonus
  if (!Number.isFinite(total) || Math.abs(total) > 1_000_000_000) throw Error('Resultado fora dos limites.')
  return {dice, numbers, bonus, selection, total}
}
