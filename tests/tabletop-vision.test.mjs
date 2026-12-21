import test from 'node:test'
import assert from 'node:assert/strict'
import {
  angleDelta,
  blockersOf,
  compassName,
  compileWalls,
  createLightStore,
  createView,
  directionTo,
  doorsOf,
  inCone,
  normalizeDegrees,
  paintMask,
  pointInPolygon,
  sectorOf,
  sightBlocked,
  visibilityPolygon,
  stepBlocked,
  walkStep,
  nearRadius,
} from '../src/lib/tabletop-vision.js'
import {
  addWall,
  cutDoor,
  moveNode,
  pushHistory,
  readDraft,
  redo,
  removeWall,
  snapPoint,
  splitWall,
  startHistory,
  storeDraft,
  undo,
  wallWarnings,
} from '../src/lib/tabletop-vision-editor.js'

const W = 1600,
  H = 900
// Página 22 do dossiê: divisória em y = 236 com porta de x = 1106 a 1149.
const ANA = [1080, 580],
  BRUNO = [689, 685],
  CLUE = [1148, 116]
const bar = open =>
  compileWalls([[0, 236, 1106, 236], [1149, 236, W, 236], ...(open ? [] : [[1106, 236, 1149, 236]])], W, H)
const torch = (from, to) => ({enabled: true, range: 800, aperture: 60, direction: directionTo(...from, ...to)})
const sees = (geo, from, to, light) => !sightBlocked(geo, ...from, ...to) && (!light || inCone(light, ...from, ...to))
const area = polygon => {
  let sum = 0
  for (let i = 0, j = polygon.length - 2; i < polygon.length; j = i, i += 2)
    sum += polygon[j] * polygon[i + 1] - polygon[i] * polygon[j + 1]
  return Math.abs(sum / 2)
}
const random = seed => () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296
  return seed / 4294967296
}
const maze = (count, seed, w = 4000, h = 3000) => {
  const next = random(seed)
  return Array.from({length: count}, () => {
    const x = next() * w,
      y = next() * h,
      turn = next() * Math.PI * 2,
      size = 40 + next() * 260
    const clamp = (value, top) => Math.max(0, Math.min(top, value))
    return [x, y, clamp(x + Math.cos(turn) * size, w), clamp(y + Math.sin(turn) * size, h)]
  })
}

test('Bode Rouco: porta fechada ninguém vê, aberta só Ana vê, girar perde a pista', () => {
  for (const [who, expected] of [
    [ANA, [false, true]],
    [BRUNO, [false, false]],
  ])
    assert.deepEqual(
      [false, true].map(open => sees(bar(open), who, CLUE, torch(who, CLUE))),
      expected
    )
  const turned = torch(ANA, CLUE)
  turned.direction = normalizeDegrees(turned.direction - 63)
  assert.equal(sees(bar(true), ANA, CLUE, turned), false)
  assert.equal(sees(bar(true), ANA, CLUE, {...torch(ANA, CLUE), enabled: false}), false)
  assert.equal(sees(bar(true), ANA, CLUE, {...torch(ANA, CLUE), range: 400}), false)
})

test('ângulos circulares: 359 e 1 são vizinhos, e as bordas do cone valem', () => {
  assert.equal(angleDelta(359, 1), 2)
  assert.equal(angleDelta(1, 359), -2)
  assert.equal(normalizeDegrees(-0.00000000000001), 0)
  const light = {enabled: true, range: 100, aperture: 60, direction: 359}
  assert.equal(inCone(light, 0, 0, 50, 1), true)
  assert.equal(inCone(light, 0, 0, 50, -20), true)
  assert.equal(inCone(light, 0, 0, 50, 40), false)
  assert.equal(inCone(light, 0, 0, 101, 0), false)
  assert.equal(inCone({...light, aperture: 360}, 0, 0, -50, 0), true)
  assert.deepEqual(
    [0, 44, 90, 180, 270, 359].map(a => compassName(sectorOf(a))),
    ['leste', 'sudeste', 'sul', 'oeste', 'norte', 'leste']
  )
})

test('sala vazia: o polígono é o mapa inteiro', () => {
  const geo = compileWalls([], W, H)
  assert.ok(Math.abs(area(visibilityPolygon(geo, 400, 300)) - W * H) < 5)
  // Origem exatamente na borda ainda enxerga a sala.
  assert.ok(Math.abs(area(visibilityPolygon(geo, 0, 300)) - W * H) < W)
  assert.deepEqual(visibilityPolygon(geo, -3, 300), [])
})

