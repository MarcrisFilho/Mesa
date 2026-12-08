import test from 'node:test'
import assert from 'node:assert/strict'
import {thumbnailBase64, uploadPrivateAsset} from '../src/lib/image-upload.js'
import {setPrivateImageScope, signedImage, peekSignedImage} from '../src/lib/private-image-cache.js'

const webp = new Blob([Buffer.from('RIFF0000WEBP'), Buffer.alloc(100)], {type: 'image/webp'})
test('upload grava miniatura autorizada após confirmar o original', async () => {
  const calls = []
  const asset = {id: 'asset', object_path: 'owner/asset.webp'}
  const client = {
    storage: {
      from: () => ({
        upload: async (path, blob) => {
          calls.push(['upload', path, blob.size])
          return {error: null}
        },
      }),
    },
    from: () => ({
      update(patch) {
        calls.push(['update', patch])
        return {
          eq() {
            return {
              select(columns) {
                assert.equal(columns, 'id')
                return {single: async () => ({data: {id: asset.id}, error: null})}
              },
            }
          },
        }
      },
    }),
  }
  const result = await uploadPrivateAsset(client, asset, {blob: webp, thumbnail: webp})
  assert.equal(result.thumbnail_data, await thumbnailBase64(webp))
  assert.deepEqual(
    calls.map(item => item[0]),
    ['upload', 'update']
  )
  setPrivateImageScope('owner')
  assert.equal((await signedImage(client, 'owner', result, 'token')).startsWith('data:image/webp;base64,'), true)
  assert.equal(peekSignedImage('stranger', result, 'token'), '')
  setPrivateImageScope('')
  assert.equal(peekSignedImage('owner', result, 'token'), '')
})

test('miniatura inválida não causa outra gravação nem compromete arquivo confirmado', async () => {
  assert.equal(await thumbnailBase64(new Blob(['not webp'], {type: 'image/webp'})), null)
  let updates = 0
  const client = {
    storage: {from: () => ({upload: async () => ({error: null})})},
    from: () => {
      updates++
      throw new Error('unexpected')
    },
  }
  const asset = {id: 'asset', object_path: 'owner/asset.webp'}
  assert.equal(
    await uploadPrivateAsset(client, asset, {blob: webp, thumbnail: new Blob(['bad'], {type: 'image/webp'})}),
    asset
  )
  assert.equal(updates, 0)
})
