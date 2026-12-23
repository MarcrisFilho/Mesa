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
  ['dark', 'Escuro', 'Cada um vê o que as lanternas alcançam. O resto em linha de visão fica em penumbra.'],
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

// Um observador numa cena. Guarda os polígonos: girar uma lanterna só troca o cone.
// `covered` traz o motivo quando nada pode aparecer. `allies` são os outros marcadores de
// jogador (x e y de 0 a 1): no Escuro, o que a lanterna deles ilumina também aparece, desde
// que o observador tenha linha de visão até lá. `at(id)` devolve a posição de quem está sendo
// arrastado agora, ou null. `overview` é a visão do mestre: todas as lanternas, nada escondido.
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
  at = () => null,
  overview = false,
  stats,
}) {
  const place = item => {
    const spot = at(item.id) ?? item
    return [spot.x * geo.width, spot.y * geo.height]
  }
  const origin = () => (observer && geo ? place(observer) : [0, 0])
  const reason = covered || (overview ? '' : !observer ? 'no-token' : geo && onWall(geo, ...origin()) ? 'on-wall' : '')
  const near = geo ? nearRadius(geo.width, geo.height) : 0
  // Um polígono por marcador, refeito só quando ele sai do lugar.
  const polygons = new Map()
  const polygonOf = item => {
    const [x, y] = place(item),
      known = polygons.get(item.id)
    if (known?.x === x && known.y === y) return known.polygon
    const polygon = visibilityPolygon(geo, x, y)
    polygons.set(item.id, {x, y, polygon})
    if (stats) stats.polygons++
    return polygon
  }
  const beam = () => ({range, aperture, ...light()})
  const others = reason || mode !== 'dark' || !geo ? [] : allies.filter(ally => ally.id !== observer?.id)
  const beamOf = id => ({range, aperture, ...lightOf(id)})
  const seesPixel = (x, y, against = geo) => {
    if (overview) return true
    if (reason) return false
    const [ox, oy] = origin()
    if (sightBlocked(against, ox, oy, x, y)) return false
    if (mode !== 'dark' || Math.hypot(x - ox, y - oy) <= near || inCone(beam(), ox, oy, x, y)) return true
    return others.some(ally => {
      const [ax, ay] = place(ally)
      return inCone(beamOf(ally.id), ax, ay, x, y) && !sightBlocked(against, ax, ay, x, y)
    })
  }
  const view = {
    sceneId,
    mode,
    covered: reason,
    observer,
    overview,
    near,
    beam,
    get origin() {
      return origin()
    },
    // Todas as lanternas da cena, cada uma com o próprio recorte de paredes.
    lanterns: () =>
      [...(reason || !observer || mode !== 'dark' ? [] : [observer]), ...others].map(item => ({
        id: item.id,
        origin: place(item),
        beam: item === observer ? beam() : beamOf(item.id),
        get polygon() {
          return polygonOf(item)
        },
      })),
    polygon: () => (reason || !observer ? [] : polygonOf(observer)),
    // x e y de 0 a 1, como nos tokens.
    sees: (x, y) => seesPixel(x * geo?.width, y * geo?.height),
    // Um token: o que a luz alcança e, na penumbra, o vulto dos outros jogadores em linha de
    // visão. NPC, criatura e objeto fora da luz continuam escondidos.
    seesToken(token) {
      const {x, y} = at(token.id) ?? token
      if (view.sees(Number(x), Number(y))) return true
      if (reason || mode !== 'dark' || !others.some(ally => ally.id === token.id)) return false
      return !sightBlocked(geo, ...origin(), x * geo.width, y * geo.height)
    },
    // A porta fechada é barreira dela mesma: olha para ela um pouco antes de encostar.
    seesDoor(door) {
      if (reason) return false
      const [ox, oy] = origin(),
        [ax, ay, bx, by] = door.line
      return [0.5, 0.25, 0.75, 0.1, 0.9].some(along => {
        const x = ax + (bx - ax) * along,
          y = ay + (by - ay) * along,
          distance = Math.hypot(x - ox, y - oy)
        if (distance < 2) return true
        const back = Math.min(1.5, distance / 2) / distance
        return seesPixel(x + (ox - x) * back, y + (oy - y) * back)
      })
    },
    doorDistance: door => segmentDistance(...origin(), ...door.line),
  }
  return view
}

export const tracePolygon = (ctx, polygon) => {
  ctx.beginPath()
  ctx.moveTo(polygon[0], polygon[1])
  for (let i = 2; i < polygon.length; i += 2) ctx.lineTo(polygon[i], polygon[i + 1])
  ctx.closePath()
}

