import test from 'node:test'
import assert from 'node:assert/strict'
import * as g from '../src/domain/mural-geometry.js'
import * as s from '../src/domain/mural-state.js'
import * as d from '../src/domain/mural-documents.js'

const near = (a, b, e = 0.02) => assert.ok(Math.abs(a - b) <= e, `${a} ≈ ${b}`)

test('fio acompanha o alfinete quando o papel anda, gira e muda de tamanho', () => {
  const box = {x: 100, y: 100, w: 200, h: 100, rot: 0}
  assert.deepEqual(g.anchorPoint(box, {x: 0, y: 0}), {x: 100, y: 100})
  const turned = g.anchorPoint({...box, rot: 90}, {x: 0, y: 0})
  near(turned.x, 250)
  near(turned.y, 50)
  const at = g.toAnchor({...box, rot: 37}, g.anchorPoint({...box, rot: 37}, {x: 0.2, y: 0.8}))
  near(at.x, 0.2)
  near(at.y, 0.8)
})

test('redimensionar papel girado mantém o canto oposto parado', () => {
  for (const rot of [0, 12, -33, 90, 170])
    for (const corner of ['se', 'nw', 'ne', 'sw', 'e', 's']) {
      const box = {x: 50, y: 60, w: 240, h: 180, rot}
      const fixed = {
        x: corner.includes('e') ? 0 : corner.includes('w') ? 1 : 0.5,
        y: corner.includes('s') ? 0 : corner.includes('n') ? 1 : 0.5,
      }
      const before = g.anchorPoint(box, fixed)
      const next = g.resizeBox(box, corner, {x: 400, y: 420}, {ratio: corner.length === 2})
      const after = g.anchorPoint(next, fixed)
      near(before.x, after.x)
      near(before.y, after.y)
      if (corner.length === 2) near(next.w / next.h, 240 / 180)
      assert.ok(next.w >= 40 && next.h >= 40)
    }
})

test('alinhar, distribuir, enquadrar e simplificar traço', () => {
  const boxes = [
    {id: 'a', x: 0, y: 0, w: 100, h: 50, rot: 0},
    {id: 'b', x: 130, y: 40, w: 60, h: 50, rot: 0},
    {id: 'c', x: 500, y: 90, w: 100, h: 50, rot: 0},
  ]
  assert.deepEqual(
    g.alignBoxes(boxes, 'left').map(b => b.x),
    [0, 0, 0]
  )
  assert.deepEqual(
    g.alignBoxes(boxes, 'bottom').map(b => b.y),
    [90, 90, 90]
  )
  assert.equal(g.distributeBoxes(boxes, 'x').find(b => b.id === 'b').x, 270)
  const view = g.frameView({x: 0, y: 0, w: 1000, h: 500}, 1160, 660, {pad: 80})
  near(view.zoom, 1)
  near(view.x, 80)
  const line = Array.from({length: 5000}, (_, i) => [i, Math.sin(i / 50) * 40])
  const stroke = g.strokeItem(line)
  assert.ok(stroke.points.length <= 600 && stroke.points.length > 20)
  assert.ok(stroke.points.every(p => p[0] >= 0 && p[0] <= 1 && p[1] >= 0 && p[1] <= 1))
  assert.ok(g.strokePath(stroke.points, stroke.w, stroke.h).startsWith('M'))
  assert.deepEqual(g.normalRect({x: 0.5, y: 0.9}, {x: 0.1, y: -3}), [0.1, 0, 0.4, 0.9])
})

const row = (id, v = {}) => ({id, kind: 'note', author: 'ana', x: 0, y: 0, w: 10, h: 10, z: 0, rev: 1, ...v})

test('mudança local aparece na hora e cede ao servidor', () => {
  const {base} = s.mergeChange(
    s.emptyBase(),
    {items: [row('a'), row('b')], links: [{id: 'l', from: 'a', to: 'b', rev: 1}]},
    {full: true}
  )
  const op = s.setOp('item', base.items.get('a'), {x: 50, y: 0, data: {text: 'oi'}})
  assert.deepEqual(op.v, {x: 50, data: {text: 'oi'}})
  assert.deepEqual(op.was, {x: 0, data: {text: null}})
  assert.equal(s.setOp('item', base.items.get('a'), {x: 0}), null)
  const pending = [{me: 'ana', ops: [op]}]
  assert.equal(s.visibleState(base, pending).items.get('a').x, 50)
  assert.equal(base.items.get('a').x, 0, 'a base confirmada não muda')
  s.mergeChange(base, {items: [row('a', {x: 7, rev: 3})]})
  s.mergeChange(base, {items: [row('a', {x: 99, rev: 2})]})
  assert.equal(base.items.get('a').x, 7, 'revisão antiga não volta no tempo')
  // Apagar esconde o fio; voltar devolve.
  const without = s.visibleState(base, [{me: 'ana', ops: [{t: 'item', op: 'del', id: 'a'}]}])
  assert.equal(without.links.size, 0)
  assert.equal(s.visibleState(base).links.size, 1)
  s.mergeChange(base, {gone: ['b']})
  assert.equal(s.visibleState(base).links.size, 0)
})

