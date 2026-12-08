import {MAX_IMAGE_BYTES, validateImageFile} from './portrait-storage.js'
import {IMAGE_PIXEL_LIMIT, IMAGE_SOURCE_LIMIT, imageProfile} from './image-profiles.js'

export async function decodeImage(file) {
  if (!file || file.size > IMAGE_SOURCE_LIMIT) throw new Error('Selecione uma imagem de até 32 MiB.')
  validateImageFile(file, new Uint8Array(await file.slice(0, 12).arrayBuffer()), IMAGE_SOURCE_LIMIT)
  let bitmap
  try {
    bitmap = await createImageBitmap(file, {imageOrientation: 'from-image'})
  } catch {
    throw new Error('A imagem está corrompida ou não pôde ser aberta neste navegador.')
  }
  if (
    !bitmap.width ||
    !bitmap.height ||
    bitmap.width > 12000 ||
    bitmap.height > 12000 ||
    bitmap.width * bitmap.height > IMAGE_PIXEL_LIMIT
  ) {
    bitmap.close()
    throw new Error('A imagem ultrapassa o limite seguro de 24 megapixels e 12 mil pixels por lado.')
  }
  return bitmap
}

export function imageFrame(width, height, profileName, mode = imageProfile(profileName).mode) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1)
    throw new Error('Dimensões inválidas.')
  const profile = imageProfile(profileName)
  if (!['cover', 'contain', 'free'].includes(mode)) throw new Error('Modo de enquadramento inválido.')
  if (mode === 'free') {
    if (!profile.maxSide || !profile.maxPixels) throw new Error('Este perfil exige enquadramento fixo.')
    let scale = Math.min(1, profile.maxSide / Math.max(width, height), Math.sqrt(profile.maxPixels / (width * height)))
    if (profile.minSide) scale = Math.max(scale, profile.minSide / Math.min(width, height))
    const outWidth = Math.max(1, Math.floor(width * scale)),
      outHeight = Math.max(1, Math.floor(height * scale))
    if (outWidth > profile.maxSide || outHeight > profile.maxSide || outWidth * outHeight > profile.maxPixels)
      throw new Error('A proporção desta imagem não cabe nos limites do mapa sem cortes.')
    return {width: outWidth, height: outHeight, mode}
  }
  if (!profile.width || !profile.height) throw new Error('Este perfil usa a proporção original.')
  const scale =
    mode === 'cover'
      ? Math.min(1, width / profile.width, height / profile.height)
      : Math.min(1, Math.max(width / profile.width, height / profile.height))
  return {
    width: Math.max(1, Math.round(profile.width * scale)),
    height: Math.max(1, Math.round(profile.height * scale)),
    mode,
  }
}

export function imagePlacement(sourceWidth, sourceHeight, frame, view = {zoom: 1, x: 0, y: 0}) {
  const base =
    frame.mode === 'cover'
      ? Math.max(frame.width / sourceWidth, frame.height / sourceHeight)
      : Math.min(frame.width / sourceWidth, frame.height / sourceHeight)
  const zoom = Math.max(1, Math.min(4, Number(view.zoom) || 1)),
    width = sourceWidth * base * zoom,
    height = sourceHeight * base * zoom
  let x = (frame.width - width) / 2 + (Number(view.x) || 0),
    y = (frame.height - height) / 2 + (Number(view.y) || 0)
  if (frame.mode === 'cover') {
    x = Math.min(0, Math.max(frame.width - width, x))
    y = Math.min(0, Math.max(frame.height - height, y))
  } else {
    x = Math.min(frame.width, Math.max(-width, x))
    y = Math.min(frame.height, Math.max(-height, y))
  }
  return {x, y, width, height, zoom}
}

export function drawImageFrame(canvas, bitmap, frame, view = {}) {
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('O navegador não conseguiu abrir a área de edição.')
  const placement = imagePlacement(bitmap.width, bitmap.height, frame, view)
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  ctx.save()
  ctx.scale(canvas.width / frame.width, canvas.height / frame.height)
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bitmap, placement.x, placement.y, placement.width, placement.height)
  ctx.restore()
  return placement
}

const toBlob = (canvas, type, quality) => new Promise(resolve => canvas.toBlob(resolve, type, quality))
const yieldToBrowser = () => new Promise(resolve => setTimeout(resolve, 0))

