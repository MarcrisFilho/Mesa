// Salas do Tabletop: áreas fechadas por paredes, com pelo menos uma porta. Geometria pura, sem
// rede e sem React. Medidas em pixels do mapa, y para baixo.
//
// Uma sala é {id, name, points}: um polígono. As paredes continuam sendo paredes comuns; a sala só
// marca a área. As portas da sala são as que estão na borda dela. Enquanto todas estão fechadas,
// a sala fica oculta e inacessível para quem não tem token lá dentro.
//
// Salas antigas (até 21/12/2026) eram o campo `room` nas paredes, com o retângulo que envolve os
// trechos. Elas continuam valendo e viram salas novas quando o mestre abre o editor.
//
// private.room_contains, private.room_door_ids e private.room_move_blocked (SQL) repetem
// roomContains, doorIdsOn e roomBlocks com as mesmas tolerâncias; ao mudar um, mude o outro.

import {MAX_WALLS} from './tabletop-vision-editor.js'

export const MAX_ROOMS = 100
export const MAX_ROOM_POINTS = 400
export const MIN_ROOM = 12
const EDGE = 0.5 // px: ponto na borda conta como dentro
const DOOR_ON_EDGE = 1.5 // px: porta encostada na borda é da sala
const round = value => Math.round(value * 1000) / 1000
const near = (x, y, ax, ay, bx, by) => {
  const ex = bx - ax,
    ey = by - ay,
    size = ex * ex + ey * ey
  const at = size ? Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / size)) : 0
  return Math.hypot(x - ax - at * ex, y - ay - at * ey)
}

// ---------------------------------------------------------------- polígonos

export function boundsOf(points) {
  let x1 = Infinity,
    y1 = Infinity,
    x2 = -Infinity,
    y2 = -Infinity
  for (const [x, y] of points) {
    x1 = Math.min(x1, x)
    y1 = Math.min(y1, y)
    x2 = Math.max(x2, x)
    y2 = Math.max(y2, y)
  }
  return [x1, y1, x2, y2]
}

export const areaOf = points => {
  let sum = 0
  for (let i = 0, j = points.length - 1; i < points.length; j = i++)
    sum += points[j][0] * points[i][1] - points[i][0] * points[j][1]
  return sum / 2
}

export function edgeDistance(points, x, y) {
  let best = Infinity
  for (let i = 0, j = points.length - 1; i < points.length; j = i++)
    best = Math.min(best, near(x, y, ...points[j], ...points[i]))
  return best
}

// Dentro do polígono, com a borda contando como dentro.
export function roomContains(points, x, y) {
  let inside = false
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, yi] = points[i],
      [xj, yj] = points[j]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside || edgeDistance(points, x, y) <= EDGE
}

export const rectPoints = (from, to) => {
  const x1 = round(Math.min(from[0], to[0])),
    y1 = round(Math.min(from[1], to[1])),
    x2 = round(Math.max(from[0], to[0])),
    y2 = round(Math.max(from[1], to[1]))
  return [
    [x1, y1],
    [x2, y1],
    [x2, y2],
    [x1, y2],
  ]
}
export const roomFits = (from, to) => Math.abs(to[0] - from[0]) >= MIN_ROOM && Math.abs(to[1] - from[1]) >= MIN_ROOM

// Portas (kind door) com as duas pontas na borda da sala.
export const doorIdsOn = (points, walls) =>
  walls
    .filter(
      wall =>
        wall.kind === 'door' &&
        edgeDistance(points, ...wall.a) <= DOOR_ON_EDGE &&
        edgeDistance(points, ...wall.b) <= DOOR_ON_EDGE
    )
    .map(wall => wall.id)

// ---------------------------------------------------------------- salas antigas

// Agrupa as paredes marcadas com `room`, como era até 21/12/2026.
export function roomsOf(walls) {
  const rooms = new Map()
  for (const wall of walls ?? []) {
    if (!wall?.room) continue
    const room = rooms.get(wall.room) ?? {id: wall.room, rect: null, walls: [], doors: []}
    const [ax, ay] = wall.a,
      [bx, by] = wall.b
    const [x1, y1, x2, y2] = room.rect ?? [Infinity, Infinity, -Infinity, -Infinity]
    room.rect = [Math.min(x1, ax, bx), Math.min(y1, ay, by), Math.max(x2, ax, bx), Math.max(y2, ay, by)]
    ;(wall.kind === 'door' ? room.doors : room.walls).push(wall.id)
    rooms.set(wall.room, room)
  }
  return [...rooms.values()]
}

