// Luz do modo Escuro, no estilo das lanternas do Tabletop Simulator. Só desenho: quem decide o
// que cada pessoa vê continua sendo tabletop-vision.js (cone, alcance, paredes).
//
// O mapa e os tokens ficam mais claros por CSS (LIGHT_GAIN) e uma máscara preta por cima devolve
// o escuro. Onde a luz é cheia o mapa passa do brilho normal, como o miolo do feixe do jogo.

import {inMap, makeCanvas, sightBlocked, tracePolygon} from './tabletop-vision.js'

const RAD = Math.PI / 180
const SPRITE = 640, // pixels do alcance dentro da imagem do feixe
  SOFT_EDGE = 9, // graus de cada lado em que a luz vai sumindo
  SHADOW = 0.9, // quanto a silhueta corta da lanterna que a atinge
  SHADOW_LENGTH = 0.5, // quanto a sombra passa do corpo, em tamanhos do token
  SHADOW_SPREAD = 0.3, // teto do alargamento, para quem está colado na lanterna
  SHADOW_STEPS = 6, // cada passo dobra as cópias: 64 no total, sem serrilhar arte fina
  CASTERS = 16, // silhuetas por lanterna, as mais próximas
  WORK = 320 // px da folha onde cada sombra é esticada

// Claridade de base (0 a 1) antes do ganho. O mestre enxerga a cena toda, só um pouco mais escura.
export const AMBIENT = {player: 0.07, master: 0.5}
export const NEAR_GLOW = 0.3

const ease = t => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t))

// Intensidade do feixe num ponto a `forward` px à frente e `side` px ao lado do marcador.
// A borda é uma hipérbole: a ponta arredondada nasce a `lip` px do centro (na frente da arte) e
// os lados se abrem até encostar nas bordas do cone da regra, sem nunca passar delas.
export function beamLevel(forward, side, range, aperture, lip) {
  const far = Math.hypot(forward, side)
  if (!(range > 0) || far >= range) return 0
  const half = Math.min(180, aperture / 2)
  let edge
  if (half >= 85) {
    const turn = Math.abs(Math.atan2(side, forward)) / RAD
    edge = ease((far - lip) / (0.6 * lip)) * (half >= 180 ? 1 : ease((half - turn) / SOFT_EDGE))
  } else {
    if (forward <= 0) return 0
    const open = Math.tan(half * RAD),
      inside = forward * forward - (side * side) / (open * open)
    if (inside <= lip * lip) return 0
    const turn = Math.atan2(Math.abs(side), forward) / RAD
    edge = ease((Math.sqrt(inside) - lip) / (0.6 * lip)) * ease((half - turn) / Math.min(SOFT_EDGE, half * 0.5))
  }
  const away = Math.max(0, far - lip) / range
  // Miolo forte perto da ponta, queda longa depois e zero no fim do alcance.
  return edge * (0.36 + 0.64 / (1 + (away / 0.24) ** 2)) * ease((1 - far / range) / 0.4)
}

const sprites = new Map()
function beamSprite(aperture, share) {
  const half = Math.min(180, aperture / 2),
    lip = Math.max(1, Math.round(share * 200)) / 200,
    key = half + ':' + lip
  if (sprites.has(key)) return sprites.get(key)
  const tall = half >= 90 ? 1 : Math.sin(half * RAD),
    back = half >= 90 ? 1 : 0
  const w = Math.ceil(SPRITE * (1 + back)),
    h = Math.max(2, Math.ceil(2 * SPRITE * tall))
  const canvas = makeCanvas(w, h),
    context = canvas?.getContext('2d')
  if (!context) return null
  const image = context.createImageData(w, h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const level = beamLevel((x + 0.5) / SPRITE - back, (y + 0.5 - h / 2) / SPRITE, 1, aperture, lip)
      if (level > 0) image.data[(y * w + x) * 4 + 3] = Math.round(level * 255)
    }
  context.putImageData(image, 0, 0)
  if (sprites.size > 24) sprites.clear()
  const sprite = {canvas, back, w: w / SPRITE, h: h / SPRITE}
  sprites.set(key, sprite)
  return sprite
}

// Silhueta preta da arte do token, no mesmo enquadramento quadrado do mapa.
const shapes = new WeakMap()
function silhouette(image) {
  const known = shapes.get(image)
  if (known?.src === image.currentSrc) return known.canvas
  if (!image.complete || !image.naturalWidth) return null
  const size = 160,
    canvas = makeCanvas(size, size),
    context = canvas?.getContext('2d')
  if (!context) return null
  const fit = size / Math.max(image.naturalWidth, image.naturalHeight),
    w = image.naturalWidth * fit,
    h = image.naturalHeight * fit
  context.drawImage(image, (size - w) / 2, (size - h) / 2, w, h)
  context.globalCompositeOperation = 'source-in'
  context.fillStyle = '#000'
  context.fillRect(0, 0, size, size)
  shapes.set(image, {src: image.currentSrc, canvas})
  return canvas
}