test('sala em L, pilar, diagonal, corredor e cruzamento', () => {
  // L: quem está na perna de baixo não vê o fundo da outra perna.
  const ell = compileWalls(
    [
      [500, 0, 500, 500],
      [500, 500, W, 500],
    ],
    W,
    H
  )
  assert.equal(sees(ell, [1500, 700], [250, 800]), true)
  assert.equal(sees(ell, [1500, 700], [250, 50]), false)
  assert.equal(sees(ell, [1500, 700], [900, 300]), false)
  // Pilar: sombra atrás, visão livre dos lados.
  const pillar = compileWalls(
    [
      [780, 430, 820, 430],
      [820, 430, 820, 470],
      [820, 470, 780, 470],
      [780, 470, 780, 430],
    ],
    W,
    H
  )
  assert.equal(sees(pillar, [400, 450], [1200, 450]), false)
  assert.equal(sees(pillar, [400, 450], [1200, 100]), true)
  const shadow = W * H - area(visibilityPolygon(pillar, 400, 450))
  assert.ok(shadow > 50_000 && shadow < 130_000, String(shadow))
  const diagonal = compileWalls([[600, 200, 900, 700]], W, H)
  assert.equal(sees(diagonal, [600, 600], [900, 300]), false)
  assert.equal(sees(diagonal, [600, 600], [700, 800]), true)
  const corridor = compileWalls(
    [
      [0, 400, W, 400],
      [0, 500, W, 500],
    ],
    W,
    H
  )
  assert.ok(Math.abs(area(visibilityPolygon(corridor, 30, 450)) - W * 100) < 60)
  // Cruzamento sem vértice desenhado: as duas paredes em X fecham os quatro quadrantes.
  const cross = compileWalls(
    [
      [400, 100, 1200, 800],
      [1200, 100, 400, 800],
    ],
    W,
    H
  )
  const polygon = visibilityPolygon(cross, 800, 200)
  assert.equal(pointInPolygon(polygon, 800, 440), true)
  assert.equal(pointInPolygon(polygon, 800, 460), false)
  assert.equal(sees(cross, [800, 200], [800, 700]), false)
})

test('fresta deixa passar, canto comum e junção em T não', () => {
  const gap = compileWalls(
    [
      [800, 0, 800, 449],
      [800, 451, 800, H],
    ],
    W,
    H
  )
  assert.equal(sees(gap, [400, 450], [1200, 450]), true)
  assert.equal(sees(gap, [400, 450], [1200, 460]), false)
  // Canto: duas paredes que só dividem a ponta. O raio exato no canto não escapa.
  const corner = compileWalls(
    [
      [800, 450, 1200, 0],
      [800, 450, 1200, H],
    ],
    W,
    H
  )
  assert.equal(sees(corner, [400, 450], [1000, 450]), false)
  assert.ok(!pointInPolygon(visibilityPolygon(corner, 400, 450), 1000, 450.001))
  // T com a ponta arredondada a três casas, como o editor grava.
  const tee = compileWalls(
    [
      [100, 103, 1503, 811],
      [800, 456.249, 800, 0],
    ],
    W,
    H
  )
  for (let x = 805; x < 1300; x += 7) assert.equal(sees(tee, [700, 200], [x, 200]), false)
})

test('colinear, origem na parede, nulos e repetidos ficam do lado coberto', () => {
  const line = compileWalls([[600, 450, 900, 450]], W, H)
  assert.equal(sees(line, [400, 450], [1200, 450]), false, 'parede vista de ponta')
  assert.equal(sees(line, [400, 450], [550, 450]), true)
  assert.equal(sees(line, [700, 450], [700, 100]), false, 'origem em cima da parede')
  assert.deepEqual(visibilityPolygon(line, 700, 450), [])
  assert.equal(sees(line, [400, 300], [700, 450]), false, 'alvo em cima da parede')
  const messy = compileWalls(
    [
      [1, 1, 1, 1],
      [5, 5, 90, 5],
      [90, 5, 5, 5],
      [NaN, 0, 4, 4],
    ],
    W,
    H
  )
  assert.equal(messy.inner, 4)
})

test('porta encostada em outra parede só abre o próprio trecho', () => {
  const walls = open =>
    compileWalls(
      [[800, 0, 800, 400], ...(open ? [] : [[800, 400, 800, 480]]), [800, 480, 800, H], [800, 480, W, 480]],
      W,
      H
    )
  assert.equal(sees(walls(false), [400, 440], [1200, 440]), false)
  assert.equal(sees(walls(true), [400, 440], [1200, 440]), true)
  assert.equal(sees(walls(true), [400, 440], [1200, 600]), false)
})

