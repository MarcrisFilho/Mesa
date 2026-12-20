// Gera a versão web da pasta: mesma malha, rig e clipe; só as três texturas viram WebP.
// Uso: node scripts/redesign-lab/pack-folder.mjs
import {readFileSync, writeFileSync} from 'node:fs'
import {chromium} from 'playwright-core'

const root = new URL('../../', import.meta.url)
const source = readFileSync(new URL('design/kit-v3/MESA_Pasta.glb', root))
const closed = readFileSync(new URL('public/assets/pasta/pasta-fechada-v1.webp', root))
const jsonSize = source.readUInt32LE(12)
const gltf = JSON.parse(source.subarray(20, 20 + jsonSize))
const bin = source.subarray(28 + jsonSize)

const browser = await chromium.launch({channel: 'chrome'})
const page = await browser.newPage()
async function toWebp(bytes, mime, size, quality) {
  const base64 = await page.evaluate(
    async ([data, type, width, q]) => {
      const image = new Image()
      image.src = `data:${type};base64,${data}`
      await image.decode()
      const canvas = document.createElement('canvas')
      canvas.width = width || image.naturalWidth
      canvas.height = Math.round((canvas.width * image.naturalHeight) / image.naturalWidth)
      const context = canvas.getContext('2d')
      context.imageSmoothingQuality = 'high'
      context.drawImage(image, 0, 0, canvas.width, canvas.height)
      return canvas.toDataURL('image/webp', q).split(',')[1]
    },
    [bytes.toString('base64'), mime, size, quality]
  )
  return Buffer.from(base64, 'base64')
}

const images = new Map()
for (const image of gltf.images) {
  const view = gltf.bufferViews[image.bufferView]
  const bytes = bin.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength)
  images.set(image.bufferView, await toWebp(bytes, image.mimeType, 0, 0.84))
  image.mimeType = 'image/webp'
}
for (const texture of gltf.textures) {
  texture.extensions = {...texture.extensions, EXT_texture_webp: {source: texture.source}}
  delete texture.source
}
gltf.extensionsUsed = [...new Set([...(gltf.extensionsUsed ?? []), 'EXT_texture_webp'])]
gltf.extensionsRequired = [...new Set([...(gltf.extensionsRequired ?? []), 'EXT_texture_webp'])]

const chunks = []
let offset = 0
gltf.bufferViews.forEach((view, index) => {
  const start = view.byteOffset ?? 0
  const bytes = images.get(index) ?? bin.subarray(start, start + view.byteLength)
  view.byteOffset = offset
  view.byteLength = bytes.length
  const padding = (4 - (bytes.length % 4)) % 4
  chunks.push(bytes, Buffer.alloc(padding))
  offset += bytes.length + padding
})
gltf.buffers[0].byteLength = offset
let json = Buffer.from(JSON.stringify(gltf))
json = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, 0x20)])
const header = Buffer.alloc(20)
header.writeUInt32LE(0x46546c67, 0)
header.writeUInt32LE(2, 4)
header.writeUInt32LE(28 + json.length + offset, 8)
header.writeUInt32LE(json.length, 12)
header.writeUInt32LE(0x4e4f534a, 16)
const binHeader = Buffer.alloc(8)
binHeader.writeUInt32LE(offset, 0)
binHeader.writeUInt32LE(0x004e4942, 4)
const packed = Buffer.concat([header, json, binHeader, ...chunks])
writeFileSync(new URL('public/assets/pasta/mesa-pasta-v1.glb', root), packed)
const mini = await toWebp(closed, 'image/webp', 200, 0.8)
writeFileSync(new URL('public/assets/pasta/pasta-mini-v1.webp', root), mini)
await browser.close()
console.log(`GLB ${source.length} -> ${packed.length} bytes; miniatura ${mini.length} bytes`)
