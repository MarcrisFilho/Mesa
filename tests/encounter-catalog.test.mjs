import test from 'node:test'
import assert from 'node:assert/strict'
import {catalogFolderPaths, catalogSections} from '../src/lib/encounter-catalog.js'

const folders = [
  {id: 'sangue', parent_id: null, name: 'Sangue', kind: 'creature', sort_order: 1},
  {id: 'elite', parent_id: 'sangue', name: 'Elite', kind: 'creature', sort_order: 1},
  {id: 'vazia', parent_id: null, name: 'Vazia', kind: 'creature', sort_order: 2},
  {id: 'vila', parent_id: null, name: 'Vila', kind: 'full', sort_order: 1},
]
const links = [
  {folder_id: 'elite', campaign_character_id: 'zumbi', narrative_npc_id: null},
  {folder_id: 'vila', campaign_character_id: 'delegada', narrative_npc_id: null},
  {folder_id: 'x', campaign_character_id: null, narrative_npc_id: 'cida'},
]
const items = [
  {id: 'zumbi', kind: 'creature', name: 'Zumbi'},
  {id: 'aranha', kind: 'creature', name: 'Aranha'},
  {id: 'delegada', kind: 'npc', name: 'Delegada'},
  {id: 'ana', kind: 'player_character', name: 'Ana'},
]

test('combate: cada ficha aparece uma vez, na pasta do próprio tipo, sem pastas vazias', () => {
  const [players, npcs, creatures] = catalogSections(items, folders, links)
  assert.deepEqual([players.roots, players.loose.map(item => item.id)], [[], ['ana']])
  assert.deepEqual(
    npcs.roots.map(node => [node.folder.id, node.scenes.map(item => item.id)]),
    [['vila', ['delegada']]]
  )
  assert.deepEqual(
    creatures.roots.map(node => node.folder.id),
    ['sangue']
  )
  assert.deepEqual(
    creatures.roots[0].children[0].scenes.map(item => item.id),
    ['zumbi']
  )
  assert.deepEqual(
    creatures.loose.map(item => item.id),
    ['aranha']
  )
})

test('combate: sem pastas tudo fica solto, e tipo sem ficha não vira seção', () => {
  const sections = catalogSections(items.slice(0, 2))
  assert.deepEqual(
    sections.map(section => [section.kind, section.roots.length, section.loose.length]),
    [['creature', 0, 2]]
  )
})

test('combate: a busca mostra o caminho da pasta', () => {
  assert.deepEqual(
    [...catalogFolderPaths(folders, links)],
    [
      ['zumbi', 'Sangue › Elite'],
      ['delegada', 'Vila'],
    ]
  )
})