export function makeCanvas(width, height = width) {
  if (typeof OffscreenCanvas === 'function') return new OffscreenCanvas(width, height)
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  return canvas
}

// Recorta a máscara opaca do modo Claro. O Escuro é pintado por tabletop-lighting.js.
// ctx já vem na escala do mapa.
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
  ctx.fillRect(-2, -2, width + 4, height + 4)
  ctx.restore()
}

export const doorLabel = (doors, id) => `Porta ${doors.findIndex(door => door.id === id) + 1}`

// ---------------------------------------------------------------- lanternas
const sameLight = (a, b) => a.enabled === b.enabled && a.direction === b.direction
const tidy = light => ({
  enabled: light.enabled,
  direction: (Math.round(normalizeDegrees(light.direction) * 10) / 10) % 360,
})

const GLIDE = 140, // ms de um passo de tecla ou botão
  SPOT_LIFE = 2500 // ms que uma posição ao vivo vale sem confirmação
const nextFrame = globalThis.requestAnimationFrame?.bind(globalThis)
const onMap = value => Number.isFinite(value) && value >= 0 && value <= 1

// Guarda a luz de cada marcador fora do React: girar redesenha a máscara sem render nem rede.
// `send` só roda no fim do gesto, uma chamada por vez, e nunca para um valor já salvo.
// `onLive` avisa cada passo do gesto, para quem quiser mostrar o giro aos outros na hora.
// get() é a luz decidida; shown() é a desenhada agora, que desliza até ela.
export function createLightStore(
  send,
  {
    onError = () => {},
    onLive = () => {},
    home = () => null,
    wait = 350,
    frame = nextFrame,
    now = () => performance.now(),
  } = {}
) {
  const entries = new Map(),
    listeners = new Set()
  let ticking = false
  const entry = id => {
    if (!entries.has(id))
      entries.set(id, {
        light: DEFAULT_LIGHT,
        saved: DEFAULT_LIGHT,
        held: false,
        busy: null,
        timer: 0,
        turn: null,
        spot: null,
        walk: null,
        spotTimer: 0,
        away: false,
      })
    return entries.get(id)
  }
  const tell = () => listeners.forEach(listener => listener())
  const progress = move => Math.min(1, Math.max(0, (now() - move.start) / move.ms))
  const tick = () => {
    let moving = false
    for (const item of entries.values())
      for (const key of ['turn', 'walk'])
        if (item[key]) {
          if (progress(item[key]) < 1) moving = true
          else {
            // Fim do deslize: daqui em diante vale a posição confirmada.
            if (item[key].slide) item.spot = null
            item[key] = null
          }
        }
    ticking = moving
    if (moving) frame(tick)
    tell()
  }
  const animate = () => {
    if (ticking) return
    ticking = true
    frame(tick)
  }
  const drawn = item => {
    if (!item.turn) return item.light
    const {from, by} = item.turn
    return {enabled: item.light.enabled, direction: normalizeDegrees(from + by * progress(item.turn))}
  }
  const standing = item => {
    if (!item.walk || !item.spot) return item.spot
    const {from, slide} = item.walk,
      done = progress(item.walk),
      at = slide ? done * done * (3 - 2 * done) : done
    return {x: from.x + (item.spot.x - from.x) * at, y: from.y + (item.spot.y - from.y) * at}
  }
  const show = (item, light, ms = 0) => {
    if (sameLight(item.light, light)) return
    const from = drawn(item).direction
    item.light = light
    item.turn = ms > 0 && frame ? {from, by: angleDelta(from, light.direction), start: now(), ms} : null
    if (item.turn) animate()
    tell()
  }
  const place = (item, spot, ms = 0, start = null) => {
    clearTimeout(item.spotTimer)
    item.spotTimer = 0
    if (!spot && !item.spot) return
    const from = standing(item) ?? start
    item.spot = spot
    item.away = Boolean(start)
    item.walk = spot && from && ms > 0 && frame ? {from, start: now(), ms} : null
    if (item.walk) animate()
    tell()
  }
  const expire = item => {
    clearTimeout(item.spotTimer)
    item.spotTimer = setTimeout(() => place(item, null), SPOT_LIFE)
  }
  const live = (id, item) => onLive(id, item.light, item.spot)
  const push = async (id, item) => {
    while (!item.held && !sameLight(item.light, item.saved)) {
      const light = item.light
      try {
        await send(id, light)
        item.saved = light
      } catch (cause) {
        if (!item.held) {
          show(item, item.saved)
          live(id, item)
        }
        onError(cause)
        break
      }
    }
    item.busy = null
  }
  const store = {
    get: id => entries.get(id)?.light ?? DEFAULT_LIGHT,
    shown: id => (entries.has(id) ? drawn(entries.get(id)) : DEFAULT_LIGHT),
    // Posição de quem está sendo arrastado agora (0 a 1), ou null quando vale a do servidor.
    at: id => (entries.has(id) ? standing(entries.get(id)) : null),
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
    // Lanterna de outra pessoa: cada passo do gesto (live) ou o valor final. O desenho desliza
    // de um aviso ao outro.
    receive(id, light) {
      const item = entry(id)
      if (item.held || item.busy || item.timer || typeof light?.enabled !== 'boolean') return
      if (!Number.isFinite(Number(light.direction))) return
      const ms = Math.min(1200, Math.max(120, Number(light.ms) || GLIDE))
      const next = tidy({enabled: light.enabled, direction: Number(light.direction)})
      item.remote = true
      item.saved = next
      show(item, next, ms)
      const spot = {x: Number(light.x), y: Number(light.y)}
      if (light.x !== undefined && onMap(spot.x) && onMap(spot.y)) {
        place(item, spot, ms, home(id) ?? spot)
        expire(item)
      }
    },
    aim(id, patch, {glide = false} = {}) {
      const item = entry(id)
      item.held = true
      show(item, tidy({...item.light, ...patch}), glide ? GLIDE : 0)
      live(id, item)
    },
    // Token sendo arrastado: a luz anda junto. null desiste do gesto.
    move(id, spot) {
      const item = entry(id)
      place(item, spot)
      if (spot) live(id, item)
    },
    // Soltou: segura a posição até a gravação voltar, ou desiste sozinho se ela não vier.
    drop(id) {
      const item = entries.get(id)
      if (item?.spot) expire(item)
    },
    // Chegou posição confirmada deste marcador.
    settle(id) {
      if (entries.has(id)) place(entries.get(id), null)
    },
    // Outra pessoa mudou este marcador de lugar: ele anda até lá, saindo de onde está na tela.
    slide(id, from, to, ms) {
      const item = entry(id)
      if (!frame || !(ms > 0)) return place(item, null)
      clearTimeout(item.spotTimer)
      item.spotTimer = 0
      item.walk = {from: standing(item) ?? from, start: now(), ms, slide: true}
      item.spot = to
      item.away = true
      animate()
      tell()
    },
    // A posição ao vivo veio de outra pessoa, não de um arrasto nesta tela.
    away: id => Boolean(entries.get(id)?.spot && entries.get(id).away),
    commit(id) {
      const item = entry(id)
      clearTimeout(item.timer)
      item.timer = 0
      item.held = false
      if (!item.busy && !sameLight(item.light, item.saved)) item.busy = push(id, item)
      return item.busy
    },
    // Teclas e botões: espera a sequência terminar.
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
      live(id, item)
    },
    flush() {
      for (const [id, item] of entries) {
        clearTimeout(item.spotTimer)
        if (item.timer) void store.commit(id)
      }
    },
  }
  return store
}

