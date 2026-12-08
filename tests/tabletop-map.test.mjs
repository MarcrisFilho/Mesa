import test from 'node:test'
import assert from 'node:assert/strict'
import {prepareTabletopMap} from '../src/lib/tabletop-map.js'

const header = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0])
test('mapa preserva resolução e recusa dimensões fora do contrato', async () => {
  const previous = globalThis.createImageBitmap
  const file = new Blob([header, new Uint8Array(200)], {type: 'image/png'})
  let closed = 0
  try {
    globalThis.createImageBitmap = async () => ({
      width: 2400,
      height: 1600,
      close() {
        closed++
      },
    })
    assert.deepEqual(await prepareTabletopMap(file), {blob: file, width: 2400, height: 1600})
    globalThis.createImageBitmap = async () => ({
      width: 9000,
      height: 100,
      close() {
        closed++
      },
    })
    await assert.rejects(prepareTabletopMap(file), /8192/)
    assert.equal(closed, 2)
  } finally {
    globalThis.createImageBitmap = previous
  }
})

test('mapa já preparado pelo editor valida os bytes e limites sem uma segunda decodificação', async () => {
  const blob = new Blob([header], {type: 'image/png'})
  const prepared = {blob, width: 2400, height: 1600, thumbnail: null}
  assert.deepEqual(await prepareTabletopMap(prepared), {blob, width: 2400, height: 1600})
  await assert.rejects(prepareTabletopMap({...prepared, height: 16000}), /8192/)
})
