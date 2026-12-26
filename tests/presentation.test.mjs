import assert from 'node:assert/strict'
import test from 'node:test'
import {
  FULL_MAP,
  TV_PATH,
  cameraFrame,
  createPresentationCommands,
  createPresentationFeed,
  createTvLink,
  fillZoom,
  openTv,
  panCamera,
  tvPath,
  zoomCamera,
} from '../src/lib/presentation.js'

const ID = '00000000-0000-4000-8000-000000000010'
const later = () => new Promise(done => setTimeout(done, 5))
const VIEW = (revision, extra) => ({
  active: true,
  session: 's1',
  revision,
  blackout: false,
  expires_at: new Date(Date.now() + 3600e3).toISOString(),
  scene: {id: 'a'},
  ...extra,
})

function fakeClient(answer) {
  const client = {calls: [], removed: 0, bell: null, status: null}
  client.rpc = (name, args) => {
    client.calls.push([name, args])
    return answer(name, args, client.calls.length)
  }
  client.channel = () => {
    const channel = {
      on: (_type, _filter, listener) => ((client.bell = revision => listener({new: {revision}})), channel),
      subscribe: listener => ((client.status = listener), channel),
    }
    return channel
  }
  client.removeChannel = () => client.removed++
  return client
}
function open(answer, options) {
  const client = fakeClient(answer)
  let state
  const feed = createPresentationFeed({client, campaignId: ID, onChange: next => (state = next), ...options})
  return {client, feed, get: () => state}
}

test('endereço da TV leva só o id da campanha', () => {
  assert.equal(tvPath(ID), `/campanhas/${ID}/tv`)
  assert.equal(TV_PATH.exec(tvPath(ID))[1], ID)
  for (const path of ['/campanhas/x/tv', `/campanhas/${ID}/tabletop`, `/campanhas/${ID}/tv/outra`])
    assert.equal(TV_PATH.test(path), false)
})

test('janela da TV: bloqueada, aberta e reaproveitada sem recarregar', () => {
  assert.equal(openTv(ID, {open: () => null}), 'blocked')
  let focus = 0,
    replaced = []
  const opened = {
    closed: false,
    focus: () => focus++,
    location: {pathname: 'blank', replace: path => replaced.push(path)},
  }
  assert.equal(openTv(ID, {open: () => opened}), 'opened')
  assert.equal(openTv(ID, {open: () => assert.fail('abriu outra')}), 'focused')
  assert.deepEqual([focus, replaced], [2, [tvPath(ID)]])
})

test('enquadramento: mapa inteiro em qualquer tela e borda nunca entra', () => {
  const scene = {width: 1600, height: 900}
  for (const viewport of [
    {width: 1920, height: 1080},
    {width: 1024, height: 768},
    {width: 720, height: 1280},
  ]) {
    const full = cameraFrame(FULL_MAP, scene, viewport)
    assert.ok(scene.width * full.fit <= viewport.width + 1e-6 && scene.height * full.fit <= viewport.height + 1e-6)
    assert.deepEqual([full.x, full.y], [0, 0])
    const corner = cameraFrame({x: 0, y: 1, zoom: 4}, scene, viewport)
    const [w, h] = [scene.width * corner.fit * 4, scene.height * corner.fit * 4]
    assert.ok(corner.x <= Math.max(0, (w - viewport.width) / 2) + 1e-6)
    assert.ok(Math.abs(corner.y) <= Math.max(0, (h - viewport.height) / 2) + 1e-6)
  }
})

test('enquadramento: a roda segura o ponto do ponteiro e o arrasto não acumula na borda', () => {
  const scene = {width: 1600, height: 900},
    viewport = {width: 1600, height: 900},
    at = {x: 1100, y: 300}
  const under = camera => {
    const {fit, zoom, x} = cameraFrame(camera, scene, viewport)
    return (at.x - viewport.width / 2 - x) / (fit * zoom) + scene.width / 2
  }
  const near = zoomCamera(FULL_MAP, scene, viewport, 3, at)
  assert.equal(near.zoom, 3)
  assert.ok(Math.abs(under(near) - 1100) < 1)
  assert.equal(zoomCamera(near, scene, viewport, 0.01, at).zoom, 1)
  const edge = panCamera(near, scene, viewport, 1e5, 0)
  assert.ok(panCamera(edge, scene, viewport, -30, 0).x > edge.x, 'volta na primeira puxada')
})

test('enquadramento: preencher tira as faixas pretas', () => {
  const screen = {width: 1920, height: 1080}
  for (const scene of [
    {width: 1600, height: 900},
    {width: 1000, height: 1000},
    {width: 3000, height: 800},
  ]) {
    const zoom = fillZoom(scene, screen),
      fit = Math.min(screen.width / scene.width, screen.height / scene.height)
    assert.ok(scene.width * fit * zoom >= screen.width - 1e-6 && scene.height * fit * zoom >= screen.height - 1e-6)
  }
})

