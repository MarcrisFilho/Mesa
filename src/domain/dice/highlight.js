// O que merece festa num resultado. Só lê o que o servidor gravou.
import {criticalHit} from '../rules/combat-attacks.js'

const criticalOf = result =>
  criticalHit(result) || Boolean(result?.details?.critical?.multiplier && result.type === 'damage')

// Vale o d20 que contou: o descartado de "manter o maior" ou "menor" não comemora, nem um d20 de dano.
export const naturalTwenty = result =>
  result?.type !== 'damage' &&
  (result?.dice ?? []).some(die => die.sides === 20 && die.value === 20 && die.selected && !(die.sign < 0))

/** 'critical', 'natural' ou null. O crítico vence: um 20 no ataque não comemora duas vezes. */
export const rollHighlight = (result, critical = false) =>
  critical || criticalOf(result) ? 'critical' : naturalTwenty(result) ? 'natural' : null
