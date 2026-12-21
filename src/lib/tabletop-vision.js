// Visão e iluminação do Tabletop: geometria pura, sem rede e sem React.
//
// Todas as contas usam pixels do mapa (scene.width x scene.height), nunca da tela: zoom e
// tamanho da janela não mudam nada aqui. O y cresce para baixo. Direções em graus, 0 = leste,
// sentido horário. private.vision_sees (SQL) repete sightBlocked e inCone com as mesmas
// tolerâncias; ao mudar uma, mude a outra.

export const VISION_FLAG = import.meta.env?.VITE_TABLETOP_VISAO
// 'true' liga. 'pausado' esconde os recursos e mantém coberta toda cena restrita. Vazio: não existe.
export const visionEnabled = VISION_FLAG === 'true'
export const visionPaused = VISION_FLAG === 'pausado'

export const VISION_MODES = [
  ['free', 'Livre', 'Todos veem o mapa inteiro, como sempre foi.'],
  ['clear', 'Claro', 'Cada um vê em volta do próprio marcador, até a primeira parede.'],
  ['dark', 'Escuro', 'Cada um vê só o que a própria lanterna alcança.'],
]
export const DEFAULT_LIGHT = Object.freeze({enabled: true, direction: 0})
export const DEFAULT_APERTURE = 60
export const SIGNAL_LIFETIME = 3000
export const NOISE_LIFETIME = 7000

const TOUCH = 0.01 // px: encostar conta como bloquear
const ON_WALL = 0.75 // px: marcador em cima da parede não vê nada
const RAD = Math.PI / 180

export const defaultRange = (width, height) => Math.round(0.45 * Math.max(width, height))
export const defaultReach = (width, height) => Math.round(0.25 * Math.max(width, height))
// No Escuro cada um enxerga um pouco em volta de si, com ou sem lanterna. Cerca de um token de
// raio. private.vision_sees usa a mesma conta.
export const nearRadius = (width, height) => 0.1 * Math.min(width, height)

export const normalizeDegrees = value => {
  const turned = ((value % 360) + 360) % 360
  return turned === 360 ? 0 : turned
}
// Diferença circular com sinal, de -180 a 180. 359 e 1 ficam a 2 graus.
export const angleDelta = (from, to) => ((((to - from) % 360) + 540) % 360) - 180
export const directionTo = (ox, oy, x, y) => normalizeDegrees(Math.atan2(y - oy, x - ox) / RAD)

const COMPASS = ['leste', 'sudeste', 'sul', 'sudoeste', 'oeste', 'noroeste', 'norte', 'nordeste']
export const sectorOf = degrees => Math.floor(normalizeDegrees(degrees + 22.5) / 45) % 8
export const compassName = sector => COMPASS[sector]
export const directionLabel = degrees =>
  `${Math.round(normalizeDegrees(degrees)) % 360}°, ${compassName(sectorOf(degrees))}`

export function inCone(light, ox, oy, x, y) {
  if (!light.enabled) return false
  const distance = Math.hypot(x - ox, y - oy)
  if (distance > light.range) return false
  if (distance < 1e-6 || light.aperture >= 360) return true
  return Math.abs(angleDelta(light.direction, directionTo(ox, oy, x, y))) <= light.aperture / 2
}

// Distância do ponto ao segmento.
export function segmentDistance(x, y, ax, ay, bx, by) {
  const ex = bx - ax,
    ey = by - ay,
    size = ex * ex + ey * ey
  const at = size ? Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / size)) : 0
  return Math.hypot(x - ax - at * ex, y - ay - at * ey)
}

// Distância da origem até o segmento na direção unitária (dx,dy). Infinity quando não encontra.
function hit(segs, i, ox, oy, dx, dy) {
  const ax = segs[i] - ox,
    ay = segs[i + 1] - oy,
    ex = segs[i + 2] - segs[i],
    ey = segs[i + 3] - segs[i + 1]
  const size = Math.hypot(ex, ey),
    cross = dx * ey - dy * ex
  if (Math.abs(cross) < 1e-9 * size) {
    // Parede vista de ponta: bloqueia a partir da extremidade mais próxima.
    if (Math.abs(ax * dy - ay * dx) > TOUCH) return Infinity
    const t1 = ax * dx + ay * dy,
      t2 = t1 + ex * dx + ey * dy
    if (Math.max(t1, t2) < -TOUCH) return Infinity
    return Math.max(0, Math.min(t1, t2))
  }
  const along = ((ax * dy - ay * dx) / cross) * size
  if (along < -TOUCH || along > size + TOUCH) return Infinity
  const t = (ax * ey - ay * ex) / cross
  return t < -TOUCH ? Infinity : Math.max(0, t)
}

