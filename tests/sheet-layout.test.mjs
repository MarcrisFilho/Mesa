import assert from 'node:assert/strict'
import test from 'node:test'
import {BANDS, BLOCK_IDS, bandFor, minimumFor} from '../src/domain/sheet-layout/blocks.js'
import * as grid from '../src/domain/sheet-layout/grid.js'
import {BLANK, ORIGINAL, PRESETS} from '../src/domain/sheet-layout/presets.js'
import * as doc from '../src/domain/sheet-layout/document.js'

const block = (id, blockId, x, y, w = 4, h = 3, extra = {}) => ({id, type: 'block', blockId, x, y, w, h, ...extra})
const tabs = (id, blockIds, x, y, w = 4, h = 3, extra = {}) => ({
  id,
  type: 'tabs',
  blockIds,
  initial: blockIds[0],
  x,
  y,
  w,
  h,
  ...extra,
})
const at = (nodes, id) => {
  const {x, y, w, h} = grid.findNode(nodes, id)
  return [x, y, w, h]
}
const okay = result => {
  assert.equal(result.ok, true, result.reason)
  assert.equal(grid.hasOverlap(result.nodes), false)
  return result
}

test('cada modelo traz cada bloco uma vez, sem sobreposição e com aba inicial válida, nas três larguras', () => {
  assert.deepEqual(
    PRESETS.map(preset => preset.name),
    ['Equilibrado', 'Combate', 'Investigação', 'Rituais']
  )
  for (const layout of PRESETS) {
    for (const band of Object.keys(BANDS)) {
      const {nodes, hidden, cols} = doc.resolveVariant(layout, band)
      assert.deepEqual(grid.placedBlocks(nodes).sort(), [...BLOCK_IDS].sort(), `${layout.name} ${band}`)
      assert.deepEqual(hidden, [])
      assert.equal(grid.hasOverlap(nodes), false, `${layout.name} ${band}`)
      for (const node of nodes) {
        const min = grid.minimum(node, cols)
        assert.ok(node.x >= 0 && node.x + node.w <= cols, `${layout.name} ${band} ${node.id}`)
        assert.ok(node.w >= min.w && node.h >= min.h, `${layout.name} ${band} ${node.id} abaixo do mínimo`)
        if (node.type === 'tabs') assert.ok(node.blockIds.includes(node.initial))
      }
    }
    assert.equal(doc.readLayout(layout).status, 'ok')
  }
})

test('o Equilibrado tem as posições pedidas e as larguras de cada modelo batem com o plano', () => {
  const balanced = PRESETS[0].wide.nodes
  assert.deepEqual(at(balanced, 'e6'), [4, 7, 4, 4])
  assert.deepEqual(grid.findNode(balanced, 'e6').blockIds, ['inventory', 'dice'])
  const stacks = PRESETS.map(({wide}) => [...new Set(wide.nodes.map(node => `${node.x}+${node.w}`))])
  assert.deepEqual(stacks, [
    ['0+4', '4+4', '8+4'],
    ['0+3', '3+5', '8+4'],
    ['0+4', '4+5', '9+3'],
    ['0+3', '3+6', '9+3'],
  ])
})

test('a composição da original não se sobrepõe e só deixa Condições de fora, como a ficha atual', () => {
  assert.equal(grid.hasOverlap(ORIGINAL.wide.nodes), false)
  assert.deepEqual(ORIGINAL.wide.hidden, ['conditions'])
  assert.deepEqual(BLANK.wide.hidden, BLOCK_IDS)
})

test('as faixas mudam exatamente em 680 e 1080', () => {
  assert.deepEqual([390, 679, 680, 1079, 1080, 1366].map(bandFor), [
    'narrow',
    'narrow',
    'medium',
    'medium',
    'wide',
    'wide',
  ])
})

