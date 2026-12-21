import test from 'node:test'
import assert from 'node:assert/strict'
import {mesaDatabase, testId as id} from './helpers/mesa-database.mjs'
import {hiddenRooms, publishedRooms, roomBlocks} from '../src/lib/tabletop-rooms.js'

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

    // Em Livre o jogador não recebe paredes, mas recebe as salas.
    assert.deepEqual(Object.keys(await call(ANA, 'public.read_tabletop_vision($1)', [id(30)])).sort(), [
      'height',
      'mode',
      'scene_id',
      'signal',
      'width',
    ])
    const list = await rooms(ANA)
    assert.deepEqual(list, [
      {id: 'hosp', rect: [200, 200, 1000, 700], closed: true, doors: [[640, 700, 560, 700]]},
      {id: 'quarto', rect: [600, 200, 1000, 450], closed: true, doors: [[840, 450, 760, 450]]},
    ])
    await assert.rejects(rooms(OUTSIDER), denied)
    // O mestre monta a mesma lista a partir das paredes completas.
    const master = await call(MASTER, 'public.read_tabletop_vision($1)', [id(30)])
    assert.deepEqual(publishedRooms(master), list)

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
