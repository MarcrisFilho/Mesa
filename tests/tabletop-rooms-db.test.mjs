import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {mesaDatabase, testId as id} from './helpers/mesa-database.mjs'
import {
  enclosureAt,
  enclosureRoomsAt,
  hiddenRooms,
  publishedRooms,
  roomBlocks,
  doorInHidden,
  roomContains,
  roomStates,
} from '../src/lib/tabletop-rooms.js'

// Hospital de 800 x 500 com um quarto encostado no canto de cima, à direita.
const MASTER = 1,
  ANA = 2,
  BRUNO = 3,
  OUTSIDER = 4
const W = 1600,
  H = 900
const wall = (id, a, b, room, kind = 'wall', secret = false) => ({id, a, b, kind, secret, room})
const HOSPITAL = [
  wall('h1', [200, 200], [1000, 200], 'hosp'),
  wall('h2', [1000, 200], [1000, 700], 'hosp'),
  wall('h3', [1000, 700], [640, 700], 'hosp'),
  wall('hd', [640, 700], [560, 700], 'hosp', 'door'),
  wall('h4', [560, 700], [200, 700], 'hosp'),
  wall('h5', [200, 700], [200, 200], 'hosp'),
]
const QUARTO = [
  wall('q1', [600, 200], [1000, 200], 'quarto'),
  wall('q2', [1000, 200], [1000, 450], 'quarto'),
  wall('q3', [1000, 450], [840, 450], 'quarto'),
  wall('qd', [840, 450], [760, 450], 'quarto', 'door'),
  wall('q4', [760, 450], [600, 450], 'quarto'),
  wall('q5', [600, 450], [600, 200], 'quarto'),
]
const LOOSE = {id: 'solta', a: [1100, 0], b: [1100, 200], kind: 'wall'}
const SPEC = {
  mode: 'free',
  width: W,
  height: H,
  range: 800,
  aperture: 60,
  reach: 400,
  walls: [...HOSPITAL, ...QUARTO, LOOSE],
}

async function fixture() {
  const db = await mesaDatabase()
  const one = async (sql, args = []) => (await db.query(sql, args)).rows[0]
  const as = n =>
    db.exec(`reset role;set role authenticated;select set_config('request.jwt.claim.sub','${id(n)}',false)`)
  for (const n of [MASTER, ANA, BRUNO, OUTSIDER]) {
    await db.query('insert into auth.users(id,email) values($1,$2)', [id(n), n + '@x.test'])
    await db.query(
      `insert into public.managed_accounts(user_id,username,display_name,role,active,must_change_password)
       values($1,$2,$3,$4,true,false) on conflict(user_id) do update set role=excluded.role,active=true,must_change_password=false`,
      [id(n), 'conta' + n, 'Conta ' + n, n === MASTER || n === OUTSIDER ? 'master' : 'player']
    )
  }
  await db.query("insert into public.campaigns(id,owner_id,name) values($1,$2,'Teste'),($3,$4,'Outra')", [
    id(100),
    id(MASTER),
    id(101),
    id(OUTSIDER),
  ])
  await db.query('insert into public.campaign_members(campaign_id,user_id) values($1,$2),($1,$3)', [
    id(100),
    id(ANA),
    id(BRUNO),
  ])
  await db.query(
    `insert into public.campaign_characters(id,campaign_id,owner_id,kind,name) values
     ($1,$5,$3,'player_character','Ana'),($2,$5,$4,'player_character','Bruno')`,
    [id(20), id(21), id(ANA), id(BRUNO), id(100)]
  )
  await db.query(
    `insert into public.tabletop_scenes(id,campaign_id,name,status,visibility,width,height) values
     ($1,$2,'Hospital (teste)','active','campaign',$3,$4)`,
    [id(30), id(100), W, H]
  )
  // Ana fora do hospital, Bruno no corredor (dentro do hospital, fora do quarto).
  await db.query(
    `insert into public.tabletop_tokens(id,scene_id,campaign_character_id,display_name,x,y) values
     ($1,$3,$4,'Ana',$6,$7),($2,$3,$5,'Bruno',$8,$9)`,
    [id(40), id(41), id(30), id(20), id(21), 1080 / W, 580 / H, 400 / W, 600 / H]
  )
  let counter = 5000
  const next = () => id(++counter)
  const call = async (n, sql, args = []) => {
    await as(n)
    return (await one(`select ${sql} r`, args)).r
  }
  const rooms = n => call(n, 'public.read_tabletop_rooms($1)', [id(30)])
  const publish = (expected, spec = {}) =>
    call(MASTER, 'public.publish_tabletop_vision($1,$2,$3)', [id(30), expected, JSON.stringify({...SPEC, ...spec})])
  const door = (open, name) => call(MASTER, 'public.set_tabletop_door($1,$2,$3,null)', [id(30), name, open])
  const move = async (n, token, [x, y]) => {
    await db.exec('reset role')
    const {revision} = await one('select revision from public.tabletop_tokens where id=$1', [token])
    return call(n, '(public.move_tabletop_token($1,$2,$3,$4,$5)).x', [token, x / W, y / H, revision, next()])
  }
  return {db, call, rooms, publish, door, move}
}