test('recorte por fatias é igual ao cálculo de referência', () => {
  for (const [count, seed] of [
    [60, 3],
    [300, 11],
    [800, 29],
  ]) {
    const geo = compileWalls(maze(count, seed), 4000, 3000),
      next = random(seed + 1)
    for (let n = 0; n < 12; n++) {
      const x = next() * 4000,
        y = next() * 3000
      const fast = visibilityPolygon(geo, x, y),
        exact = visibilityPolygon(geo, x, y, {exact: true})
      assert.equal(fast.length, exact.length)
      assert.ok(fast.every((value, i) => Math.abs(value - exact[i]) < 1e-6))
    }
  }
})

test('ponto no polígono concorda com a linha de visão direta', () => {
  const geo = compileWalls(maze(120, 7), 4000, 3000),
    next = random(99)
  let differences = 0,
    total = 0
  for (let n = 0; n < 60; n++) {
    const x = next() * 4000,
      y = next() * 3000,
      polygon = visibilityPolygon(geo, x, y)
    if (!polygon.length) continue
    for (let k = 0; k < 60; k++) {
      const px = next() * 4000,
        py = next() * 3000
      total++
      if (pointInPolygon(polygon, px, py) === sightBlocked(geo, x, y, px, py)) differences++
    }
  }
  // Só pontos a centésimos de pixel do limite podem discordar.
  assert.ok(differences <= total * 0.001, `${differences} de ${total}`)
})

test('girar reaproveita o polígono e mover recalcula', () => {
  const stats = {polygons: 0},
    light = {enabled: true, direction: 0}
  const base = {sceneId: 's', mode: 'dark', geo: bar(true), range: 800, aperture: 60, light: () => light, stats}
  const observer = {id: 'ana', x: ANA[0] / W, y: ANA[1] / H}
  const view = createView({...base, observer})
  for (let angle = 0; angle < 360; angle++) {
    light.direction = angle
    view.polygon()
  }
  assert.equal(stats.polygons, 1)
  light.direction = directionTo(...ANA, ...CLUE)
  assert.equal(view.sees(CLUE[0] / W, CLUE[1] / H), true)
  createView({...base, observer: {...observer, x: 0.2}}).polygon()
  assert.equal(stats.polygons, 2)
  for (const covered of ['pending', 'offline']) {
    const hidden = createView({...base, observer, covered})
    assert.deepEqual(hidden.polygon(), [])
    assert.equal(hidden.sees(observer.x, observer.y), false)
  }
  assert.equal(createView({...base, observer: null}).covered, 'no-token')
  assert.equal(createView({...base, geo: bar(false), observer: {x: 1120 / W, y: 236 / H}}).covered, 'on-wall')
})

test('porta fechada é visível de frente, não por trás de outra parede nem fora do cone', () => {
  const door = {id: 'd', line: [1106, 236, 1149, 236], open: false}
  const light = {enabled: true, direction: directionTo(...ANA, 1127, 236)}
  const view = createView({
    sceneId: 's',
    mode: 'dark',
    geo: bar(false),
    observer: {x: ANA[0] / W, y: ANA[1] / H},
    range: 800,
    aperture: 60,
    light: () => light,
  })
  assert.equal(view.seesDoor(door), true)
  assert.ok(Math.abs(view.doorDistance(door) - Math.hypot(26, 344)) < 1e-6)
  light.direction = 90
  assert.equal(view.seesDoor(door), false)
})

test('registro do mestre e do jogador viram as mesmas barreiras', () => {
  const walls = [
    {id: 'w', a: [0, 0], b: [9, 0], kind: 'wall'},
    {id: 'd', a: [9, 0], b: [12, 0], kind: 'door', secret: false},
    {id: 's', a: [12, 0], b: [20, 0], kind: 'door', secret: true},
  ]
  const flat = list => list.map(String).sort()
  const player = {
    walls: [
      [0, 0, 9, 0],
      [12, 0, 20, 0],
    ],
    doors: [{id: 'd', line: [9, 0, 12, 0], open: false}],
  }
  assert.deepEqual(flat(blockersOf({walls, open: []})), flat(blockersOf(player)))
  assert.equal(blockersOf({walls, open: ['d', 's']}).length, 1)
  assert.deepEqual(
    doorsOf({walls, open: ['d'], revealed: ['s']}).map(d => [d.id, d.open, d.secret]),
    [
      ['d', true, false],
      ['s', false, false],
    ]
  )
})

