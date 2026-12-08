import test from 'node:test'
import assert from 'node:assert/strict'
import {decodeImage, drawImageFrame, exportImage, imageFrame, imagePlacement} from '../src/lib/image-processing.js'
import {imageProfile} from '../src/lib/image-profiles.js'
import {MAX_IMAGE_BYTES} from '../src/lib/portrait-storage.js'

const png = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0])
const webp = Uint8Array.from([82, 73, 70, 70, 0, 0, 0, 0, 87, 69, 66, 80])

test('capas horizontais, verticais e quadradas mantêm proporção e recorte controlado', () => {
  const horizontal = imageFrame(2900, 1000, 'cover')
  assert.deepEqual(horizontal, {width: 1600, height: 900, mode: 'cover'})
  const vertical = imageFrame(800, 1200, 'cover')
  assert.equal(vertical.width, 800)
  assert.equal(vertical.height, 450)
  const crop = imagePlacement(800, 1200, vertical)
  assert.equal(crop.width, 800)
  assert.ok(crop.height > vertical.height)
  assert.ok(crop.y < 0)
  const moved = imagePlacement(800, 1200, vertical, {zoom: 1.5, x: 200, y: 100})
  assert.equal(moved.x, 0)
  assert.ok(moved.y > imagePlacement(800, 1200, vertical, {zoom: 1.5}).y)
  const square = imageFrame(500, 500, 'cover')
  assert.equal(square.width, 500)
  assert.equal(square.height, 281)
})

test('retratos, tokens, contain e free aplicam perfis sem distorção', () => {
  assert.deepEqual(imageFrame(1800, 2400, 'portrait'), {width: 900, height: 1200, mode: 'cover'})
  assert.deepEqual(imageFrame(1200, 800, 'portrait'), {width: 600, height: 800, mode: 'cover'})
  assert.deepEqual(imageFrame(1024, 1024, 'token'), {width: 512, height: 512, mode: 'contain'})
  const tallToken = imagePlacement(600, 1200, imageFrame(600, 1200, 'token'))
  assert.deepEqual([tallToken.x, tallToken.y, tallToken.width, tallToken.height], [128, 0, 256, 512])
  const contain = imageFrame(600, 300, 'creation')
  assert.deepEqual(contain, {width: 600, height: 600, mode: 'contain'})
  const placed = imagePlacement(600, 300, contain)
  assert.equal(placed.width, 600)
  assert.equal(placed.height, 300)
  assert.equal(placed.y, 150)
  const free = imageFrame(2400, 1600, 'map')
  assert.deepEqual(free, {width: 2400, height: 1600, mode: 'free'})
  assert.equal(imagePlacement(2400, 1600, free).x, 0)
  assert.equal(imageFrame(9000, 6000, 'map').width <= 8192, true)
  assert.deepEqual(imageFrame(50, 50, 'map'), {width: 100, height: 100, mode: 'free'})
  assert.throws(() => imageFrame(12000, 100, 'map'), /sem cortes/)
  assert.equal(imageProfile('unknown').mode, 'free')
})

test('validação rejeita conteúdo falso, dimensão extrema e libera imagem maior que o limite final', async () => {
  const old = globalThis.createImageBitmap
  let closed = 0
  const file = new Blob([png, new Uint8Array(6 * 1024 * 1024)], {type: 'image/png'})
  try {
    globalThis.createImageBitmap = async () => ({
      width: 4000,
      height: 3000,
      close() {
        closed++
      },
    })
    const bitmap = await decodeImage(file)
    assert.equal(bitmap.width, 4000)
    bitmap.close()
    globalThis.createImageBitmap = async () => ({
      width: 12000,
      height: 3000,
      close() {
        closed++
      },
    })
    await assert.rejects(decodeImage(file), /24 megapixels/)
    await assert.rejects(decodeImage(new Blob([webp], {type: 'image/png'})), /PNG, JPEG ou WebP válido/)
    globalThis.createImageBitmap = async () => {
      throw new Error('decode failed')
    }
    await assert.rejects(decodeImage(new Blob([png], {type: 'image/png'})), /corrompida/)
    assert.equal(closed, 2)
  } finally {
    globalThis.createImageBitmap = old
  }
})

