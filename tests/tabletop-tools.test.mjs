import test from 'node:test'
import assert from 'node:assert/strict'
import {cleanFolderName, folderDepth, folderOptions, folderSceneCount, folderTree} from '../src/lib/tabletop-folders.js'

const folders = [
  {id: 'ordem', parent_id: null, name: 'Mapas da Ordem', sort_order: 1},
  {id: 'cidade', parent_id: null, name: 'Mapas da cidade', sort_order: 2},
  {id: 'andar', parent_id: 'ordem', name: 'Andar 2', sort_order: 1},
]
const scenes = [
  {id: 'enfermaria', folder_id: 'andar'},
  {id: 'recepcao', folder_id: 'ordem'},
  {id: 'regiao1', folder_id: 'cidade'},
  {id: 'solta', folder_id: null},
  {id: 'orfa', folder_id: 'apagada'},
]

test('árvore de pastas agrupa cenas e manda o resto para "Soltos"', () => {
  const {roots, loose} = folderTree(folders, scenes)
  assert.deepEqual(
    roots.map(node => node.folder.id),
    ['ordem', 'cidade']
  )
  assert.deepEqual(
    roots[0].children.map(node => node.folder.id),
    ['andar']
  )
  assert.deepEqual(
    roots[0].children[0].scenes.map(scene => scene.id),
    ['enfermaria']
  )
  assert.deepEqual(
    loose.map(scene => scene.id),
    ['solta', 'orfa']
  )
  assert.equal(folderSceneCount(roots[0]), 2)
})

test('nível, opções do seletor e nome limpo das pastas', () => {
  assert.equal(folderDepth(folders, 'ordem'), 1)
  assert.equal(folderDepth(folders, 'andar'), 2)
  assert.equal(
    folderDepth(
      [
        {id: 'a', parent_id: 'b'},
        {id: 'b', parent_id: 'a'},
      ],
      'a'
    ),
    2
  )
  assert.deepEqual(
    folderOptions(folders).map(option => option.label),
    ['Mapas da Ordem', 'Mapas da Ordem › Andar 2', 'Mapas da cidade']
  )
  assert.equal(cleanFolderName('   Sala   do  Veríssimo  '), 'Sala do Veríssimo')
  assert.equal(cleanFolderName('x'.repeat(90)).length, 80)
})

test('régua e "trazer todos" convertem entre tela e mapa', async () => {
  const {rulerDistance, rulerLabel, viewCenter, cameraFor} = await import('../src/lib/tabletop-tools.js')
  const scene = {width: 1400, height: 700}
  const distance = rulerDistance({x: 0, y: 0}, {x: 0.1, y: 0}, scene, 70)
  assert.equal(distance.squares, 2)
  assert.equal(distance.meters, 3)
  assert.equal(rulerLabel(distance), '2 quadrados · 3 m')
  const camera = cameraFor({x: 0.25, y: 0.75}, 2, scene, 0.5)
  const center = viewCenter(camera, scene, 0.5)
  assert.ok(Math.abs(center.x - 0.25) < 1e-9)
  assert.ok(Math.abs(center.y - 0.75) < 1e-9)
})