// Rascunho do editor: as marcas antigas viram salas novas e saem das paredes. A área sai do
// contorno das próprias paredes marcadas, para a porta continuar na borda mesmo quando a sala
// deixou de ser um retângulo; sem contorno fechado, fica o retângulo que envolve as paredes.
export function upgradeLegacy(walls, rooms = []) {
  const legacy = roomsOf(walls)
  if (!legacy.length) return {walls, rooms}
  const areaFor = ({id, rect: [x1, y1, x2, y2]}) => {
    const own = walls.filter(wall => wall.room === id)
    const face = planarFaces(own)
      .filter(item => item.area > 1)
      .sort((x, y) => y.area - x.area)[0]
    const traced = face ? tidy(face.points).map(([x, y]) => [round(x), round(y)]) : []
    return traced.length >= 3 && doorIdsOn(traced, own).length ? traced : rectPoints([x1, y1], [x2, y2])
  }
  const byId = new Map(legacy.map(room => [room.id, room]))
  const known = new Set(rooms.map(room => room.id))
  return {
    walls: walls.map(wall => {
      if (!wall.room) return wall
      const next = {...wall}
      delete next.room
      return next
    }),
    rooms: [
      ...rooms.map(room => (byId.has(room.id) ? {...room, points: areaFor(byId.get(room.id))} : room)),
      ...legacy.filter(room => !known.has(room.id)).map(room => ({id: room.id, name: '', points: areaFor(room)})),
    ],
  }
}

// ---------------------------------------------------------------- estado para a mesa

// [{id, name, points, rect, closed, doors: [[ax, ay, bx, by]...], doorIds}] a partir das salas
// guardadas, das paredes completas e das portas abertas. É o formato de read_tabletop_rooms.
export function roomStates({rooms = [], walls = [], open = [], revealed = []} = {}) {
  const opened = new Set(open),
    shown = new Set(revealed)
  const full = walls.filter(wall => !Array.isArray(wall))
  const byId = new Map(full.map(wall => [wall.id, wall]))
  const listed = [
    ...rooms.map(room => ({
      id: room.id,
      name: room.name ?? '',
      points: room.points,
      doorIds: doorIdsOn(room.points, full),
    })),
    ...roomsOf(full)
      .filter(room => !rooms.some(item => item.id === room.id))
      .map(({id, rect: [x1, y1, x2, y2], doors}) => ({
        id,
        name: '',
        points: rectPoints([x1, y1], [x2, y2]),
        doorIds: doors,
      })),
  ]
  return listed.map(room => ({
    ...room,
    rect: boundsOf(room.points),
    closed: !room.doorIds.some(id => opened.has(id)),
    doors: room.doorIds
      .map(id => byId.get(id))
      .filter(door => door && (!door.secret || shown.has(door.id) || opened.has(door.id)))
      .map(door => [...door.a, ...door.b]),
  }))
}

// O registro do mestre (ou o rascunho do "Testar como") no formato da mesa.
export const publishedRooms = record =>
  roomStates({rooms: record?.rooms ?? [], walls: record?.walls ?? [], open: record?.open, revealed: record?.revealed})

const pointsOf = room => room.points ?? rectPoints(room.rect.slice(0, 2), room.rect.slice(2))
// Resposta de read_tabletop_rooms. O servidor antes da migração 20261227120000 manda só o retângulo.
export const withPoints = list => (Array.isArray(list) ? list.map(room => ({...room, points: pointsOf(room)})) : [])
export const roomInside = (room, x, y) => roomContains(pointsOf(room), x, y)

// Oculta: fechada e sem nenhum dos pontos de quem olha lá dentro.
export const hiddenRooms = (rooms, points) =>
  (rooms ?? []).filter(room => room.closed && !points.some(([x, y]) => roomInside(room, x, y)))

// O movimento atravessa a borda de alguma sala fechada? Vale para entrar e para sair.
export const roomBlocks = (rooms, [fx, fy], [tx, ty]) =>
  (rooms ?? []).some(room => room.closed && roomInside(room, fx, fy) !== roomInside(room, tx, ty))

export const roomLabel = (rooms, id) => {
  const index = rooms.findIndex(room => room.id === id)
  return rooms[index]?.name?.trim() || 'Sala ' + (index + 1)
}

// ---------------------------------------------------------------- editor

export const roomsWithoutDoor = (rooms, walls) => rooms.filter(room => !doorIdsOn(room.points, walls).length)