async function encodeImage(canvas, type, quality, maxBytes = MAX_IMAGE_BYTES) {
  try {
    const blob = await toBlob(canvas, type, quality)
    if (!blob || blob.type !== type) return null
    validateImageFile(blob, new Uint8Array(await blob.slice(0, 12).arrayBuffer()), maxBytes)
    return blob
  } catch {
    return null
  }
}

function preservesPixels(original, encoded, width, protectDetails) {
  let squareError = 0,
    visible = 0,
    damagedEdges = 0
  const stride = width * 4
  const contrast = (a, b) =>
    Math.abs(original[a] - original[b]) +
    Math.abs(original[a + 1] - original[b + 1]) +
    Math.abs(original[a + 2] - original[b + 2])
  for (let i = 0; i < original.length; i += 4) {
    if (original[i + 3] !== encoded[i + 3]) return false
    if (!protectDetails || !original[i + 3]) continue
    const red = original[i] - encoded[i],
      green = original[i + 1] - encoded[i + 1],
      blue = original[i + 2] - encoded[i + 2]
    squareError += red * red + green * green + blue * blue
    visible++
    if (Math.abs(red) + Math.abs(green) + Math.abs(blue) < 96) continue
    const column = i % stride
    if (
      (column > 0 && contrast(i, i - 4) >= 180) ||
      (column < stride - 4 && contrast(i, i + 4) >= 180) ||
      (i >= stride && contrast(i, i - stride) >= 180) ||
      (i + stride < original.length && contrast(i, i + stride) >= 180)
    )
      damagedEdges++
  }
  // Reject large RGB changes near sharp edges even when their area is small.
  return !protectDetails || (squareError <= visible * 3 * 32 && damagedEdges <= Math.max(2, visible * 0.001))
}

async function matchesCanvas(canvas, blob, protectDetails) {
  let decoded, strip
  try {
    decoded = await createImageBitmap(blob)
    const {width, height} = canvas
    if (decoded.width !== width || decoded.height !== height) return false
    const rowsPerStrip = Math.max(1, Math.floor(131072 / width))
    strip = document.createElement('canvas')
    strip.width = width
    strip.height = Math.min(height, rowsPerStrip)
    const original = canvas.getContext('2d'),
      candidate = strip.getContext('2d', {willReadFrequently: true})
    if (!original || !candidate) return false
    let checkpoint = performance.now()
    for (let y = 0; y < height; y += rowsPerStrip) {
      const rows = Math.min(rowsPerStrip, height - y)
      candidate.clearRect(0, 0, width, rows)
      candidate.drawImage(decoded, 0, y, width, rows, 0, 0, width, rows)
      if (
        !preservesPixels(
          original.getImageData(0, y, width, rows).data,
          candidate.getImageData(0, 0, width, rows).data,
          width,
          protectDetails
        )
      )
        return false
      if (y + rows < height && performance.now() - checkpoint >= 8) {
        await yieldToBrowser()
        checkpoint = performance.now()
      }
    }
    return true
  } catch {
    return false
  } finally {
    decoded?.close()
    if (strip) {
      strip.width = 0
      strip.height = 0
    }
  }
}

