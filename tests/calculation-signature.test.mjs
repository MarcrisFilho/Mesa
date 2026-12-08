import test from 'node:test'
import assert from 'node:assert/strict'
import {emptySheet} from '../src/domain/character-sheet.js'
import {calculationSignature} from '../src/domain/rules/calculation-signature.js'

test('texto narrativo preserva cálculos; mudanças mecânicas e inventário invalidam a chave', () => {
  const sheet = emptySheet()
  sheet.resources.pv = {current: 10, max: 20}
  sheet.skills = [{id: 'test', bonus: 0}]
  const before = calculationSignature(sheet, [])
  const narrative = structuredClone(sheet)
  narrative.annotations.push({text: 'Nova nota'})
  assert.equal(calculationSignature(narrative, []), before)
  for (const change of [
    draft => {
      draft.resources.pv.current = 4
    },
    draft => {
      draft.combat.defense = 12
    },
    draft => {
      draft.skills[0].bonus = 3
    },
    draft => {
      draft.modules.effect_state_v1 = {active_test: false}
    },
    draft => {
      draft.identity.nex = 10
    },
  ]) {
    const next = structuredClone(sheet)
    change(next)
    assert.notEqual(calculationSignature(next, []), before)
  }
  assert.notEqual(calculationSignature(sheet, [{id: 'item', data: {}}]), before)
})
