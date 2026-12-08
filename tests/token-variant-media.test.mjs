import test from 'node:test'
import assert from 'node:assert/strict'
import {createTokenImageHandler} from '../supabase/functions/character-token-image/handler.js'
import {uploadCharacterTokenVariant} from '../src/lib/character-token-variants.js'
import {createPrivateImageMemory} from '../src/lib/private-image-memory.js'

const file = crypto.randomUUID(),
  variant = crypto.randomUUID(),
  scene = crypto.randomUUID()
const png = new Blob([Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0])], {type: 'image/png'})

test('mídia privada revalida inclusive o cache, diferencia prévia de cena e usa zero assinaturas', async () => {
  let shared = false,
    active = false,
    downloads = 0
  const admin = {
    storage: {
      from(bucket) {
        assert.equal(bucket, 'mesa-token-variants')
        return {
          async download(key) {
            assert.equal(key, file)
            downloads++
            return {data: png}
          },
        }
      },
    },
  }
  const asUser = actor => ({
    rpc: async (name, input) => ({
      data:
        name === 'can_render_character_variant'
          ? input.p_file === file && input.p_scene === scene && (actor === 'master' || (active && actor === 'player'))
          : input.p_variant === variant && (actor === 'master' || (shared && actor === 'player'))
            ? file
            : null,
    }),
  })
  const handle = createTokenImageHandler({admin, asUser, allowedOrigins: ['http://local.test']})
  const map = {action: 'map', scene, file},
    preview = {action: 'preview', variant}
  const send = (actor, body) =>
    handle(
      new Request('http://local.test', {
        method: 'POST',
        headers: {origin: 'http://local.test', authorization: `Bearer ${actor}`},
        body: JSON.stringify(body),
      })
    )
  assert.equal((await send('player', preview)).status, 404)
  assert.equal((await send('player', map)).status, 404)
  assert.equal(downloads, 0)
  active = true
  const response = await send('player', map)
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('cache-control'), 'private, no-store')
  assert.equal(response.headers.get('x-mesa-image-version'), file)
  assert.equal((await response.blob()).size, png.size)
  assert.deepEqual(await (await send('player', {...map, known: file})).json(), {unchanged: true})
  assert.equal((await send('player', preview)).status, 404)
  assert.equal(downloads, 1)
  shared = true
  assert.equal((await send('player', preview)).status, 200)
  shared = false
  active = false
  assert.equal((await send('player', {...map, known: file})).status, 404)
  assert.equal((await send('player', {...preview, known: file})).status, 404)
  assert.equal(downloads, 2)
})

test('pool compartilha download em voo, revalida cache quente e invalida Object URL revogada', async () => {
  const revoked = [],
    calls = []
  const pool = createPrivateImageMemory({createUrl: () => 'blob:fixture', revokeUrl: url => revoked.push(url)})
  let allowed = true
  const config = {
    user: 'jogador',
    context: 'scene',
    asset: {id: file, object_path: file},
    loadProtected: async known => {
      calls.push(known)
      return allowed ? (known ? {unchanged: true} : {version: file, blob: png}) : null
    },
  }
  const a = pool.acquire(config),
    b = pool.acquire(config)
  const [first, second] = await Promise.all([a, b])
  assert.equal(first.url, second.url)
  assert.deepEqual(calls, [undefined])
  assert.equal(pool.stats().downloads, 1)
  const warm = await pool.acquire(config)
  assert.equal(warm.url, first.url)
  assert.deepEqual(calls, [undefined, file])
  assert.equal(pool.stats().downloads, 1)
  allowed = false
  assert.equal(await pool.acquire(config), null)
  assert.deepEqual(revoked, ['blob:fixture'])
  assert.equal(pool.stats().bytes, 0)
  first.release()
  second.release()
  warm.release()
})

test('upload envia bytes preparados, repete confirmação incerta e abandona reserva em falha', async () => {
  const calls = []
  let confirmation = 0,
    fail = false
  const client = {
    async rpc(name, args) {
      calls.push([name, args])
      if (name.startsWith('reserve')) return {data: file}
      if (confirmation++ === 0) return {error: {message: 'timeout'}}
      return {data: variant}
    },
    storage: {
      from(bucket) {
        return {
          async upload(path, blob, options) {
            calls.push(['upload', bucket, path, blob.size, options.upsert])
            return fail ? {error: {message: 'Rejeitado', status: 403}} : {data: {}}
          },
        }
      },
    },
    functions: {
      async invoke(name, args) {
        calls.push([name, args.body])
      },
    },
  }
  assert.equal(await uploadCharacterTokenVariant(client, 'vínculo', null, {blob: png}, 'Casaco'), variant)
  assert.deepEqual(
    calls.map(item => item[0]),
    [
      'reserve_character_token_variant',
      'upload',
      'confirm_character_token_variant',
      'confirm_character_token_variant',
      'character-token-image',
    ]
  )
  assert.equal(calls[1][3], png.size)
  assert.equal(calls[1][4], false)
  fail = true
  await assert.rejects(
    uploadCharacterTokenVariant(client, 'vínculo', {id: variant}, {blob: png}, 'Casaco'),
    error => error.message === 'Rejeitado'
  )
  assert.equal(calls.at(-1)[1].abandon, file)
  await assert.rejects(
    uploadCharacterTokenVariant(client, 'vínculo', null, new Blob(['x'], {type: 'image/png'}), 'Inválido'),
    /PNG/
  )
})