test('máscara começa opaca e só recorta quando há visão', () => {
  const calls = []
  const ctx = new Proxy(
    {},
    {
      get: (_, key) =>
        key === 'createRadialGradient' ? () => ({addColorStop() {}}) : (...args) => void calls.push([key, ...args]),
      set: (_, key, value) => (calls.push([key, value]), true),
    }
  )
  const view = (patch = {}) =>
    createView({
      sceneId: 's',
      mode: 'dark',
      geo: bar(true),
      observer: {x: 0.5, y: 0.5},
      range: 10,
      aperture: 60,
      light: () => ({enabled: true, direction: 0}),
      ...patch,
    })
  calls.length = 0
  paintMask(ctx, view({covered: 'pending'}), W, H)
  assert.deepEqual(
    calls.map(c => c[0]),
    ['globalCompositeOperation', 'fillStyle', 'fillRect']
  )
  // Lanterna apagada: só o círculo pequeno em volta do marcador, um arco inteiro.
  calls.length = 0
  paintMask(ctx, view({light: () => ({enabled: false, direction: 0})}), W, H)
  assert.equal(calls.filter(c => c[0] === 'arc').length, 1)
  assert.equal(calls.filter(c => c[0] === 'arc')[0][3], view().near)
  calls.length = 0
  paintMask(ctx, view(), W, H)
  const order = calls.map(c => c[0])
  assert.ok(order.indexOf('clip') > order.indexOf('save') && order.indexOf('arc') > order.indexOf('clip'))
  assert.equal(order.at(-1), 'restore')
})

test('editor: encaixe, nó compartilhado, porta no meio, avisos e histórico', () => {
  let walls = addWall([], [0, 100], [300, 100], 'a')
  walls = addWall(walls, [300, 100], [300, 400], 'b')
  assert.equal(addWall(walls, [300, 400], [300, 100], 'c'), walls, 'repetida')
  assert.equal(addWall(walls, [5, 5], [5.5, 5], 'c'), walls, 'curta demais')
  const size = {width: W, height: H}
  assert.deepEqual(snapPoint(walls, [296, 104], 10, size), {point: [300, 100], kind: 'node'})
  assert.deepEqual(snapPoint(walls, [150, 106], 10, size), {point: [150, 100], kind: 'wall'})
  assert.deepEqual(snapPoint(walls, [W - 4, 700], 10, size).point, [W, 700])
  const moved = moveNode(walls, [300, 100], [320, 90])
  assert.deepEqual(
    [moved[0].b, moved[1].a],
    [
      [320, 90],
      [320, 90],
    ]
  )
  const door = cutDoor(walls, 'a', [150, 100], 60, ['d', 'e'])
  assert.deepEqual(
    door.map(w => [w.id, w.kind, w.a[0], w.b[0]]),
    [
      ['a', 'wall', 0, 120],
      ['d', 'door', 120, 180],
      ['e', 'wall', 180, 300],
      ['b', 'wall', 300, 300],
    ]
  )
  // Porta maior que a parede usa a parede toda.
  assert.deepEqual(
    cutDoor(walls, 'a', [10, 100], 900, ['d', 'e']).map(w => w.id),
    ['d', 'b']
  )
  assert.equal(splitWall(walls, 'b', [300, 250], 'n').length, 3)
  assert.deepEqual(
    removeWall(door, 'd').map(w => w.id),
    ['a', 'e', 'b']
  )
  assert.deepEqual(
    wallWarnings([...walls, {id: 'z', a: [308, 420], b: [700, 420], kind: 'wall'}], W, H).map(w => w.kind),
    ['loose', 'loose', 'loose']
  )
  assert.equal(wallWarnings([...walls, {id: 'z', a: [306, 405], b: [700, 405], kind: 'wall'}], W, H)[0].kind, 'gap')

  let history = startHistory(walls)
  history = pushHistory(history, door)
  assert.equal(pushHistory(history, door), history)
  history = undo(history)
  assert.equal(history.present, walls)
  history = redo(history)
  assert.equal(history.present, door)
  assert.equal(pushHistory(undo(history), moved).future.length, 0)
})

