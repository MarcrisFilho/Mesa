import test from 'node:test'
import assert from 'node:assert/strict'
import {formatItemWeight, inventoryItemSummary, parseItemWeight} from '../src/domain/rules/inventory-overview.js'

test('peso aceita vírgula e ponto', () => {
  assert.equal(parseItemWeight('0,5'), 0.5)
  assert.equal(parseItemWeight('1.5'), 1.5)
  assert.equal(parseItemWeight(' 2 '), 2)
  assert.equal(parseItemWeight(''), null)
  assert.ok(Number.isNaN(parseItemWeight('abc')))
  assert.ok(Number.isNaN(parseItemWeight('-1')))
  assert.equal(formatItemWeight(0.5), '0,5')
})

test('item criado com peso decimal conta na carga e state.custom_weight sobrescreve', () => {
  const row = weight => ({
    id: 'x',
    data: {
      snapshot: {name: 'Corda', type: 'item', mechanics: {weight}, effects: [], rules: {}},
      quantity: 2,
      equipped: false,
      state: {},
      modifications: [],
      curses: [],
      adjustments: [],
    },
  })
  const sheet = {identity: {}, attributes: {}, skills: [], effects: [], modules: {}}
  const item = inventoryItemSummary(row(0.5), sheet, [])
  assert.equal(item.slots, 0.5)
  assert.equal(item.assumedSlots, false)
  const edited = row(0.5)
  edited.data.state.custom_weight = 1.5
  assert.equal(inventoryItemSummary(edited, sheet, []).slots, 1.5)
})