test('desfazer e refazer carregam o valor que cada lado espera encontrar', () => {
  const base = s.mergeChange(s.emptyBase(), {items: [row('a')]}, {full: true}).base
  const move = s.setOp('item', base.items.get('a'), {x: 50})
  const add = {t: 'item', op: 'add', id: 'n', v: {kind: 'note', x: 1, y: 1, w: 5, h: 5}}
  const before = s.visibleState(base),
    after = s.visibleState(base, [{me: 'ana', ops: [move, add]}])
  const undo = s.invert(before, [move, add])
  assert.deepEqual(undo, [
    {t: 'item', op: 'del', id: 'n'},
    {t: 'item', op: 'set', id: 'a', v: {x: 0}, was: {x: 50}},
  ])
  const redo = s.redoOps(after, [move, add])
  assert.equal(redo[1].op, 'undel')
  assert.equal(redo[1].row.id, 'n')
  assert.ok(!('row' in s.wireOps(redo)[1]), 'o rascunho local não vai para a rede')
})

test('botões seguem a mesma regra do servidor', () => {
  const state = {role: 'player', me: 'ana', rights: {move: true}, deliveries: new Map([['d', {fixed: true}]])}
  assert.equal(s.canEdit(state, row('a', {author: 'beto', lock: 0}), 'move'), true)
  assert.equal(s.canEdit(state, row('a', {author: 'beto', lock: 0}), 'edit'), false)
  assert.equal(s.canEdit(state, row('a', {delivery: 'd', lock: 0}), 'move'), false)
  assert.equal(s.canEdit(state, row('a', {lock: 2}), 'lock'), false)
  assert.equal(s.canEdit({...state, role: 'master'}, row('a', {author: 'beto', lock: 0}), 'private'), false)
  assert.equal(s.fold('Ação É'), 'acao e')
})

test('vaga livre não cobre papéis, ignora regiões e prefere o ponto pedido', () => {
  const size = {w: 200, h: 150},
    near = {x: 0, y: 0}
  assert.deepEqual(g.freePlace([], size, near), {x: -100, y: -75})
  const items = [
    {kind: 'region', x: -2000, y: -2000, w: 4000, h: 4000, rot: 0},
    {kind: 'evidence', x: -100, y: -100, w: 200, h: 200, rot: 10},
  ]
  const spot = g.freePlace(items, size, near)
  assert.equal(g.intersects({...spot, ...size}, g.bounds([items[1]])), false)
  assert.ok(Math.hypot(spot.x + 100, spot.y + 75) < 400)
})

test('documento vai para a mesa sem o mestre escolher nada', () => {
  assert.equal(d.titleFrom('retrato_da_vitima.png', 'photo'), 'Retrato da vitima')
  assert.equal(d.titleFrom('Carta de Otávio.pdf'), 'Carta de Otávio')
  for (const name of ['IMG_20261218_223011.jpg', 'WhatsApp Image 2026-12-18 at 22.10.33 (1).jpeg', 'DSC0042.JPG', ''])
    assert.equal(d.titleFrom(name, 'photo'), 'Foto', name)
  assert.equal(d.titleFrom('0b5f7c1e-1111-4222-8333-abcdefabcdef.pdf'), 'Documento')
  assert.equal(d.kindFrom('Mapa_do_Esgoto.pdf', false), 'map')
  assert.equal(d.kindFrom('diário da irmã.png', true), 'diary')
  assert.equal(d.kindFrom('beco.png', true), 'photo')
  assert.equal(d.kindFrom('cartaz.pdf', false), 'document')
  const doc = {title: 'Carta', preset: {}}
  assert.deepEqual(d.deliveryOf(doc), {
    title: 'Carta',
    description: '',
    audience: 'all',
    readers: [],
    download: true,
    movers: null,
  })
  const some = d.deliveryOf(doc, {audience: 'some', readers: ['a'], download: false, fixed: true, title: 'Papel'})
  assert.deepEqual(
    [some.title, some.audience, some.readers, some.download, some.movers],
    ['Papel', 'some', ['a'], false, []]
  )
})

test('página coberta vai no lugar da original, e o texto da imagem só sai se o mestre marcar', () => {
  const pages = [
    {id: 'a', asset_id: 1},
    {id: 'b', asset_id: 2},
    {id: 'c', asset_id: 3, source_page_id: 'b'},
    {id: 'd', asset_id: null},
  ]
  const ids = preset => d.publicPages(pages, preset).map(({page, text}) => page.id + (text ? '+' : ''))
  assert.deepEqual(ids(), ['a', 'c', 'd+'])
  assert.deepEqual(ids({pages: {b: true, a: false}}), ['a', 'b+'])
  // Escolha feita em outra versão do documento não vale para esta.
  assert.deepEqual(ids({pages: {antiga: true}}), ['a', 'c', 'd+'])
})

test('entrega nova troca o mapa, para a tela perceber', () => {
  const base = s.emptyBase(),
    before = base.deliveries
  const {base: next} = s.mergeChange(base, {deliveries: [{id: 'x', pages: []}]})
  assert.notEqual(next.deliveries, before)
  assert.equal(before.size, 0)
})

test('girar pela alça de baixo não vira o papel de cabeça para baixo no primeiro clique', () => {
  const box = {x: 0, y: 0, w: 200, h: 100, rot: 0}
  const handle = {x: 100, y: 150} // alça abaixo do papel
  assert.equal(g.angleTo(box, handle, false, handle), 0)
  // Ponteiro dá um quarto de volta em torno do centro (100, 50): o papel acompanha 90°.
  assert.equal(g.angleTo(box, {x: 0, y: 50}, false, handle), 90)
  // Papel já girado continua de onde estava.
  assert.equal(g.angleTo({...box, rot: 30}, handle, false, handle), 30)
  assert.equal(g.angleTo({...box, rot: 170}, {x: 0, y: 50}, false, handle), -100)
  assert.equal(g.angleTo(box, {x: 3, y: 60}, true, handle), 90)
})
