import test from 'node:test'
import assert from 'node:assert/strict'
import {
  castByFolder,
  canNestFolder,
  castCandidates,
  dropOrder,
  folderPath,
  initials,
  scenesInView,
} from '../src/lib/scene-director.js'
import {byLayer, dropPoint, layersAvailable, missingCast, moveLayer, placeId} from '../src/lib/tabletop-layers.js'

const folders = [
  {id: 'a', parent_id: null, name: 'Ordem'},
  {id: 'b', parent_id: 'a', name: 'Andar 2'},
  {id: 'c', parent_id: 'b', name: 'Alas'},
  {id: 'd', parent_id: null, name: 'Cidade'},
  {id: 'e', parent_id: 'd', name: 'Centro'},
]

test('quadro de cenas: filtra por pasta, soltas e todas, na ordem do mestre', () => {
  const scenes = [
    {id: '1', sort_order: 2, folder_id: 'a'},
    {id: '2', sort_order: 1, folder_id: null},
    {id: '3', sort_order: 3, folder_id: 'sumiu'},
  ]
  assert.deepEqual(
    scenesInView(scenes, folders, 'all').map(s => s.id),
    ['2', '1', '3']
  )
  assert.deepEqual(
    scenesInView(scenes, folders, 'loose').map(s => s.id),
    ['2', '3']
  )
  assert.deepEqual(
    scenesInView(scenes, folders, 'a').map(s => s.id),
    ['1']
  )
})

test('soltar cena antes ou depois de outra', () => {
  assert.deepEqual(dropOrder(['x', 'y', 'z'], 'z', 'x'), ['z', 'x', 'y'])
  assert.deepEqual(dropOrder(['x', 'y', 'z'], 'x', 'z', true), ['y', 'z', 'x'])
  assert.equal(dropOrder(['x', 'y'], 'x', 'y'), null)
  assert.equal(dropOrder(['x', 'y'], 'x', 'x'), null)
})

test('pastas: sem ciclos e no máximo três níveis', () => {
  assert.equal(canNestFolder(folders, 'a', 'c'), false, 'ciclo')
  assert.equal(canNestFolder(folders, 'd', 'b'), false, 'Cidade tem filha: passaria de 3 níveis')
  assert.equal(canNestFolder(folders, 'e', 'b'), true)
  assert.equal(canNestFolder(folders, 'd', 'a'), true)
  assert.equal(canNestFolder(folders, 'c', null), true)
  assert.equal(canNestFolder(folders, 'a', null), false, 'já está na raiz')
  assert.equal(folderPath(folders, 'c'), 'Ordem › Andar 2 › Alas')
})

test('elenco: junta fichas e NPCs narrativos e marca quem falta no mapa', () => {
  const list = castCandidates(
    [
      {id: 'p', name: 'Kairos', kind: 'player_character'},
      {id: 'z', name: 'Zumbi', kind: 'creature'},
    ],
    [{id: 'n', name: 'Ana', token_asset_id: 't'}]
  )
  assert.deepEqual(
    list.map(item => [item.key, item.kind]),
    [
      ['npc:n', 'npc'],
      ['character:p', 'player'],
      ['character:z', 'creature'],
    ]
  )
  const cast = [{campaign_character_id: 'p'}, {narrative_npc_id: 'n'}]
  assert.deepEqual(missingCast(cast, [{campaign_character_id: 'p'}]), [{narrative_npc_id: 'n'}])
  assert.equal(initials('Ana Clara Souza'), 'AS')
})

test('camadas: ordem estável, frente, fundo e reordenar', () => {
  const tokens = [
    {id: 'a', layer: 2},
    {id: 'b', layer: 1},
    {id: 'c', layer: 2},
  ]
  assert.deepEqual(
    byLayer(tokens).map(t => t.id),
    ['b', 'a', 'c']
  )
  assert.deepEqual(moveLayer(tokens, 'b', 'front'), ['a', 'c', 'b'])
  assert.deepEqual(moveLayer(tokens, 'c', 'back'), ['c', 'b', 'a'])
  assert.deepEqual(moveLayer(tokens, 'a', 'forward'), ['b', 'c', 'a'])
  assert.equal(moveLayer(tokens, 'b', 'backward'), null)
  assert.deepEqual(placeId(['a', 'b', 'c'], 'c', 0), ['c', 'a', 'b'])
  assert.equal(placeId(['a', 'b'], 'a', 0), null)
  assert.equal(layersAvailable([{id: 'x'}]), false)
  assert.equal(layersAvailable([{id: 'x', layer: 0}]), true)
})

test('soltar no mapa vira posição relativa com margem', () => {
  assert.deepEqual(dropPoint({left: 100, top: 50, width: 200, height: 100}, 200, 100), {x: 0.5, y: 0.5})
  assert.deepEqual(dropPoint({left: 0, top: 0, width: 100, height: 100}, -40, 400), {x: 0.02, y: 0.98})
  assert.equal(dropPoint({left: 0, top: 0, width: 0, height: 0}, 1, 1), null)
})

test('castSlots spreads new tokens near the center without overlapping', async () => {
  const {castSlots} = await import('../src/lib/scene-director.js')
  const slots = castSlots([{x: 0.5, y: 0.5}], 3)
  assert.equal(slots.length, 3)
  assert.ok(slots.every(slot => !(slot.x === 0.5 && slot.y === 0.5)))
  assert.equal(new Set(slots.map(slot => slot.x + ':' + slot.y)).size, 3)
  assert.ok(slots.every(slot => slot.x >= 0.05 && slot.x <= 0.95 && slot.y >= 0.05 && slot.y <= 0.95))
})

test('elenco: NPCs agrupados pelas pastas do mestre, sem pasta no fim', () => {
  const folders = [
    {id: 'f2', parent_id: null, name: 'Gangue', sort_order: 2},
    {id: 'f1', parent_id: null, name: 'Hospital', sort_order: 1},
    {id: 'f3', parent_id: 'f2', name: 'Chefes', sort_order: 1},
  ]
  const items = [
    {folder_id: 'f2', narrative_npc_id: 'a'},
    {folder_id: 'f3', campaign_character_id: 'b'},
    {folder_id: 'f1', narrative_npc_id: 'c'},
    {folder_id: 'sumiu', narrative_npc_id: 'e'},
  ]
  const who = [
    {key: 'npc:a', name: 'Bala'},
    {key: 'character:b', name: 'Bruto'},
    {key: 'npc:c', name: 'Enfermeira'},
    {key: 'npc:d', name: 'Kiko'},
    {key: 'npc:e', name: 'Nega'},
  ]
  const groups = castByFolder(who, folders, items)
  assert.deepEqual(
    groups.map(group => [group.label, group.members.map(item => item.name)]),
    [
      ['Hospital', ['Enfermeira']],
      ['Gangue', ['Bala']],
      ['Gangue › Chefes', ['Bruto']],
      ['Sem pasta', ['Kiko', 'Nega']],
    ]
  )
  assert.deepEqual(castByFolder(who.slice(3), [], []), [{key: '', label: '', members: who.slice(3)}])
})
