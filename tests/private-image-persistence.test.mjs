import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {spawn} from 'node:child_process'
import {existsSync} from 'node:fs'
import {mkdtemp, readFile, rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createPrivateImageMemory} from '../src/lib/private-image-memory.js'
import {createPrivateImagePersistence, privateDiskLimits} from '../src/lib/private-image-persistence.js'
import {checkPrivateImagePolicy, obsoleteSceneImages, privateImagePolicy} from '../src/lib/private-image-policy.js'

const asset = {id: 'map', object_path: 'map.png'}
const mapBlob = new Blob([Uint8Array.of(1, 2, 3)], {type: 'image/png'})
const version = {id: 'storage-id', version: 'v1', size: 3, contentType: 'image/png', etag: 'a'}
const user = 'account',
  context = 'campaign:mesa:scene:open'

function scopedClient(answer) {
  const calls = []
  const client = {
    from(table) {
      calls.push(['table', table])
      const query = {maybeSingle: async () => answer}
      for (const method of ['select', 'eq', 'in', 'is', 'order', 'limit', 'abortSignal'])
        query[method] = (...args) => {
          calls.push([method, ...args])
          return query
        }
      return query
    },
  }
  return {client, calls}
}

test('C1 só admite a cena pública ativa; C2 mantém mapas da preparação para o mestre autorizado', async () => {
  const scenes = ['open', 'second', 'third'].map((id, index) => ({
    id,
    campaignId: 'mesa',
    master: true,
    shared: index === 0,
  }))
  const policy = (scene, expanded, role = 'master') =>
    privateImagePolicy({user, role, asset, scene, expanded, context: 'campaign:mesa:scene:' + scene.id})
  assert.equal(scenes.filter(scene => policy(scene, false)).length, 1)
  assert.equal(scenes.filter(scene => policy(scene, true)).length, 3)
  assert.equal(scenes.filter(scene => policy(scene, true, 'player')).length, 1)
  const {client, calls} = scopedClient({data: {id: 'second'}})
  assert.equal(
    await checkPrivateImagePolicy(policy(scenes[1], true), client, asset, new AbortController().signal),
    'allowed'
  )
  assert.ok(calls.some(call => call[1] === 'campaigns.owner_id' && call[2] === user))
  assert.ok(calls.some(call => call[1] === 'map_asset_id' && call[2] === asset.id))
  assert.ok(!calls.some(call => call[1] === 'status'))
  const player = scopedClient({data: null})
  assert.equal(
    await checkPrivateImagePolicy(
      policy(scenes[0], true, 'player'),
      player.client,
      asset,
      new AbortController().signal
    ),
    'denied'
  )
  assert.ok(player.calls.some(call => call[1] === 'status' && call[2] === 'active'))
})

test('navegação conserva os mapas preparados do mestre; troca de vínculo ou revogação descarta', () => {
  const shared = {id: 'open', campaign_id: 'mesa', status: 'active', visibility: 'campaign', map_asset_id: 'map'}
  const previous = [shared, {...shared, id: 'second', status: 'prepared', map_asset_id: 'other'}]
  const activated = [
    {...shared, status: 'prepared'},
    {...previous[1], status: 'active'},
  ]
  assert.deepEqual(obsoleteSceneImages(previous, activated, {master: true}), [])
  assert.deepEqual(obsoleteSceneImages([shared], [activated[1]], {master: false}), [{context, id: 'map'}])
  assert.deepEqual(obsoleteSceneImages(previous, [{...activated[0], map_asset_id: 'replacement'}], {master: true}), [
    {context, id: 'map'},
    {context: 'campaign:mesa:scene:second', id: 'other'},
  ])
})

