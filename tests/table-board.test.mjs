import test from 'node:test'
import assert from 'node:assert/strict'
import {
  boardEntries,
  changedHealth,
  linkedSheetRow,
  offBoard,
  participantOfToken,
  readAmount,
} from '../src/lib/table-board.js'

const entities = [
  {id: 'npc', kind: 'npc', name: 'Helena'},
  {id: 'z10', kind: 'creature', name: 'Zumbi 10'},
  {id: 'z2', kind: 'creature', name: 'Zumbi 2'},
  {id: 'pc', kind: 'player_character', name: 'Ana'},
  {id: 'broken', kind: 'player_character', name: 'Sem ficha', link_error: 'Ficha original indisponível'},
]
const token = (id, sheet) => ({id, campaign_character_id: sheet})

test('a mesa lista só tokens com ficha, criaturas primeiro e em ordem numérica', () => {
  const tokens = [
    token('1', 'pc'),
    token('2', 'z10'),
    token('3', 'npc'),
    token('4', null),
    token('5', 'z2'),
    token('6', 'broken'),
  ]
  assert.deepEqual(
    boardEntries(tokens, entities).map(entry => entry.record.id),
    ['z2', 'z10', 'npc', 'pc']
  )
  assert.deepEqual(
    offBoard([token('1', 'pc'), token('2', 'z2')], entities).map(({row, placed}) => [row.id, placed]),
    [
      ['npc', 0],
      ['z2', 1],
      ['z10', 0],
    ]
  )
})

test('o token encontra o participante pelo vínculo direto antes da ficha', () => {
  const participants = [
    {id: 'a', campaign_character_id: 'z2', token_id: 'outro'},
    {id: 'b', campaign_character_id: 'z2', token_id: null},
    {id: 'c', campaign_character_id: 'z2', token_id: 't'},
  ]
  assert.equal(participantOfToken(participants, token('t', 'z2')).id, 'c')
  assert.equal(participantOfToken(participants, token('novo', 'z2')).id, 'b')
  assert.equal(participantOfToken(participants.slice(0, 1), token('novo', 'z2')).id, 'a')
  assert.equal(participantOfToken([{id: 'd', campaign_character_id: null}], token('solto', null)), undefined)
})

test('a vida fica entre zero e o máximo sem cortar o excedente que já existia', () => {
  assert.equal(changedHealth({current: 10, max: 20}, -15), 0)
  assert.equal(changedHealth({current: 18, max: 20}, 5), 20)
  assert.equal(changedHealth({current: 25, max: 20}, 5), 25)
  assert.equal(changedHealth({current: null, max: 20}, -5), 15)
  assert.equal(changedHealth({current: null, max: null}, -5), null)
})

test('o valor digitado é dano; com mais na frente, cura', () => {
  assert.deepEqual(readAmount(' 23 '), {amount: 23, heals: false})
  assert.deepEqual(readAmount('-4'), {amount: 4, heals: false})
  assert.deepEqual(readAmount('+7'), {amount: 7, heals: true})
  for (const text of ['', '0', 'abc', '1.5', '+']) assert.equal(readAmount(text), null)
})

test('o personagem de jogador aponta para a ficha original com os recursos confirmados', () => {
  const row = linkedSheetRow({
    id: 'link',
    kind: 'player_character',
    link_state: 'live',
    source_character_id: 'ficha',
    sheet_data: {resources: {pv: {current: 1}}},
    confirmed_resources: {pv: {current: 9}},
  })
  assert.deepEqual([row.id, row.linkId, row.sheet_data.resources.pv.current], ['ficha', 'link', 9])
  assert.equal(linkedSheetRow(entities[0]), entities[0])
})