test('mover empurra em cadeia na ordem de linha, coluna e id, sem compactar o resto', () => {
  const nodes = [
    block('a', 'attributes', 0, 0),
    block('b', 'skills', 0, 3),
    block('c', 'attacks', 0, 6),
    block('d', 'rituals', 8, 9),
    block('e', 'dice', 4, 0),
  ]
  const frozen = structuredClone(nodes)
  const result = okay(grid.moveNode(nodes, 'e', {x: 0, y: 1}, 12))
  assert.deepEqual(result.pushed, ['a', 'b', 'c'])
  assert.deepEqual(at(result.nodes, 'e'), [0, 1, 4, 3])
  assert.deepEqual(at(result.nodes, 'a'), [0, 4, 4, 3])
  assert.deepEqual(at(result.nodes, 'b'), [0, 7, 4, 3])
  assert.deepEqual(at(result.nodes, 'c'), [0, 10, 4, 3])
  assert.deepEqual(at(result.nodes, 'd'), [8, 9, 4, 3], 'quem não foi atingido fica com o espaço vazio acima')
  assert.deepEqual(nodes, frozen, 'a lista recebida continua igual: desfazer é voltar a ela')
})

test('bloco fixo é obstáculo: não move, não redimensiona, não é empurrado e a operação explica o motivo', () => {
  const nodes = [
    block('a', 'attributes', 0, 0),
    block('p', 'skills', 0, 3, 4, 3, {pinned: true}),
    block('c', 'attacks', 4, 0),
  ]
  assert.match(grid.moveNode(nodes, 'p', {x: 0, y: 9}, 12).reason, /fixo/)
  assert.match(grid.resizeNode(nodes, 'p', {h: 5}, 12).reason, /fixo/)
  assert.match(grid.moveNode(nodes, 'c', {x: 0, y: 2}, 12).reason, /Perícias está fixo/)
  const result = okay(grid.moveNode(nodes, 'c', {x: 0, y: 0}, 12))
  assert.deepEqual(at(result.nodes, 'p'), [0, 3, 4, 3])
  assert.deepEqual(at(result.nodes, 'a'), [0, 6, 4, 3], 'o empurrado pula o bloco fixo')
})

test('redimensionar respeita o mínimo e a borda da grade', () => {
  const nodes = [block('a', 'attributes', 0, 0), block('b', 'skills', 4, 0)]
  assert.match(grid.resizeNode(nodes, 'a', {w: 1}, 12).reason, /pelo menos 3 colunas/)
  assert.match(grid.resizeNode(nodes, 'b', {w: 9}, 12).reason, /fora da grade/)
  assert.match(grid.moveNode(nodes, 'a', {x: -1, y: 0}, 12).reason, /fora da grade/)
  const wider = okay(grid.resizeNode(nodes, 'a', {w: 6}, 12))
  assert.deepEqual(wider.pushed, ['b'])
})

test('agrupar mantém o lugar e a ordem do destino, usa o maior mínimo e achata grupos', () => {
  const nodes = [
    tabs('g', ['inventory', 'dice'], 4, 0),
    tabs('k', ['rituals', 'abilities'], 0, 0),
    block('r', 'resistances', 8, 0, 2, 1),
  ]
  const joined = okay(grid.joinTabs(nodes, 'k', 'g', 12)).nodes
  assert.deepEqual(grid.findNode(joined, 'g').blockIds, ['inventory', 'dice', 'rituals', 'abilities'])
  assert.equal(grid.findNode(joined, 'g').initial, 'inventory')
  assert.deepEqual(at(joined, 'g'), [4, 0, 4, 3])
  assert.equal(grid.findNode(joined, 'k'), undefined)
  const grown = grid.findNode(okay(grid.joinTabs(joined, 'g', 'r', 12)).nodes, 'r')
  const min = minimumFor(grown.blockIds, 12)
  assert.ok(grown.w >= min.w && grown.h >= min.h)
  assert.deepEqual(grown.blockIds, ['resistances', 'inventory', 'dice', 'rituals', 'abilities'])
  const one = okay(grid.joinTabs(nodes, 'k', 'g', 12, 'abilities')).nodes
  assert.deepEqual(grid.findNode(one, 'k').blockId, 'rituals', 'arrastar uma aba leva só ela')
  assert.match(grid.joinTabs(nodes, 'g', 'g', 12).reason, /outro bloco/)
})