test('mídias C2 exigem vínculo próprio e tratam revogação separadamente de falha transitória', async () => {
  const signal = new AbortController().signal
  const policy = (kind, opts = {}) =>
    privateImagePolicy({
      user,
      asset,
      role: 'player',
      context: 'personal',
      media: {kind, id: 'sheet'},
      expanded: true,
      ...opts,
    })
  assert.equal(policy('portrait', {expanded: false}), null)
  assert.equal(policy('portrait', {context: 'campaign:unrelated:clue:id'}), null)
  assert.equal(policy('clue'), null)
  assert.equal(
    policy('npc', {
      context: 'campaign:mesa:npc:id',
      media: {kind: 'npc', id: 'id', campaignId: 'mesa', slot: 'portrait'},
    }),
    null
  )
  const privateCreature = {
    context: 'campaign:mesa:creation:sheet',
    media: {kind: 'privateCreation', id: 'sheet', campaignId: 'mesa'},
  }
  assert.equal(policy('privateCreation', privateCreature), null)
  const creature = scopedClient({data: {id: 'map', object_path: 'map.png'}})
  assert.equal(
    await checkPrivateImagePolicy(
      policy('privateCreation', {...privateCreature, role: 'master'}),
      creature.client,
      asset,
      signal
    ),
    'allowed'
  )
  assert.ok(creature.calls.some(call => call[1] === 'creations.visibility' && call[2] === 'private'))
  for (const kind of ['portrait', 'token']) {
    const request = scopedClient({data: {id: 'map'}})
    assert.equal(await checkPrivateImagePolicy(policy(kind), request.client, asset, signal), 'allowed')
    assert.ok(request.calls.some(call => call[1] === 'characters.owner_id' && call[2] === user))
    assert.ok(request.calls.some(call => call[1] === 'slot' && call[2] === kind))
  }
  const equipment = policy('equipment', {context: 'creation:sheet'})
  assert.equal(
    await checkPrivateImagePolicy(
      equipment,
      scopedClient({data: {id: 'replacement', object_path: 'map.png'}}).client,
      asset,
      signal
    ),
    'denied'
  )
  assert.equal(
    await checkPrivateImagePolicy(equipment, scopedClient({error: {}, status: 503}).client, asset, signal),
    'unavailable'
  )
  assert.equal(
    await checkPrivateImagePolicy(equipment, scopedClient({error: {}, status: 403}).client, asset, signal),
    'denied'
  )
})

test('cache persistente aguarda contexto e versão; acesso negado, offline ou sessão diferente não leem bytes', async () => {
  const order = []
  const disk = {
    async begin() {
      order.push('epoch')
      return 3
    },
    async get(key, account, epoch, current) {
      order.push('disk')
      assert.equal(key, JSON.stringify([user, context, asset.id, asset.object_path, 'full']))
      assert.equal(account, user)
      assert.equal(epoch, 3)
      assert.equal(current.version, JSON.stringify(['storage-id', 'v1']))
      return mapBlob
    },
  }
  const pool = createPrivateImageMemory({disk, createUrl: () => 'blob:map', revokeUrl: () => {}})
  const args = {
    user,
    context,
    asset,
    authorize: async () => {
      order.push('scene')
      return true
    },
    allowDisk: () => true,
    storage: {
      async info() {
        order.push('info')
        return {data: version}
      },
    },
    sign() {
      assert.fail('não deve assinar')
    },
  }
  const [one, two] = await Promise.all([pool.acquire(args), pool.acquire(args)])
  assert.equal(one.url, two.url)
  assert.deepEqual(order, ['epoch', 'scene', 'info', 'disk'])
  assert.equal(pool.stats().persistentHits, 1)
  one.release()
  two.release()
  order.length = 0
  assert.equal(await pool.acquire({...args, authorize: async () => false}), null)
  assert.deepEqual(order, ['epoch'])
  assert.equal(pool.stats().objects, 0)
  order.length = 0
  const fallback = await pool.acquire({
    ...args,
    storage: {
      async info() {
        throw Error('offline')
      },
    },
  })
  assert.equal(fallback, null)
  assert.deepEqual(order, ['epoch', 'scene'])
})

