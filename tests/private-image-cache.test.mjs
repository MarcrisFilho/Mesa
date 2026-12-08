import test from 'node:test'
import assert from 'node:assert/strict'
import {
  assetsById,
  clearPrivateImageCache,
  invalidateLibrarySnapshot,
  invalidatePrivateAsset,
  invalidatePrivateAssetMetadata,
  latestAsset,
  latestAssets,
  librarySnapshot,
  markImageVariantFailed,
  peekAssetById,
  peekSignedImage,
  renewSignedImage,
  saveLibrarySnapshot,
  setPrivateImageScope,
  signedImage,
} from '../src/lib/private-image-cache.js'

const rows = [
  {
    id: 'cover-old',
    campaign_id: 'campaign',
    slot: 'cover',
    object_path: 'user/cover-old.webp',
    created_at: '2026-01-01',
  },
  {
    id: 'cover-new',
    campaign_id: 'campaign',
    slot: 'cover',
    object_path: 'user/cover-new.webp',
    created_at: '2026-01-02',
  },
  {
    id: 'portrait',
    character_id: 'character',
    slot: 'portrait',
    object_path: 'user/portrait.png',
    created_at: '2026-01-01',
  },
]
function fakeClient() {
  const calls = {metadata: 0, sign: 0, options: []}
  const client = {
    calls,
    from(table) {
      assert.ok(['media_assets', 'campaigns'].includes(table))
      calls.metadata++
      const filters = []
      let limit = Infinity,
        descending = false
      const campaigns = [{id: 'campaign', cover: [rows[0], rows[1]]}]
      const query = {
        select() {
          return query
        },
        eq(column, value) {
          if (column === 'cover.slot') {
            assert.equal(value, 'cover')
            return query
          }
          filters.push(row => row[column] === value)
          return query
        },
        in(column, values) {
          filters.push(row => values.includes(row[column]))
          return query
        },
        order(_, options) {
          descending = options?.ascending === false
          return query
        },
        limit(value, options) {
          if (table === 'campaigns') assert.equal(options.referencedTable, 'cover')
          limit = value
          return query
        },
        then(resolve, reject) {
          let found = (table === 'campaigns' ? campaigns : rows).filter(row => filters.every(filter => filter(row)))
          if (table === 'campaigns')
            found = found.map(row => ({
              ...row,
              cover: [...row.cover].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, limit),
            }))
          else if (descending) found.sort((a, b) => b.created_at.localeCompare(a.created_at))
          return Promise.resolve({data: table === 'campaigns' ? found : found.slice(0, limit), error: null}).then(
            resolve,
            reject
          )
        },
      }
      return query
    },
    storage: {
      from(bucket) {
        assert.equal(bucket, 'mesa-images')
        return {
          async createSignedUrl(path, seconds, options) {
            calls.sign++
            calls.options.push(options)
            assert.equal(seconds, 120)
            return {data: {signedUrl: `/signed/${calls.sign}/${path}`}, error: null}
          },
        }
      },
    },
  }
  return client
}

test('primeira visita consulta metadados; miniatura não pede URL e original é deduplicado', async () => {
  setPrivateImageScope('user')
  const client = fakeClient()
  const [a, b] = await Promise.all([
    latestAsset(client, 'user', 'campaign_id', 'campaign', 'cover'),
    latestAsset(client, 'user', 'campaign_id', 'campaign', 'cover'),
  ])
  assert.equal(a.id, 'cover-new')
  assert.equal(b.id, a.id)
  assert.equal(client.calls.metadata, 1)
  const thumbnail = {...a, thumbnail_data: Buffer.from('RIFF____WEBP').toString('base64')}
  assert.equal(
    await signedImage(client, 'user', thumbnail, 'cover'),
    `data:image/webp;base64,${thumbnail.thumbnail_data}`
  )
  assert.equal(client.calls.sign, 0)
  const [first, second] = await Promise.all([
    signedImage(client, 'user', a, 'cover'),
    signedImage(client, 'user', a, 'cover'),
  ])
  assert.equal(first, second)
  assert.equal(client.calls.sign, 1)
  assert.equal(client.calls.options[0], undefined)
  assert.equal(await signedImage(client, 'user', a, 'cover'), first)
  assert.equal(client.calls.sign, 1)
})

test('miniaturas em lote evitam N consultas; retrato pessoal usa o asset selecionado', async () => {
  setPrivateImageScope('batch')
  const client = fakeClient()
  const covers = await latestAssets(client, 'batch', 'campaign_id', ['campaign', 'missing'], 'cover')
  assert.equal(covers.campaign.id, 'cover-new')
  assert.equal(covers.missing, null)
  assert.equal(client.calls.metadata, 1)
  await latestAssets(client, 'batch', 'campaign_id', ['campaign', 'missing'], 'cover')
  assert.equal(client.calls.metadata, 1)
  const portraits = await assetsById(client, 'batch', ['portrait'])
  assert.equal(portraits.portrait.object_path, 'user/portrait.png')
  assert.equal(client.calls.metadata, 2)
})