// Quatro paredes comuns e a sala do retângulo. ids: quatro identificadores de parede.
export function addRectRoom({walls, rooms}, from, to, id, ids) {
  if (!roomFits(from, to) || walls.length + 4 > MAX_WALLS || rooms.length >= MAX_ROOMS) return null
  const points = rectPoints(from, to)
  return {
    walls: [...walls, ...points.map((a, i) => ({id: ids[i], a, b: points[(i + 1) % 4], kind: 'wall', secret: false}))],
    rooms: [...rooms, {id, name: '', points}],
  }
}

// Apaga a sala e as paredes que só servem a ela: as que estão inteiras na borda dela e não
// encostam na borda de outra sala.
export function removeRoomWithWalls({walls, rooms}, id) {
  const room = rooms.find(item => item.id === id)
  if (!room) return {walls, rooms}
  const others = rooms.filter(item => item.id !== id)
  const onEdge = (points, wall) =>
    edgeDistance(points, ...wall.a) <= DOOR_ON_EDGE &&
    edgeDistance(points, ...wall.b) <= DOOR_ON_EDGE &&
    edgeDistance(points, (wall.a[0] + wall.b[0]) / 2, (wall.a[1] + wall.b[1]) / 2) <= DOOR_ON_EDGE
  return {
    walls: walls.filter(wall => !onEdge(room.points, wall) || others.some(other => onEdge(other.points, wall))),
    rooms: others,
  }
}

// ---------------------------------------------------------------- área fechada sob o clique

const KEY = 100 // pontos a menos de 0,01 px viram o mesmo vértice
const keyOf = ([x, y]) => Math.round(x * KEY) + ',' + Math.round(y * KEY)

// Divide as paredes nos cruzamentos e nas junções em T e monta as faces do desenho.
function planarFaces(walls) {
  const segments = walls.map(wall => ({a: wall.a, b: wall.b, door: wall.kind === 'door'}))
  const cuts = segments.map(() => [0, 1])
  for (let i = 0; i < segments.length; i++) {
    const {a: p, b: q} = segments[i]
    const rx = q[0] - p[0],
      ry = q[1] - p[1],
      size = rx * rx + ry * ry
    if (!size) continue
    for (let j = 0; j < segments.length; j++) {
      if (i === j) continue
      const {a: s, b: t} = segments[j]
      // Ponta da outra parede encostada no meio desta.
      for (const end of [s, t]) {
        const at = ((end[0] - p[0]) * rx + (end[1] - p[1]) * ry) / size
        if (at > 0 && at < 1 && near(end[0], end[1], ...p, ...q) < 0.75) cuts[i].push(at)
      }
      const sx = t[0] - s[0],
        sy = t[1] - s[1],
        cross = rx * sy - ry * sx
      if (Math.abs(cross) < 1e-9) continue
      const qx = s[0] - p[0],
        qy = s[1] - p[1]
      const at = (qx * sy - qy * sx) / cross,
        on = (qx * ry - qy * rx) / cross
      if (at > 0 && at < 1 && on >= 0 && on <= 1) cuts[i].push(at)
    }
  }
  const vertices = new Map(),
    half = [],
    seen = new Set()
  const vertex = point => {
    const key = keyOf(point)
    if (!vertices.has(key)) vertices.set(key, {key, point, out: []})
    return vertices.get(key)
  }
  segments.forEach(({a, b, door}, i) => {
    const marks = [...new Set(cuts[i])].sort((x, y) => x - y)
    for (let n = 1; n < marks.length; n++) {
      const from = [a[0] + (b[0] - a[0]) * marks[n - 1], a[1] + (b[1] - a[1]) * marks[n - 1]],
        to = [a[0] + (b[0] - a[0]) * marks[n], a[1] + (b[1] - a[1]) * marks[n]]
      const u = vertex(from),
        v = vertex(to)
      if (u === v) continue
      const pair = [u.key, v.key].sort().join(' ')
      if (seen.has(pair)) {
        if (door) for (const edge of half) if ([edge.from.key, edge.to.key].sort().join(' ') === pair) edge.door = true
        continue
      }
      seen.add(pair)
      const forward = {from: u, to: v, door},
        back = {from: v, to: u, door, twin: forward}
      forward.twin = back
      for (const edge of [forward, back]) {
        edge.angle = Math.atan2(edge.to.point[1] - edge.from.point[1], edge.to.point[0] - edge.from.point[0])
        edge.from.out.push(edge)
        half.push(edge)
      }
    }
  })
  for (const {out} of vertices.values()) out.sort((x, y) => x.angle - y.angle)
  // Próxima aresta da face: a primeira, em sentido anti-horário, a partir da volta.
  for (const edge of half) {
    const out = edge.to.out,
      back = edge.twin
    const index = out.indexOf(back)
    edge.next = out[(index - 1 + out.length) % out.length]
  }
  const faces = []
  for (const start of half) {
    if (start.face) continue
    const face = {edges: [], points: []}
    let edge = start
    for (let guard = 0; guard < 20000 && !edge.face; guard++) {
      edge.face = face
      face.edges.push(edge)
      face.points.push(edge.from.point)
      edge = edge.next
    }
    face.area = areaOf(face.points)
    faces.push(face)
  }
  return faces
}