// Prepara as barreiras uma vez por revisão: tira nulas e repetidas, inclui a borda e guarda
// os pontos para onde os raios precisam ir (pontas, cruzamentos e junções em T).
export function compileWalls(lines, width, height) {
  const seen = new Set(),
    list = []
  const add = (ax, ay, bx, by) => {
    if (![ax, ay, bx, by].every(Number.isFinite) || Math.hypot(bx - ax, by - ay) < TOUCH) return
    const ends = [ax + ',' + ay, bx + ',' + by].sort().join(' ')
    if (seen.has(ends)) return
    seen.add(ends)
    list.push(ax, ay, bx, by)
  }
  for (const line of lines) add(...line)
  const inner = list.length
  add(0, 0, width, 0)
  add(width, 0, width, height)
  add(width, height, 0, height)
  add(0, height, 0, 0)
  const segs = Float64Array.from(list)
  const points = new Map()
  const mark = (x, y) => {
    if (x < -TOUCH || y < -TOUCH || x > width + TOUCH || y > height + TOUCH) return
    points.set(Math.round(x * 1000) + ',' + Math.round(y * 1000), [x, y])
  }
  for (let i = 0; i < segs.length; i += 4) {
    mark(segs[i], segs[i + 1])
    mark(segs[i + 2], segs[i + 3])
  }
  for (let i = 0; i < segs.length; i += 4) {
    const px = segs[i],
      py = segs[i + 1],
      rx = segs[i + 2] - px,
      ry = segs[i + 3] - py
    for (let j = i + 4; j < segs.length; j += 4) {
      const sx = segs[j + 2] - segs[j],
        sy = segs[j + 3] - segs[j + 1],
        cross = rx * sy - ry * sx
      if (Math.abs(cross) < 1e-9) continue
      const qx = segs[j] - px,
        qy = segs[j + 1] - py,
        t = (qx * sy - qy * sx) / cross,
        u = (qx * ry - qy * rx) / cross
      if (t >= 0 && t <= 1 && u >= 0 && u <= 1) mark(px + t * rx, py + t * ry)
    }
  }
  return {width, height, segs, inner, points: [...points.values()]}
}

export const inMap = (geo, x, y) => x >= 0 && y >= 0 && x <= geo.width && y <= geo.height

export function onWall(geo, x, y) {
  for (let i = 0; i < geo.inner; i += 4)
    if (segmentDistance(x, y, geo.segs[i], geo.segs[i + 1], geo.segs[i + 2], geo.segs[i + 3]) < ON_WALL) return true
  return false
}

// Linha de visão direta. Na dúvida (encostou, raspou, está na parede), bloqueia.
export function sightBlocked(geo, ox, oy, x, y) {
  if (!inMap(geo, ox, oy) || !inMap(geo, x, y) || onWall(geo, ox, oy)) return true
  const distance = Math.hypot(x - ox, y - oy)
  if (distance < 1e-6) return false
  const dx = (x - ox) / distance,
    dy = (y - oy) / distance
  for (let i = 0; i < geo.inner; i += 4) if (hit(geo.segs, i, ox, oy, dx, dy) <= distance + TOUCH) return true
  return false
}

const SLICES = 256
const sliceOf = angle => Math.floor(((angle + Math.PI) / (2 * Math.PI)) * SLICES)