function stamp(ctx, body) {
  const shape = body.image && silhouette(body.image)
  ctx.save()
  ctx.translate(body.x, body.y)
  if (shape) {
    ctx.rotate(body.angle * RAD)
    if (body.flipped) ctx.scale(-1, 1)
    ctx.drawImage(shape, -body.size / 2, -body.size / 2, body.size, body.size)
  } else {
    ctx.fillStyle = '#000'
    ctx.beginPath()
    ctx.arc(0, 0, body.size * 0.3, 0, 2 * Math.PI)
    ctx.fill()
  }
  ctx.restore()
}

// Quem faz sombra nesta lanterna: está à frente dela e dentro do alcance. O dono não conta.
export function castersOf(light, bodies) {
  const [ox, oy] = light.origin
  return bodies
    .filter(body => body.id !== light.id)
    .map(body => ({body, distance: Math.hypot(body.x - ox, body.y - oy)}))
    .filter(({body, distance}) => distance > body.size * 0.35 && distance - body.size / 2 < light.beam.range)
    .sort((a, b) => a.distance - b.distance)
    .slice(0, CASTERS)
}

// A sombra é a própria silhueta esticada para longe da luz. O corpo em si continua iluminado.
// Tudo acontece numa folha pequena, só do tamanho da sombra, e o resultado é ampliado no mapa.
function castShadow(target, work, light, {body, distance}) {
  const [ox, oy] = light.origin,
    stretch = 1 + Math.min(SHADOW_SPREAD, (SHADOW_LENGTH * body.size) / distance),
    radius = body.size * 0.75
  const tipX = ox + (body.x - ox) * stretch,
    tipY = oy + (body.y - oy) * stretch
  const x0 = Math.min(body.x - radius, tipX - radius * stretch),
    y0 = Math.min(body.y - radius, tipY - radius * stretch),
    side = Math.max(
      Math.max(body.x + radius, tipX + radius * stretch) - x0,
      Math.max(body.y + radius, tipY + radius * stretch) - y0
    )
  if (!(side > 0)) return
  const scale = WORK / side
  const reset = () => work.setTransform(scale, 0, 0, scale, -x0 * scale, -y0 * scale)
  work.setTransform(1, 0, 0, 1, 0, 0)
  work.globalCompositeOperation = 'source-over'
  work.clearRect(0, 0, WORK, WORK)
  reset()
  stamp(work, body)
  const px = (ox - x0) * scale,
    py = (oy - y0) * scale
  for (let n = SHADOW_STEPS - 1; n >= 0; n--) {
    const grow = stretch ** (2 ** n / (2 ** SHADOW_STEPS - 1))
    work.setTransform(grow, 0, 0, grow, px * (1 - grow), py * (1 - grow))
    work.drawImage(work.canvas, 0, 0)
  }
  reset()
  work.globalCompositeOperation = 'destination-out'
  stamp(work, body)
  target.save()
  target.globalCompositeOperation = 'destination-out'
  target.globalAlpha = SHADOW
  target.drawImage(work.canvas, x0, y0, side, side)
  target.restore()
}

const lipOf = (id, bodies, near) => {
  const size = bodies.find(body => body.id === id)?.size
  return size ? size * 0.42 : near * 0.42
}

// Folhas de trabalho reaproveitadas entre quadros. Cada lanterna guarda a sua já pintada: girar
// uma não refaz as outras.
export function createSheets(width, height) {
  const sheet = (w, h) => makeCanvas(w, h)?.getContext('2d') ?? null
  const sum = sheet(width, height),
    work = sheet(WORK, WORK)
  return sum && work ? {sum, work, glows: new Map(), create: () => sheet(width, height)} : null
}