// Divide o canal ao vivo entre quem está mexendo: sozinho, um aviso a cada `every` ms; com mais
// gente girando ao mesmo tempo, cada um espaça os seus. Assim o total por segundo não cresce com
// o número de jogadores e a cota do Realtime não derruba a conexão. O último valor sempre sai.
export function createLiveSender(send, {every = 250, now = () => performance.now()} = {}) {
  const others = new Map(),
    waiting = new Map()
  let last = -Infinity,
    timer = 0
  const gap = () => {
    for (const [id, seen] of others) if (now() - seen > 1500) others.delete(id)
    return every * (others.size + 1)
  }
  const flush = () => {
    timer = 0
    const [id] = waiting.keys()
    if (id === undefined) return
    const payload = waiting.get(id)
    waiting.delete(id)
    last = now()
    send({...payload, ms: gap()})
    if (waiting.size) timer = setTimeout(flush, gap())
  }
  return {
    push(id, payload) {
      waiting.set(id, payload)
      if (timer) return
      timer = setTimeout(flush, Math.max(0, gap() - (now() - last)))
    },
    // O valor gravado já vai num aviso próprio: o passo pendente dele não precisa sair.
    drop: id => waiting.delete(id),
    heard: id => others.set(id, now()),
    stop() {
      clearTimeout(timer)
      timer = 0
      waiting.clear()
    },
  }
}