const denied = {code: '42501'}

test('salas: porta obrigatória, leitura em Livre e movimento bloqueado', async () => {
  const {db, call, rooms, publish, door, move} = await fixture()
  try {
    assert.deepEqual(await rooms(ANA), [])
    // Sala sem porta não publica.
    await assert.rejects(publish(0, {walls: HOSPITAL.filter(item => item.kind !== 'door')}), {
      code: '22023',
      message: /porta/,
    })
    await assert.rejects(publish(0, {walls: [{...LOOSE, room: 'nome inválido!'}]}), {code: '22023'})
    assert.deepEqual(await publish(0), {revision: 1})

    // Em Livre o jogador não recebe paredes, mas recebe as salas e as portas delas (desde 20270101120000).
    const free = await call(ANA, 'public.read_tabletop_vision($1)', [id(30)])
    assert.deepEqual(Object.keys(free).sort(), [
      'aligned',
      'asked',
      'doors',
      'height',
      'mode',
      'reach',
      'revision',
      'scene_id',
      'signal',
      'width',
    ])
    assert.deepEqual(free.doors.map(door => door.id).sort(), ['hd', 'qd'])
    const list = await rooms(ANA)
    const rect = (room, [x1, y1, x2, y2], doors) => ({
      id: room,
      points: [
        [x1, y1],
        [x2, y1],
        [x2, y2],
        [x1, y2],
      ],
      rect: [x1, y1, x2, y2],
      closed: true,
      group: room,
      doors,
    })
    assert.deepEqual(list, [
      rect('hosp', [200, 200, 1000, 700], [[640, 700, 560, 700]]),
      rect('quarto', [600, 200, 1000, 450], [[840, 450, 760, 450]]),
    ])
    await assert.rejects(rooms(OUTSIDER), denied)
    // O mestre recebe o nome também, e monta a mesma lista a partir das paredes completas.
    assert.deepEqual(
      await rooms(MASTER),
      list.map(room => ({...room, name: ''}))
    )
    const master = await call(MASTER, 'public.read_tabletop_vision($1)', [id(30)])
    assert.deepEqual(
      publishedRooms(master).map(({doorIds, name, ...room}) => room),
      list
    )

    // Ana não entra no hospital fechado. Bruno anda no corredor, mas não sai nem entra no quarto.
    await assert.rejects(move(ANA, id(40), [500, 500]), {code: '42501', message: 'Sala fechada'})
    assert.ok(roomBlocks(list, [1080, 580], [500, 500]))
    await move(BRUNO, id(41), [300, 300])
    await assert.rejects(move(BRUNO, id(41), [1100, 800]), denied)
    await assert.rejects(move(BRUNO, id(41), [800, 300]), denied)
    assert.deepEqual(
      hiddenRooms(list, [[300, 300]]).map(room => room.id),
      ['quarto']
    )
    assert.deepEqual(
      hiddenRooms(list, [[1080, 580]]).map(room => room.id),
      ['hosp', 'quarto']
    )

    // Porta do hospital aberta: Ana entra, mas o quarto continua fechado.
    await door(true, 'hd')
    assert.deepEqual(
      (await rooms(BRUNO)).map(room => room.closed),
      [false, true]
    )
    await move(ANA, id(40), [500, 500])
    await assert.rejects(move(ANA, id(40), [800, 300]), denied)

    // O mestre leva quem quiser para dentro, e o jogador anda dentro do quarto fechado.
    await move(MASTER, id(40), [800, 300])
    await move(ANA, id(40), [900, 400])
    await assert.rejects(move(ANA, id(40), [500, 500]), denied)

    // Colocar token dentro de sala fechada também é recusado ao jogador.
    // (Testa o gatilho direto: o papel fica com o dono do banco e só a conta é a de Bruno.)
    await door(false, 'hd')
    await db.exec(`reset role;select set_config('request.jwt.claim.sub','${id(BRUNO)}',false)`)
    await db.query('delete from public.tabletop_tokens where id=$1', [id(41)])
    const add = (x, y) =>
      db.query(
        `insert into public.tabletop_tokens(scene_id,campaign_character_id,display_name,x,y)
         values($1,$2,'Bruno 2',$3,$4)`,
        [id(30), id(21), x / W, y / H]
      )
    await assert.rejects(add(300, 300), {message: 'Sala fechada'})
    await add(1200, 800)

    // Porta secreta: some da lista, mas conta para a sala estar fechada.
    await db.exec('reset role')
    const secret = HOSPITAL.map(item => (item.id === 'hd' ? {...item, secret: true} : item))
    assert.deepEqual(await publish(1, {walls: [...secret, ...QUARTO]}), {revision: 2})
    const hidden = (await rooms(ANA))[0]
    assert.deepEqual([hidden.closed, hidden.doors], [true, []])
  } finally {
    await db.close()
  }
})

