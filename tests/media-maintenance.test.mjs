import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp, readFile, writeFile, rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {describeInventory} from '../scripts/lib/media-inventory.mjs'
import {supabaseMediaAdapter, thumbnailUpdateSql} from '../scripts/lib/media-admin.mjs'
import {
  checkPlan,
  coverageSql,
  executeMaintenance,
  sha256,
  thumbnailRollbackSql,
} from '../scripts/lib/media-operation.mjs'

const id = number => `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`
const path = (number, ext = 'png') => `${id(1)}/${id(number)}.${ext}`
const date = '2026-09-01T00:00:00Z'
const asset = {
  id: id(2),
  uploaded_by: id(1),
  character_id: null,
  campaign_character_id: null,
  campaign_id: id(9),
  creation_id: null,
  slot: 'image',
  visibility: 'private',
  object_path: path(2),
  mime_type: 'image/png',
  byte_size: 90000,
  created_at: date,
}

test('inventário distingue JSON ativo, capa histórica, fila, ausência de catálogo e grupos de ETag sem hash', () => {
  const portrait = {...asset, id: id(7), object_path: path(7), slot: 'portrait', campaign_id: null, character_id: id(8)}
  const cover = (number, created_at = date) => ({
    ...asset,
    id: id(number),
    object_path: path(number),
    slot: 'cover',
    created_at,
  })
  const assets = [asset, portrait, cover(10), cover(11, '2026-09-02T00:00:00Z')]
  const objects = [2, 7, 10, 11, 12, 13].map(number => ({
    path: path(number),
    bytes: 90000,
    mime: 'image/png',
    etag: number === 2 || number === 7 ? 'coincidencia' : null,
    createdAt: date,
  }))
  const rows = {
    tabletop_scenes: [{id: id(3), map_asset_id: asset.id, status: 'active', width: 1600, height: 900}],
    characters: [{id: id(8), sheet_data: {modules: {mesa_editor_v1: {portrait_asset_id: portrait.id}}}}],
  }
  const result = describeInventory({
    assets,
    objects,
    thumbs: [],
    rows,
    queuedPaths: [path(12)],
    observedAt: '2026-11-25T00:00:00Z',
  })
  const find = number => result.inventory.find(row => row.path === path(number))
  assert.deepEqual(find(2).mapDimensions, [{scene: id(3), width: 1600, height: 900, status: 'active'}])
  assert.equal(find(7).references[0].field, 'sheet_data.modules.mesa_editor_v1.portrait_asset_id')
  assert.equal(find(10).classification, 'histórico legítimo')
  assert.equal(find(11).classification, 'ativo')
  assert.equal(find(12).classification, 'pendente de limpeza')
  assert.equal(find(13).classification, 'possível órfão')
  assert.equal(result.summary.personalWithoutThumbnail, 1)
  assert.equal(result.duplicates[0].sameContext, false)
  assert.equal(result.duplicates[0].strongHashConfirmed, false)
})

async function fixture(t) {
  const folder = await mkdtemp(join(tmpdir(), 'mesa-maintenance-tests-'))
  t.after(() => rm(folder, {recursive: true, force: true}))
  const original = Buffer.alloc(90000, 0x7a),
    optimized = Buffer.alloc(16000, 0x45),
    thumb = Buffer.alloc(4000, 0x54)
  const file = (name, bytes) => ({file: name, bytes: bytes.length, sha256: sha256(bytes)})
  const plan = {
    version: 1,
    origin: 'http://127.0.0.1:54321',
    category: 'map',
    asset,
    hasThumbnail: false,
    decoded: {width: 1600, height: 900},
    original: file('original.png', original),
    replacement: {...file('optimized.webp', optimized), path: path(2, 'webp')},
    thumbnail: file('thumbnail.webp', thumb),
  }
  await Promise.all([
    writeFile(join(folder, 'original.png'), original),
    writeFile(join(folder, 'optimized.webp'), optimized),
    writeFile(join(folder, 'thumbnail.webp'), thumb),
  ])
  const storage = new Map([[asset.object_path, original]])
  let row = {...asset, thumbnail_data: null},
    writes = 0,
    uploads = 0,
    uploadFault = false,
    catalogFault = false
  const adapter = {
    async assertPrivate() {},
    async getAsset() {
      return {...row}
    },
    async read(key) {
      return storage.get(key) ?? null
    },
    async describe(key) {
      assert.equal(key, asset.object_path)
      const bytes = storage.get(key)
      return {id: 'source', version: 'v1', etag: sha256(bytes), bytes: bytes.length, mime: asset.mime_type}
    },
    async upload(key, bytes) {
      assert(!storage.has(key))
      uploads++
      storage.set(key, bytes)
      if (uploadFault) throw Error('resposta do upload perdida')
    },
    async compareAndSet(before, patch, destination) {
      for (const [key, value] of Object.entries(before)) assert.equal(row[key], value)
      writes++
      row = {
        ...row,
        ...patch,
        object_path: path(2, (patch.mime_type ?? row.mime_type) === 'image/webp' ? 'webp' : 'png'),
      }
      if (patch.mime_type) assert.equal(destination, row.object_path)
      if (catalogFault) throw Error('resposta do catálogo perdida')
      return {...row}
    },
  }
  return {
    plan,
    folder,
    storage,
    original,
    optimized,
    thumb,
    adapter,
    run: opts => executeMaintenance({adapter, plan, folder, verifyReferences: async () => {}, change: 'full', ...opts}),
    faults: (upload, catalog) => {
      uploadFault = upload
      catalogFault = catalog
    },
    reads: () => ({row, uploads, writes}),
  }
}

