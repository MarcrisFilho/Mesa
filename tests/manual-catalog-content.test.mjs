import test from 'node:test'
import assert from 'node:assert/strict'
import {emptySheet} from '../src/domain/character-sheet.js'
import {manualCatalogInstance} from '../src/domain/rules/manual-catalog-content.js'

const rules = emptySheet().rules

test('habilidade oficial manual vira instância independente sem alterar NEX', () => {
  const sheet = emptySheet(),
    row = {id: 'combatente_poder_teste', name: 'Teste', data: {efeito: 'Efeito narrativo.'}}
  const data = manualCatalogInstance(row, 'combatente', null, rules)
  assert.equal(data.snapshot.type, 'ability')
  assert.equal(data.snapshot.origin.id, 'manual-catalog-ability:combatente_poder_teste')
  assert.equal(data.snapshot.description, 'Efeito narrativo.')
  assert.deepEqual(data.snapshot.effects, [])
  assert.deepEqual(sheet.progression, [])
  assert.equal(sheet.identity.nex, undefined)
})

test('ritual manual preserva círculo e elemento sem reivindicação de progressão', () => {
  const row = {
    id: 'ritual_teste',
    name: 'Ritual',
    circle: 4,
    element: 'Varia',
    data: {descricao: 'Descrição.', custo_pe_base: 10},
  }
  const data = manualCatalogInstance(row, 'rituals', 'Energia', rules)
  assert.equal(data.snapshot.type, 'ritual')
  assert.equal(data.snapshot.mechanics.circle, 4)
  assert.equal(data.snapshot.element, 'energia')
  assert.equal(data.snapshot.origin.id, 'manual-catalog-ritual:ritual_teste')
  assert.equal(data.snapshot.mechanics.costs.pe, 10)
})
