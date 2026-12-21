// Salas do Tabletop: retângulos de paredes com porta. Geometria pura, sem rede e sem React.
//
// Uma sala é o conjunto de paredes e portas com o mesmo `room`. O retângulo é a caixa que
// envolve esses trechos, em pixels do mapa. Enquanto todas as portas da sala estão fechadas, ela
// fica oculta e inacessível para quem não tem token lá dentro. private.room_inside e
// private.room_move_blocked (SQL) repetem roomInside e roomBlocks; ao mudar um, mude o outro.

import {MAX_WALLS} from './tabletop-vision-editor.js'

const round = value => Math.round(value * 1000) / 1000

// Agrupa as paredes por sala. Aceita o formato do mestre ({id, a, b, kind, room}).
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

export const roomsWithoutDoor = walls => roomsOf(walls).filter(room => !room.doors.length)

// Quatro paredes de um retângulo desenhado por dois cantos opostos. ids: quatro identificadores.
export function roomWalls(from, to, room, ids) {
  const x1 = round(Math.min(from[0], to[0])),
    y1 = round(Math.min(from[1], to[1])),
    x2 = round(Math.max(from[0], to[0])),
    y2 = round(Math.max(from[1], to[1]))
  const corners = [
    [x1, y1],
    [x2, y1],
    [x2, y2],
    [x1, y2],
  ]
  return corners.map((a, i) => ({id: ids[i], a, b: corners[(i + 1) % 4], kind: 'wall', secret: false, room}))
}

// Lado mínimo de uma sala em pixels do mapa.
export const MIN_ROOM = 12
export const roomFits = (from, to) => Math.abs(to[0] - from[0]) >= MIN_ROOM && Math.abs(to[1] - from[1]) >= MIN_ROOM

// Acrescenta a sala ao rascunho, ou devolve as mesmas paredes quando não cabe.
export function addRoom(walls, from, to, room, ids) {
  if (!roomFits(from, to) || walls.length + 4 > MAX_WALLS) return walls
  return [...walls, ...roomWalls(from, to, room, ids)]
}

export const removeRoom = (walls, room) => walls.filter(wall => wall.room !== room)

// O mesmo formato que read_tabletop_rooms entrega ao jogador, montado a partir das paredes
// completas que o mestre recebe (ou do rascunho, no "Testar como").
export function publishedRooms(record) {
  const open = new Set(record?.open ?? []),
    revealed = new Set(record?.revealed ?? [])
  const byId = new Map((record?.walls ?? []).filter(wall => !Array.isArray(wall)).map(wall => [wall.id, wall]))
  return roomsOf([...byId.values()]).map(room => ({
    id: room.id,
    rect: room.rect,
    closed: !room.doors.some(id => open.has(id)),
    doors: room.doors
      .map(id => byId.get(id))
      .filter(door => !door.secret || revealed.has(door.id) || open.has(door.id))
      .map(door => [...door.a, ...door.b]),
  }))
}

// Ponto dentro do retângulo, com a borda contando como dentro. x e y em pixels.
export const roomInside = ({rect: [x1, y1, x2, y2]}, x, y) => x >= x1 && x <= x2 && y >= y1 && y <= y2

// Estado publicado para a mesa: [{id, rect, closed, doors}] com rect em pixels do mapa.
// Oculta: fechada e sem nenhum dos pontos de quem olha lá dentro. Uma sala dentro de outra
// oculta fica coberta junto com ela.
export function hiddenRooms(rooms, points) {
  return (rooms ?? []).filter(room => room.closed && !points.some(([x, y]) => roomInside(room, x, y)))
}

// O movimento atravessa a borda de alguma sala fechada? Vale para entrar e para sair.
export function roomBlocks(rooms, [fx, fy], [tx, ty]) {
  return (rooms ?? []).some(room => room.closed && roomInside(room, fx, fy) !== roomInside(room, tx, ty))
}

// Rótulo estável para o mestre: Sala 1, Sala 2... na ordem em que aparecem.
export const roomLabel = (rooms, id) => 'Sala ' + (rooms.findIndex(room => room.id === id) + 1)
