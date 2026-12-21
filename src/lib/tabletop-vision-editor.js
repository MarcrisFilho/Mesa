// Operações do editor de paredes. Funções puras sobre a lista de segmentos
// {id, a: [x, y], b: [x, y], kind: 'wall' | 'door', secret}, em pixels do mapa.
import {segmentDistance} from './tabletop-vision.js'

export const MAX_WALLS = 800
export const MIN_WALL = 2
const round = value => Math.round(value * 1000) / 1000
const same = (p, q) => Math.abs(p[0] - q[0]) < 0.0015 && Math.abs(p[1] - q[1]) < 0.0015
const length = wall => Math.hypot(wall.b[0] - wall.a[0], wall.b[1] - wall.a[1])

export const clampPoint = ([x, y], width, height) => [
  round(Math.max(0, Math.min(width, x))),
  round(Math.max(0, Math.min(height, y))),
]

function project(point, wall) {
  const ex = wall.b[0] - wall.a[0],
    ey = wall.b[1] - wall.a[1],
    size = ex * ex + ey * ey
  const at = size ? Math.max(0, Math.min(1, ((point[0] - wall.a[0]) * ex + (point[1] - wall.a[1]) * ey) / size)) : 0
  return {at, point: [round(wall.a[0] + at * ex), round(wall.a[1] + at * ey)]}
}

// Encaixa primeiro nas pontas, depois no meio das paredes e na borda do mapa.
export function snapPoint(walls, point, tolerance, {width, height, ignore = null} = {}) {
  let best = null,
    nearest = tolerance
  for (const wall of walls)
    for (const end of [wall.a, wall.b]) {
      if (ignore && same(end, ignore)) continue
      const distance = Math.hypot(end[0] - point[0], end[1] - point[1])
      if (distance < nearest) [best, nearest] = [{point: end, kind: 'node'}, distance]
    }
  if (best) return best
  for (const wall of walls) {
    if (ignore && (same(wall.a, ignore) || same(wall.b, ignore))) continue
    const spot = project(point, wall).point
    const distance = Math.hypot(spot[0] - point[0], spot[1] - point[1])
    if (distance < nearest) [best, nearest] = [{point: spot, kind: 'wall'}, distance]
  }
  if (best) return best
  if (width && height) {
    const [x, y] = point
    const edge = [
      x < tolerance ? 0 : x > width - tolerance ? width : x,
      y < tolerance ? 0 : y > height - tolerance ? height : y,
    ]
    if (edge[0] !== x || edge[1] !== y) return {point: clampPoint(edge, width, height), kind: 'edge'}
    return {point: clampPoint(point, width, height), kind: ''}
  }
  return {point, kind: ''}
}

export function addWall(walls, a, b, id) {
  const wall = {id, a, b, kind: 'wall', secret: false}
  if (length(wall) < MIN_WALL || walls.length >= MAX_WALLS) return walls
  if (walls.some(w => (same(w.a, a) && same(w.b, b)) || (same(w.a, b) && same(w.b, a)))) return walls
  return [...walls, wall]
}

// Move uma ponta e todas as que estão encaixadas nela.
export function moveNode(walls, from, to) {
  if (same(from, to)) return walls
  const next = walls.map(wall => {
    const a = same(wall.a, from) ? to : wall.a,
      b = same(wall.b, from) ? to : wall.b
    return a === wall.a && b === wall.b ? wall : {...wall, a, b}
  })
  return next.some(wall => length(wall) < MIN_WALL) ? walls : next
}

export const removeWall = (walls, id) => walls.filter(wall => wall.id !== id)

export function splitWall(walls, id, point, newId) {
  const wall = walls.find(item => item.id === id)
  if (!wall || walls.length >= MAX_WALLS) return walls
  const {point: cut} = project(point, wall)
  const parts = [
    {...wall, b: cut},
    {...wall, id: newId, a: cut},
  ]
  if (parts.some(part => length(part) < MIN_WALL)) return walls
  return walls.flatMap(item => (item.id === id ? parts : [item]))
}