function paintGlow(sheets, light, bodies, near, scale) {
  const {range, aperture, direction} = light.beam,
    [ox, oy] = light.origin,
    share = lipOf(light.id, bodies, near) / range,
    casters = castersOf(light, bodies)
  const known = sheets.glows.get(light.id)
  const key = [
    ...[ox, oy, range, aperture, direction, share],
    ...casters.map(({body}) =>
      [
        body.id,
        body.x,
        body.y,
        body.size,
        body.angle,
        body.flipped,
        body.image?.complete && body.image.currentSrc,
      ].join()
    ),
  ].join(' ')
  if (known?.key === key && known.polygon === light.polygon) return known
  const sprite = beamSprite(aperture, share),
    glow = known?.glow ?? sheets.create()
  if (!sprite || !glow) return null
  const {width, height} = glow.canvas,
    edge = (value, limit) => Math.max(0, Math.min(limit, Math.round(value * scale)))
  const x = edge(ox - range, width),
    y = edge(oy - range, height),
    w = edge(ox + range, width) - x,
    h = edge(oy + range, height) - y
  glow.setTransform(1, 0, 0, 1, 0, 0)
  glow.clearRect(0, 0, width, height)
  glow.setTransform(scale, 0, 0, scale, 0, 0)
  glow.save()
  tracePolygon(glow, light.polygon)
  glow.clip()
  glow.translate(ox, oy)
  glow.rotate(direction * RAD)
  glow.drawImage(sprite.canvas, -sprite.back * range, (-sprite.h * range) / 2, sprite.w * range, sprite.h * range)
  glow.restore()
  for (const caster of casters) castShadow(glow, sheets.work, light, caster)
  const next = {glow, key, polygon: light.polygon, box: [x, y, w, h]}
  sheets.glows.set(light.id, next)
  return next
}

// Pinta a máscara do Escuro. ctx já vem na escala do mapa.
export function paintLighting(ctx, view, width, height, {bodies = [], sheets}) {
  ctx.globalCompositeOperation = 'source-over'
  ctx.fillStyle = '#000'
  ctx.fillRect(-2, -2, width + 4, height + 4)
  if (view.covered || !sheets) return
  const polygon = view.overview ? null : view.polygon()
  if (polygon && polygon.length < 6) return
  const {sum, glows} = sheets,
    scale = sum.canvas.width / width
  sum.setTransform(1, 0, 0, 1, 0, 0)
  sum.globalCompositeOperation = 'source-over'
  sum.clearRect(0, 0, sum.canvas.width, sum.canvas.height)
  sum.setTransform(scale, 0, 0, scale, 0, 0)
  sum.fillStyle = `rgb(0 0 0 / ${view.overview ? AMBIENT.master : AMBIENT.player})`
  sum.fillRect(0, 0, width, height)
  // As luzes se somam: dois feixes no mesmo lugar clareiam mais do que um.
  sum.globalCompositeOperation = 'lighter'
  if (!view.overview) {
    const [ox, oy] = view.origin,
      around = sum.createRadialGradient(ox, oy, 0, ox, oy, view.near)
    around.addColorStop(0, `rgb(0 0 0 / ${NEAR_GLOW})`)
    around.addColorStop(0.45, `rgb(0 0 0 / ${NEAR_GLOW})`)
    around.addColorStop(1, 'rgb(0 0 0 / 0)')
    sum.fillStyle = around
    sum.beginPath()
    sum.arc(ox, oy, view.near, 0, 2 * Math.PI)
    sum.fill()
  }
  sum.setTransform(1, 0, 0, 1, 0, 0)
  const lanterns = view.lanterns()
  for (const id of glows.keys()) if (!lanterns.some(light => light.id === id)) glows.delete(id)
  for (const light of lanterns) {
    if (!light.beam.enabled || !(light.beam.range > 0) || light.polygon.length < 6) continue
    const lit = paintGlow(sheets, light, bodies, view.near, scale)
    if (!lit) continue
    const [x, y, w, h] = lit.box
    if (w > 0 && h > 0) sum.drawImage(lit.glow.canvas, x, y, w, h, x, y, w, h)
  }
  ctx.save()
  if (polygon) {
    tracePolygon(ctx, polygon)
    ctx.clip()
  }
  ctx.globalCompositeOperation = 'destination-out'
  ctx.drawImage(sum.canvas, 0, 0, width, height)
  ctx.restore()
}

// Claridade em cima do próprio token, que fica acima da máscara para nunca sumir da pessoa.
export function levelAt(view, geo, x, y, id, bodies = []) {
  let level = AMBIENT.player + NEAR_GLOW
  for (const light of view.lanterns()) {
    const [ox, oy] = light.origin
    if (light.id === id || !light.beam.enabled || (geo && (!inMap(geo, x, y) || sightBlocked(geo, ox, oy, x, y))))
      continue
    const angle = light.beam.direction * RAD,
      dx = x - ox,
      dy = y - oy
    level += beamLevel(
      dx * Math.cos(angle) + dy * Math.sin(angle),
      dy * Math.cos(angle) - dx * Math.sin(angle),
      light.beam.range,
      light.beam.aperture,
      lipOf(light.id, bodies, view.near)
    )
  }
  return Math.min(1, level)
}
