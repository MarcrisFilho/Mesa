import test from 'node:test'
import assert from 'node:assert/strict'
import {
  copiedSheet,
  copiedTokenImage,
  copiedTokenRow,
  copiedTokenTransform,
  copiesSheet,
  nextCopyName,
  pasteSpot,
} from '../src/lib/tabletop-token-copy.js'

const token = {
  id: 't',
  scene_id: 's',
  display_name: 'Zumbi',
  name_visible: true,
  visibility: 'master',
  visual_state: 'wounded',
  image_asset_id: 'img',
  size: 1.4,
  rotation: 0,
  flipped: false,
  x: 0.5,
  y: 0.5,
  revision: 7,
}

test('Cópias recebem o próximo número livre', () => {
  assert.equal(nextCopyName('Zumbi', ['Zumbi']), 'Zumbi 2')
  assert.equal(nextCopyName('Zumbi', ['zumbi 2', 'Zumbi 3']), 'Zumbi 4')
  assert.equal(nextCopyName('Zumbi 2', ['Zumbi 2']), 'Zumbi 3')
  assert.equal(nextCopyName('47', ['47']), '47 2')
  assert.ok(nextCopyName('x'.repeat(120)).length <= 90)
})

test('A cópia preserva aparência e visibilidade e não leva id nem revisão', () => {
  const row = copiedTokenRow(token, {sceneId: 'n', spot: {x: 0.1, y: 0.2}, name: 'Zumbi 2', imageId: 'img'})
  assert.deepEqual(row, {
    scene_id: 'n',
    display_name: 'Zumbi 2',
    name_visible: true,
    visibility: 'master',
    visual_state: 'wounded',
    image_asset_id: 'img',
    size: 1.4,
    x: 0.1,
    y: 0.2,
  })
  const secret = {...token, name_visible: false, display_name: 'Desconhecido'}
  const hidden = copiedTokenRow(secret, {sceneId: 'n', spot: {x: 0, y: 0}, name: 'Zumbi 2', entityId: 'e'})
  assert.equal(hidden.display_name, 'Desconhecido')
  assert.equal(hidden.campaign_character_id, 'e')
})

test('Só a imagem da campanha é reaproveitada direto', () => {
  assert.equal(copiedTokenImage(token).reusable, true)
  assert.equal(copiedTokenImage({...token, image_asset_id: null}).reusable, true)
  assert.equal(copiedTokenImage({...token, manual_image_asset_id: 'ficha'}).reusable, false)
  assert.equal(copiedTokenImage({...token, image_asset_id: null, automatic_image_asset_id: 'a'}).reusable, false)
  assert.deepEqual(copiedTokenImage({...token, variant_image_key: 'v'}), {variant: 'v', assetId: null, reusable: false})
})

test('Cola no mouse ou ao lado do original, sempre dentro do mapa', () => {
  assert.deepEqual(pasteSpot(token, {x: 0.3, y: 0.7}), {x: 0.3, y: 0.7})
  assert.deepEqual(pasteSpot(token, null), {x: 0.54, y: 0.54})
  assert.deepEqual(pasteSpot(token, {x: 0.3, y: 0.7}, 1), {x: 0.34, y: 0.74})
  const edge = pasteSpot({x: 0.99, y: 0.01}, null, 1)
  assert.ok(edge.x > 0 && edge.x < 0.99 && edge.y > 0)
})

test('Giro, espelho e ficha', () => {
  assert.equal(copiedTokenTransform(token), null)
  assert.deepEqual(copiedTokenTransform({...token, rotation: 90, flipped: true}), {rotation: 90, flipped: true})
  assert.equal(copiesSheet({kind: 'creature'}), true)
  assert.equal(copiesSheet({kind: 'player_character'}), false)
  assert.equal(copiesSheet(undefined), false)
  const sheet = {a: 1, modules: {b: 2, creature_v1: {name: 'Zumbi', hp: 3}}}
  assert.deepEqual(copiedSheet(sheet, 'Zumbi 2').modules, {b: 2, creature_v1: {name: 'Zumbi 2', hp: 3}})
  assert.equal(sheet.modules.creature_v1.name, 'Zumbi')
  assert.deepEqual(copiedSheet({a: 1}, 'x'), {a: 1})
})