// Divide a parede em três e transforma o trecho do meio em porta.
export function cutDoor(walls, id, point, width, ids) {
  const wall = walls.find(item => item.id === id)
  if (!wall || wall.kind === 'door' || walls.length + 2 > MAX_WALLS) return walls
  const size = length(wall),
    half = Math.min(width, size) / 2
  const center = Math.max(half, Math.min(size - half, project(point, wall).at * size))
  const at = distance => [
    round(wall.a[0] + ((wall.b[0] - wall.a[0]) * distance) / size),
    round(wall.a[1] + ((wall.b[1] - wall.a[1]) * distance) / size),
  ]
  const from = center - half < MIN_WALL ? wall.a : at(center - half),
    to = size - center - half < MIN_WALL ? wall.b : at(center + half)
  const parts = [
    {...wall, b: from},
    {id: ids[0], a: from, b: to, kind: 'door', secret: false, ...(wall.room ? {room: wall.room} : {})},
    {...wall, id: ids[1], a: to},
  ]
  return walls.flatMap(item => (item.id === id ? parts.filter(part => length(part) >= MIN_WALL) : [item]))
}

export const patchWall = (walls, id, patch) => walls.map(wall => (wall.id === id ? {...wall, ...patch} : wall))

export function nearestWall(walls, point, tolerance) {
  let best = null,
    nearest = tolerance
  for (const wall of walls) {
    const distance = segmentDistance(...point, ...wall.a, ...wall.b)
    if (distance < nearest) [best, nearest] = [wall, distance]
  }
  return best
}

export function nodesOf(walls) {
  const nodes = new Map()
  for (const wall of walls)
    for (const end of [wall.a, wall.b]) {
      const key = end.join(',')
      nodes.set(key, {key, point: end, count: (nodes.get(key)?.count ?? 0) + 1})
    }
  return [...nodes.values()]
}

// Ponta solta: só uma parede chega nela e ela não encosta em outra nem na borda.
// Fresta: ponta solta que quase alcança outra parede.
export function wallWarnings(walls, width, height, gap = 14) {
  const out = []
  for (const node of nodesOf(walls)) {
    if (node.count > 1) continue
    const [x, y] = node.point
    let distance = Math.min(x, y, width - x, height - y)
    for (const wall of walls)
      if (!same(wall.a, node.point) && !same(wall.b, node.point))
        distance = Math.min(distance, segmentDistance(x, y, ...wall.a, ...wall.b))
    if (distance <= 0.01) continue
    out.push({point: node.point, kind: distance <= gap ? 'gap' : 'loose', distance: Math.round(distance * 10) / 10})
  }
  return out.sort((a, b) => a.distance - b.distance)
}

// ---------------------------------------------------------------- desfazer e refazer
const DEPTH = 100
export const startHistory = value => ({past: [], present: value, future: []})
export const pushHistory = (history, value) =>
  value === history.present
    ? history
    : {past: [...history.past.slice(1 - DEPTH), history.present], present: value, future: []}
export const undo = history =>
  history.past.length
    ? {past: history.past.slice(0, -1), present: history.past.at(-1), future: [history.present, ...history.future]}
    : history
export const redo = history =>
  history.future.length
    ? {past: [...history.past, history.present], present: history.future[0], future: history.future.slice(1)}
    : history

// ---------------------------------------------------------------- rascunho privado
// Fica só no navegador do mestre: não passa pelo banco nem pelo Realtime.
const draftKey = (userId, sceneId) => `mesa:visao-rascunho:${userId}:${sceneId}`
export function readDraft(userId, sceneId, storage = globalThis.localStorage) {
  try {
    const draft = JSON.parse(storage.getItem(draftKey(userId, sceneId)))
    return draft && Array.isArray(draft.walls) && Number.isInteger(draft.base) ? draft : null
  } catch {
    return null
  }
}
export function storeDraft(userId, sceneId, draft, storage = globalThis.localStorage) {
  try {
    if (draft) storage.setItem(draftKey(userId, sceneId), JSON.stringify(draft))
    else storage.removeItem(draftKey(userId, sceneId))
    return true
  } catch {
    return false
  }
}
