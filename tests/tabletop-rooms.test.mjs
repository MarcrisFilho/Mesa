import test from 'node:test'
import assert from 'node:assert/strict'
import {cutDoor, mergeWalls, removeWall, splitWall, snapPoint} from '../src/lib/tabletop-vision-editor.js'
import {
  addRectRoom,
  enclosureAt,
  enclosureRoomsAt,
  hiddenRooms,
  publishedRooms,
  removeRoomWithWalls,
  roomBlocks,
  roomContains,
  roomLabel,
  roomsWithoutDoor,
  tidyPlan,
  upgradeLegacy,
} from '../src/lib/tabletop-rooms.js'

const ids = prefix => [1, 2, 3, 4].map(n => prefix + n)
const empty = {walls: [], rooms: []}

test('salas: dois cantos viram quatro paredes ligadas e a área da sala, em qualquer ordem', () => {
  const plan = addRectRoom(empty, [500, 400], [100, 100], 'hosp', ids('h'))
  assert.equal(plan.walls.length, 4)
  assert.deepEqual(plan.rooms, [
    {
      id: 'hosp',
      name: '',
      points: [
        [100, 100],
        [500, 100],
        [500, 400],
        [100, 400],
      ],
    },
  ])
  // Paredes comuns, sem marca de sala, e cada canto é ponta de duas delas.
  assert.ok(plan.walls.every(wall => !('room' in wall)))
  for (const wall of plan.walls)
    assert.ok(plan.walls.some(other => other !== wall && String(other.a) === String(wall.b)))
  assert.equal(addRectRoom(plan, [0, 0], [5, 200], 'fina', ids('f')), null)
  assert.deepEqual(
    roomsWithoutDoor(plan.rooms, plan.walls).map(room => room.id),
    ['hosp']
  )
})

test('salas: a porta cortada na borda vale para a sala; apagar com paredes poupa o resto', () => {
  let {walls, rooms} = addRectRoom(
    {walls: [{id: 'solta', a: [0, 50], b: [100, 50], kind: 'wall'}], rooms: []},
    [100, 100],
    [500, 400],
    'hosp',
    ids('h')
  )
  walls = cutDoor(walls, 'h3', [300, 400], 40, ['porta', 'resto'])
  walls = splitWall(walls, 'h1', [300, 100], 'meio')
  assert.equal(roomsWithoutDoor(rooms, walls).length, 0)
  assert.deepEqual(publishedRooms({walls, rooms})[0].doorIds, ['porta'])
  assert.deepEqual(snapPoint(walls, [103, 98], 8).point, [100, 100])
  assert.deepEqual(
    removeRoomWithWalls({walls, rooms}, 'hosp').walls.map(wall => wall.id),
    ['solta']
  )
  // A parede de borda que outra sala usa fica.
  const two = addRectRoom({walls, rooms}, [500, 100], [700, 400], 'lado', ids('l'))
  const left = removeRoomWithWalls(two, 'hosp')
  assert.deepEqual(
    left.rooms.map(room => room.id),
    ['lado']
  )
  assert.ok(left.walls.some(wall => wall.id === 'h2'))
  assert.equal(roomLabel(left.rooms, 'lado'), 'Sala 1')
  assert.equal(roomLabel([{id: 'x', name: ' Cozinha '}], 'x'), 'Cozinha')
})

test('salas: sala dentro de sala, oculta e bloqueio de passagem', () => {
  let plan = addRectRoom(empty, [100, 100], [900, 600], 'hosp', ids('h'))
  plan = addRectRoom(plan, [500, 100], [900, 350], 'quarto', ids('q'))
  let walls = cutDoor(plan.walls, 'h3', [300, 600], 40, ['hd', 'hr'])
  walls = cutDoor(walls, 'q3', [700, 350], 40, ['qd', 'qr'])
  const record = {walls, rooms: plan.rooms}
  const closed = publishedRooms({...record, open: []})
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

  const open = publishedRooms({...record, open: ['hd']})
  assert.ok(!roomBlocks(open, [950, 650], [200, 200]))
  assert.ok(roomBlocks(open, [950, 650], [700, 200]))

  // Porta secreta não aparece, mas a sala segue fechada.
  const secret = walls.map(wall => (wall.id === 'qd' ? {...wall, secret: true} : wall))
  assert.deepEqual(publishedRooms({walls: secret, rooms: plan.rooms, open: []})[1].doors, [])
})

