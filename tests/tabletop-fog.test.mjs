import test from 'node:test'
import assert from 'node:assert/strict'
import {changedFog, drawFog, fogPoint, mergeFog, transformFog} from '../src/lib/tabletop-fog.js'
import {tabletopTokenAppearance} from '../src/lib/tabletop-token-motion.js'

test('retângulos usam coordenadas do mapa ao mover a câmera e aproximar', () => {
  const drag = (bounds, a, b) => drawFog(fogPoint(bounds, ...a), fogPoint(bounds, ...b))
  const area = {x: 0.2, y: 0.2, width: 0.4, height: 0.5, hidden: true}
  assert.deepEqual(drag({left: 0, top: 0, width: 200, height: 100}, [40, 20], [120, 70]), area)
  assert.deepEqual(drag({left: -130, top: 90, width: 600, height: 300}, [230, 300], [-10, 150]), area)
  assert.equal(drag({left: 0, top: 0, width: 100, height: 100}, [25, 25], [25, 25]), null)
  const square = drag({left: 0, top: 0, width: 200, height: 100}, [40, 20], [60, 40])
  assert.equal(square.width * 200, square.height * 100)
})

test('movimento e oito bordas/cantos mantêm as áreas dentro do mapa', () => {
  const area = {x: 0.1, y: 0.1, width: 0.4, height: 0.5, hidden: false}
  const point = {x: 10000, y: 10000}
  assert.deepEqual(transformFog(area, point, {x: 100000, y: 0}), {...area, x: 0.6, y: 0})
  assert.deepEqual(transformFog(area, point, {x: 0, y: 0}, 'nw'), {x: 0, y: 0, width: 0.5, height: 0.6, hidden: false})
  assert.deepEqual(transformFog(area, point, {x: 20000, y: 20000}, 'se'), {...area, width: 0.5, height: 0.6})
  for (const edge of ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw']) {
    const next = transformFog(area, point, {x: 100000, y: 100000}, edge)
    assert.ok(next.width >= 0.002 && next.height >= 0.002)
    assert.ok(next.x + next.width <= 1 && next.y + next.height <= 1)
  }
  assert.equal(changedFog(area, transformFog(area, point, point)), false)
})

test('reconexão e troca de cena reconciliam snapshots sem restaurar revisão anterior', () => {
  const a = {scene_id: 'a', revision: 2, areas: {}},
    b = {scene_id: 'b', revision: 1, areas: {}}
  assert.equal(mergeFog(a, {...a, revision: 1}, 'a'), a)
  assert.equal(mergeFog(a, b, 'a'), a)
  assert.equal(mergeFog(a, b, 'b'), b)
  assert.equal(mergeFog(b, a, 'b'), b)
  assert.equal(mergeFog(null, a, 'a'), a)
})

test('tokens livres mantêm estado próprio e queda sem imagem reutiliza o asset em memória', () => {
  const token = {campaign_character_id: 'npc', visual_state: 'marked', image_asset_id: 'original'}
  assert.deepEqual(tabletopTokenAppearance({...token, automatic_down: true}), {state: 'down', assetId: 'original'})
  assert.deepEqual(tabletopTokenAppearance({...token, automatic_down: false}), {state: 'marked', assetId: 'original'})
  assert.deepEqual(tabletopTokenAppearance({...token, campaign_character_id: null}), {
    state: 'marked',
    assetId: 'original',
  })
})
