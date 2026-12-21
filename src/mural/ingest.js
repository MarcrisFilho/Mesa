import {decodeImage} from '../lib/image-processing.js'
import {IMAGE_PIXEL_LIMIT, IMAGE_SOURCE_LIMIT} from '../lib/image-profiles.js'
import {uploadPrivateAsset} from '../lib/image-upload.js'
import {requestSceneImageCleanup} from '../lib/tabletop-scene-sync.js'

// Entrada de arquivos. Tudo é redesenhado antes de subir: metadados da câmera, camadas e
// texto escondido do arquivo original ficam no computador de quem enviou.
const SIDES = {full: 1600, preview: 800, thumb: 256}
// Os jogadores sobem o que tiverem: qualquer imagem que o navegador abra (GIF, BMP, AVIF,
// HEIC no Safari…), PDF e texto puro. Tudo vira WebP ou texto antes de subir.
export const ACCEPT =
  'image/*,.heic,.heif,.avif,application/pdf,text/plain,text/markdown,text/csv,.txt,.md,.csv,.json,.log'
const STRICT = new Set(['image/png', 'image/jpeg', 'image/webp'])
const PDF_LIMIT = 40 * 1024 * 1024
const PAGE_LIMIT = 120

const toBlob = (canvas, quality) =>
  new Promise((resolve, reject) =>
    canvas.toBlob(
      blob => (blob ? resolve(blob) : reject(new Error('Não foi possível preparar a imagem.'))),
      'image/webp',
      quality
    )
  )
export function scaled(source, side, rect = [0, 0, source.width, source.height]) {
  const [x, y, w, h] = rect,
    ratio = Math.min(1, side / Math.max(w, h))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(w * ratio))
  canvas.height = Math.max(1, Math.round(h * ratio))
  const pen = canvas.getContext('2d')
  pen.imageSmoothingQuality = 'high'
  pen.drawImage(source, x, y, w, h, 0, 0, canvas.width, canvas.height)
  return canvas
}
const free = canvas => {
  canvas.width = 0
  canvas.height = 0
}

// Canvas pronto -> arquivo de leitura, prévia e miniatura.
export async function encodePage(source) {
  const full = scaled(source, SIDES.full),
    long = Math.max(full.width, full.height)
  const small = scaled(full, SIDES.thumb)
  try {
    let thumbnail = null
    for (const quality of [0.6, 0.5, 0.4]) {
      thumbnail = await toBlob(small, quality)
      if (thumbnail.size <= 60 * 1024) break
    }
    const page = {w: full.width, h: full.height, full: await toBlob(full, 0.86), preview: null, thumbnail}
    if (long > SIDES.preview * 1.15) {
      const middle = scaled(full, SIDES.preview)
      page.preview = await toBlob(middle, 0.8)
      free(middle)
    }
    return page
  } finally {
    free(full)
    free(small)
  }
}

// Apagar um documento só coloca as imagens na fila do banco; aqui os arquivos saem do Storage.
// É a mesma fila das cenas. Se falhar, ela fica para a próxima vez que o mestre apagar algo.
export function sweepImages(client) {
  requestSceneImageCleanup(client, 'mural', {isCurrent: () => true, rescan: true}).catch(() => {})
}

async function send(client, campaignId, blob, thumbnail, sent) {
  if (blob.size > 5 * 1024 * 1024) throw new Error('A imagem passou de 5 MB mesmo depois de reduzida.')
  const {data, error} = await client
    .from('media_assets')
    .insert({campaign_id: campaignId, slot: 'image', mime_type: blob.type, byte_size: blob.size, visibility: 'private'})
    .select('*')
    .single()
  if (error) throw error
  sent.push(data.id)
  await uploadPrivateAsset(client, data, {blob, thumbnail})
  return data.id
}

