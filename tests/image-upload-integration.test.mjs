import test from 'node:test'
import assert from 'node:assert/strict'
import {uploadCreationImage} from '../src/lib/creation-images.js'
import {uploadPortrait} from '../src/lib/portrait-storage.js'
import {prepareTabletopMap} from '../src/lib/tabletop-map.js'

const png = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0])

function client({failUpload = false} = {}) {
  const calls = []
  const asset = {id: 'asset-id', object_path: 'user-id/asset-id.png'}
  const api = {
    calls,
    from(table) {
      assert.equal(table, 'media_assets')
      return {
        insert(row) {
          calls.push(['insert', row])
          return {
            select() {
              return {
                async single() {
                  return {data: asset, error: null}
                },
              }
            },
          }
        },
      }
    },
    storage: {
      from(bucket) {
        assert.equal(bucket, 'mesa-images')
        return {
          async upload(path, blob, options) {
            calls.push(['upload', path, blob, options])
            return {error: failUpload ? new Error('network') : null}
          },
        }
      },
    },
  }
  return api
}

test('Criação envia bytes preparados com MIME, tamanho e caminho coerentes', async () => {
  const api = client(),
    blob = new Blob([png], {type: 'image/png'})
  const asset = await uploadCreationImage(api, 'creation-id', blob, {prepared: true})
  assert.equal(asset.id, 'asset-id')
  assert.deepEqual(api.calls[0][1], {
    creation_id: 'creation-id',
    slot: 'image',
    mime_type: 'image/png',
    byte_size: blob.size,
    visibility: 'target',
  })
  assert.equal(api.calls[1][1], 'user-id/asset-id.png')
  assert.equal(api.calls[1][2], blob)
  assert.deepEqual(api.calls[1][3], {contentType: 'image/png', upsert: false})
})

test('arquivo inválido é bloqueado antes da reserva e falha de upload não troca a referência existente', async () => {
  const api = client({failUpload: true})
  await assert.rejects(
    uploadCreationImage(api, 'creation-id', new Blob(['bad'], {type: 'image/png'}), {prepared: true}),
    /PNG, JPEG ou WebP válido/
  )
  assert.equal(api.calls.length, 0)
  await assert.rejects(
    uploadCreationImage(api, 'creation-id', new Blob([png], {type: 'image/png'}), {prepared: true}),
    /Envio não confirmado/
  )
  assert.equal(api.calls.length, 2)
  assert.equal(
    api.calls.some(([action]) => action === 'update' || action === 'delete'),
    false
  )
})

test('retrato mantém o contrato de metadados privados; mapa processado preserva dimensões', async () => {
  const api = client(),
    blob = new Blob([png], {type: 'image/png'})
  await uploadPortrait(api, {character_id: 'character-id'}, blob)
  assert.deepEqual(api.calls[0][1], {
    character_id: 'character-id',
    slot: 'portrait',
    mime_type: 'image/png',
    byte_size: blob.size,
    visibility: 'target',
  })
  const prior = globalThis.createImageBitmap
  globalThis.createImageBitmap = async () => ({width: 2400, height: 1600, close() {}})
  try {
    assert.deepEqual(await prepareTabletopMap(blob), {blob, width: 2400, height: 1600})
  } finally {
    globalThis.createImageBitmap = prior
  }
})

test('Criação sem editor explícito usa o perfil de Criação e envia a miniatura junto ao cadastro', async () => {
  const originalDoc = globalThis.document,
    originalDecode = globalThis.createImageBitmap
  const webp = new Uint8Array([82, 73, 70, 70, 4, 0, 0, 0, 87, 69, 66, 80, 0, 0, 0, 0])
  const context = {
    clearRect() {},
    save() {},
    scale() {},
    drawImage() {},
    restore() {},
    getImageData(_x, _y, w, h) {
      return {data: new Uint8Array(w * h * 4)}
    },
  }
  let dimensions,
    closed = 0
  globalThis.createImageBitmap = async file =>
    file.size === png.length
      ? {
          width: 1000,
          height: 500,
          close() {
            closed++
          },
        }
      : {...dimensions, close() {}}
  globalThis.document = {
    createElement: () => ({
      width: 0,
      height: 0,
      getContext: () => context,
      toBlob(cb, type) {
        dimensions = {width: this.width, height: this.height}
        cb(
          type === 'image/png'
            ? new Blob([png, new Uint8Array(10000)], {type})
            : new Blob([webp, new Uint8Array(23)], {type})
        )
      },
    }),
  }
  const api = client()
  const from = api.from
  let miniature
  api.from = table => ({
    ...from(table),
    update(row) {
      miniature = row.thumbnail_data
      return {
        eq() {
          return this
        },
        select() {
          return this
        },
        single() {
          return {data: {id: 'asset-id'}}
        },
      }
    },
  })
  try {
    const result = await uploadCreationImage(api, 'creation-id', new Blob([png], {type: 'image/png'}))
    assert.equal(api.calls[0][1].mime_type, 'image/webp')
    assert.equal(api.calls[1][2].size, webp.length + 23)
    assert.equal(result.thumbnail_data, miniature)
    assert.equal(typeof miniature, 'string')
    assert.equal(closed, 1)
  } finally {
    globalThis.document = originalDoc
    globalThis.createImageBitmap = originalDecode
  }
})