// Planta em L: o quadrado de 200 a 800 sem o canto de baixo à direita (500..800 x 500..800), com
// a porta na parede de dentro do L. A cozinha é marcada pelo clique; o canto de fora fica livre.
const L_WALLS = [
  {id: 'l1', a: [200, 200], b: [800, 200], kind: 'wall'},
  {id: 'l2', a: [800, 200], b: [800, 500], kind: 'wall'},
  {id: 'l3', a: [800, 500], b: [560, 500], kind: 'wall'},
  {id: 'ld', a: [560, 500], b: [500, 500], kind: 'door'},
  {id: 'l4', a: [500, 500], b: [500, 800], kind: 'wall'},
  {id: 'l5', a: [500, 800], b: [200, 800], kind: 'wall'},
  {id: 'l6', a: [200, 800], b: [200, 200], kind: 'wall'},
]

test('salas de qualquer formato: marcar pelo clique, nome só do mestre e o canto do L livre', async () => {
  const {db, rooms, publish, door, move} = await fixture()
  try {
    const points = enclosureAt(L_WALLS, [300, 300])
    assert.equal(points.length, 6)
    const cozinha = {id: 'cozinha-1', name: ' Cozinha ', points}
    const base = {walls: L_WALLS, rooms: [cozinha]}

    // Sem porta na borda, com id ruim, fora do mapa ou repetida: recusa.
    await assert.rejects(publish(0, {...base, walls: L_WALLS.filter(wall => wall.kind !== 'door')}), {
      code: '22023',
      message: /Cozinha.*porta/,
    })
    for (const bad of [
      {...cozinha, id: 'ruim!'},
      {...cozinha, points: points.slice(0, 2)},
      {...cozinha, points: [...points.slice(1), [W + 5, 10]]},
      {...cozinha, name: 7},
    ])
      await assert.rejects(publish(0, {...base, rooms: [bad]}), {code: '22023'})
    await assert.rejects(publish(0, {...base, rooms: [cozinha, cozinha]}), {code: '22023'})
    assert.deepEqual(await publish(0, base), {revision: 1})

    const [mine] = await rooms(MASTER)
    assert.deepEqual(
      [mine.name, mine.closed, mine.doors, mine.rect],
      ['Cozinha', true, [[560, 500, 500, 500]], [200, 200, 800, 800]]
    )
    const [theirs] = await rooms(ANA)
    assert.equal('name' in theirs, false)
    assert.deepEqual(theirs.points, points)
    await db.exec('reset role')
    const settings = (
      await db.query('select settings from public.tabletop_vision_revisions where scene_id=$1 and revision=1', [id(30)])
    ).rows[0].settings
    assert.equal(settings.rooms[0].name, 'Cozinha')

    // Ana (fora, 1080,580) entra no canto vazio do L, mas não na cozinha.
    await move(ANA, id(40), [700, 700])
    assert.equal(roomBlocks([theirs], [1080, 580], [700, 700]), false)
    await assert.rejects(move(ANA, id(40), [300, 700]), {code: '42501', message: 'Sala fechada'})
    await door(true, 'ld')
    await move(ANA, id(40), [300, 700])
    await door(false, 'ld')
    await assert.rejects(move(ANA, id(40), [700, 700]), denied)

    // Publicar sem a sala apaga a sala (e a área volta a ser livre).
    assert.deepEqual(await publish(1, {walls: L_WALLS, rooms: []}), {revision: 2})
    assert.deepEqual(await rooms(ANA), [])
    await move(ANA, id(40), [700, 700])

    // Reversão: a sala vai para o backup, a coluna sai e as salas antigas seguem funcionando.
    assert.deepEqual(await publish(2, base), {revision: 3})
    await db.exec('reset role')
    await db.exec(
      await readFile(new URL('../supabase/rollbacks/20261227120000_tabletop_room_areas.sql', import.meta.url), 'utf8')
    )
    const left = (
      await db.query(
        `select (select count(*)::int from vision_backup.tabletop_room_areas) b,
          (select count(*)::int from information_schema.columns where table_name='tabletop_scene_vision' and column_name='rooms') c,
          (select count(*)::int from pg_proc where proname in ('room_all','room_validate','room_contains','room_edge_distance')) f`
      )
    ).rows[0]
    assert.deepEqual(left, {b: 1, c: 0, f: 0})
    assert.deepEqual(await rooms(ANA), [])
    assert.deepEqual(await publish(3, {walls: [...HOSPITAL, ...QUARTO]}), {revision: 4})
    assert.equal((await rooms(ANA)).length, 2)
  } finally {
    await db.close()
  }
})

