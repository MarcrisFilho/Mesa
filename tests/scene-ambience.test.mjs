import assert from 'node:assert/strict'
import test from 'node:test'
import {
  NEUTRAL,
  ambienceAllowed,
  createSceneAmbience,
  describeAmbience,
  rainFrame,
  readAmbience,
} from '../src/lib/scene-ambience.js'
import {bufferSize, mountRain} from '../src/lib/rain-engine.js'

const SCENE = 'cena-a'
const row = (revision, period = 'original', weather = 'clear', level = 0, scene_id = SCENE) => ({
  scene_id,
  revision,
  period,
  weather,
  level,
})
const tick = () => new Promise(done => setImmediate(done))

test('chave: desligada, ligada para todos ou só para campanhas de teste', () => {
  for (const off of [undefined, '', 'false']) assert.equal(ambienceAllowed(off, 'c1'), false)
  assert.equal(ambienceAllowed('true', 'c1'), true)
  assert.equal(ambienceAllowed('c1, c2', 'c2'), true)
  assert.equal(ambienceAllowed('c1, c2', 'c3'), false)
  assert.equal(ambienceAllowed('c1', ''), false)
})

test('leitura estrita: 28 combinações valem, o resto é recusado', () => {
  let valid = 0
  for (const period of ['original', 'day', 'dusk', 'night'])
    for (const weather of ['clear', 'rain', 'fog'])
      for (const level of [0, 1, 2, 3])
        if (readAmbience(row(1, period, weather, level), SCENE)) {
          valid++
          assert.equal(weather === 'clear', level === 0)
        }
  assert.equal(valid, 28)
  assert.equal(readAmbience(row(1, 'toString'), SCENE), null)
  assert.equal(readAmbience(row(1, 'day', 'vento', 1), SCENE), null)
  assert.equal(readAmbience(row(0, 'day'), SCENE), null)
  assert.equal(readAmbience(row(1.5, 'day'), SCENE), null)
  assert.equal(readAmbience(row(1, 'day', 'clear', 0, 'cena-b'), SCENE), null)
  assert.equal(readAmbience(null, SCENE), null)
})

test('descrição em texto', () => {
  assert.equal(describeAmbience(NEUTRAL), 'Original · Limpo')
  assert.equal(describeAmbience({period: 'night', weather: 'rain', level: 2}), 'Noite · Chuva média')
  assert.equal(describeAmbience({period: 'dusk', weather: 'fog', level: 3}), 'Entardecer · Neblina forte')
})

// Servidor de mentira com a mesma regra de revisão da função SQL.
function server(initial = null) {
  const state = {row: initial, reads: 0, saves: [], readFails: false, saveFails: '', hold: null}
  const client = {
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => {
            state.reads++
            const data = state.row
            if (state.hold) await state.hold
            return state.readFails ? {error: new Error('Failed to fetch')} : {data}
          },
        }),
      }),
    }),
    rpc: async (name, args) => {
      state.saves.push(args)
      if (state.saveFails === 'before') return {error: new Error('Failed to fetch')}
      if ((state.row?.revision ?? 0) !== args.p_revision) return {error: {code: '40001', message: 'mudou'}}
      state.row = row(args.p_revision + 1, args.p_period, args.p_weather, args.p_level)
      if (state.saveFails === 'after') return {error: new Error('Failed to fetch')}
      return {data: state.row}
    },
  }
  return {state, client}
}
async function opened(initial, extra = {}) {
  const {state, client} = server(initial)
  let view
  const store = createSceneAmbience({client, sceneId: SCENE, onChange: next => (view = next), ...extra})
  await store.reload()
  return {state, store, view: () => view}
}

test('cena antiga abre em Original e Limpo', async () => {
  const {view} = await opened(null)
  assert.deepEqual(view().shown, NEUTRAL)
  assert.equal(view().loaded, true)
})