// Região visível em 360 graus, como lista [x, y, x, y...] em ordem de ângulo. Vazia quando a
// origem não é confiável. Com exact=true testa todas as barreiras em cada raio (referência).
export function visibilityPolygon(geo, ox, oy, {exact = false} = {}) {
  if (!inMap(geo, ox, oy) || onWall(geo, ox, oy)) return []
  // A borda não some quando a origem está em cima dela.
  const x0 = Math.max(0.02, Math.min(geo.width - 0.02, ox)),
    y0 = Math.max(0.02, Math.min(geo.height - 0.02, oy))
  const {segs} = geo
  let slices = null
  if (!exact && segs.length > 4 * 24) {
    slices = Array.from({length: SLICES}, () => [])
    for (let i = 0; i < segs.length; i += 4) {
      const from = Math.atan2(segs[i + 1] - y0, segs[i] - x0)
      let turn = Math.atan2(segs[i + 3] - y0, segs[i + 2] - x0) - from
      if (turn > Math.PI) turn -= 2 * Math.PI
      else if (turn < -Math.PI) turn += 2 * Math.PI
      const near = segmentDistance(x0, y0, segs[i], segs[i + 1], segs[i + 2], segs[i + 3])
      if (near < 2) {
        for (const slice of slices) slice.push(i)
        continue
      }
      const start = Math.min(from, from + turn),
        first = sliceOf(start) - 1,
        last = sliceOf(start + Math.abs(turn)) + 1
      for (let n = first; n <= last && n < first + SLICES; n++) slices[((n % SLICES) + SLICES) % SLICES].push(i)
    }
  }
  const angles = []
  for (const [x, y] of geo.points) {
    const distance = Math.hypot(x - x0, y - y0)
    if (distance < 1e-6) continue
    const angle = Math.atan2(y - y0, x - x0),
      step = (2 * TOUCH) / distance + 1e-7
    angles.push(angle - step, angle, angle + step)
  }
  angles.sort((a, b) => a - b)
  const out = []
  let previous = NaN
  for (const angle of angles) {
    if (angle === previous) continue
    previous = angle
    const dx = Math.cos(angle),
      dy = Math.sin(angle)
    let best = Infinity
    if (slices) {
      for (const i of slices[((sliceOf(angle) % SLICES) + SLICES) % SLICES]) {
        const t = hit(segs, i, x0, y0, dx, dy)
        if (t < best) best = t
      }
    } else
      for (let i = 0; i < segs.length; i += 4) {
        const t = hit(segs, i, x0, y0, dx, dy)
        if (t < best) best = t
      }
    if (best < Infinity) out.push(x0 + dx * best, y0 + dy * best)
  }
  return out
}

export function pointInPolygon(polygon, x, y) {
  let inside = false
  for (let i = 0, j = polygon.length - 2; i < polygon.length; j = i, i += 2) {
    const yi = polygon[i + 1],
      yj = polygon[j + 1]
    if (yi > y !== yj > y && x < ((polygon[j] - polygon[i]) * (y - yi)) / (yj - yi) + polygon[i]) inside = !inside
  }
  return inside
}

// ---------------------------------------------------------------- estado publicado

// O jogador recebe `walls` como [ax, ay, bx, by] e só as portas conhecidas. O mestre recebe os
// objetos completos. As duas formas viram a mesma lista de barreiras.
export function blockersOf(record) {
  const lines = []
  for (const wall of record?.walls ?? []) {
    if (Array.isArray(wall)) lines.push(wall)
    else if (wall.kind !== 'door') lines.push([...wall.a, ...wall.b])
  }
  for (const door of doorsOf(record)) if (!door.open) lines.push(door.line)
  return lines
}

export function doorsOf(record) {
  if (record?.doors) return record.doors
  const open = new Set(record?.open ?? []),
    revealed = new Set(record?.revealed ?? [])
  return (record?.walls ?? [])
    .filter(wall => wall.kind === 'door')
    .map(wall => ({
      id: wall.id,
      line: [...wall.a, ...wall.b],
      open: open.has(wall.id),
      secret: Boolean(wall.secret) && !revealed.has(wall.id),
    }))
}

export const doorCenter = ([ax, ay, bx, by]) => [(ax + bx) / 2, (ay + by) / 2]

