import test from 'node:test'
import assert from 'node:assert/strict'
import {
  cleanupSceneImages,
  createSceneNoticeQueue,
  createSceneRequestGate,
  readActiveScene,
  requestSceneImageCleanup,
  sceneImageWasReplaced,
  subscribeSceneChanges,
} from '../src/lib/tabletop-scene-sync.js'

function channelClient() {
  const registrations = []
  let callback,
    removed = 0,
    channelOptions
  const channel = {
    on(_type, filter, handler) {
      registrations.push({filter, handler})
      return channel
    },
    subscribe(handler) {
      callback = handler
      return channel
    },
  }
  return {
    registrations,
    get removed() {
      return removed
    },
    get channelOptions() {
      return channelOptions
    },
    status: value => callback(value),
    emit: (table, event) => {
      for (const row of registrations) if (row.filter.table === table && row.filter.event === event) row.handler()
    },
    client: {
      channel(_name, options) {
        channelOptions = options
        return channel
      },
      removeChannel(value) {
        assert.equal(value, channel)
        removed++
        return Promise.resolve()
      },
    },
  }
}

test('jogador escuta alterações de cenas e campanhas; aviso consulta o banco, sem usar payload', async () => {
  const fake = channelClient(),
    seen = []
  const stop = subscribeSceneChanges(fake.client, {
    campaignId: 'mesa-a',
    userId: 'player',
    master: false,
    onChange: () => seen.push('refresh'),
    onStatus: value => seen.push(value),
  })
  assert.deepEqual(
    fake.registrations.map(row => row.filter.table),
    ['campaigns', 'tabletop_scenes']
  )
  assert.deepEqual(fake.channelOptions, {config: {postgres_changes_options: {wait: true}}})
  assert.ok(
    fake.registrations.every(
      row => row.filter.filter === 'campaign_id=eq.mesa-a' || row.filter.filter === 'id=eq.mesa-a'
    )
  )
  fake.status('SUBSCRIBED')
  fake.emit('tabletop_scenes', 'UPDATE')
  fake.emit('campaigns', 'UPDATE')
  assert.deepEqual(seen, ['SUBSCRIBED', 'refresh', 'refresh'])
  stop()
  assert.equal(fake.removed, 1)
})

test('mestre mantém evento de criação; troca de campanha cria filtro correto', () => {
  const first = channelClient(),
    second = channelClient()
  const stopFirst = subscribeSceneChanges(first.client, {
    campaignId: 'a',
    userId: 'master',
    master: true,
    onChange() {},
    onStatus() {},
  })
  assert.equal(first.registrations.filter(row => row.filter.event === 'INSERT').length, 1)
  stopFirst()
  subscribeSceneChanges(second.client, {campaignId: 'b', userId: 'master', master: true, onChange() {}, onStatus() {}})
  assert.ok(second.registrations.every(row => row.filter.filter.endsWith('eq.b')))
})

test('consulta retorna capa e dados da cena ativa autorizada, mesmo quando o ID não muda', async () => {
  const calls = []
  const active = {id: 'laboratorio', cover_asset_id: 'new-cover', revision: 2}
  const query = {
    select(column) {
      calls.push(['select', column])
      return query
    },
    eq(column, value) {
      calls.push(['eq', column, value])
      return query
    },
    async maybeSingle() {
      return {data: active, error: null}
    },
  }
  const client = {
    from(table) {
      calls.push(['from', table])
      return query
    },
  }
  assert.deepEqual(await readActiveScene(client, 'campanha'), active)
  assert.deepEqual(calls, [
    ['from', 'tabletop_scenes'],
    ['select', '*'],
    ['eq', 'campaign_id', 'campanha'],
    ['eq', 'status', 'active'],
  ])
  query.maybeSingle = async () => ({data: null, error: null})
  assert.equal(await readActiveScene(client, 'campanha'), null)
  query.maybeSingle = async () => ({data: null, error: new Error('RLS denied')})
  await assert.rejects(readActiveScene(client, 'campanha'), /RLS denied/)
})