test('escolher muda só a prévia; cancelar volta ao confirmado sem gravar', async () => {
  const {state, store, view} = await opened(row(1, 'day'))
  store.open()
  store.edit({period: 'night'})
  store.edit({weather: 'rain'})
  assert.deepEqual(view().shown, {period: 'night', weather: 'rain', level: 2})
  assert.equal(view().dirty, true)
  store.edit({weather: 'clear'})
  assert.equal(view().shown.level, 0)
  store.cancel()
  assert.equal(view().shown.period, 'day')
  assert.equal(state.saves.length, 0)
})

test('aplicar publica uma gravação; clique duplo e valor igual não gravam', async () => {
  const {state, store, view} = await opened(null)
  store.open()
  assert.equal(await store.apply(), false)
  store.edit({period: 'dusk', weather: 'fog', level: 3})
  const [first, second] = await Promise.all([store.apply(), store.apply()])
  assert.deepEqual([first, second], [true, false])
  assert.equal(state.saves.length, 1)
  assert.equal(state.reads, 1)
  assert.equal(view().draft, null)
  assert.deepEqual(view().shown, {period: 'dusk', weather: 'fog', level: 3})
})

test('restaurar prepara o padrão e espera a confirmação', async () => {
  const {state, store, view} = await opened(row(4, 'night', 'rain', 3))
  store.open()
  store.restore()
  assert.deepEqual(view().shown, NEUTRAL)
  assert.equal(state.saves.length, 0)
  await store.apply()
  assert.equal(state.row.revision, 5)
})

test('evento traz o valor novo sem leitura; antigo, repetido ou de outra cena é ignorado', async () => {
  const {state, store, view} = await opened(row(3, 'day'))
  store.notify({new: row(4, 'night', 'rain', 1)})
  assert.equal(view().shown.period, 'night')
  store.notify({new: row(3, 'dusk')})
  store.notify({new: row(4, 'dusk')})
  store.notify({new: row(9, 'dusk', 'clear', 0, 'cena-b')})
  assert.equal(view().shown.period, 'night')
  assert.equal(state.reads, 1)
  // Evento sem os dados: consulta só o ambiente.
  state.row = row(5, 'dusk')
  store.notify({new: {}, errors: ['413']})
  await tick()
  assert.equal(state.reads, 2)
  assert.equal(view().shown.period, 'dusk')
})

test('resposta atrasada não desfaz um valor mais novo', async () => {
  let release
  const {state, client} = server(null)
  state.hold = new Promise(done => (release = done))
  let view
  const store = createSceneAmbience({client, sceneId: SCENE, onChange: next => (view = next)})
  const reading = store.reload()
  store.notify({new: row(1, 'night')})
  release()
  await reading
  assert.equal(view.shown.period, 'night')
})

test('linha que deixou de ser legível tira o efeito', async () => {
  const {state, store, view} = await opened(row(2, 'night', 'rain', 2))
  state.row = null
  await store.reload()
  assert.deepEqual(view().shown, NEUTRAL)
})

test('conflito: avisa, mantém o rascunho e só grava por cima com nova decisão', async () => {
  const {state, store, view} = await opened(row(1, 'day'))
  store.open()
  store.edit({period: 'night'})
  state.row = row(2, 'dusk')
  assert.equal(await store.apply(), false)
  assert.equal(view().conflict, true)
  assert.equal(view().confirmed.period, 'dusk')
  assert.equal(view().draft.period, 'night')
  assert.equal(state.row.period, 'dusk')
  assert.equal(await store.apply(), true)
  assert.equal(state.row.period, 'night')
})

test('mudança de outra sessão com o painel aberto: rascunho editado fica, intocado acompanha', async () => {
  const {store, view} = await opened(row(1, 'day'))
  store.open()
  store.notify({new: row(2, 'dusk')})
  assert.equal(view().draft.period, 'dusk')
  assert.equal(view().conflict, false)
  store.edit({period: 'night'})
  store.notify({new: row(3, 'original')})
  assert.equal(view().draft.period, 'night')
  assert.equal(view().conflict, true)
})