test('gesto do mestre: vai espaçado para a TV, o último sempre sai e lixo é recusado', async () => {
  let hear
  const sent = [],
    got = []
  const room = {
    on: (_, {event}, listener) => (event === 'camera' && (hear = listener), room),
    subscribe: listener => listener('SUBSCRIBED'),
    send: message => (message.event === 'camera' && sent.push(message.payload.zoom), Promise.resolve()),
  }
  const client = {channel: () => room, removeChannel: () => {}}
  const link = createTvLink({client, session: 's', onSeen: () => {}, onCamera: camera => got.push(camera)})
  for (let zoom = 1; zoom <= 5; zoom++) link.steer({x: 0.5, y: 0.5, zoom})
  assert.deepEqual(sent, [1])
  await new Promise(done => setTimeout(done, 130))
  assert.deepEqual(sent, [1, 5])
  hear({payload: {x: 'a', y: 0, zoom: 2}})
  hear({payload: null})
  hear({payload: {x: 4, y: 0.5, zoom: 99}})
  assert.deepEqual(got, [{x: 1, y: 0.5, zoom: 8}])
  link.close()
})

test('leitura: descarta revisão menor e aviso repetido', async () => {
  const answers = [VIEW(5), VIEW(3), VIEW(6)]
  const {client, feed, get} = open(async () => ({data: answers.shift() ?? VIEW(6)}))
  await later()
  assert.equal(get().view.revision, 5)
  client.bell(5)
  client.bell(4)
  await later()
  assert.equal(client.calls.length, 1)
  await feed.refresh()
  assert.equal(get().view.revision, 5, 'resposta velha não volta a cena')
  client.bell(6)
  await later()
  assert.equal(get().view.revision, 6)
  feed.close()
  assert.equal(client.removed, 1)
})

test('leitura: rajada de avisos vira no máximo mais uma leitura', async () => {
  const waiting = []
  const {client, feed} = open(() => new Promise(done => waiting.push(done)))
  for (let n = 2; n < 40; n++) client.bell(n)
  assert.equal(client.calls.length, 1)
  waiting.shift()({data: VIEW(1)})
  await later()
  assert.equal(client.calls.length, 2)
  feed.close()
})

test('sem rede a última imagem fica; vencida a sessão, some mesmo sem rede', async () => {
  let online = true
  const {feed, get} = open(async () => {
    if (!online) throw new TypeError('Failed to fetch')
    return {data: VIEW(2, {expires_at: new Date(Date.now() + 60).toISOString()})}
  })
  await later()
  online = false
  await feed.refresh()
  assert.equal(get().status, 'offline')
  assert.equal(get().view.scene.id, 'a')
  await new Promise(done => setTimeout(done, 90))
  assert.equal(get().view.active, false)
  assert.equal(get().view.scene, undefined)
  feed.close()
})

test('acesso retirado apaga a tela na hora', async () => {
  let error = null
  const {feed, get} = open(async () => (error ? {error} : {data: VIEW(2)}))
  await later()
  error = {code: '42501'}
  await feed.refresh()
  assert.deepEqual([get().status, get().view], ['denied', null])
  feed.close()
})

test('comandos: um por vez, revisão atual, só o último enquadramento e conflito relido', async () => {
  let control = {active: true, control: 7},
    refreshed = 0,
    state
  const calls = []
  const commands = createPresentationCommands({
    campaignId: ID,
    client: {
      rpc: async (name, args) => {
        calls.push([name, args])
        await later()
        if (args.p_patch?.live === false) return {error: {code: '40001', message: 'x'}}
        return {data: {active: true, control: control.control + 1}}
      },
    },
    getControl: () => control,
    adopt: next => (control = next),
    refresh: async () => refreshed++,
    onState: next => (state = next),
  })
  await Promise.all([commands.set({blackout: true}), commands.set({blackout: false})])
  assert.deepEqual(
    calls.map(([, args]) => args.p_control),
    [7, 8]
  )
  for (let n = 1; n <= 20; n++) commands.frame({x: n / 40, y: 0.5, zoom: 2})
  assert.equal(state.camera.x, 0.5)
  await commands.flush()
  assert.equal(calls.length, 3)
  assert.deepEqual(calls[2][1].p_patch, {camera: {x: 0.5, y: 0.5, zoom: 2}})
  assert.equal(state.camera, null)
  assert.equal(await commands.set({live: false}), false)
  assert.equal(refreshed, 1)
  assert.match(state.issue, /outra janela/)
  commands.close()
})