test('prévia e exportação usam o mesmo enquadramento; PNG preserva transparência e metadados', async () => {
  const old = globalThis.document,
    draws = [],
    calls = []
  const canvas = () => ({
    width: 0,
    height: 0,
    getContext: () => ({
      clearRect: () => calls.push('clear'),
      save() {},
      scale() {},
      imageSmoothingEnabled: false,
      imageSmoothingQuality: '',
      drawImage: (...args) => draws.push(args),
      restore() {},
    }),
    toBlob(callback, type) {
      callback(new Blob([type === 'image/png' ? png : webp], {type}))
    },
  })
  globalThis.document = {createElement: () => canvas()}
  try {
    const bitmap = {width: 600, height: 300}
    const frame = imageFrame(600, 300, 'creation')
    const preview = canvas()
    preview.width = 150
    preview.height = 150
    drawImageFrame(preview, bitmap, frame)
    const result = await exportImage(bitmap, 'creation', 'contain')
    assert.equal(result.blob.type, 'image/png')
    assert.equal(result.width, 600)
    assert.equal(result.height, 600)
    assert.deepEqual(draws[0].slice(1), draws[1].slice(1))
    assert.equal(calls.includes('clear'), true)
  } finally {
    globalThis.document = old
  }
})

test('exportação reduz qualidade, respeita o limite final e falha sem confirmar arquivo inválido', async () => {
  const old = globalThis.document
  const qualities = []
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => ({clearRect() {}, save() {}, scale() {}, drawImage() {}, restore() {}}),
    toBlob(callback, type, quality) {
      if (type === 'image/webp') qualities.push(quality)
      callback(new Blob([webp, new Uint8Array(quality >= 0.9 ? MAX_IMAGE_BYTES : 10)], {type}))
    },
  }
  globalThis.document = {createElement: () => canvas}
  try {
    const result = await exportImage({width: 1800, height: 700}, 'cover', 'cover')
    assert.equal(result.blob.type, 'image/webp')
    assert.deepEqual(qualities.slice(0, 2), [0.9, 0.78])
    canvas.toBlob = callback => callback(null)
    await assert.rejects(exportImage({width: 1800, height: 700}, 'cover', 'cover'), /5 MiB/)
  } finally {
    globalThis.document = old
  }
})

test('mapa já válido compara WebP, mas mantém o original sem economia relevante', async () => {
  const source = new Blob([png, new Uint8Array(1024)], {type: 'image/png'})
  const previous = globalThis.document
  const qualities = []
  globalThis.document = {
    createElement: () => ({
      width: 0,
      height: 0,
      getContext: () => ({clearRect() {}, save() {}, scale() {}, drawImage() {}, restore() {}}),
      toBlob(callback, type, quality) {
        if (type === 'image/webp') qualities.push(quality)
        callback(new Blob([webp], {type}))
      },
    }),
  }
  try {
    const result = await exportImage({width: 2400, height: 1600}, 'map', 'free', {}, source)
    assert.equal(result.blob, source)
    assert.deepEqual([result.width, result.height], [2400, 1600])
    assert.equal(result.thumbnail, null)
    assert.deepEqual(qualities, [0.92])
  } finally {
    globalThis.document = previous
  }
})