test('revogação durante uma leitura em disco impede resposta atrasada e publicação de Object URL', async () => {
  let resolveRead, started
  const reading = new Promise(resolve => {
    started = resolve
  })
  const disk = {
    async begin() {
      return 0
    },
    get: () =>
      new Promise(resolve => {
        resolveRead = resolve
        started()
      }),
  }
  const pool = createPrivateImageMemory({
    disk,
    createUrl() {
      assert.fail('URL depois de revogação')
    },
  })
  const loading = pool.acquire({
    user,
    context,
    asset,
    authorize: async () => true,
    allowDisk: () => true,
    storage: {
      async info() {
        return {data: version}
      },
    },
    sign() {
      assert.fail('assinatura depois de revogação')
    },
  })
  await reading
  pool.invalidate(entry => entry.user === user && entry.context === context)
  resolveRead(mapBlob)
  assert.equal(await loading, null)
  assert.equal(pool.stats().persistentHits, 0)
})

test('falta de IndexedDB mantém a entrega autorizada e flag inativa mantém o pool original', async () => {
  const disk = createPrivateImagePersistence({indexedDB: null})
  assert.equal(await disk.begin(user), null)
  assert.equal(await disk.stats(user), null)
  assert.deepEqual(privateDiskLimits(4), {maxBytes: 40_000_000, maxObjects: 80})
  assert.deepEqual(privateDiskLimits(8), {maxBytes: 100_000_000, maxObjects: 200})
  let fetches = 0
  const pool = createPrivateImageMemory({
    disk,
    fetchImage: async () => {
      fetches++
      return new Response(mapBlob, {headers: {etag: 'a', 'content-type': 'image/png'}})
    },
  })
  const args = {
    user,
    context,
    asset,
    storage: {
      async info() {
        return {data: version}
      },
    },
    sign: async () => '/signed',
  }
  const initial = await pool.acquire({...args, authorize: async () => true, allowDisk: () => true})
  initial.release()
  pool.invalidate(() => true)
  const [disabled, reopened] = await Promise.all([pool.acquire(args), pool.acquire(args)])
  assert.equal(reopened.url, disabled.url)
  assert.equal(fetches, 2)
  reopened.release()
  disabled.release()
  pool.invalidate(() => true)
})

test('mapa com guard de cena não compartilha resultado de pedido iniciado sem esse guard', async () => {
  let fetched
  const pool = createPrivateImageMemory({
    fetchImage: () =>
      new Promise(resolve => {
        fetched = resolve
      }),
  })
  const args = {
    user,
    context,
    asset,
    storage: {
      async info() {
        return {data: version}
      },
    },
    sign: async () => '/signed',
  }
  const unguarded = pool.acquire(args)
  while (!fetched) await new Promise(resolve => setImmediate(resolve))
  const guarded = pool.acquire({...args, authorize: async () => false})
  assert.equal(await guarded, null)
  fetched(new Response(mapBlob, {headers: {etag: 'a', 'content-type': 'image/png'}}))
  const visible = await unguarded
  assert.ok(visible.url.startsWith('blob:'))
  visible.release()
  pool.invalidate(() => true)
})

test('ETag indisponível não autoriza fallback assinado se a confirmação de versão falhar', async () => {
  let checks = 0
  const pool = createPrivateImageMemory({
    fetchImage: async () => new Response(mapBlob, {headers: {'content-type': 'image/png'}}),
  })
  const result = await pool.acquire({
    user,
    context,
    asset,
    authorize: async () => true,
    storage: {
      async info() {
        if (++checks === 1) return {data: version}
        throw Error('conexão perdida durante confirmação')
      },
    },
    sign: async () => '/signed',
  })
  assert.equal(checks, 2)
  assert.equal(result, null)
  assert.equal(pool.stats().objects, 0)
})

const chromium = [
  process.env.MESA_CHROMIUM,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/usr/bin/chromium',
  '/usr/bin/google-chrome',
].find(path => path && existsSync(path))