test('rascunho fica por pessoa e por cena, e ignora lixo', () => {
  const data = new Map(),
    storage = {
      getItem: key => data.get(key) ?? null,
      setItem: (key, value) => data.set(key, value),
      removeItem: key => data.delete(key),
    }
  storeDraft('u', 's', {base: 3, walls: []}, storage)
  assert.equal(readDraft('u', 's', storage).base, 3)
  assert.equal(readDraft('outra', 's', storage), null)
  data.set('mesa:visao-rascunho:u:s', '{quebrado')
  assert.equal(readDraft('u', 's', storage), null)
})

test('lanterna grava só no fim do gesto, uma por vez, e desfaz quando falha', async () => {
  const sent = [],
    failures = []
  let release, fail
  const store = createLightStore(
    (id, light) =>
      new Promise((resolve, reject) => {
        sent.push(light)
        release = resolve
        fail = reject
      }),
    {onError: cause => failures.push(cause.message), wait: 5}
  )
  let drawn = 0
  store.subscribe(() => drawn++)
  for (let i = 1; i <= 90; i++) store.aim('a', {direction: i})
  assert.equal(sent.length, 0)
  assert.equal(drawn, 90)
  const done = store.commit('a')
  store.aim('a', {direction: 200})
  store.load({a: {enabled: true, direction: 10}})
  assert.equal(store.get('a').direction, 200)
  void store.commit('a')
  assert.deepEqual(
    sent.map(light => light.direction),
    [90]
  )
  release()
  await new Promise(resolve => setTimeout(resolve))
  assert.deepEqual(
    sent.map(light => light.direction),
    [90, 200]
  )
  release()
  await done
  await store.commit('a')
  assert.equal(sent.length, 2)
  // Esc volta ao último valor salvo.
  store.aim('a', {direction: 5})
  store.cancel('a')
  assert.equal(store.get('a').direction, 200)
  // Desligar e religar conserva o ângulo.
  store.aim('a', {enabled: false})
  store.aim('a', {enabled: true})
  assert.deepEqual(store.get('a'), {enabled: true, direction: 200})
  store.aim('a', {direction: 30})
  const lost = store.commit('a')
  fail(new Error('sem rede'))
  await lost
  assert.equal(store.get('a').direction, 200)
  assert.deepEqual(failures, ['sem rede'])
  for (const direction of [205, 210, 215]) {
    store.aim('a', {direction})
    store.commitSoon('a')
  }
  await new Promise(resolve => setTimeout(resolve, 20))
  assert.equal(sent.length, 4)
  assert.equal(sent.at(-1).direction, 215)
  release()
})

test('andar: parede barra o passo, desliza ao longo dela e deixa se afastar', () => {
  const geo = compileWalls([[100, 0, 100, 200]], 300, 200)
  assert.equal(stepBlocked(geo, 90, 50, 110, 50, 4), true, 'atravessar')
  assert.equal(stepBlocked(geo, 90, 50, 97, 50, 4), true, 'encostar demais')
  assert.equal(stepBlocked(geo, 97, 50, 90, 50, 4), false, 'afastar')
  assert.equal(stepBlocked(geo, 90, 50, 90, 80, 4), false, 'ao longo')
  assert.equal(stepBlocked(geo, 10, 10, -1, 10, 4), true, 'fora do mapa')
  assert.deepEqual(walkStep(geo, 90, 50, 20, 20, 4), [90, 70], 'desliza na vertical')
  assert.deepEqual(walkStep(null, 1, 2, 3, 4, 4), [4, 6], 'sem paredes')
})

test('escuro: círculo pequeno e lanterna de aliado com linha de visão', () => {
  const geo = compileWalls([[500, 0, 500, 300]], 1000, 600)
  const lights = {me: {enabled: false, direction: 0}, ally: {enabled: true, direction: 0}}
  const view = createView({
    sceneId: 's',
    mode: 'dark',
    geo,
    observer: {id: 'me', x: 0.2, y: 0.5},
    allies: [{id: 'ally', x: 0.1, y: 0.8}],
    range: 600,
    aperture: 60,
    light: () => lights.me,
    lightOf: id => lights[id],
  })
  assert.equal(view.near, nearRadius(1000, 600))
  assert.equal(view.sees(0.25, 0.5), true, 'perto, luz apagada')
  assert.equal(view.sees(0.4, 0.8), true, 'na luz do aliado')
  lights.ally = {enabled: false, direction: 0}
  assert.equal(view.sees(0.4, 0.8), false, 'aliado apagou')
  lights.ally = {enabled: true, direction: -30}
  // O aliado ilumina o outro lado da parede, mas o observador não tem linha de visão até lá.
  assert.equal(view.sees(0.6, 0.2), false)
  assert.equal(view.allies().length, 1)
})
