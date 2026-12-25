// Contas puras da bandeja: o que está nela, a faixa possível e a que dado da mesa cada resultado pertence.
import {DICE_LIMITS, parseDiceExpression} from './engine.js'

export const TRAY_SIDES = [4, 6, 8, 10, 12, 20]
// O d3 do ataque desarmado usa um cubo com 1, 2 e 3 repetidos. As demais faces aparecem como ficha.
export const hasMesh = sides => TRAY_SIDES.includes(sides) || sides === 3

const signed = (value, first) => (value < 0 ? '-' : first ? '' : '+') + Math.abs(value)

export function termsText(terms, bonus = 0) {
  const parts = terms.filter(term => term.kind === 'dice' || term.value !== 0)
  const text = parts
    .map((term, index) =>
      term.kind === 'dice' ? `${index ? '+' : ''}${term.count}d${term.sides}` : signed(term.value, !index)
    )
    .join('')
  return text + (bonus ? signed(bonus, !text) : '')
}

// Fórmula da rolagem livre, no formato que o servidor já aceita.
export function freeExpression(counts, modifier = 0) {
  const sides = Object.keys(counts)
    .map(Number)
    .filter(key => counts[key] > 0)
    .sort((a, b) => a - b)
  return termsText([
    ...sides.map(key => ({kind: 'dice', sign: 1, count: counts[key], sides: key})),
    {kind: 'number', value: modifier},
  ])
}

export function readExpression(text) {
  const counts = {}
  let modifier = 0
  for (const term of parseDiceExpression(text)) {
    if (term.kind === 'dice') counts[term.sides] = (counts[term.sides] ?? 0) + term.count
    else modifier += term.value
  }
  checkFree(counts, modifier)
  return {counts, modifier}
}

// Os mesmos limites do servidor, avisados antes do lançamento.
export function checkFree(counts, modifier) {
  const values = Object.values(counts)
  if (values.some(count => count > DICE_LIMITS.dice))
    throw Error(`São no máximo ${DICE_LIMITS.dice} dados de cada tipo.`)
  if (values.reduce((a, b) => a + b, 0) > DICE_LIMITS.total)
    throw Error(`São no máximo ${DICE_LIMITS.total} dados por lançamento.`)
  if (!Number.isInteger(modifier) || Math.abs(modifier) > DICE_LIMITS.modifier)
    throw Error('Modificador fora do limite.')
  if (values.some(count => count > 0)) parseDiceExpression(freeExpression(counts, modifier))
}

export function diceOf(groups) {
  const dice = []
  for (const group of groups)
    for (const term of group.terms)
      if (term.kind === 'dice')
        for (let index = 0; index < term.count; index++)
          dice.push({id: `${group.key}:${dice.length}`, group: group.key, sides: term.sides})
  return dice
}

export function groupRange({terms, selection = 'all', bonus = 0}) {
  let min = bonus,
    max = bonus
  const dice = terms.filter(term => term.kind === 'dice')
  for (const term of terms) if (term.kind === 'number') ((min += term.value), (max += term.value))
  if (selection === 'all')
    for (const term of dice) {
      min += term.count
      max += term.count * term.sides
    }
  else {
    // Manter um dado: o maior vai até a maior face; o menor nunca passa da menor.
    const sides = dice.map(term => term.sides)
    min += 1
    max += selection === 'highest' ? Math.max(...sides) : Math.min(...sides)
  }
  return {min, max}
}

export const SELECTION_TEXT = {highest: 'manter o maior', lowest: 'manter o menor', all: 'somar todos'}

// Assinatura dos dados mostrados ao jogador. O servidor compara com a que ele mesmo calcula.
export const rollSignature = groups =>
  groups
    .map(({terms, selection = 'all', bonus = 0}) =>
      [
        terms.map(term => (term.kind === 'dice' ? `${term.count}d${term.sides}` : String(term.value))).join(','),
        selection,
        bonus,
      ].join(';')
    )
    .join('|')

const resultGroups = result => [
  ['test', result?.dice ?? []],
  ['damage', result?.details?.damageRoll?.dice ?? []],
]

// Liga cada dado físico a uma face oficial. `extras` são dados que só o resultado criou, como os do crítico.
export function matchDice(physical, result) {
  const pool = resultGroups(result).flatMap(([group, dice]) => dice.map((die, index) => ({...die, group, index})))
  const assigned = {},
    missing = []
  for (const die of physical) {
    const at = pool.findIndex(item => item.group === die.group && item.sides === die.sides)
    if (at < 0) missing.push(die.id)
    else assigned[die.id] = pool.splice(at, 1)[0]
  }
  return {assigned, extras: pool, missing}
}
