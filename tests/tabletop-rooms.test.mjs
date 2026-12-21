import test from 'node:test'
import assert from 'node:assert/strict'
import {cutDoor, splitWall, snapPoint} from '../src/lib/tabletop-vision-editor.js'
import {
  addRoom,
  hiddenRooms,
  publishedRooms,
  removeRoom,
  roomBlocks,
  roomsOf,
  roomsWithoutDoor,
} from '../src/lib/tabletop-rooms.js'

const ids = prefix => [1, 2, 3, 4].map(n => prefix + n)

test('salas: dois cantos viram quatro paredes ligadas, em qualquer ordem de clique', () => {
  const walls = addRoom([], [500, 400], [100, 100], 'hosp', ids('h'))
  assert.equal(walls.length, 4)
  assert.deepEqual(roomsOf(walls), [{id: 'hosp', rect: [100, 100, 500, 400], walls: ids('h'), doors: []}])
  // Cada canto é ponta de duas paredes: nada fica solto.
  for (const wall of walls) assert.ok(walls.some(other => other !== wall && String(other.a) === String(wall.b)))
  assert.equal(addRoom(walls, [0, 0], [5, 200], 'fina', ids('f')), walls)
  assert.deepEqual(
    roomsWithoutDoor(walls).map(room => room.id),
    ['hosp']
  )
})

test('salas: porta e divisão continuam na sala; apagar tira só ela', () => {
  let walls = addRoom([{id: 'solta', a: [0, 50], b: [100, 50], kind: 'wall'}], [100, 100], [500, 400], 'hosp', ids('h'))
  walls = cutDoor(walls, 'h3', [300, 400], 40, ['porta', 'resto'])
  walls = splitWall(walls, 'h1', [300, 100], 'meio')
  const [room] = roomsOf(walls)
  assert.deepEqual(room.doors, ['porta'])
  assert.equal(roomsWithoutDoor(walls).length, 0)
  assert.ok(walls.find(wall => wall.id === 'meio').room === 'hosp')
  // Uma parede comum encaixa no canto da sala.
  assert.deepEqual(snapPoint(walls, [103, 98], 8).point, [100, 100])
  assert.deepEqual(
    removeRoom(walls, 'hosp').map(wall => wall.id),
    ['solta']
  )
})

test('salas: sala dentro de sala, oculta e bloqueio de passagem', () => {
  let walls = addRoom([], [100, 100], [900, 600], 'hosp', ids('h'))
  walls = addRoom(walls, [500, 100], [900, 350], 'quarto', ids('q'))
  walls = cutDoor(walls, 'h3', [300, 600], 40, ['hd', 'hr'])
  walls = cutDoor(walls, 'q3', [700, 350], 40, ['qd', 'qr'])
  const closed = publishedRooms({walls, open: []})
  assert.deepEqual(
    closed.map(room => [room.id, room.closed, room.doors.length]),
    [
      ['hosp', true, 1],
      ['quarto', true, 1],
    ]
  )
  assert.deepEqual(
    hiddenRooms(closed, [[950, 650]]).map(room => room.id),
    ['hosp', 'quarto']
  )
  assert.deepEqual(
    hiddenRooms(closed, [[200, 200]]).map(room => room.id),
    ['quarto']
  )
  assert.deepEqual(hiddenRooms(closed, [[700, 200]]), [])
  assert.ok(roomBlocks(closed, [950, 650], [200, 200]))
  assert.ok(roomBlocks(closed, [200, 200], [700, 200]))
  assert.ok(!roomBlocks(closed, [200, 200], [300, 500]))

  const open = publishedRooms({walls, open: ['hd']})
  assert.ok(!roomBlocks(open, [950, 650], [200, 200]))
  assert.ok(roomBlocks(open, [950, 650], [700, 200]))
  assert.deepEqual(
    hiddenRooms(open, [[950, 650]]).map(room => room.id),
    ['quarto']
  )

  // Porta secreta não aparece, mas a sala segue fechada.
  const secret = walls.map(wall => (wall.id === 'qd' ? {...wall, secret: true} : wall))
  assert.deepEqual(publishedRooms({walls: secret, open: []})[1].doors, [])
})