// Hospital com dois quartos soltos no corredor (D e E), vizinhos, com porta entre eles.
const plain = (id, a, b, kind = 'wall') => ({id, a, b, kind, secret: false})
const NESTED = [
  plain('n1', [200, 200], [1000, 200]),
  plain('n2', [1000, 200], [1000, 700]),
  plain('n3', [1000, 700], [640, 700]),
  plain('nd', [640, 700], [560, 700], 'door'),
  plain('n4', [560, 700], [200, 700]),
  plain('n5', [200, 700], [200, 200]),
  plain('d1', [300, 300], [700, 300]),
  plain('d2', [700, 300], [700, 450]),
  plain('d3', [700, 450], [620, 450]),
  plain('ed', [620, 450], [580, 450], 'door'),
  plain('d4', [580, 450], [420, 450]),
  plain('dd', [420, 450], [380, 450], 'door'),
  plain('d5', [380, 450], [300, 450]),
  plain('d6', [300, 450], [300, 300]),
  plain('m1', [500, 300], [500, 350]),
  plain('de', [500, 350], [500, 400], 'door'),
  plain('m2', [500, 400], [500, 450]),
]

test('salas dentro de sala: quartos soltos no corredor e porta entre quartos vizinhos', async () => {
  const {db, rooms, publish, door, move} = await fixture()
  try {
    const found = enclosureRoomsAt(NESTED, [800, 600])
    assert.equal(found.inner.length, 2)
    const areas = [found.points, ...found.inner].map((points, n) => ({id: 'n' + n, name: '', points}))
    const d = areas.slice(1).find(room => roomContains(room.points, 400, 380)).id
    const e = areas.slice(1).find(room => roomContains(room.points, 600, 380)).id
    assert.deepEqual(await publish(0, {walls: NESTED, rooms: areas}), {revision: 1})
    const state = async () => Object.fromEntries((await rooms(MASTER)).map(room => [room.id, room]))
    const same = async open => {
      const local = roomStates({rooms: areas, walls: NESTED, open})
      const remote = await state()
      for (const room of local)
        assert.deepEqual([remote[room.id].closed, remote[room.id].group], [room.closed, room.group])
    }

    // Porta entre D e E aberta: os dois seguem fechados para o corredor, no mesmo grupo.
    await door(true, 'de')
    let now = await state()
    assert.deepEqual([now[d].closed, now[e].closed, now[d].group === now[e].group], [true, true, true])
    assert.notEqual(now.n0.group, now[d].group)
    await same(['de'])
    await assert.rejects(move(BRUNO, id(41), [400, 380]), {code: '42501', message: 'Sala fechada'})

    // Bruno entra em D pela porta do corredor; com ela fechada, anda até E, mas não sai.
    await door(true, 'dd')
    assert.equal((await state())[d].closed, false)
    await same(['de', 'dd'])
    await move(BRUNO, id(41), [400, 380])
    await door(false, 'dd')
    await move(BRUNO, id(41), [600, 380])
    await assert.rejects(move(BRUNO, id(41), [600, 600]), {code: '42501', message: 'Sala fechada'})
    const seen = Object.values(await state())
    assert.deepEqual(
      hiddenRooms(seen, [[600, 380]]).map(room => room.id),
      []
    )
    assert.deepEqual(
      hiddenRooms(seen, [[800, 600]])
        .map(room => room.id)
        .sort(),
      [d, e].sort()
    )

    // Porta de E para o corredor aberta: o grupo abre e Bruno sai.
    await door(true, 'ed')
    await same(['de', 'ed'])
    assert.deepEqual([(await state())[d].closed, (await state())[e].closed], [false, false])
    await move(BRUNO, id(41), [600, 600])

    // Reversão: volta a regra antiga (porta entre quartos abre os dois) e some o grupo.
    await door(false, 'ed')
    await db.exec('reset role')
    await db.exec(
      await readFile(new URL('../supabase/rollbacks/20261230120000_tabletop_room_groups.sql', import.meta.url), 'utf8')
    )
    now = await state()
    assert.deepEqual([now[d].closed, 'group' in now[d]], [false, false])
  } finally {
    await db.close()
  }
})