test('rede: não repete a escrita; confere no servidor o que ficou', async () => {
  const lost = await opened(row(1, 'day'))
  lost.store.open()
  lost.store.edit({period: 'night'})
  lost.state.saveFails = 'before'
  assert.equal(await lost.store.apply(), false)
  assert.equal(lost.state.saves.length, 1)
  assert.match(lost.view().issue, /Não foi possível/)
  assert.equal(lost.view().draft.period, 'night')
  assert.equal(lost.view().confirmed.period, 'day')

  const landed = await opened(row(1, 'day'))
  landed.store.open()
  landed.store.edit({period: 'night'})
  landed.state.saveFails = 'after'
  assert.equal(await landed.store.apply(), true)
  assert.equal(landed.state.saves.length, 1)
  assert.equal(landed.view().issue, '')
})

test('leitura que falha tenta de novo duas vezes e para', async () => {
  const timers = []
  const clock = {setTimeout: work => timers.push(work), clearTimeout() {}}
  const {state, client} = server(row(1, 'night'))
  state.readFails = true
  let view
  const store = createSceneAmbience({client, sceneId: SCENE, onChange: next => (view = next), clock})
  await store.reload()
  for (let n = 0; n < 5; n++) {
    timers.shift()?.()
    await tick()
  }
  assert.equal(state.reads, 3)
  assert.equal(view?.loaded ?? false, false)
  state.readFails = false
  await store.reload()
  assert.equal(view.shown.period, 'night')
})

test('fechada, a cena anterior não escreve mais na tela', async () => {
  const {state, store, view} = await opened(row(1, 'day'))
  const before = view()
  state.row = row(2, 'night')
  const reading = store.reload()
  store.close()
  await reading
  store.notify({new: row(3, 'dusk')})
  assert.equal(view(), before)
})

test('área da chuva: parte visível do mapa, em pixels de tela', () => {
  const viewport = {width: 1000, height: 600},
    world = {width: 800, height: 450}
  assert.deepEqual(rainFrame(viewport, world, {x: 0, y: 0, zoom: 1}), {left: 0, top: 0, width: 800, height: 450})
  const near = rainFrame(viewport, world, {x: 0, y: 0, zoom: 4})
  assert.deepEqual([near.width, near.height], [1000, 600])
  assert.deepEqual([near.left, near.top], [275, 150])
  // Arrastar não muda o tamanho, só o lugar.
  const moved = rainFrame(viewport, world, {x: 200, y: 0, zoom: 4})
  assert.deepEqual([moved.width, moved.left], [1000, 225])
  assert.equal(rainFrame(viewport, world, {x: 5000, y: 0, zoom: 1}), null)
  assert.equal(rainFrame({width: 0, height: 0}, world, {x: 0, y: 0, zoom: 1}), null)
})

test('resolução limitada nos dois perfis', () => {
  for (const [w, h] of [
    [1, 1],
    [360, 800],
    [1920, 1080],
    [3840, 2160],
  ])
    for (const eco of [false, true]) {
      const [a, b] = bufferSize(w, h, eco)
      assert.ok(a <= w && b <= h && a * b <= (eco ? 400_000 : 950_000))
    }
  assert.deepEqual(bufferSize(0, 0), [0, 0])
})