test('salas antigas: a marca nas paredes vira área e continua valendo na mesa', () => {
  const tagged = [
    {id: 'a', a: [0, 0], b: [100, 0], kind: 'wall', room: 'velha'},
    {id: 'b', a: [100, 0], b: [100, 100], kind: 'wall', room: 'velha'},
    {id: 'c', a: [100, 100], b: [0, 100], kind: 'door', room: 'velha'},
    {id: 'd', a: [0, 100], b: [0, 0], kind: 'wall', room: 'velha'},
  ]
  assert.deepEqual(
    publishedRooms({walls: tagged}).map(room => [room.id, room.rect, room.closed]),
    [['velha', [0, 0, 100, 100], true]]
  )
  const draft = upgradeLegacy(tagged, [])
  assert.ok(draft.walls.every(wall => !('room' in wall)))
  assert.deepEqual(draft.rooms[0].points, [
    [0, 0],
    [100, 0],
    [100, 100],
    [0, 100],
  ])
  assert.deepEqual(publishedRooms(draft)[0].doorIds, ['c'])
})

test('marcar sala: a área cercada sob o clique, com os quartos que abrem para ela', () => {
  const square = [
    {id: 's1', a: [0, 0], b: [200, 0], kind: 'wall'},
    {id: 's2', a: [200, 0], b: [200, 200], kind: 'wall'},
    {id: 's3', a: [200, 200], b: [0, 200], kind: 'wall'},
    {id: 's4', a: [0, 200], b: [0, 0], kind: 'wall'},
  ]
  const points = enclosureAt(square, [50, 50])
  assert.equal(points.length, 4)
  assert.ok(roomContains(points, 100, 100) && !roomContains(points, 300, 100))
  assert.equal(enclosureAt(square, [300, 300]), null)
  // Parede aberta (sem fechar) não cerca nada.
  assert.equal(enclosureAt(square.slice(0, 3), [50, 50]), null)

  // Hospital com um quarto no canto, ligado por porta, e uma parede solta no corredor.
  let walls = addRectRoom(empty, [100, 100], [900, 600], 'h', ids('h')).walls
  walls = [
    ...walls,
    {id: 'q1', a: [600, 100], b: [600, 300], kind: 'wall'},
    {id: 'q2', a: [600, 300], b: [700, 300], kind: 'wall'},
    {id: 'qd', a: [700, 300], b: [780, 300], kind: 'door'},
    {id: 'q3', a: [780, 300], b: [900, 300], kind: 'wall'},
    {id: 'solta', a: [300, 300], b: [400, 400], kind: 'wall'},
  ]
  const hospital = enclosureAt(walls, [200, 500])
  assert.deepEqual(
    [...hospital].sort((a, b) => a[0] - b[0] || a[1] - b[1]),
    [
      [100, 100],
      [100, 600],
      [900, 100],
      [900, 600],
    ]
  )
  const quarto = enclosureAt(walls, [800, 200])
  assert.ok(roomContains(quarto, 650, 150) && !roomContains(quarto, 650, 400))
  assert.deepEqual(roomsWithoutDoor([{id: 'q', points: quarto}], walls), [])
})

test('salas antigas: porta recuada continua na borda depois da conversão', () => {
  // Retângulo 0..200 com a entrada recuada: a porta fica 20 px para dentro da caixa.
  const tag = (id, a, b, kind = 'wall') => ({id, a, b, kind, room: 'hosp'})
  const walls = [
    tag('t', [0, 0], [200, 0]),
    tag('r', [200, 0], [200, 200]),
    tag('b1', [200, 200], [120, 200]),
    tag('i1', [120, 200], [120, 180]),
    tag('porta', [120, 180], [80, 180], 'door'),
    tag('i2', [80, 180], [80, 200]),
    tag('b2', [80, 200], [0, 200]),
    tag('l', [0, 200], [0, 0]),
  ]
  const draft = upgradeLegacy(walls, [])
  assert.deepEqual(roomsWithoutDoor(draft.rooms, draft.walls), [])
  // Mesmo quando o servidor já mandou a sala antiga como retângulo.
  const fromServer = upgradeLegacy(walls, [
    {
      id: 'hosp',
      name: '',
      points: [
        [0, 0],
        [200, 0],
        [200, 200],
        [0, 200],
      ],
    },
  ])
  assert.equal(fromServer.rooms.length, 1)
  assert.deepEqual(roomsWithoutDoor(fromServer.rooms, fromServer.walls), [])
})