// Um observador parado numa cena. Guarda os polígonos: girar uma lanterna só troca o cone.
// `covered` traz o motivo quando nada pode aparecer. `allies` são os outros marcadores de
// jogador (x e y de 0 a 1): no Escuro, o que a lanterna deles ilumina também aparece, desde
// que o observador tenha linha de visão até lá.
export function createView({
  sceneId,
  mode,
  geo,
  observer,
  allies = [],
  covered = '',
  range,
  aperture,
  light,
  lightOf = light,
  stats,
}) {
  const ox = observer && geo ? observer.x * geo.width : 0,
    oy = observer && geo ? observer.y * geo.height : 0
  const reason = covered || (!observer ? 'no-token' : geo && onWall(geo, ox, oy) ? 'on-wall' : '')
  const near = geo ? nearRadius(geo.width, geo.height) : 0
  let polygon = null
  const beam = () => ({range, aperture, ...light()})
  const others =
    reason || mode !== 'dark' || !geo
      ? []
      : allies
          .filter(ally => ally.id !== observer.id)
          .map(ally => ({id: ally.id, origin: [ally.x * geo.width, ally.y * geo.height], polygon: null}))
          .filter(({origin: [x, y]}) => inMap(geo, x, y) && !onWall(geo, x, y))
  const beamOf = id => ({range, aperture, ...lightOf(id)})
  const allyPolygon = ally => {
    if (!ally.polygon) {
      ally.polygon = visibilityPolygon(geo, ...ally.origin)
      if (stats) stats.polygons++
    }
    return ally.polygon
  }
  const seesPixel = (x, y, against = geo) => {
    if (reason || sightBlocked(against, ox, oy, x, y)) return false
    if (mode !== 'dark' || Math.hypot(x - ox, y - oy) <= near || inCone(beam(), ox, oy, x, y)) return true
    return others.some(
      ({id, origin: [ax, ay]}) => inCone(beamOf(id), ax, ay, x, y) && !sightBlocked(against, ax, ay, x, y)
    )
  }
  return {
    sceneId,
    mode,
    covered: reason,
    observer,
    origin: [ox, oy],
    near,
    beam,
    // Lanternas dos outros, cada uma com o próprio recorte de paredes.
    allies: () => others.map(ally => ({origin: ally.origin, beam: beamOf(ally.id), polygon: allyPolygon(ally)})),
    polygon() {
      if (reason) return []
      if (!polygon) {
        polygon = visibilityPolygon(geo, ox, oy)
        if (stats) stats.polygons++
      }
      return polygon
    },
    // x e y de 0 a 1, como nos tokens.
    sees: (x, y) => seesPixel(x * geo?.width, y * geo?.height),
    // A porta fechada é barreira dela mesma: olha para ela um pouco antes de encostar.
    seesDoor(door) {
      if (reason) return false
      const [ax, ay, bx, by] = door.line
      return [0.5, 0.25, 0.75, 0.1, 0.9].some(at => {
        const x = ax + (bx - ax) * at,
          y = ay + (by - ay) * at,
          distance = Math.hypot(x - ox, y - oy)
        if (distance < 2) return true
        const back = Math.min(1.5, distance / 2) / distance
        return seesPixel(x + (ox - x) * back, y + (oy - y) * back)
      })
    },
    doorDistance: door => segmentDistance(ox, oy, ...door.line),
  }
}

const tracePolygon = (ctx, polygon) => {
  ctx.beginPath()
  ctx.moveTo(polygon[0], polygon[1])
  for (let i = 2; i < polygon.length; i += 2) ctx.lineTo(polygon[i], polygon[i + 1])
  ctx.closePath()
}

// Borda gradual: o feixe é uma imagem pequena feita uma vez por abertura, com o brilho caindo
// para os lados e para longe, girada e esticada a cada desenho (uma cópia só, sem faixas).
// Tudo fica dentro do cone e do alcance que valem para a regra, nunca além.
const SOFT_EDGE = 12, // graus de cada lado em que a luz vai sumindo
  FADE_FROM = 0.55, // fração do alcance em que a luz começa a enfraquecer
  SPRITE = 384
const sprites = new Map()
const ease = t => t * t * (3 - 2 * t)
function makeCanvas(size) {
  if (typeof OffscreenCanvas === 'function') return new OffscreenCanvas(size, size)
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  return canvas
}
export function beamSprite(aperture) {
  const half = Math.min(180, aperture / 2)
  if (sprites.has(half)) return sprites.get(half)
  const canvas = makeCanvas(SPRITE),
    context = canvas?.getContext('2d')
  if (!context) return null
  const soft = Math.min(SOFT_EDGE, half * 0.6),
    image = context.createImageData(SPRITE, SPRITE),
    middle = SPRITE / 2
  for (let y = 0; y < SPRITE; y++)
    for (let x = 0; x < SPRITE; x++) {
      const dx = (x + 0.5 - middle) / middle,
        dy = (y + 0.5 - middle) / middle,
        far = Math.hypot(dx, dy)
      if (far >= 1) continue
      const turn = Math.abs(Math.atan2(dy, dx)) / RAD
      const side = half >= 180 ? 1 : turn >= half ? 0 : turn <= half - soft ? 1 : ease((half - turn) / soft)
      const reach = far <= FADE_FROM ? 1 : ease((1 - far) / (1 - FADE_FROM))
      image.data[(y * SPRITE + x) * 4 + 3] = Math.round(side * reach * 255)
    }
  context.putImageData(image, 0, 0)
  if (sprites.size > 8) sprites.clear()
  sprites.set(half, canvas)
  return canvas
}