test('respostas fora de ordem, duplicadas e de campanha desmontada não voltam à cena antiga', async () => {
  const gate = createSceneRequestGate(),
    applied = []
  let finishOld, finishNew
  const old = new Promise(resolve => {
      finishOld = resolve
    }),
    newer = new Promise(resolve => {
      finishNew = resolve
    })
  const apply = async promise => {
    const request = gate.next(),
      scene = await promise
    if (gate.isCurrent(request)) applied.push(scene)
  }
  const first = apply(old),
    second = apply(newer)
  finishNew('Laboratório')
  await second
  finishOld('Floresta')
  await first
  assert.deepEqual(applied, ['Laboratório'])
  const duplicate = gate.next()
  gate.invalidate()
  assert.equal(gate.isCurrent(duplicate), false)
})

test('a limpeza só confirma arquivos após o Storage responder com sucesso', async () => {
  const paths = ['owner/scene.png'],
    finished = []
  let failure = new Error('Storage offline')
  const client = {
    rpc(name, args) {
      if (name === 'pending_tabletop_images')
        return {limit: async () => ({data: paths.map(object_path => ({object_path})), error: null})}
      assert.equal(name, 'finish_tabletop_image_cleanup')
      finished.push(args.p_paths)
      return {error: null}
    },
    storage: {
      from(bucket) {
        assert.equal(bucket, 'mesa-images')
        return {
          remove: async value => {
            assert.deepEqual(value, paths)
            return {error: failure}
          },
        }
      },
    },
  }
  await assert.rejects(cleanupSceneImages(client), /Storage offline/)
  assert.deepEqual(finished, [])
  failure = null
  await cleanupSceneImages(client)
  assert.deepEqual(finished, [paths])
})

function noticeClock() {
  let next = 0
  const timers = new Map()
  return {
    setTimeout(handler) {
      timers.set(++next, handler)
      return next
    },
    clearTimeout(timer) {
      timers.delete(timer)
    },
    flush() {
      for (const [id, handler] of timers) {
        timers.delete(id)
        handler()
      }
    },
  }
}

const sceneNotice = (id, revision, extras = {}) => ({new: {id, campaign_id: 'mesa', revision}, ...extras})

test('avisos de cena comprovados por revisão são descartados antes e depois do agrupamento', () => {
  const clock = noticeClock(),
    calls = []
  let scenes = [{id: 'a', campaign_id: 'mesa', revision: 2}]
  const queue = createSceneNoticeQueue({
    campaignId: 'mesa',
    getScenes: () => scenes,
    onFlush: flags => calls.push(flags),
    clock,
  })
  queue.notify('scene', sceneNotice('a', 1))
  queue.notify('scene', sceneNotice('a', 2))
  clock.flush()
  assert.deepEqual(calls, [])
  queue.notify('scene', sceneNotice('b', 3))
  queue.notify('scene', sceneNotice('b', 2))
  scenes = [{id: 'b', campaign_id: 'mesa', revision: 3}]
  clock.flush()
  assert.deepEqual(calls, [])
  queue.notify('scene', sceneNotice('b', 4))
  queue.notify('scene', sceneNotice('b', 3))
  clock.flush()
  assert.deepEqual(calls, [{recover: false, verifyCampaign: false}])
  queue.notify('scene', sceneNotice('b', 4))
  clock.flush()
  assert.equal(calls.length, 2, 'uma leitura que não avançou a revisão não cobre avisos posteriores')
  assert.deepEqual(scenes, [{id: 'b', campaign_id: 'mesa', revision: 3}])
})

test('edição sem retirada de mapa ou capa não agenda limpeza de mídia', () => {
  const before = {name: 'Cena', map_asset_id: 'old', cover_asset_id: null}
  assert.equal(sceneImageWasReplaced(before, {...before, name: 'Outro nome'}), false)
  assert.equal(sceneImageWasReplaced(before, {...before, cover_asset_id: 'new-cover'}), false)
  assert.equal(sceneImageWasReplaced(before, {...before, map_asset_id: null}), true)
  assert.equal(sceneImageWasReplaced(before, {...before, map_asset_id: 'replacement'}), true)
})