// Relógio e plataforma simulados: conta desenhos, não mede FPS de aparelho.
function platform({context = true} = {}) {
  const queue = new Map()
  let serial = 0,
    time = 0,
    strokes = 0
  const ctx = {
    setTransform() {},
    clearRect() {},
    beginPath() {},
    moveTo() {},
    lineTo() {},
    stroke() {
      if (context === 'breaks') throw new Error('contexto perdido')
      strokes++
    },
  }
  const host = {
    children: [],
    append(node) {
      this.children.push(node)
    },
  }
  const doc = Object.assign(new EventTarget(), {
    hidden: false,
    createElement: () => ({
      width: 0,
      height: 0,
      remove() {
        host.children = host.children.filter(node => node !== this)
      },
      getContext() {
        if (context === 'throws') throw new Error('sem memória')
        return context ? ctx : null
      },
    }),
  })
  const motion = Object.assign(new EventTarget(), {matches: false})
  const env = {
    document: doc,
    matchMedia: () => motion,
    requestAnimationFrame: work => (queue.set(++serial, work), serial),
    cancelAnimationFrame: id => queue.delete(id),
  }
  const rain = mountRain(host, env)
  return {
    rain,
    host,
    queue,
    strokes: () => strokes,
    set: options => rain.update({level: 3, width: 1920, height: 1080, quality: 'auto', active: true, ...options}),
    run(frames, ms = 1000 / 60) {
      for (let n = 0; n < frames; n++) {
        time += ms
        const work = [...queue.values()]
        queue.clear()
        for (const call of work) call(time)
      }
    },
    hide(value) {
      doc.hidden = value
      doc.dispatchEvent(new Event('visibilitychange'))
    },
    reduce(value) {
      motion.matches = value
      motion.dispatchEvent(new Event('change'))
    },
  }
}

test('sem chuva não há canvas nem laço', () => {
  const p = platform()
  p.set({level: 0})
  p.run(120)
  assert.equal(p.queue.size + p.host.children.length + p.strokes(), 0)
})

test('chuva forte em 1080p respeita os limites de cada perfil', () => {
  for (const [quality, fps, drops, pixels] of [
    ['auto', 24, 240, 950_000],
    ['eco', 12, 100, 400_000],
  ]) {
    const p = platform()
    p.set({quality})
    p.run(3600)
    const stats = p.rain.stats()
    assert.equal(stats.drops, drops)
    assert.equal(stats.draws, 60 * fps)
    assert.ok(stats.pixels <= pixels)
    assert.equal(p.queue.size, 1)
    assert.equal(p.host.children.length, 1)
    p.rain.destroy()
  }
})

test('aba oculta, movimento reduzido, área vazia, inativa e sem animação param tudo', () => {
  const p = platform()
  p.set()
  p.run(60)
  const stopped = () => {
    assert.equal(p.queue.size, 0)
    assert.equal(p.host.children.length, 0)
  }
  p.hide(true)
  stopped()
  p.hide(false)
  assert.equal(p.queue.size, 1)
  p.reduce(true)
  stopped()
  p.reduce(false)
  assert.equal(p.queue.size, 1)
  p.set({width: 0, height: 0})
  stopped()
  p.set({active: false})
  stopped()
  p.set({quality: 'static'})
  stopped()
  p.set()
  assert.equal(p.queue.size, 1)
})

test('100 alternâncias e desmontagem não deixam sobra', () => {
  const p = platform()
  for (let n = 0; n < 100; n++) {
    p.set()
    p.set()
    assert.equal(p.queue.size, 1)
    assert.equal(p.host.children.length, 1)
    p.run(2)
    p.set({level: 0})
    assert.equal(p.queue.size, 0)
  }
  p.set()
  p.rain.destroy()
  p.rain.destroy()
  p.hide(false)
  p.reduce(false)
  p.set()
  assert.equal(p.queue.size + p.host.children.length, 0)
})

test('aparelho lento cai para 12 desenhos e depois fica só com a cor', () => {
  const p = platform()
  p.set()
  p.run(43, 100)
  assert.equal(p.rain.stats().fps, 12)
  p.run(26, 200)
  assert.equal(p.rain.stats().reduction, 2)
  assert.equal(p.queue.size + p.host.children.length, 0)
  // Mudar a preferência dá outra chance.
  p.set({quality: 'eco'})
  assert.equal(p.queue.size, 1)
})

test('falha gráfica desliga a chuva sem lançar erro', () => {
  for (const context of [false, 'throws', 'breaks']) {
    const p = platform({context})
    p.set()
    p.run(5)
    assert.equal(p.rain.stats().failed, true)
    assert.equal(p.queue.size + p.host.children.length, 0)
  }
})