export function paintBeam(ctx, ox, oy, beam) {
  if (!beam.enabled || !(beam.range > 0)) return
  const sprite = beamSprite(beam.aperture)
  if (sprite) {
    ctx.save()
    ctx.translate(ox, oy)
    ctx.rotate(beam.direction * RAD)
    ctx.drawImage(sprite, -beam.range, -beam.range, 2 * beam.range, 2 * beam.range)
    ctx.restore()
    return
  }
  // Sem canvas auxiliar: cone com brilho que cai para longe.
  const half = Math.min(180, beam.aperture / 2) * RAD,
    center = beam.direction * RAD
  const glow = ctx.createRadialGradient(ox, oy, 0, ox, oy, beam.range)
  glow.addColorStop(0, '#000')
  glow.addColorStop(FADE_FROM, '#000')
  glow.addColorStop(1, 'rgb(0 0 0 / 0)')
  ctx.fillStyle = glow
  ctx.beginPath()
  if (half < Math.PI) ctx.moveTo(ox, oy)
  ctx.arc(ox, oy, beam.range, center - half, center + half)
  ctx.closePath()
  ctx.fill()
}

// Recorta a máscara opaca. ctx já vem na escala do mapa.
export function paintMask(ctx, view, width, height) {
  ctx.globalCompositeOperation = 'source-over'
  ctx.fillStyle = '#000'
  ctx.fillRect(-2, -2, width + 4, height + 4)
  if (view.covered) return
  const polygon = view.polygon()
  if (polygon.length < 6) return
  ctx.save()
  tracePolygon(ctx, polygon)
  ctx.clip()
  ctx.globalCompositeOperation = 'destination-out'
  if (view.mode === 'dark') {
    const [ox, oy] = view.origin
    // Em volta de si: some aos poucos até a borda do círculo.
    const around = ctx.createRadialGradient(ox, oy, 0, ox, oy, view.near)
    around.addColorStop(0, '#000')
    around.addColorStop(0.6, '#000')
    around.addColorStop(1, 'rgb(0 0 0 / 0)')
    ctx.fillStyle = around
    ctx.beginPath()
    ctx.arc(ox, oy, view.near, 0, 2 * Math.PI)
    ctx.fill()
    paintBeam(ctx, ox, oy, view.beam())
    for (const ally of view.allies()) {
      if (!ally.beam.enabled || ally.polygon.length < 6) continue
      ctx.save()
      tracePolygon(ctx, ally.polygon)
      ctx.clip()
      paintBeam(ctx, ...ally.origin, ally.beam)
      ctx.restore()
    }
  } else ctx.fillRect(-2, -2, width + 4, height + 4)
  ctx.restore()
}

export const doorLabel = (doors, id) => `Porta ${doors.findIndex(door => door.id === id) + 1}`

// ---------------------------------------------------------------- lanternas
const sameLight = (a, b) => a.enabled === b.enabled && a.direction === b.direction
const tidy = light => ({
  enabled: light.enabled,
  direction: (Math.round(normalizeDegrees(light.direction) * 10) / 10) % 360,
})

