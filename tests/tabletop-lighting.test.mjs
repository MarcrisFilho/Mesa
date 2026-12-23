import assert from 'node:assert/strict'
import test from 'node:test'
import {beamLevel, castersOf, levelAt} from '../src/lib/tabletop-lighting.js'
import {compileWalls, createLightStore, createLiveSender, createView, inCone} from '../src/lib/tabletop-vision.js'

const pause = ms => new Promise(resolve => setTimeout(resolve, ms))

test('feixe nasce na ponta, é mais forte perto e nunca passa do cone da regra', () => {
  for (const aperture of [20, 60, 120, 170, 240, 360])
    for (let x = -950; x <= 1050; x += 25)
      for (let y = -1000; y <= 1000; y += 25) {
        const level = beamLevel(x, y, 900, aperture, 40)
        assert.ok(level >= 0 && level <= 1)
        if (level > 0) assert.ok(inCone({enabled: true, direction: 0, range: 900, aperture}, 0, 0, x, y))
      }
  assert.equal(beamLevel(30, 0, 900, 60, 40), 0, 'a própria peça fica atrás da luz')
  assert.ok(beamLevel(90, 0, 900, 60, 40) > 0.9)
  const along = [90, 200, 400, 700, 880].map(x => beamLevel(x, 0, 900, 60, 40))
  assert.deepEqual(
    along,
    [...along].sort((a, b) => b - a)
  )
  assert.equal(beamLevel(900, 0, 900, 60, 40), 0)
  // Ponta arredondada: logo à frente do bico, os lados ainda estão apagados.
  assert.ok(beamLevel(60, 0, 900, 60, 40) > 0 && beamLevel(60, 30, 900, 60, 40) === 0)
})

test('sombra: só quem está no alcance, nunca o dono, os mais próximos primeiro', () => {
  const light = {id: 'a', origin: [0, 0], beam: {range: 300}}
  const body = (id, x) => ({id, x, y: 0, size: 50})
  assert.deepEqual(
    castersOf(light, [body('a', 0), body('longe', 500), body('c', 200), body('b', 100), body('em cima', 5)]).map(
      item => item.body.id
    ),
    ['b', 'c']
  )
})

const geo = compileWalls([[500, 0, 500, 600]], 1000, 600)
const scene = (lights, extra = {}) =>
  createView({
    sceneId: 's',
    mode: 'dark',
    geo,
    observer: {id: 'me', x: 0.1, y: 0.5},
    allies: [
      {id: 'ally', x: 0.4, y: 0.5},
      {id: 'atras', x: 0.8, y: 0.5},
    ],
    range: 400,
    aperture: 60,
    light: () => lights.me,
    lightOf: id => lights[id] ?? {enabled: false, direction: 0},
    ...extra,
  })

test('penumbra: vulto de jogador em linha de visão aparece, NPC fora da luz não', () => {
  const view = scene({me: {enabled: false, direction: 0}})
  assert.equal(view.seesToken({id: 'ally', x: 0.4, y: 0.5}), true)
  assert.equal(view.seesToken({id: 'npc', x: 0.4, y: 0.5}), false)
  assert.equal(view.seesToken({id: 'atras', x: 0.8, y: 0.5}), false, 'parede esconde o vulto')
  assert.equal(view.sees(0.4, 0.5), false, 'a regra da luz não muda')
})

test('mestre: todas as lanternas, nada escondido; token próprio clareia na luz de outro', () => {
  const lights = {me: {enabled: false, direction: 0}, ally: {enabled: true, direction: 180}}
  const master = scene(lights, {observer: undefined, overview: true})
  assert.equal(master.covered, '')
  assert.equal(master.lanterns().length, 2)
  assert.equal(master.sees(0.9, 0.9), true)
  const lit = levelAt(scene(lights), geo, 100, 300, 'me')
  lights.ally = {enabled: false, direction: 180}
  assert.ok(lit > levelAt(scene(lights), geo, 100, 300, 'me') + 0.2)
})