// O que subiu e ninguém vai usar volta para a fila de limpeza.
export async function undoUploads(client, campaignId, sent) {
  if (!sent.length) return
  const {error} = await client.rpc('case_discard_uploads', {p_campaign: campaignId, p_assets: sent}).then(
    reply => reply,
    error => ({error})
  )
  if (!error) sweepImages(client)
}

// Sobe as imagens das páginas. Se uma falhar, as anteriores são devolvidas.
export async function sendPages(client, campaignId, pages, onProgress) {
  const sent = [],
    rows = []
  try {
    for (const [n, page] of pages.entries()) {
      const row = {id: crypto.randomUUID()}
      for (const key of ['body', 'side', 'origin', 'source', 'label']) if (page[key]) row[key] = page[key]
      if (page.canvas || page.render) {
        const canvas = page.canvas ?? (await page.render())
        const ready = await encodePage(canvas)
        if (!page.canvas) free(canvas)
        row.w = ready.w
        row.h = ready.h
        row.asset = await send(client, campaignId, ready.full, ready.preview ? null : ready.thumbnail, sent)
        if (ready.preview) row.preview = await send(client, campaignId, ready.preview, ready.thumbnail, sent)
      }
      rows.push(row)
      onProgress?.(n + 1, pages.length)
    }
    return {rows, sent}
  } catch (error) {
    await undoUploads(client, campaignId, sent)
    throw error
  }
}

export async function savePages(client, campaignId, documentId, pages, {newVersion = false, onProgress} = {}) {
  const {rows, sent} = await sendPages(client, campaignId, pages, onProgress)
  const {data, error} = await client.rpc('case_save_pages', {
    p_document: documentId,
    p_pages: rows,
    p_new_version: newVersion,
  })
  if (error) {
    await undoUploads(client, campaignId, sent)
    throw error
  }
  return data
}

const isText = file =>
  file.type.startsWith('text/') || file.type === 'application/json' || /\.(txt|md|csv|json|log)$/i.test(file.name)

// PNG, JPEG e WebP passam pela conferência de assinatura de sempre. Os outros formatos só
// precisam abrir no navegador: o arquivo original nunca sobe, só o redesenho.
async function openImage(file) {
  if (STRICT.has(file.type)) return decodeImage(file)
  if (/svg/i.test(file.type) || /\.svg$/i.test(file.name))
    throw new Error(`${file.name}: SVG não entra no mural. Exporte como PNG.`)
  if (!file.size || file.size > IMAGE_SOURCE_LIMIT) throw new Error(`${file.name}: a imagem passa de 32 MB.`)
  let bitmap
  try {
    bitmap = await createImageBitmap(file, {imageOrientation: 'from-image'})
  } catch {
    throw new Error(`${file.name}: este navegador não conseguiu abrir o arquivo. Tente PNG, JPEG ou PDF.`)
  }
  if (!bitmap.width || !bitmap.height || bitmap.width * bitmap.height > IMAGE_PIXEL_LIMIT) {
    bitmap.close()
    throw new Error(`${file.name}: a imagem é grande demais.`)
  }
  return bitmap
}
export async function readFile(file) {
  if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
    if (file.size > PDF_LIMIT) throw new Error(`${file.name}: o PDF passa de 40 MB.`)
    const {pdfPages} = await import('./pdf.js')
    return pdfPages(file, PAGE_LIMIT)
  }
  if (isText(file)) {
    const body = (await file.text()).replace(/\r\n/g, '\n').trim()
    if (!body) throw new Error(`${file.name}: arquivo vazio.`)
    const pages = []
    for (let n = 0; n < body.length; n += 50_000) pages.push({body: body.slice(n, n + 50_000)})
    return {pages, close: () => {}}
  }
  const bitmap = await openImage(file)
  return {
    pages: [
      {
        render: async () => {
          const canvas = document.createElement('canvas')
          canvas.width = bitmap.width
          canvas.height = bitmap.height
          canvas.getContext('2d').drawImage(bitmap, 0, 0)
          return canvas
        },
      },
    ],
    close: () => bitmap.close?.(),
  }
}