// Guarda a luz de cada marcador fora do React: girar redesenha a máscara sem render nem rede.
// `send` só roda no fim do gesto, uma chamada por vez, e nunca para um valor já salvo.
export function createLightStore(send, {onError = () => {}, wait = 350} = {}) {
  const entries = new Map(),
    listeners = new Set()
  const entry = id => {
    if (!entries.has(id))
      entries.set(id, {light: DEFAULT_LIGHT, saved: DEFAULT_LIGHT, held: false, busy: null, timer: 0})
    return entries.get(id)
  }
  const tell = () => listeners.forEach(listener => listener())
  const show = (item, light) => {
    if (sameLight(item.light, light)) return
    item.light = light
    tell()
  }
  const push = async (id, item) => {
    while (!item.held && !sameLight(item.light, item.saved)) {
      const light = item.light
      try {
        await send(id, light)
        item.saved = light
      } catch (cause) {
        if (!item.held) show(item, item.saved)
        onError(cause)
        break
      }
    }
    item.busy = null
  }
  const store = {
    get: id => entries.get(id)?.light ?? DEFAULT_LIGHT,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    // Estado vindo do servidor. Não passa por cima de um gesto em andamento nem de um envio.
    load(lights) {
      for (const id of new Set([...entries.keys(), ...Object.keys(lights ?? {})])) {
        const item = entry(id)
        if (item.held || item.busy || item.timer) continue
        // Uma lanterna que chegou por aviso de outro jogador não volta ao padrão só porque a
        // leitura não a trouxe.
        if (item.remote && !lights?.[id]) continue
        item.saved = tidy(lights?.[id] ?? DEFAULT_LIGHT)
        show(item, item.saved)
      }
    },
    // Lanterna de outra pessoa, avisada na hora em que ela soltou a mira.
    receive(id, light) {
      const item = entry(id)
      if (item.held || item.busy || item.timer || typeof light?.enabled !== 'boolean') return
      if (!Number.isFinite(Number(light.direction))) return
      item.remote = true
      item.saved = tidy({enabled: light.enabled, direction: Number(light.direction)})
      show(item, item.saved)
    },
    aim(id, patch) {
      const item = entry(id)
      item.held = true
      show(item, tidy({...item.light, ...patch}))
    },
    commit(id) {
      const item = entry(id)
      clearTimeout(item.timer)
      item.timer = 0
      item.held = false
      if (!item.busy && !sameLight(item.light, item.saved)) item.busy = push(id, item)
      return item.busy
    },
    // Teclas e botões de 5 graus: espera a sequência terminar.
    commitSoon(id) {
      const item = entry(id)
      item.held = false
      clearTimeout(item.timer)
      item.timer = setTimeout(() => void store.commit(id), wait)
    },
    cancel(id) {
      const item = entry(id)
      clearTimeout(item.timer)
      item.timer = 0
      item.held = false
      show(item, item.saved)
    },
    flush() {
      for (const [id, item] of entries) if (item.timer) void store.commit(id)
    },
  }
  return store
}

// ---------------------------------------------------------------- andar pelo teclado
// O passo de (ox,oy) até (x,y) atravessa uma barreira ou encosta demais nela? Pixels do mapa.
// Quem já está colado numa parede pode se afastar dela.
export function stepBlocked(geo, ox, oy, x, y, margin = 4) {
  if (!inMap(geo, x, y)) return true
  const {segs} = geo
  for (let i = 0; i < geo.inner; i += 4) {
    const ax = segs[i],
      ay = segs[i + 1],
      bx = segs[i + 2],
      by = segs[i + 3]
    // Lados opostos da parede e o caminho cruza o trecho dela: atravessou.
    const side = (px, py) => (bx - ax) * (py - ay) - (by - ay) * (px - ax)
    const along = (px, py) => (x - ox) * (py - oy) - (y - oy) * (px - ox)
    const from = side(ox, oy),
      to = side(x, y)
    if ((from < 0 && to >= 0) || (from > 0 && to <= 0) || (from === 0 && to !== 0)) {
      const ea = along(ax, ay),
        eb = along(bx, by)
      if ((ea <= 0 && eb >= 0) || (ea >= 0 && eb <= 0)) return true
    }
    const after = segmentDistance(x, y, ax, ay, bx, by)
    if (after < margin && after < segmentDistance(ox, oy, ax, ay, bx, by)) return true
  }
  return false
}

// Um passo com deslize: se a diagonal bate, tenta só na horizontal e depois só na vertical.
export function walkStep(geo, ox, oy, dx, dy, margin) {
  if (!geo) return [ox + dx, oy + dy]
  if (!stepBlocked(geo, ox, oy, ox + dx, oy + dy, margin)) return [ox + dx, oy + dy]
  if (dx && !stepBlocked(geo, ox, oy, ox + dx, oy, margin)) return [ox + dx, oy]
  if (dy && !stepBlocked(geo, ox, oy, ox, oy + dy, margin)) return [ox, oy + dy]
  return [ox, oy]
}