test('abas: ordenar, trocar a inicial, tirar uma a uma até o contêiner sumir', () => {
  let nodes = [tabs('g', ['inventory', 'dice', 'rituals'], 0, 0)]
  nodes = okay(grid.moveTab(nodes, 'g', 'rituals', -1)).nodes
  assert.deepEqual(nodes[0].blockIds, ['inventory', 'rituals', 'dice'])
  nodes = okay(grid.setInitialTab(nodes, 'g', 'rituals')).nodes
  nodes = okay(grid.hideBlock(nodes, 'rituals', 12)).nodes
  assert.equal(nodes[0].initial, 'dice', 'a próxima vira inicial')
  const last = okay(grid.setInitialTab([tabs('g', ['inventory', 'dice', 'rituals'], 0, 0)], 'g', 'rituals')).nodes
  assert.equal(grid.hideBlock(last, 'rituals', 12).nodes[0].initial, 'dice', 'sem próxima, a antecessora')
  nodes = okay(grid.hideBlock(nodes, 'inventory', 12)).nodes
  assert.deepEqual([nodes[0].type, nodes[0].blockId, 'blockIds' in nodes[0]], ['block', 'dice', false])
  assert.deepEqual(okay(grid.hideBlock(nodes, 'dice', 12)).nodes, [])
})

test('extrair para uma célula, dissolver o grupo e adicionar uma vez só', () => {
  const nodes = [tabs('g', ['inventory', 'dice', 'rituals'], 0, 0), block('a', 'attacks', 0, 3)]
  const out = okay(grid.extractBlock(nodes, 'dice', {x: 0, y: 3}, 12))
  assert.deepEqual(out.pushed, ['a'])
  assert.deepEqual(grid.findNode(out.nodes, 'g').blockIds, ['inventory', 'rituals'])
  const loose = okay(grid.dissolveGroup(nodes, 'g', 12)).nodes
  assert.equal(loose.length, 4)
  assert.ok(loose.every(node => node.type === 'block'))
  assert.match(grid.addBlock(nodes, 'dice', null, 12).reason, /já está/)
  const added = okay(grid.addBlock(nodes, 'notes', null, 12)).nodes
  assert.deepEqual(at(added, 'n1').slice(0, 2), [4, 0], 'primeira posição livre')
})

test('mover antes e depois troca com o vizinho, e a coluna única nunca deixa buraco', () => {
  const nodes = grid.stack([
    block('a', 'attributes', 0, 0, 1),
    block('b', 'skills', 0, 0, 1, 5),
    block('c', 'attacks', 0, 0, 1),
  ])
  const order = result => [...okay(result).nodes].sort(grid.byPosition).map(node => node.id)
  assert.deepEqual(order(grid.moveInOrder(nodes, 'c', -1, 1)), ['a', 'c', 'b'])
  assert.deepEqual(order(grid.moveNode(nodes, 'a', {x: 0, y: 8}, 1)), ['b', 'c', 'a'])
  assert.deepEqual(order(grid.hideBlock(nodes, 'skills', 1)), ['a', 'c'])
  assert.equal(grid.hideBlock(nodes, 'skills', 1).nodes[1].y, 3)
  assert.match(grid.moveInOrder(nodes, 'a', -1, 1).reason, /primeiro/)
  const wide = [block('a', 'attributes', 0, 0), block('b', 'skills', 4, 0)]
  assert.deepEqual(order(grid.moveInOrder(wide, 'b', -1, 12)), ['b', 'a'])
})

test('sequências longas de operações nunca sobrepõem nem repetem bloco', () => {
  let seed = 7
  const random = max => (seed = (seed * 16807) % 2147483647) % max
  for (const cols of [12, 6, 1]) {
    const band = cols === 12 ? 'wide' : cols === 6 ? 'medium' : 'narrow'
    let {nodes} = doc.resolveVariant(PRESETS[1], band)
    for (let step = 0; step < 600; step++) {
      const node = nodes[random(nodes.length)],
        blockId = BLOCK_IDS[random(BLOCK_IDS.length)]
      const result = [
        () => node && grid.moveNode(nodes, node.id, {x: random(cols), y: random(20)}, cols),
        () => node && grid.resizeNode(nodes, node.id, {w: 1 + random(cols), h: 1 + random(8)}, cols),
        () => node && grid.joinTabs(nodes, node.id, nodes[random(nodes.length)].id, cols),
        () => grid.extractBlock(nodes, blockId, random(2) ? {x: random(cols), y: random(20)} : null, cols),
        () => grid.hideBlock(nodes, blockId, cols),
        () => grid.addBlock(nodes, blockId, null, cols),
        () => node && grid.setNodeOptions(nodes, node.id, {pinned: !random(5)}),
      ][random(7)]()
      if (!result?.ok) continue
      nodes = result.nodes
      assert.equal(grid.hasOverlap(nodes), false, `passo ${step} em ${cols} colunas`)
      const placed = grid.placedBlocks(nodes)
      assert.equal(new Set(placed).size, placed.length)
    }
  }
})

