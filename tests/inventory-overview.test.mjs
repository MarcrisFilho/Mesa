import test from 'node:test'
import assert from 'node:assert/strict'
import {emptySheet} from '../src/domain/character-sheet.js'
import {inventoryItemSummary, inventoryOverview} from '../src/domain/rules/inventory-overview.js'

const sheet = (strength, intellect = 0) => {
  const value = emptySheet()
  value.attributes.strength = {base: strength, modifiers: []}
  value.attributes.intellect = {base: intellect, modifiers: []}
  return value
}

const item = (name, type, catalog, quantity = 1, modifications = []) => ({
  data: {
    snapshot: {
      name,
      type,
      mechanics: {
        category: catalog?.categoria ?? '',
        extensions: catalog ? {catalog_json: JSON.stringify(catalog)} : {},
      },
    },
    quantity,
    modifications,
    state: {},
  },
})

test('resumo de arma e item mostra dano somente para arma e preserva categoria e espaço', () => {
  const knife = inventoryItemSummary(
    item('Faca', 'weapon', {id: 'faca', categoria: '0', espacos: 1, dano: '1d4', critico: '19'})
  )
  const bag = inventoryItemSummary(
    item('Mochila militar', 'equipment', {id: 'mochila_militar', categoria: 'I', espacos: '*'})
  )
  assert.deepEqual([knife.name, knife.damage, knife.category, knife.slots], ['Faca', '1d4', '0', 1])
  assert.deepEqual([bag.damage, bag.category, bag.slots, bag.backpack], [null, 'I', 0, true])
  assert.equal(
    inventoryItemSummary(item('Arma sem dano', 'weapon', {id: 'sem_dano', categoria: '0', espacos: 1})).damage,
    null
  )
})

test('contagem usa cópias, modificações e carga informa sobrecarga sem bloquear', () => {
  const rows = [
    item('Pistola', 'weapon', {id: 'pistola', categoria: 'I', espacos: 1, dano: '1d12'}, 2),
    item('Proteção', 'equipment', {id: 'protecao', categoria: 'I', espacos: 2}, 1, [
      {mechanics: {extensions: {catalog_json: JSON.stringify({incremento_categoria: 1, espacos_delta: -1})}}},
    ]),
    item('Mochila militar', 'equipment', {id: 'mochila_militar', categoria: 'I', espacos: '*'}),
  ]
  const overview = inventoryOverview(sheet(0), rows)
  assert.equal(overview.counts.I, 3)
  assert.equal(overview.counts.II, 1)
  assert.equal(overview.used, 3)
  assert.equal(overview.maximum, 4)
  assert.equal(overview.overloaded, false)
  assert.equal(
    inventoryOverview(sheet(0), [...rows, item('Faca', 'weapon', {id: 'faca', categoria: '0', espacos: 2})]).overloaded,
    true
  )
})

test('Força efetiva, Técnico e mochila aumentam a capacidade uma vez', () => {
  const value = sheet(1, 3)
  value.identity = {class: {id: 'especialista'}, path: {label: 'Técnico'}, nex: 10}
  value.modules.attribute_adjustments = {strength: 1}
  const rows = [item('Mochila militar', 'equipment', {id: 'mochila_militar', categoria: 'I', espacos: '*'}, 3)]
  assert.equal(inventoryOverview(value, rows).maximum, 27)
  assert.equal(inventoryOverview(value, rows).backpackBonus, 2)
  rows[0].data.quantity = 0
  assert.equal(inventoryOverview(value, rows).maximum, 25)
  rows[0].data.quantity = 3
  value.identity.nex = 5
  assert.equal(inventoryOverview(value, rows).maximum, 12)
})

test('efeito ativo no atributo Força entra no limite de carga', () => {
  const value = sheet(1)
  value.effects.push({
    schema_version: 1,
    id: 'forca_extra',
    source: {id: 'fixture', version: '1'},
    target: {kind: 'attribute', key: 'strength'},
    operation: 'add',
    value: 1,
    bonus_type: 'manual',
    trigger: 'always',
    duration: {unit: 'until_removed'},
    conditions: [],
    priority: 0,
    stacking: 'stack',
    active: true,
  })
  assert.equal(inventoryOverview(value, []).maximum, 10)
  value.modules.effect_state_v1 = {active_forca_extra: false}
  assert.equal(inventoryOverview(value, []).maximum, 5)
})

test('item antigo sem espaço explícito usa padrão identificado e não é alterado', () => {
  const row = item('Homebrew', 'item', null, 2)
  const before = structuredClone(row)
  const result = inventoryOverview(sheet(1), [row])
  assert.equal(result.used, 2)
  assert.equal(result.assumed, 2)
  assert.equal(result.uncategorized, 2)
  assert.deepEqual(row, before)
})

test('categoria estendida marca só o que passa do limite da patente, sem bloquear', () => {
  const rows = [
    item('Pistola', 'weapon', {id: 'pistola', categoria: 'I', espacos: 1}, 3),
    item('Fuzil', 'weapon', {id: 'fuzil', categoria: 'II', espacos: 2}, 2),
  ]
  const value = sheet(5)
  assert.deepEqual(inventoryOverview(value, rows).extended, []) // sem patente: nenhum aviso
  value.identity.rank = 'Operador' // I 3 · II 1
  const operator = inventoryOverview(value, rows)
  assert.deepEqual(operator.extended, ['II'])
  assert.deepEqual(operator.limits, [3, 1, 0, 0])
  value.identity.rank = 'Agente especial' // I 3 · II 2
  assert.deepEqual(inventoryOverview(value, rows).extended, [])
  value.identity.rank = 'Recruta' // I 2 · II 0
  assert.deepEqual(inventoryOverview(value, rows).extended, ['I', 'II'])
})

test('mochila aplica +2 de capacidade sem marcar Equipado e é reconhecida sem o JSON do catálogo', () => {
  const carried = item('Mochila militar', 'equipment', {id: 'mochila_militar', categoria: 'I', espacos: '*'})
  assert.equal(inventoryOverview(sheet(2), [carried]).maximum, 12)
  const legacy = item('Mochila militar', 'equipment', null)
  legacy.data.snapshot.origin = {id: 'official-item:mochila_militar', version: '1'}
  const summary = inventoryItemSummary(legacy)
  assert.deepEqual([summary.backpack, summary.slots, summary.assumedSlots], [true, 0, false])
  assert.equal(inventoryOverview(sheet(2), [legacy, carried]).maximum, 12)
  assert.equal(inventoryOverview(sheet(2), []).backpackBonus, 0)
})