test('marcar sala: os quartos com porta para a área viram salas próprias', () => {
  let walls = addRectRoom(empty, [100, 100], [900, 600], 'h', ids('h')).walls
  walls = [
    ...walls,
    {id: 'q1', a: [600, 100], b: [600, 300], kind: 'wall'},
    {id: 'q2', a: [600, 300], b: [700, 300], kind: 'wall'},
    {id: 'qd', a: [700, 300], b: [780, 300], kind: 'door'},
    {id: 'q3', a: [780, 300], b: [900, 300], kind: 'wall'},
  ]
  const found = enclosureRoomsAt(walls, [200, 500])
  assert.equal(found.points.length, 4)
  assert.equal(found.inner.length, 1)
  assert.ok(roomContains(found.inner[0], 800, 200) && !roomContains(found.inner[0], 200, 500))
  assert.deepEqual(roomsWithoutDoor([{id: 'q', points: found.inner[0]}], walls), [])
  assert.deepEqual(enclosureRoomsAt(walls, [800, 200]).inner, [])
})

// Hotel do vídeo de 26/12: prédio já desenhado, com a porta da recepção na parede de baixo.
const seg = (id, a, b, kind = 'wall') => ({id, a, b, kind, secret: false})
const HOTEL = [
  seg('t', [100, 100], [900, 100]),
  seg('r', [900, 100], [900, 500]),
  seg('b1', [900, 500], [340, 500]),
  seg('porta', [340, 500], [260, 500], 'door'),
  seg('b2', [260, 500], [100, 500]),
  seg('l', [100, 500], [100, 100]),
  seg('m', [500, 100], [500, 500]),
]
const overlaps = (walls, door) =>
  walls.some(
    wall =>
      wall.kind === 'wall' &&
      Math.abs(wall.a[1] - door.a[1]) < 8 &&
      Math.abs(wall.b[1] - door.a[1]) < 8 &&
      Math.min(wall.a[0], wall.b[0]) < Math.max(door.a[0], door.b[0]) - 1 &&
      Math.max(wall.a[0], wall.b[0]) > Math.min(door.a[0], door.b[0]) + 1
  )

test('Sala por cima de paredes que já existem: reaproveita as paredes e a porta continua livre', () => {
  let n = 0
  const newId = () => 'x' + ++n
  // Cantos clicados a 5 px das paredes (o que acontece com o mapa afastado).
  const plan = addRectRoom({walls: HOTEL, rooms: []}, [104, 96], [505, 504], 'recepcao', ids('s'), {
    tolerance: 11,
    newId,
  })
  // Nenhuma parede nova: os quatro lados já existiam.
  assert.equal(plan.walls.length, HOTEL.length)
  assert.equal(overlaps(plan.walls, HOTEL[3]), false)
  assert.deepEqual(plan.rooms[0].points, [
    [100, 100],
    [500, 100],
    [500, 500],
    [100, 500],
  ])
  assert.deepEqual(roomsWithoutDoor(plan.rooms, plan.walls), [])
  // Sala em parte nova: só o lado que faltava vira parede, encaixado nas paredes de lá.
  const half = addRectRoom(plan, [500, 100], [700, 300], 'quarto', ids('q'), {tolerance: 11, newId})
  const fresh = half.walls.filter(wall => !HOTEL.some(old => old.id === wall.id))
  assert.equal(fresh.length, 2)
  assert.ok(enclosureAt(half.walls, [600, 200]))
  // Apagar uma parede tira só ela.
  assert.equal(removeWall(half.walls, fresh[0].id).length, half.walls.length - 1)
})

test('mapa antigo com paredes repetidas: arruma ao abrir, sem redesenhar', () => {
  let n = 0
  const newId = () => 'y' + ++n
  // Como ficou no vídeo: retângulo da sala desenhado por cima, 4 px para dentro, cobrindo a porta.
  const messy = {
    walls: [
      ...HOTEL,
      seg('d1', [100, 104], [500, 104]),
      seg('d2', [500, 104], [496, 496]),
      seg('d3', [496, 496], [100, 496]),
      seg('d4', [100, 496], [100, 104]),
    ],
    rooms: [
      {
        id: 's',
        name: '',
        points: [
          [100, 104],
          [496, 104],
          [496, 496],
          [100, 496],
        ],
      },
    ],
  }
  assert.deepEqual(roomsWithoutDoor(messy.rooms, messy.walls).length, 1)
  const fixed = tidyPlan(messy, 6, newId)
  assert.notEqual(fixed, messy)
  assert.equal(overlaps(fixed.walls, HOTEL[3]), false)
  assert.ok(fixed.walls.length <= HOTEL.length + 1)
  assert.deepEqual(roomsWithoutDoor(fixed.rooms, fixed.walls), [])
  assert.ok(enclosureAt(fixed.walls, [300, 300]))
  // Desenho já limpo não muda.
  assert.equal(tidyPlan({walls: HOTEL, rooms: []}, 6, newId).walls, HOTEL)
  assert.equal(mergeWalls(HOTEL, 6, newId), HOTEL)
})