test('lotes de metadados simultâneos compartilham uma consulta', async () => {
  setPrivateImageScope('parallel-batch')
  const client = fakeClient()
  const [first, second] = await Promise.all([
    latestAssets(client, 'parallel-batch', 'campaign_id', ['campaign'], 'cover'),
    latestAssets(client, 'parallel-batch', 'campaign_id', ['campaign'], 'cover'),
  ])
  assert.equal(first.campaign.id, 'cover-new')
  assert.equal(second.campaign.id, 'cover-new')
  assert.equal(client.calls.metadata, 1)
  const [a, b] = await Promise.all([
    assetsById(client, 'parallel-batch', ['portrait']),
    assetsById(client, 'parallel-batch', ['portrait']),
  ])
  assert.equal(a.portrait.id, b.portrait.id)
  assert.equal(client.calls.metadata, 2)
})

test('consulta de capa individual e em lote compartilham a requisição em ambas as ordens', async () => {
  for (const singleFirst of [true, false]) {
    const user = `mixed-${singleFirst}`
    setPrivateImageScope(user)
    const client = fakeClient()
    const single = () => latestAsset(client, user, 'campaign_id', 'campaign', 'cover')
    const batch = () => latestAssets(client, user, 'campaign_id', ['campaign'], 'cover')
    const [first, second] = await Promise.all(singleFirst ? [single(), batch()] : [batch(), single()])
    const individual = singleFirst ? first : second,
      group = singleFirst ? second : first
    assert.equal(individual.id, 'cover-new')
    assert.equal(group.campaign, individual)
    assert.equal(client.calls.metadata, 1)
  }
})

test('troca de cena exige metadados atualizados e conserva a assinatura do mesmo arquivo', async () => {
  const user = 'scene-access'
  setPrivateImageScope(user)
  const client = fakeClient(),
    {portrait} = await assetsById(client, user, ['portrait'])
  const url = await signedImage(client, user, portrait)
  invalidatePrivateAssetMetadata(portrait.id)
  assert.equal(peekAssetById(user, portrait.id), undefined)
  const refreshed = await assetsById(client, user, [portrait.id])
  assert.equal(client.calls.metadata, 2)
  assert.equal(await signedImage(client, user, refreshed.portrait), url)
  assert.equal(peekSignedImage(user, {...portrait, object_path: 'new-path.png'}), '')
  assert.equal(client.calls.sign, 1)
})

test('falhas simultâneas do arquivo integral compartilham uma assinatura renovada', async () => {
  const user = 'renew-on-error'
  setPrivateImageScope(user)
  const client = fakeClient(),
    asset = rows[2]
  const failed = await signedImage(client, user, asset, 'portrait')
  const [first, second] = await Promise.all([
    renewSignedImage(client, user, asset, failed),
    renewSignedImage(client, user, asset, failed),
  ])
  assert.notEqual(first, failed)
  assert.equal(second, first)
  assert.equal(await renewSignedImage(client, user, asset, failed), first)
  assert.equal(client.calls.sign, 2)
})

test('expiração, substituição, logout e troca de conta invalidam URLs e listas', async () => {
  const original = Date.now
  let now = 1000
  Date.now = () => now
  try {
    setPrivateImageScope('first')
    const client = fakeClient(),
      asset = await latestAsset(client, 'first', 'campaign_id', 'campaign', 'cover')
    const first = await signedImage(client, 'first', asset)
    saveLibrarySnapshot('first', 'mestre', {campaigns: [{id: 'campaign'}]})
    invalidateLibrarySnapshot('first', 'mestre')
    assert.equal(librarySnapshot('first', 'mestre'), null)
    now += 106_000
    const second = await signedImage(client, 'first', asset)
    assert.notEqual(second, first)
    assert.equal(client.calls.sign, 2)
    invalidatePrivateAsset(asset, {column: 'campaign_id', id: 'campaign', slot: 'cover'})
    await latestAsset(client, 'first', 'campaign_id', 'campaign', 'cover')
    assert.equal(client.calls.metadata, 2)
    setPrivateImageScope('second')
    assert.equal(librarySnapshot('first', 'mestre'), null)
    assert.equal(peekSignedImage('second', asset), '')
    await signedImage(client, 'second', asset)
    assert.equal(client.calls.sign, 3)
    setPrivateImageScope('')
    assert.equal(peekSignedImage('first', asset), '')
  } finally {
    Date.now = original
    clearPrivateImageCache()
  }
})

test('falha de rede não fica pendente no cache e uma nova tentativa pode funcionar', async () => {
  setPrivateImageScope('retry')
  let calls = 0
  const client = {
    storage: {
      from: () => ({
        async createSignedUrl() {
          calls++
          return calls === 1 ? {data: null, error: new Error('offline')} : {data: {signedUrl: '/ok'}, error: null}
        },
      }),
    },
  }
  await assert.rejects(signedImage(client, 'retry', rows[0]), /offline/)
  assert.equal(await signedImage(client, 'retry', rows[0]), '/ok')
  assert.equal(calls, 2)
})