async function createThumbnail(canvas, profile) {
  if (!profile.thumbnailSide) return null
  const thumb = document.createElement('canvas')
  const scale = Math.min(1, profile.thumbnailSide / Math.max(canvas.width, canvas.height))
  try {
    for (const ratio of [scale, scale * 0.8]) {
      thumb.width = Math.max(1, Math.round(canvas.width * ratio))
      thumb.height = Math.max(1, Math.round(canvas.height * ratio))
      const context = thumb.getContext('2d', {willReadFrequently: profile.transparency})
      if (!context) return null
      context.imageSmoothingEnabled = true
      context.imageSmoothingQuality = 'high'
      context.drawImage(canvas, 0, 0, thumb.width, thumb.height)
      for (const quality of [0.78, 0.65, 0.5]) {
        const blob = await encodeImage(thumb, 'image/webp', quality, 64 * 1024)
        if (!blob) continue
        if (!profile.transparency || (await matchesCanvas(thumb, blob, false))) return blob
        // Lower quality cannot correct a failed alpha comparison on this canvas.
        break
      }
    }
    return null
  } finally {
    thumb.width = 0
    thumb.height = 0
  }
}
export async function exportImage(bitmap, profileName, mode, view = {}, source = null) {
  const profile = imageProfile(profileName),
    frame = imageFrame(bitmap.width, bitmap.height, profileName, mode)
  const canvas = document.createElement('canvas')
  canvas.width = frame.width
  canvas.height = frame.height
  try {
    if (profile.transparency) canvas.getContext('2d', {willReadFrequently: true})
    drawImageFrame(canvas, bitmap, frame, view)
    const originalFits =
      frame.mode === 'free' &&
      source?.size <= MAX_IMAGE_BYTES &&
      frame.width === bitmap.width &&
      frame.height === bitmap.height
    const fallback = originalFits ? source : await encodeImage(canvas, 'image/png')
    const minimumSavings = fallback
      ? Math.max(profile.protectDetails ? 16 * 1024 : 1024, fallback.size * (profile.protectDetails ? 0.15 : 0.1))
      : 0
    let optimized = null
    for (const quality of profile.qualities) {
      const candidate = await encodeImage(canvas, 'image/webp', quality)
      if (fallback && fallback.size <= minimumSavings) break
      if (!candidate || (fallback && fallback.size - candidate.size < minimumSavings)) continue
      if (profile.transparency && !(await matchesCanvas(canvas, candidate, profile.protectDetails))) break
      optimized = candidate
      break
    }
    const blob = optimized ?? fallback
    if (!blob)
      throw new Error(
        'Não foi possível gerar a imagem dentro do limite de 5 MiB com os detalhes originais. Tente uma versão menor.'
      )
    return {
      blob,
      width: frame.width,
      height: frame.height,
      thumbnail: await createThumbnail(canvas, profile).catch(() => null),
    }
  } finally {
    canvas.width = 0
    canvas.height = 0
  }
}

async function isAnimatedPng(source) {
  if (source.type !== 'image/png') return false
  const bytes = new DataView(await source.arrayBuffer())
  for (let offset = 8; offset + 12 <= bytes.byteLength;) {
    const chunk = bytes.getUint32(offset + 4)
    if (chunk === 0x6163544c) return true // acTL
    if (chunk === 0x49444154) return false // IDAT
    offset += 12 + bytes.getUint32(offset)
  }
  return false
}

// Stored art is already framed and can be referenced by maps and old snapshots.
// Compare it at its decoded size without applying the upload editor's crop.
export async function inspectStoredImage(source, profileName, {thumbnailMissing = true} = {}) {
  validateImageFile(source, new Uint8Array(await source.slice(0, 12).arrayBuffer()))
  const bitmap = await decodeImage(source),
    profile = imageProfile(profileName)
  const canvas = document.createElement('canvas'),
    attempts = []
  const {width, height} = bitmap
  canvas.width = width
  canvas.height = height
  let replacement = null,
    reason = 'economia insuficiente',
    quality = null
  try {
    const context = canvas.getContext('2d', {willReadFrequently: true})
    if (!context) throw new Error('Canvas indisponível.')
    context.drawImage(bitmap, 0, 0)
    if (await isAnimatedPng(source))
      return {width, height, replacement: null, thumbnail: null, attempts, reason: 'PNG animado preservado', quality}
    const minimum = Math.max(profileName === 'map' ? 16 * 1024 : 8 * 1024, source.size * 0.15)
    if (source.type === 'image/webp') reason = 'WebP existente preservado'
    else if (source.size > minimum) {
      for (const candidateQuality of profile.qualities) {
        const candidate = await encodeImage(canvas, 'image/webp', candidateQuality)
        if (!candidate || source.size - candidate.size < minimum) {
          attempts.push({quality: candidateQuality, bytes: candidate?.size ?? null, decision: 'economia insuficiente'})
          continue
        }
        if (!(await matchesCanvas(canvas, candidate, true))) {
          reason = 'PNG ou JPEG preservado pelo teste de alpha, cor e bordas'
          attempts.push({quality: candidateQuality, bytes: candidate.size, decision: reason})
          break
        }
        replacement = candidate
        quality = candidateQuality
        reason = 'WebP aprovado automaticamente para inspeção visual'
        attempts.push({quality, bytes: candidate.size, decision: reason})
        break
      }
    }
    const thumbnail = thumbnailMissing ? await createThumbnail(canvas, {...profile, transparency: true}) : null
    return {width, height, replacement, thumbnail, attempts, reason, quality}
  } finally {
    bitmap.close()
    canvas.width = 0
    canvas.height = 0
  }
}