test('retoma upload e update incertos, preserva a identidade e volta ao PNG com ambos os objetos intactos', async t => {
  const f = await fixture(t),
    {plan, storage} = f
  f.faults(true, false)
  await assert.rejects(f.run(), /resposta do upload perdida/)
  assert.equal(f.reads().row.object_path, plan.asset.object_path)
  f.faults(false, true)
  await assert.rejects(f.run(), /resposta do catálogo perdida/)
  assert.equal(f.reads().uploads, 1)
  assert.equal(f.reads().row.object_path, plan.replacement.path)
  f.faults(false, false)
  assert.equal((await f.run()).status, 'WebP ativo')
  assert.equal(f.reads().writes, 1)
  assert.equal(f.reads().row.id, asset.id)
  assert.equal(f.reads().row.campaign_id, asset.campaign_id)
  assert.equal(f.reads().row.visibility, asset.visibility)
  assert.equal((await f.run({rollback: true})).path, asset.object_path)
  assert.equal((await f.run({rollback: true})).status, 'original ativo')
  assert.deepEqual(storage.get(asset.object_path), f.original)
  assert.deepEqual(storage.get(plan.replacement.path), f.optimized)
  const journal = await readFile(join(f.folder, 'journal.jsonl'), 'utf8')
  assert.match(journal, /backup-verificado/)
  assert.match(journal, /rollback-confirmado/)
})

test('destino preexistente e conflito de referências deixam o catálogo e o original intactos', async t => {
  const f = await fixture(t)
  f.storage.set(f.plan.replacement.path, f.optimized)
  await assert.rejects(
    f.run({
      verifyReferences: async () => {
        throw Error('referência literal')
      },
    }),
    /referência literal/
  )
  await assert.rejects(f.run(), /destino já existe fora deste plano/)
  assert.deepEqual([f.reads().uploads, f.reads().writes, f.reads().row.object_path], [0, 0, asset.object_path])
  assert.throws(
    () => checkPlan({...f.plan, replacement: {...f.plan.replacement, path: asset.object_path}}),
    /caminho novo/
  )
})

test('adaptador usa somente RPC para a troca de arquivo e envia o estado e o destino aprovados', async () => {
  const destination = path(2, 'webp'),
    promoted = {...asset, object_path: destination, mime_type: 'image/webp', byte_size: 16000}
  const responses = [
    {data: promoted, error: null},
    {data: null, error: {code: 'PGRST202'}},
  ]
  const adapter = supabaseMediaAdapter({
    storage: {from: () => ({})},
    rpc(name, params) {
      assert.equal(name, 'replace_media_asset_file_v1')
      assert.deepEqual(params, {p_expected: asset, p_destination: destination, p_mime: 'image/webp', p_bytes: 16000})
      return {single: async () => responses.shift()}
    },
  })
  const patch = {mime_type: 'image/webp', byte_size: 16000}
  assert.deepEqual(await adapter.compareAndSet(asset, patch, destination), promoted)
  await assert.rejects(adapter.compareAndSet(asset, patch, destination), /20261206120000/)
})