test('posição ao vivo move a luz e só refaz o polígono de quem andou', () => {
  const stats = {polygons: 0}
  let spot = null
  const view = scene({me: {enabled: true, direction: 0}}, {at: id => (id === 'me' ? spot : null), stats})
  for (const light of view.lanterns()) void light.polygon
  assert.equal(stats.polygons, 3)
  spot = {x: 0.2, y: 0.5}
  for (const light of view.lanterns()) void light.polygon
  assert.equal(stats.polygons, 4)
  assert.deepEqual(view.origin, [200, 300])
})

test('giro recebido desliza pelo lado curto e a posição ao vivo expira ou dá lugar à confirmada', () => {
  let time = 0
  const frames = []
  const store = createLightStore(async () => {}, {frame: run => frames.push(run), now: () => time})
  store.receive('a', {enabled: true, direction: 350, ms: 200})
  time = 200
  frames.shift()()
  store.receive('a', {enabled: true, direction: 10, x: 0.2, y: 0.2, ms: 200})
  time = 300
  assert.equal(store.get('a').direction, 10)
  assert.equal(store.shown('a').direction, 0)
  assert.deepEqual(store.at('a'), {x: 0.2, y: 0.2})
  store.receive('a', {enabled: true, direction: 10, x: 0.4, y: 0.2, ms: 200})
  time = 400
  assert.ok(Math.abs(store.at('a').x - 0.3) < 1e-9)
  store.receive('a', {enabled: true, direction: 10, x: 7, y: 0.2})
  assert.ok(store.at('a').x < 0.5, 'posição inválida é ignorada')
  store.settle('a')
  assert.equal(store.at('a'), null)
  store.flush()
})

test('token movido por outra pessoa desliza com a luz e termina na posição confirmada', () => {
  let time = 0
  const frames = []
  const store = createLightStore(async () => {}, {frame: run => frames.push(run), now: () => time})
  store.slide('a', {x: 0.2, y: 0.2}, {x: 0.6, y: 0.2}, 400)
  assert.deepEqual(store.at('a'), {x: 0.2, y: 0.2})
  time = 200
  assert.ok(Math.abs(store.at('a').x - 0.4) < 1e-9)
  // Novo movimento no meio do caminho: segue de onde está.
  store.slide('a', {x: 0.6, y: 0.2}, {x: 0.4, y: 0.8}, 400)
  assert.ok(Math.abs(store.at('a').x - 0.4) < 1e-9)
  assert.ok(store.away('a'))
  time = 600
  frames.shift()()
  assert.equal(store.at('a'), null)
  assert.equal(store.away('a'), false)
  store.slide('a', {x: 0.4, y: 0.8}, {x: 0, y: 0}, 400)
  store.settle('a')
  assert.equal(store.at('a'), null, 'quem segura o token interrompe o deslize')
})

test('primeiro passo ao vivo sai da posição confirmada, e o arrasto desta tela não conta como de fora', () => {
  let time = 0
  const store = createLightStore(async () => {}, {frame: () => {}, now: () => time, home: () => ({x: 0.1, y: 0.1})})
  store.receive('a', {enabled: true, direction: 0, x: 0.3, y: 0.1, ms: 200})
  assert.deepEqual(store.at('a'), {x: 0.1, y: 0.1})
  time = 100
  assert.ok(Math.abs(store.at('a').x - 0.2) < 1e-9)
  assert.ok(store.away('a'))
  store.move('a', {x: 0.5, y: 0.5})
  assert.equal(store.away('a'), false)
  assert.deepEqual(store.at('a'), {x: 0.5, y: 0.5})
  store.flush()
})

test('avisos ao vivo: espaçados, dividem o canal e o último valor sempre sai', async () => {
  const sent = []
  const sender = createLiveSender(payload => sent.push(payload), {every: 30})
  for (let n = 0; n < 10; n++) sender.push('a', {n})
  await pause(15)
  assert.deepEqual(
    sent.map(item => item.n),
    [9]
  )
  sender.heard('b')
  sender.heard('c')
  sender.push('a', {n: 10})
  await pause(45)
  assert.equal(sent.length, 1, 'com mais dois girando, espera o triplo')
  await pause(70)
  assert.equal(sent.at(-1).n, 10)
  assert.equal(sent.at(-1).ms, 90)
  sender.push('a', {n: 11})
  sender.stop()
  await pause(100)
  assert.equal(sent.length, 2)
})