async function nativeCases(create) {
  const check = (condition, description) => {
    if (!condition) throw Error(description)
  }
  let time = 1
  const config = {maxBytes: 8, maxObjects: 2, clock: () => ++time}
  const disk = create(config),
    other = create(config)
  const v = (serial = 1) => ({
    version: String(serial),
    etag: 'etag' + serial,
    bytes: 4,
    mime: 'image/png',
    checkedAt: serial,
  })
  const blob = (byte = 1) => new Blob([new Uint8Array(4).fill(byte)], {type: 'image/png'})
  const row = (id, user = 'a', context = 'campaign:a:scene:one') => ({user, context, id})
  const gen = await disk.begin('a')
  check(gen === 0 && (await disk.put('one', row('one'), gen, v(), blob())), 'primeiro armazenamento')
  check((await other.get('one', 'a', gen, v()))?.size === 4, 'reabertura do banco')
  check((await other.get('one', 'b', 0, v())) === null, 'isolamento de conta')
  await disk.put('two', row('two'), gen, v(), blob())
  await other.get('one', 'a', gen, v())
  await disk.put('three', row('three'), gen, v(), blob())
  check(
    (await disk.get('two', 'a', gen, v())) === null && (await disk.stats('a')).objects === 2,
    'LRU por bytes e quantidade'
  )
  check((await other.get('one', 'a', gen, v(2))) === null, 'mesmo caminho e versão nova')
  check((await disk.get('one', 'a', gen, v())) === null, 'revisão anterior descartada')
  await disk.put('one', row('one'), gen, v(2), blob(2))
  const db = await new Promise((resolve, reject) => {
    const req = indexedDB.open('mesa-private-images-v1')
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
  await new Promise((resolve, reject) => {
    const tx = db.transaction('blobs', 'readwrite')
    tx.objectStore('blobs').put(blob(9), 'one')
    tx.oncomplete = resolve
    tx.onabort = reject
  })
  db.close()
  check((await other.get('one', 'a', gen, v(2))) === null, 'hash detecta corrupção de mesmo tamanho')
  const put = IDBObjectStore.prototype.put
  try {
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name === 'blobs') throw new DOMException('Simulação', 'QuotaExceededError')
      return put.apply(this, args)
    }
    check(!(await disk.put('quota', row('quota'), gen, v(), blob())), 'quota excedida')
  } finally {
    IDBObjectStore.prototype.put = put
  }
  check((await disk.stats('a')).objects === 1, 'quota não deixa metadado parcial')
  await other.put('separate', row('separate', 'a', 'campaign:b:scene:one'), gen, v(), blob())
  const old = await other.begin('a')
  check(await disk.purge('a', {campaign: 'campaign:a'}), 'revogação por campanha')
  check(!(await other.put('late', row('late'), old, v(), blob())), 'aba antiga não pode restaurar bytes')
  const fresh = await disk.begin('a')
  check(fresh > old && (await disk.get('separate', 'a', fresh, v()))?.size === 4, 'outra campanha preservada')
  check((await other.get('separate', 'a', old, v())) === null, 'época antiga não lê')
  check((await disk.purge('a')) && (await other.stats('a')).objects === 0, 'limpeza de conta')
  let updates = 0
  const globalDisk = create({...config, onChange: () => updates++})
  const map = {...row('map'), category: 'maps'}
  await globalDisk.put('map', map, await globalDisk.begin('a'), v(), blob())
  await globalDisk.put(
    'portrait',
    {...row('portrait'), category: 'portraits', expanded: true},
    await globalDisk.begin('a'),
    v(),
    blob()
  )
  const result = await other.stats('a')
  check(
    result.objects === 2 && result.categories.maps.bytes === 4 && result.categories.portraits.objects === 1,
    'indicadores por categoria de uma única conta'
  )
  check(
    !(await globalDisk.put('private-other', row('private-other', 'b'), 0, v(), blob(), undefined, {
      protectedKeys: new Set(['map', 'portrait']),
    })),
    'preserva imagens ativas sob teto global'
  )
  check(
    await globalDisk.put('other', row('other', 'b'), 0, v(), blob(), undefined, {protectedKeys: new Set(['map'])}),
    'LRU abre espaço por dispositivo mesmo entre contas'
  )
  check(
    (await disk.stats('a')).objects === 1 && (await disk.stats('b')).objects === 1 && updates === 3,
    'contadores seguem commits e descartes'
  )
  await globalDisk.put(
    'expanded',
    {...row('expanded', 'b'), category: 'tokens', expanded: true},
    0,
    v(),
    blob(),
    undefined,
    {protectedKeys: new Set(['map'])}
  )
  await globalDisk.purge('b', {expanded: true})
  check(
    (await disk.stats('a')).categories.maps.objects === 1 && (await disk.stats('b')).objects === 0,
    'desativação seletiva conserva os mapas da Fase C'
  )
  const epoch = await globalDisk.begin('a')
  const replacement = {...v(2), checkedAt: 22}
  check(
    await globalDisk.put('map-new-path', map, epoch, replacement, blob(2)),
    'substituição de caminho para o mesmo asset'
  )
  check(
    !(await globalDisk.put('map-stale-path', map, epoch, v(), blob())),
    'resposta de versão antiga não recria a entrada'
  )
  check(
    (await other.get('map', 'a', epoch, v())) === null && (await other.stats('a')).objects === 1,
    'a versão obsoleta perde blobs e metadados'
  )
  check(
    await globalDisk.put('old-role', {...row('private-npc'), role: 'master', expanded: true}, epoch, v(), blob()),
    'registro da função anterior'
  )
  await globalDisk.purge('a', {otherRolesThan: 'player'})
  check(
    (await other.stats('a')).objects === 1 && (await other.get('old-role', 'a', await other.begin('a'), v())) === null,
    'troca de papel na reabertura limpa os bytes do papel anterior'
  )
}