test('projeção: a base manda, a variante ajustada fica independente e pode voltar ao automático', () => {
  const base = PRESETS[0]
  const order = doc.resolveVariant(base, 'narrow').nodes.map(node => node.id)
  assert.deepEqual(
    order,
    [...base.wide.nodes].sort(grid.byPosition).map(node => node.id)
  )
  const medium = doc.resolveVariant(base, 'medium')
  assert.equal(medium.derived, true)
  const tuned = doc.editVariant(base, 'medium', grid.hideBlock(medium.nodes, 'portrait', 6).nodes)
  assert.deepEqual(doc.customBands(tuned), ['medium'])
  assert.deepEqual(tuned.medium.hidden, ['portrait'])
  const changedBase = doc.editVariant(tuned, 'wide', grid.hideBlock(tuned.wide.nodes, 'skills', 12).nodes)
  assert.ok(grid.nodeOfBlock(doc.resolveVariant(changedBase, 'medium').nodes, 'skills'), 'a ajustada não muda')
  assert.equal(grid.nodeOfBlock(doc.resolveVariant(changedBase, 'narrow').nodes, 'skills'), undefined)
  const reset = doc.resetVariant(changedBase, 'medium')
  assert.equal(grid.nodeOfBlock(doc.resolveVariant(reset, 'medium').nodes, 'skills'), undefined)
})

test('bloco indisponível some só da tela; bloco desconhecido continua guardado depois de editar', () => {
  const nodes = [
    tabs('g', ['inventory', 'futuro', 'dice'], 0, 0, 4, 3, {initial: 'futuro'}),
    tabs('k', ['notes', 'tokens'], 4, 0),
  ]
  const {nodes: shown, missing} = doc.visibleNodes(nodes, ['inventory', 'dice', 'notes'])
  assert.deepEqual(missing, ['futuro', 'tokens'])
  assert.deepEqual([shown[0].blockIds, shown[0].initial], [['inventory', 'dice'], 'dice'])
  assert.deepEqual([shown[1].type, shown[1].blockId], ['block', 'notes'])
  const layout = doc.readLayout({...BLANK, id: 'x', wide: {nodes, hidden: ['oculto-futuro']}}).layout
  assert.ok(doc.editVariant(layout, 'wide', nodes).wide.hidden.includes('oculto-futuro'))
  assert.deepEqual(doc.newBlocks({nodes: [], hidden: ['notes']}, ['notes', 'dice']), ['dice'])
})

test('leitura: conserta repetição e sobreposição, recusa lixo e guarda formato futuro intacto', () => {
  const layout = nodes => ({...BLANK, id: 'x', name: 'Teste', wide: {nodes, hidden: []}})
  const fixed = doc.readLayout(
    layout([tabs('g', ['dice', 'notes'], 0, 0), block('b', 'dice', 0, 1), block('c', 'skills', 0, 2)])
  )
  assert.deepEqual(fixed.notes, ['repaired'])
  assert.equal(grid.hasOverlap(fixed.layout.wide.nodes), false)
  assert.equal(grid.placedBlocks(fixed.layout.wide.nodes).filter(id => id === 'dice').length, 1)
  for (const bad of [
    null,
    7,
    {},
    layout('x'),
    layout([block('a', 'dice', 10, 0)]),
    layout([block('a', 'dice', 0, 0.5)]),
    layout([block('a', '<img>', 0, 0)]),
    layout([block('a', 'dice', 0, 0), block('a', 'notes', 4, 0)]),
    layout([{...block('a', 'dice', 0, 0), type: 'html'}]),
    {...layout([]), name: '  '},
  ])
    assert.equal(doc.readLayout(bad).status, 'invalid', JSON.stringify(bad))
  const future = {...layout([]), format: 9, novidade: {a: 1}}
  const prefs = doc.readPreferences({format: 1, active: {full: 'layout:x', window: 'inherit'}, layouts: [future]})
  assert.deepEqual(doc.resolveActive(prefs, 'full'), {
    ref: 'layout:x',
    inherited: false,
    layout: null,
    problem: 'future',
  })
  assert.deepEqual(doc.writePreferences(prefs).layouts, [future])
  assert.equal(doc.readPreferences({format: 2}).readable, false)
})