test('reconexão, foco, campanha, RLS e sinais incompletos mantêm a conferência', () => {
  const clock = noticeClock(),
    calls = []
  const scenes = [
    {id: 'b', campaign_id: 'mesa', revision: 4},
    {id: 'c', campaign_id: 'outra', revision: 40},
  ]
  const queue = createSceneNoticeQueue({
    campaignId: 'mesa',
    getScenes: () => scenes,
    onFlush: flags => calls.push(flags),
    clock,
  })
  queue.notify('scene', sceneNotice('b', 3))
  queue.notify('campaign')
  queue.notify('online')
  queue.notify('focus')
  queue.notify('reconnect')
  clock.flush()
  assert.deepEqual(calls, [{recover: true, verifyCampaign: true}])
  for (const payload of [
    sceneNotice('b', 3, {errors: ['incompleto']}),
    sceneNotice('c', 3),
    {new: {id: 'b', revision: 4}},
    undefined,
  ]) {
    queue.notify('scene', payload)
    clock.flush()
  }
  assert.equal(calls.length, 5)
  queue.notify('campaign')
  clock.flush()
  assert.deepEqual(calls.at(-1), {recover: false, verifyCampaign: true})
  queue.notify('reconnect')
  queue.close()
  queue.notify('campaign')
  clock.flush()
  assert.equal(calls.length, 6)
})

test('limpeza compartilha a operação em voo e faz uma releitura após uma mutação confirmada', async () => {
  const steps = [],
    queued = []
  const client = {
    rpc(name, args) {
      steps.push(name)
      if (name === 'pending_tabletop_images')
        return {
          limit: n =>
            new Promise(resolve => {
              assert.equal(n, 100)
              queued.push(rows => resolve({data: rows.map(object_path => ({object_path})), error: null}))
            }),
        }
      assert.equal(name, 'finish_tabletop_image_cleanup')
      assert.deepEqual(args, {p_paths: ['fixture/new.webp']})
      return {error: null}
    },
    storage: {
      from: () => ({
        async remove(paths) {
          steps.push('storage')
          assert.deepEqual(paths, ['fixture/new.webp'])
          return {error: null}
        },
      }),
    },
  }
  const options = {isCurrent: () => true}
  const first = requestSceneImageCleanup(client, 'master', options)
  await Promise.resolve()
  const online = requestSceneImageCleanup(client, 'master', options)
  assert.equal(online, first)
  const updated = requestSceneImageCleanup(client, 'master', {...options, rescan: true})
  const deleted = requestSceneImageCleanup(client, 'master', {...options, rescan: true})
  assert.equal(updated, deleted)
  queued.shift()([])
  await first
  while (!queued.length) await Promise.resolve()
  queued.shift()(['fixture/new.webp'])
  await updated
  assert.deepEqual(steps, [
    'pending_tabletop_images',
    'pending_tabletop_images',
    'storage',
    'finish_tabletop_image_cleanup',
  ])
})

test('troca de conta interrompe a limpeza entre listagem e remoção', async () => {
  let release,
    identity = 'a'
  const calls = []
  const client = {
    rpc(name) {
      calls.push([identity, name])
      return {
        limit: () =>
          new Promise(resolve => {
            release = resolve
          }),
      }
    },
    storage: {
      from: () => {
        throw new Error('Storage não deveria ser acionado')
      },
    },
  }
  const previous = requestSceneImageCleanup(client, 'a', {isCurrent: () => identity === 'a'})
  await Promise.resolve()
  identity = 'b'
  release({data: [{object_path: 'fixture/private.webp'}], error: null})
  await previous
  const current = requestSceneImageCleanup(client, 'b', {isCurrent: () => identity === 'b'})
  await Promise.resolve()
  release({data: [], error: null})
  await current
  assert.deepEqual(calls, [
    ['a', 'pending_tabletop_images'],
    ['b', 'pending_tabletop_images'],
  ])
})