test('resposta atrasada de outra conta não repovoa o cache privado', async () => {
  setPrivateImageScope('old-user')
  let release
  const client = {
    storage: {
      from: () => ({
        createSignedUrl: () =>
          new Promise(resolve => {
            release = resolve
          }),
      }),
    },
  }
  const pending = signedImage(client, 'old-user', rows[0])
  setPrivateImageScope('new-user')
  release({data: {signedUrl: '/old-private-url'}, error: null})
  assert.equal(await pending, '')
  assert.equal(peekSignedImage('new-user', rows[0]), '')
})

test('invalidação durante consulta impede metadados antigos de voltarem ao cache', async () => {
  setPrivateImageScope('changed-image')
  let release
  const client = {
    from() {
      const query = {
        select() {
          return query
        },
        in() {
          return query
        },
        then(resolve, reject) {
          return new Promise(done => {
            release = done
          }).then(resolve, reject)
        },
      }
      return query
    },
  }
  const pending = assetsById(client, 'changed-image', ['portrait'])
  await Promise.resolve()
  invalidatePrivateAsset({id: 'portrait'})
  release({data: [rows[2]], error: null})
  await pending
  let calls = 0
  const next = {
    from() {
      calls++
      return {
        select() {
          return this
        },
        in() {
          return this
        },
        then(resolve) {
          return Promise.resolve({data: [], error: null}).then(resolve)
        },
      }
    },
  }
  await assetsById(next, 'changed-image', ['portrait'])
  assert.equal(calls, 1)
})

test('imagem sem miniatura volta à URL integral', async () => {
  setPrivateImageScope('fallback')
  const client = fakeClient(),
    asset = rows[0]
  await signedImage(client, 'fallback', asset, 'cover')
  markImageVariantFailed(asset, 'cover')
  const original = await signedImage(client, 'fallback', asset, 'cover')
  assert.equal(original, peekSignedImage('fallback', asset, 'full'))
  assert.equal(client.calls.options[1], undefined)
})

test('pressão de assinaturas concluídas conserva a mesma operação lenta em andamento', async () => {
  setPrivateImageScope('pressure')
  let complete,
    slowCalls = 0
  const client = {
    storage: {
      from: () => ({
        createSignedUrl(path) {
          if (path === 'slow') {
            slowCalls++
            return new Promise(resolve => {
              complete = resolve
            })
          }
          return Promise.resolve({data: {signedUrl: '/fixture/' + path}, error: null})
        },
      }),
    },
  }
  const asset = {id: 'slow', object_path: 'slow'}
  const first = signedImage(client, 'pressure', asset)
  for (let index = 0; index < 125; index++)
    await signedImage(client, 'pressure', {id: String(index), object_path: 'fixture-' + index})
  const second = signedImage(client, 'pressure', asset)
  complete({data: {signedUrl: '/fixture/slow'}, error: null})
  assert.deepEqual(await Promise.all([first, second]), ['/fixture/slow', '/fixture/slow'])
  assert.equal(slowCalls, 1)
})

test('projeção integral omite Base64, reaproveita cache rico e não perde invalidação', async () => {
  setPrivateImageScope('projection')
  const asset = {id: 'one', object_path: 'owner/one.png'}
  const fields = []
  const client = {
    from() {
      return {
        select(value) {
          fields.push(value)
          return {
            in: () =>
              Promise.resolve({
                data: [{...asset, ...(value.includes('thumbnail_data') ? {thumbnail_data: 'YWJj'} : {})}],
                error: null,
              }),
          }
        },
      }
    },
  }
  const full = {thumbnail: false}
  const result = await assetsById(client, 'projection', ['one', 'one'], full)
  assert.equal(Object.hasOwn(result.one, 'thumbnail_data'), false)
  assert.equal(fields.length, 1)
  assert.doesNotMatch(fields[0], /thumbnail_data/)
  assert.equal((await assetsById(client, 'projection', ['one'])).one.thumbnail_data, 'YWJj')
  assert.equal((await assetsById(client, 'projection', ['one'], full)).one.thumbnail_data, 'YWJj')
  assert.equal(fields.length, 2)
  invalidatePrivateAssetMetadata('one')
  assert.equal(peekAssetById('projection', 'one', full), undefined)
})

test('miniatura nova pode ser utilizada imediatamente depois de uma miniatura quebrada', async () => {
  setPrivateImageScope('variant-version')
  const client = fakeClient()
  const first = {...rows[2], thumbnail_data: 'YWJj'}
  const replacement = {...first, thumbnail_data: 'ZGVm'}
  markImageVariantFailed(first, 'portrait')
  assert.equal(await signedImage(client, 'variant-version', replacement, 'portrait'), 'data:image/webp;base64,ZGVm')
  assert.equal(client.calls.sign, 0)
})