test('migração de formato anda um passo por vez e para se faltar um passo', () => {
  const steps = {1: raw => ({...raw, a: true}), 2: raw => ({...raw, b: raw.a})}
  assert.deepEqual(doc.migrateLayout({format: 1}, steps, 3), {format: 3, a: true, b: true})
  assert.equal(doc.migrateLayout({format: 1}, {2: steps[2]}, 3), null)
})

test('preferências: modelo de fábrica vira cópia, contexto compartilhado separa e excluir volta à original', () => {
  let prefs = doc.EMPTY_PREFERENCES
  assert.equal(doc.resolveActive(prefs, 'window').layout, null)
  prefs = doc.setActive(prefs, 'full', 'preset:combate')
  assert.equal(doc.resolveActive(prefs, 'window').layout.name, 'Combate', 'a janela herda')
  let saved = doc.saveLayout(prefs, {context: 'full', layout: PRESETS[1], name: 'Meu combate', newId: 'l1'})
  assert.deepEqual(
    [saved.prefs.active.full, saved.layout.origin, 'summary' in saved.layout],
    ['layout:l1', 'combate', false]
  )
  prefs = saved.prefs
  saved = doc.saveLayout(prefs, {context: 'full', layout: saved.layout, name: 'Meu combate', newId: 'nao-usado'})
  assert.deepEqual([saved.layout.id, saved.layout.revision, saved.prefs.entries.length], ['l1', 2, 1])
  const own = doc.saveLayout(saved.prefs, {context: 'window', layout: saved.layout, name: 'Meu combate', newId: 'l2'})
  assert.deepEqual(own.prefs.active, {full: 'layout:l1', window: 'layout:l2'})
  assert.equal(own.layout.name, 'Meu combate (2)')
  const moved = doc.setActive(own.prefs, 'full', 'preset:rituais')
  assert.equal(moved.active.window, 'layout:l2', 'a janela personalizada não acompanha')
  prefs = doc.duplicateLayout(own.prefs, 'l1', 'l3')
  prefs = doc.renameLayout(prefs, 'l3', '  <b>Outro</b>  ')
  assert.equal(doc.findEntry(prefs, 'l3').name, 'b Outro /b')
  assert.deepEqual(doc.deleteLayout(prefs, 'l2').active, {full: 'layout:l1', window: 'original'})
  assert.throws(() => doc.renameLayout(prefs, 'l3', ' '), /nome/)
  let full = prefs
  for (let n = 0; full.entries.length < doc.MAX_LAYOUTS; n++) full = doc.duplicateLayout(full, 'l1', `d${n}`)
  assert.throws(() => doc.duplicateLayout(full, 'l1', 'demais'), /Exclua um/)
})

test('pixels: conteúdo maior desce só quem está abaixo e o espaço vazio escolhido continua', () => {
  const nodes = [block('a', 'attributes', 0, 0), block('b', 'skills', 0, 4), block('c', 'attacks', 4, 0)]
  const size = {cols: 12, width: 1188, row: 80, gap: 12}
  const plain = grid.pixelLayout(nodes, size).boxes
  assert.deepEqual([plain.get('a').width, plain.get('a').height, plain.get('b').top], [388, 228, 320])
  const grown = grid.pixelLayout(nodes, {...size, heights: {a: 500}}).boxes
  assert.equal(grown.get('b').top, 500 + 12 + 80)
  assert.equal(grown.get('c').top, 0)
})