test(
  'IndexedDB nativo mantém versão, LRU, quota, integridade e invalidação transacional',
  {skip: !chromium, timeout: 35_000},
  async t => {
    const code = await readFile(new URL('../src/lib/private-image-persistence.js', import.meta.url))
    const profile = await mkdtemp(join(tmpdir(), 'mesa-indexeddb-test-'))
    let result
    const finished = new Promise(resolve => {
      result = resolve
    })
    const server = createServer(async (req, res) => {
      if (req.method === 'POST') {
        let body = ''
        for await (const chunk of req) body += chunk
        res.end()
        result(JSON.parse(body))
        return
      }
      if (req.url === '/indexeddb.js') {
        res.setHeader('Content-Type', 'text/javascript')
        res.end(code)
        return
      }
      res.setHeader('Content-Type', 'text/html')
      res.end(`<script type="module">import {createPrivateImagePersistence} from './indexeddb.js';
   try{await (${nativeCases})(createPrivateImagePersistence);await fetch('/',{method:'POST',body:'{"ok":true}'})}
   catch(e){await fetch('/',{method:'POST',body:JSON.stringify({ok:false,message:e.message})})}</script>`)
    })
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
    const browser = spawn(
      chromium,
      [
        '--headless',
        '--no-first-run',
        '--disable-background-networking',
        '--no-default-browser-check',
        `--user-data-dir=${profile}`,
        'http://127.0.0.1:' + server.address().port,
      ],
      {windowsHide: true, stdio: 'ignore'}
    )
    t.after(async () => {
      browser.kill()
      server.closeAllConnections()
      server.close()
      await rm(profile, {recursive: true, force: true, maxRetries: 5, retryDelay: 200}).catch(() => {})
    })
    browser.once('error', error => result({ok: false, message: error.message}))
    const timer = setTimeout(() => result({ok: false, message: 'Chromium não concluiu o teste local.'}), 25_000)
    try {
      const status = await finished
      assert.equal(status.ok, true, status.message)
    } finally {
      clearTimeout(timer)
    }
  }
)
