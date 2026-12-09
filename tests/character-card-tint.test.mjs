import test from 'node:test'
import assert from 'node:assert/strict'
import {characterCard} from '../src/lib/mesa-queries.js'

test('cartão de personagem traz classe, NEX e afinidade da lista ou da ficha completa', () => {
  const listed = characterCard({
    id: 'a',
    name: 'A',
    revision: 1,
    class_id: 'ocultista',
    nex: '55',
    affinity: null,
    affinity_choice: 'energia',
  })
  assert.deepEqual([listed.class_id, listed.nex, listed.affinity], ['ocultista', '55', 'energia'])
  const full = characterCard({
    id: 'b',
    name: 'B',
    revision: 2,
    sheet_data: {identity: {class: {id: 'combatente'}, nex: 25}},
  })
  assert.deepEqual([full.class_id, full.nex, full.affinity], ['combatente', 25, null])
})