test('Livre com salas: o jogador recebe as portas das salas e pede para abrir a da entrada', async () => {
  const {db, call, publish, move} = await fixture()
  try {
    const found = enclosureRoomsAt(NESTED, [800, 600])
    const areas = [found.points, ...found.inner].map((points, n) => ({id: 'n' + n, name: '', points}))
    const loose = plain('solta', [1100, 100], [1140, 100], 'door')
    // Sem sala, Livre não conta nada ao jogador.
    assert.deepEqual(await publish(0, {walls: [...NESTED, loose], rooms: []}), {revision: 1})
    assert.equal('doors' in (await call(ANA, 'public.read_tabletop_vision($1)', [id(30)])), false)
    assert.deepEqual(await publish(1, {walls: [...NESTED, loose], rooms: areas}), {revision: 2})
    const seen = await call(ANA, 'public.read_tabletop_vision($1)', [id(30)])
    assert.equal('walls' in seen, false)
    assert.deepEqual(seen.doors.map(door => door.id).sort(), ['dd', 'de', 'ed', 'nd'])
    assert.equal(seen.reach, 400)

    // Ana na calçada, em frente à entrada: pede a entrada; a porta do quarto, no miolo, não.
    await move(ANA, id(40), [600, 760])
    const ask = (name, n) => call(ANA, 'public.request_tabletop_door($1,$2,$3)', [id(40), name, id(n)])
    assert.deepEqual(await ask('nd', 9001), {state: 'pending'})
    await assert.rejects(ask('dd', 9002), {code: '42501'})
    await assert.rejects(ask('solta', 9003), {code: '42501'})
    assert.deepEqual((await call(ANA, 'public.read_tabletop_vision($1)', [id(30)])).asked, ['nd'])
    const local = roomStates({rooms: areas, walls: NESTED, open: []}).filter(room => room.closed)
    const hidden = hiddenRooms(local, [[600, 760]])
    assert.deepEqual(
      seen.doors.filter(door => !doorInHidden(hidden, door.line)).map(door => door.id),
      ['nd']
    )

    // Reversão: Livre volta a não mandar portas.
    await db.exec('reset role')
    await db.exec(
      await readFile(
        new URL('../supabase/rollbacks/20270101120000_tabletop_room_doors_free.sql', import.meta.url),
        'utf8'
      )
    )
    assert.equal('doors' in (await call(ANA, 'public.read_tabletop_vision($1)', [id(30)])), false)
  } finally {
    await db.close()
  }
})