function mockCanvasEncoding(t, {mapSizes = {}, changedAlpha = false, changedEdges = false} = {}) {
  const calls = [],
    encoded = new WeakMap()
  const oldDocument = globalThis.document,
    oldDecode = globalThis.createImageBitmap
  t.after(() => {
    globalThis.document = oldDocument
    globalThis.createImageBitmap = oldDecode
  })
  globalThis.createImageBitmap = async blob => ({...encoded.get(blob), encoded: true, close() {}})
  globalThis.document = {
    createElement: () => {
      let readingEncoded = false
      const context = {
        clearRect() {},
        save() {},
        scale() {},
        restore() {},
        drawImage(bitmap) {
          readingEncoded = Boolean(bitmap.encoded)
        },
        getImageData(_x, _y, width, height) {
          const data = new Uint8ClampedArray(width * height * 4)
          for (let i = 0; i < data.length; i += 4) {
            const shade = changedEdges ? ((i / 4) % 2 ? 255 : 0) : 130
            data.set(
              [readingEncoded && changedEdges ? 128 : shade, shade, shade, readingEncoded && changedAlpha ? 126 : 127],
              i
            )
          }
          return {data}
        },
      }
      return {
        width: 0,
        height: 0,
        getContext: () => context,
        toBlob(callback, type, quality) {
          calls.push({type, quality, width: this.width})
          const size = type === 'image/png' ? 70000 : (mapSizes[quality] ?? 8000)
          const blob = new Blob([type === 'image/png' ? png : webp, new Uint8Array(size)], {type})
          encoded.set(blob, {width: this.width, height: this.height})
          callback(blob)
        },
      }
    },
  }
  return calls
}

test('mapa dentro do limite pode ganhar WebP sem mudar geometria e só reduz qualidade se necessário', async t => {
  const calls = mockCanvasEncoding(t, {mapSizes: {0.92: 62000, 0.87: 28000}})
  const source = new Blob([png, new Uint8Array(70000)], {type: 'image/png'})
  const result = await exportImage({width: 250, height: 180}, 'map', 'free', {}, source)
  assert.equal(result.blob.type, 'image/webp')
  assert.deepEqual([result.width, result.height], [250, 180])
  assert.deepEqual(
    calls.map(call => call.quality),
    [0.92, 0.87]
  )
})

test('mapa mantém o PNG original se a versão menor degradar linhas contrastantes', async t => {
  const calls = mockCanvasEncoding(t, {changedEdges: true})
  const source = new Blob([png, new Uint8Array(70000)], {type: 'image/png'})
  assert.equal((await exportImage({width: 250, height: 180}, 'map', 'free', {}, source)).blob, source)
  assert.deepEqual(
    calls.map(call => call.quality),
    [0.92]
  )
})

test('token favorece WebP com alpha idêntico e miniatura existente', async t => {
  const calls = mockCanvasEncoding(t)
  const result = await exportImage({width: 240, height: 480}, 'token')
  assert.equal(result.blob.type, 'image/webp')
  assert.equal(result.thumbnail.type, 'image/webp')
  assert.deepEqual([result.width, result.height], [480, 480])
  assert.deepEqual(
    calls.map(call => call.quality),
    [undefined, 0.94, 0.78]
  )
})

test('token conserva o PNG se o WebP alterar qualquer byte de alpha', async t => {
  const calls = mockCanvasEncoding(t, {changedAlpha: true})
  const result = await exportImage({width: 240, height: 480}, 'token')
  assert.equal(result.blob.type, 'image/png')
  assert.equal(result.thumbnail, null)
  assert.deepEqual(
    calls.map(call => call.quality),
    [undefined, 0.94, 0.78, 0.78]
  )
})

test('capa simples preserva PNG quando a conversão WebP seria maior', async () => {
  const old = globalThis.document
  const ctx = {clearRect() {}, save() {}, scale() {}, drawImage() {}, restore() {}}
  const pngBytes = new Blob([png, new Uint8Array(5000)], {type: 'image/png'})
  globalThis.document = {
    createElement: () => ({
      getContext: () => ctx,
      toBlob(callback, type) {
        callback(type === 'image/png' ? pngBytes : new Blob([webp, new Uint8Array(9000)], {type}))
      },
    }),
  }
  try {
    assert.equal((await exportImage({width: 1600, height: 900}, 'cover')).blob, pngBytes)
  } finally {
    globalThis.document = old
  }
})
