import test from 'node:test'
import assert from 'node:assert/strict'
import {freshSheet, markedCopy, placeable, spareCopies} from '../src/lib/creature-copies.js'

const sheet = (name, current, extra = {}) => ({modules: {creature_v1: {name, hp: {current, max: 30}, ...extra}}})
const zombie = {id: 'z', kind: 'creature', name: 'Zumbi', notes: '', sheet_data: sheet('Zumbi', 0)}
const copy = (id, name, current, extra) => ({
  ...zombie,
  id,
  name,
  sheet_data: markedCopy(sheet(name, current, extra), 'z'),
})

test('monstro novo chega com a vida cheia, sem condições e sem mexer na ficha de origem', () => {
  const source = {...sheet('Zumbi', 3), conditions: [{id: 'caido'}]}
  const next = freshSheet(source, 'Zumbi 2')
  assert.deepEqual(next, {...sheet('Zumbi 2', 30), conditions: []})
  assert.equal(source.modules.creature_v1.hp.current, 3)
})

test('copiar uma cópia continua apontando para a original', () => {
  assert.equal(markedCopy(copy('a', 'Zumbi 2', 1).sheet_data, 'a').modules.creature_copy_v1.source_id, 'z')
})

test('só volta a servir a cópia fora do mapa que o mestre não editou', () => {
  const rows = [
    zombie,
    copy('c', 'Zumbi 10', 4),
    copy('a', 'Zumbi 2', 0),
    copy('b', 'Zumbi 3', 30),
    copy('d', 'Zumbi 4', 30, {defense: 99}),
    {...copy('e', 'Zumbi 5', 30), sheet_data: sheet('Zumbi 5', 30)},
  ]
  assert.deepEqual(
    spareCopies(zombie, rows, new Set(['b'])).map(row => row.id),
    ['a', 'c']
  )
})

test('criatura continua na lista e soma as cópias; os outros saem depois de entrar na cena', () => {
  const npc = {id: 'n', kind: 'npc', name: 'Rute'},
    orphan = {...copy('o', 'Vulto 2', 30), sheet_data: markedCopy(sheet('Vulto 2', 30), 'apagado')}
  const tokens = ['z', 'a', 'n', null].map((id, n) => ({id: 't' + n, campaign_character_id: id}))
  assert.deepEqual(
    placeable(tokens, [zombie, copy('a', 'Zumbi 2', 30), npc, orphan]).map(({row, placed}) => [row.id, placed]),
    [
      ['z', 2],
      ['o', 0],
    ]
  )
})