test('transporte SQL compara o catálogo inteiro e grava somente uma miniatura que ainda está ausente', () => {
  const expected = {...asset, thumbnail_data: null}
  const sql = thumbnailUpdateSql(expected, 'QUJD')
  assert.match(sql, /update public\.media_assets a set thumbnail_data='QUJD'/)
  assert.match(sql, /a\.id=\(e\.asset\)\.id and a\.thumbnail_data is null/)
  assert.match(sql, /to_jsonb\(a\)-'bucket_id'-'thumbnail_data'\)=\(to_jsonb\(e\.asset\)/)
  assert.match(sql, /id='mesa-images' and public is false/)
  assert.match(sql, /thumbnail_sha256/)
  assert.throws(() => thumbnailUpdateSql({...expected, thumbnail_data: 'QUJD'}, 'REVG'), /incompatível/)
  assert.throws(() => thumbnailUpdateSql(expected, "'; select 1;"), /incompatível/)
})

test('miniatura é CAS de nulo, não envia imagem e oferece SQL de reversão vinculado ao hash', async t => {
  const f = await fixture(t)
  assert.equal((await f.run({change: 'thumbnail'})).status, 'miniatura aplicada')
  assert.equal((await f.run({change: 'thumbnail'})).status, 'miniatura presente')
  assert.deepEqual([f.reads().uploads, f.reads().writes, f.reads().row.object_path], [0, 1, asset.object_path])
  assert.equal(f.reads().row.thumbnail_data, f.thumb.toString('base64'))
  assert.match(await thumbnailRollbackSql(f.plan, f.folder), new RegExp(sha256(f.thumb.toString('base64'))))
  assert.match(coverageSql(f.plan), /begin read only/)
})

test('manutenção combinada preserva o backup anterior à miniatura e exige uma única leitura do original', async t => {
  const f = await fixture(t)
  const reads = []
  const read = f.adapter.read
  f.adapter.read = async path => {
    reads.push(path)
    return read(path)
  }
  assert.equal((await f.run({change: 'both'})).path, f.plan.replacement.path)
  assert.equal(reads.filter(p => p === f.plan.asset.object_path).length, 1)
  assert.equal(f.reads().row.thumbnail_data, f.thumb.toString('base64'))
  const metadata = JSON.parse(await readFile(join(f.folder, 'metadata-original.json'), 'utf8'))
  assert.equal(metadata.thumbnail_data, null)
  assert.equal((await f.run({change: 'both'})).status, 'WebP ativo')
  await f.run({rollback: true})
  assert.equal(reads.filter(p => p === f.plan.asset.object_path).length, 1)
  assert.equal(f.reads().row.thumbnail_data, f.thumb.toString('base64'))
  f.storage.set(f.plan.asset.object_path, Buffer.alloc(f.original.length, 0x01))
  await assert.rejects(f.run({change: 'both'}), /versão remota do original mudou/)
  assert.equal(reads.filter(p => p === f.plan.asset.object_path).length, 1)
})

test('troca integral aceita miniatura do mesmo plano e preserva o backup original', async t => {
  const f = await fixture(t)
  await f.run({change: 'thumbnail'})
  assert.equal((await f.run()).path, f.plan.replacement.path)
  const original = JSON.parse(await readFile(join(f.folder, 'metadata-original.json'), 'utf8'))
  assert.equal(original.thumbnail_data, null)
  assert.equal(f.reads().row.thumbnail_data, f.thumb.toString('base64'))
})

test('comprovante da versão dispensa novo GET e recusa alteração do objeto antes de escrever', async t => {
  const f = await fixture(t),
    source = f.plan.asset.object_path
  f.plan.sourceVersion = {
    id: 'file-id',
    version: 'v1',
    etag: 'etag',
    bytes: f.original.length,
    mime: f.plan.asset.mime_type,
  }
  let remote = {...f.plan.sourceVersion, version: 'v2'}
  f.adapter.describe = async path => {
    assert.equal(path, source)
    return remote
  }
  const read = f.adapter.read
  f.adapter.read = async path => {
    assert.notEqual(path, source)
    return read(path)
  }
  await assert.rejects(f.run({change: 'both'}), /versão remota do original mudou/)
  assert.equal(f.reads().writes, 0)
  remote = {...f.plan.sourceVersion}
  assert.equal((await f.run({change: 'both'})).status, 'WebP ativo')
  assert.equal(f.reads().row.thumbnail_data, f.thumb.toString('base64'))
})
