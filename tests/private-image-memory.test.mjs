import test from 'node:test'
import assert from 'node:assert/strict'
import {createPrivateImageMemory} from '../src/lib/private-image-memory.js'

const asset = {id: 'portrait', object_path: 'owner/portrait.png'}
const image = (version = '1') =>
  new Response(Uint8Array.of(1, 2, 3), {
    headers: {'content-type': 'image/png', etag: '"' + version + '"'},
  })
function setup(options = {}) {
  const calls = {info: 0, sign: 0, fetch: 0, revoked: []}
  let version = '1',
    allowed = true,
    seq = 0
  const storage = {
    async info() {
      calls.info++
      return allowed
        ? {data: {id: 'object', version, etag: version, size: 3, contentType: 'image/png'}}
        : {error: {statusCode: '403'}}
    },
  }
  const sign = async version => '/signed/' + ++calls.sign + '/' + version
  const fetchImage = options.fetchImage ?? (async () => image(version))
  const pool = createPrivateImageMemory({
    ...options,
    fetchImage: (...args) => {
      calls.fetch++
      return fetchImage(...args)
    },
    createUrl: () => 'blob:test-' + ++seq,
    revokeUrl: url => calls.revoked.push(url),
  })
  const acquire = (extra = {}) => pool.acquire({asset, user: 'owner', context: 'campaign:1', storage, sign, ...extra})
  return {
    pool,
    calls,
    acquire,
    replace(v) {
      version = v
    },
    deny() {
      allowed = false
    },
  }
}

test('consumidores concorrentes e remontagem após TTL reutilizam o mesmo Blob com nova autorização', async () => {
  const {acquire, pool, calls} = setup()
  const [a, b] = await Promise.all([acquire(), acquire()])
  assert.equal(a.url, b.url)
  assert.deepEqual([calls.info, calls.sign, calls.fetch], [1, 1, 1])
  a.release()
  b.release()
  const old = Date.now
  Date.now = () => old() + 106_000
  try {
    const reopened = await acquire()
    assert.equal(reopened.url, a.url)
    assert.deepEqual([calls.info, calls.sign, calls.fetch], [2, 1, 1])
    assert.equal(pool.stats().hits, 1)
    reopened.release()
  } finally {
    Date.now = old
    pool.invalidate(() => true)
  }
})

test('compacto espera um download existente, usa bytes autorizados e não inicia download integral', async () => {
  const {acquire, pool, calls} = setup()
  assert.equal(await acquire({cachedOnly: true}), null)
  assert.deepEqual([calls.info, calls.sign, calls.fetch], [0, 0, 0])
  const [detail, card] = await Promise.all([acquire(), acquire({cachedOnly: true})])
  assert.equal(card.url, detail.url)
  assert.equal(calls.fetch, 1)
  detail.release()
  card.release()
  pool.invalidate(() => true)
})

test('caminho igual com nova versão revoga o Blob antigo antes de expor o novo', async () => {
  const {acquire, pool, calls, replace} = setup()
  let invalidated = 0
  const old = await acquire({onInvalidated: () => invalidated++})
  replace('2')
  const current = await acquire()
  assert.notEqual(current.url, old.url)
  assert.deepEqual(calls.revoked, [old.url])
  assert.equal(invalidated, 1)
  assert.deepEqual([calls.info, calls.fetch], [2, 2])
  old.release()
  current.release()
  pool.invalidate(() => true)
})

test('recusa do Storage revoga o uso ativo e não solicita outra assinatura', async () => {
  const {acquire, calls, deny} = setup()
  let removed = 0
  const result = await acquire({onInvalidated: () => removed++})
  deny()
  assert.equal(await acquire(), null)
  assert.equal(removed, 1)
  assert.deepEqual(calls.revoked, [result.url])
  assert.equal(calls.sign, 1)
  result.release()
})

test('contextos e contas distintos não compartilham bytes nem operações', async () => {
  const {acquire, pool, calls} = setup()
  const results = await Promise.all([acquire(), acquire({context: 'campaign:2'}), acquire({user: 'other'})])
  assert.equal(new Set(results.map(x => x.url)).size, 3)
  assert.equal(calls.fetch, 3)
  pool.invalidate(e => e.user === 'owner' && e.context === 'campaign:1')
  assert.deepEqual(calls.revoked, [results[0].url])
  results.forEach(result => result.release())
  pool.invalidate(() => true)
})

test('troca de cena revoga o Object URL e reaproveita os bytes após autorização renovada', async () => {
  const {acquire, pool, calls} = setup()
  const first = await acquire()
  first.release()
  pool.invalidate(e => e.context === 'campaign:1', {retainBytes: true})
  assert.deepEqual(calls.revoked, [first.url])
  const newUrl = await acquire()
  assert.notEqual(first.url, newUrl.url)
  assert.deepEqual([calls.info, calls.fetch], [2, 1])
  newUrl.release()
  pool.invalidate(() => true)
})

test('logout invalida trabalho em voo ainda que a resposta chegue depois', async () => {
  let reply, started
  const wait = new Promise(resolve => {
    started = resolve
  })
  const {acquire, pool, calls} = setup({
    fetchImage: () =>
      new Promise(resolve => {
        reply = resolve
        started()
      }),
  })
  const first = acquire()
  await wait
  pool.invalidate(() => true)
  reply(image())
  assert.equal(await first, null)
  assert.equal(pool.stats().objects, 0)
  assert.equal(calls.revoked.length, 0)
})

test('LRU descarta URL solta e protege os consumidores ativos sob pressão', async () => {
  const {acquire, pool, calls} = setup({maxBytes: 6, maxObjects: 2})
  const path = id => ({asset: {id, object_path: 'owner/' + id}})
  const active = await acquire(path('pinned'))
  const idle = await acquire(path('idle'))
  idle.release()
  const incoming = await acquire(path('new'))
  assert.equal(pool.stats().bytes, 6)
  assert.equal(pool.stats().evictions, 1)
  assert.deepEqual(calls.revoked, [idle.url])
  active.release()
  incoming.release()
  pool.invalidate(() => true)
  assert.equal(new Set(calls.revoked).size, 3)
})

test('concorrência de downloads é limitada e trabalho sem consumidores não é publicado', async () => {
  const releases = []
  const {acquire, pool, calls} = setup({
    concurrency: 1,
    fetchImage: () => new Promise(resolve => releases.push(resolve)),
  })
  const controller = new AbortController()
  const a = acquire({signal: controller.signal}),
    b = acquire({context: 'other'})
  while (releases.length < 1) await new Promise(resolve => setImmediate(resolve))
  assert.equal(calls.fetch, 1)
  controller.abort()
  releases[0](image())
  assert.equal(await a, null)
  while (releases.length < 2) await new Promise(resolve => setImmediate(resolve))
  releases[1](image())
  const result = await b
  result.release()
  assert.equal(pool.stats().objects, 1)
  pool.invalidate(() => true)
})

test('falha de CORS entrega a URL autorizada tradicional sem criar Blob', async () => {
  const {acquire, pool} = setup({
    fetchImage: async () => {
      throw new TypeError('CORS')
    },
  })
  const result = await acquire()
  assert.match(result.url, /^\/signed\//)
  assert.equal(pool.stats().objects, 0)
})