// Tira idas e voltas (paredes soltas dentro da sala) e pontos repetidos.
function tidy(points) {
  const out = []
  for (const point of points) {
    if (out.length && keyOf(out.at(-1)) === keyOf(point)) continue
    if (out.length > 1 && keyOf(out.at(-2)) === keyOf(point)) {
      out.pop()
      continue
    }
    out.push(point)
  }
  while (out.length > 2 && keyOf(out[0]) === keyOf(out.at(-1))) out.pop()
  while (out.length > 3 && keyOf(out[1]) === keyOf(out.at(-1))) {
    out.shift()
    out.pop()
  }
  // Pontos no meio de um trecho reto não mudam a área.
  return out.filter((point, i) => {
    const before = out[(i - 1 + out.length) % out.length],
      after = out[(i + 1) % out.length]
    return (
      Math.abs((point[0] - before[0]) * (after[1] - before[1]) - (point[1] - before[1]) * (after[0] - before[0])) >
      1e-6 * Math.max(1, Math.hypot(after[0] - before[0], after[1] - before[1]))
    )
  })
}

// Contorno externo de um conjunto de faces vizinhas.
function outline(faces) {
  const inside = new Set(faces)
  const border = faces.flatMap(face => face.edges.filter(edge => !inside.has(edge.twin.face)))
  const from = new Map()
  for (const edge of border) from.set(edge.from.key, [...(from.get(edge.from.key) ?? []), edge])
  const used = new Set(),
    loops = []
  for (const start of border) {
    if (used.has(start)) continue
    const loop = []
    let edge = start
    for (let guard = 0; guard < 20000 && edge && !used.has(edge); guard++) {
      used.add(edge)
      loop.push(edge.from.point)
      const options = (from.get(edge.to.key) ?? []).filter(item => !used.has(item))
      edge = options.find(item => item === edge.next) ?? options[0] ?? null
    }
    loops.push(loop)
  }
  return loops.sort((x, y) => Math.abs(areaOf(y)) - Math.abs(areaOf(x)))[0] ?? []
}

// Área fechada sob o clique, com as salas menores que se abrem para ela por uma porta (quartos de
// um hospital). null quando o ponto não está cercado de paredes.
export const enclosureAt = (walls, point) => enclosureRoomsAt(walls, point)?.points ?? null

// O mesmo, mais cada área menor que foi junto (os quartos), para virarem salas próprias dentro
// da maior: {points, inner: [points...]}.
export function enclosureRoomsAt(walls, [x, y]) {
  const faces = planarFaces(walls)
  // As faces internas giram num sentido; o lado de fora de cada grupo de paredes, no outro.
  const bounded = faces.filter(face => face.area > 1)
  const own = bounded.filter(face => roomContains(face.points, x, y)).sort((a, b) => a.area - b.area)[0]
  if (!own) return null
  const region = new Set([own]),
    queue = [own]
  while (queue.length) {
    const face = queue.shift()
    for (const edge of face.edges) {
      const other = edge.twin.face
      if (!edge.door || region.has(other) || !bounded.includes(other) || other.area >= own.area) continue
      region.add(other)
      queue.push(other)
    }
  }
  const clean = points =>
    points.length >= 3 && Math.abs(areaOf(points)) > MIN_ROOM * MIN_ROOM
      ? points.map(([px, py]) => [round(px), round(py)])
      : null
  const points = clean(tidy(outline([...region])))
  if (!points) return null
  return {
    points,
    inner: [...region]
      .filter(face => face !== own)
      .map(face => clean(tidy(face.points)))
      .filter(Boolean),
  }
}
