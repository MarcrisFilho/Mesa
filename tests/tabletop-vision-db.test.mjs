import test from 'node:test'
import {readFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
import {mesaDatabase, testId as id} from './helpers/mesa-database.mjs'
import {blockersOf, compileWalls, createView} from '../src/lib/tabletop-vision.js'

// Cena de teste do Bode Rouco (página 22 do plano): 1600 x 900, salão embaixo, sala em cima.
const MASTER = 1,
  ANA = 2,
  BRUNO = 3,
  OUTSIDER = 4
const W = 1600,
  H = 900
const ENVELOPE = [1148, 116]
const WALLS = [
  {id: 'w1', a: [0, 236], b: [1106, 236], kind: 'wall'},
  {id: 'porta', a: [1106, 236], b: [1149, 236], kind: 'door', secret: false},
  {id: 'w2', a: [1149, 236], b: [1600, 236], kind: 'wall'},
  {id: 'secreta', a: [300, 400], b: [300, 500], kind: 'door', secret: true},
]
const SPEC = {mode: 'dark', width: W, height: H, range: 800, aperture: 60, reach: 400, walls: WALLS}

async function fixture() {
  const db = await mesaDatabase()
  const one = async (sql, args = []) => (await db.query(sql, args)).rows[0]
  const reset = () => db.exec('reset role')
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
     ($1,$3,'Bode Rouco (teste)','active','campaign',$4,$5),($2,$3,'Reserva','prepared','master',$4,$5)`,
    [id(30), id(31), id(100), W, H]
  )
  await db.query(
    `insert into public.tabletop_tokens(id,scene_id,campaign_character_id,display_name,x,y) values
     ($1,$3,$4,'Ana',$6,$7),($2,$3,$5,'Bruno',$8,$9)`,
    [id(40), id(41), id(30), id(20), id(21), 1080 / W, 580 / H, 689 / W, 685 / H]
  )
  let counter = 5000
  const next = () => id(++counter)
  const call = async (n, sql, args = []) => {
    await as(n)
    return (await one(`select ${sql} r`, args)).r
  }
  const read = (n, scene = id(30)) => call(n, 'public.read_tabletop_vision($1)', [scene])
  const publish = (expected, spec = {}, n = MASTER) =>
    call(n, 'public.publish_tabletop_vision($1,$2,$3)', [id(30), expected, JSON.stringify({...SPEC, ...spec})])
  const door = (open, revealed = null, name = 'porta', n = MASTER) =>
    call(n, 'public.set_tabletop_door($1,$2,$3,$4)', [id(30), name, open, revealed])
  const light = (n, token, enabled, direction) =>
    call(n, 'public.set_tabletop_light($1,$2,$3)', [token, enabled, direction])
  const ask = (n, token, name = 'porta', action = next()) =>
    call(n, 'public.request_tabletop_door($1,$2,$3)', [token, name, action])
  const ping = (n, token, [x, y], action = next()) =>
    call(n, 'public.send_tabletop_signal($1,$2,$3,$4,$5)', [id(30), token, x / W, y / H, action])
  const noise = (n, [x, y], text, action = next()) =>
    call(n, 'public.send_tabletop_noise($1,$2,$3,$4,$5)', [id(30), x / W, y / H, text, action])
  // O que chega a cada pessoa pelo Realtime, que respeita a mesma RLS.
  const notices = async n => {
    await as(n)
    return (await db.query('select kind,payload from public.tabletop_vision_notices order by created_at')).rows
  }
  const clear = async () => {
    await reset()
    await db.exec('delete from public.tabletop_vision_notices;delete from private.tabletop_vision_actions')
  }
  const signals = async n => {
    await as(n)
    return (await db.query('select master,revision::int from public.tabletop_vision_signals')).rows
  }
  return {db, one, reset, as, next, call, read, publish, door, light, ask, ping, noise, notices, clear, signals}
}

const denied = {code: '42501'}
const invalid = {code: '22023'}

test('visão: cena antiga é Livre, acesso e publicação por revisão', async () => {
  const {db, read, publish, call, as, signals, reset} = await fixture()
  try {
    assert.deepEqual(await read(ANA), {scene_id: id(30), mode: 'free', signal: 0, width: W, height: H})
    assert.equal((await read(MASTER)).revision, 0)
    await assert.rejects(read(OUTSIDER), denied)
    await assert.rejects(read(ANA, id(31)), denied)
    await assert.rejects(publish(0, {}, ANA), denied)
    await assert.rejects(publish(0, {}, OUTSIDER), denied)

    // Paredes prontas em Livre não são contadas ao jogador.
    assert.deepEqual(await publish(0, {mode: 'free'}), {revision: 1})
    assert.deepEqual(Object.keys(await read(ANA)).sort(), ['height', 'mode', 'scene_id', 'signal', 'width'])
    await assert.rejects(publish(0), {code: '40001'})
    assert.deepEqual(await publish(1), {revision: 2})
    const again = await call(MASTER, 'public.read_tabletop_vision($1,2)', [id(30)])
    assert.equal(again.walls, undefined)
    assert.deepEqual(again.open, [])
    assert.equal((await call(MASTER, 'public.read_tabletop_vision($1,1)', [id(30)])).walls.length, 4)

    const player = await read(ANA)
    assert.equal(player.mode, 'dark')
    assert.deepEqual(player.doors, [{id: 'porta', line: [1106, 236, 1149, 236], open: false}])
    // A porta secreta chega como parede comum, sem identificação nenhuma.
    assert.deepEqual(player.walls[2], [300, 400, 300, 500])
    assert.equal(JSON.stringify(player).includes('secret'), false)

    for (const [wrong, why] of [
      [{walls: [{...WALLS[0], a: [-1, 0]}]}, 'fora'],
      [{walls: [WALLS[0], WALLS[0]]}, 'repetida'],
      [{walls: [{...WALLS[0], b: WALLS[0].a}]}, 'nula'],
      [{walls: [{...WALLS[0], a: ['1', 2]}]}, 'texto'],
      [{walls: Array.from({length: 801}, (_, i) => ({...WALLS[0], id: 'x' + i}))}, 'limite'],
      [{walls: null}, 'sem lista'],
      [{width: 1601}, 'tamanho'],
      [{aperture: 5}, 'abertura'],
      [{range: '800'}, 'alcance'],
      [{mode: 'noite'}, 'modo'],
    ])
      await assert.rejects(publish(2, wrong), invalid, why)

    // Tabelas fechadas para leitura e escrita direta, inclusive para o mestre.
    for (const n of [MASTER, ANA]) {
      await as(n)
      for (const table of [
        'tabletop_scene_vision',
        'tabletop_vision_revisions',
        'tabletop_token_lights',
        'tabletop_door_requests',
      ])
        await assert.rejects(db.query(`select * from public.${table}`), denied)
      await assert.rejects(
        db.query('insert into public.tabletop_vision_signals(scene_id,master) values($1,true)', [id(30)]),
        denied
      )
      await assert.rejects(db.query('select private.vision_sees($1,1,1)', [id(40)]), denied)
    }
    await db.exec('reset role;set role anon')
    await assert.rejects(db.query('select public.read_tabletop_vision($1)', [id(30)]), denied)

    // Cada lado só enxerga a própria campainha.
    assert.deepEqual(
      (await signals(MASTER)).map(row => row.master),
      [true]
    )
    assert.deepEqual(
      (await signals(ANA)).map(row => row.master),
      [false]
    )
    assert.deepEqual(await signals(OUTSIDER), [])

    // Histórico e restauração: vira revisão nova e mantém o modo em uso.
    await publish(2, {walls: [WALLS[0]], mode: 'clear'})
    await assert.rejects(call(ANA, 'public.restore_tabletop_vision($1,2,3)', [id(30)]), denied)
    await assert.rejects(call(MASTER, 'public.restore_tabletop_vision($1,2,2)', [id(30)]), {code: '40001'})
    assert.deepEqual(await call(MASTER, 'public.restore_tabletop_vision($1,2,3)', [id(30)]), {revision: 4})
    const restored = await read(MASTER)
    assert.equal(restored.walls.length, 4)
    assert.equal(restored.mode, 'clear')
    await as(MASTER)
    const history = (await db.query('select * from public.read_tabletop_vision_history($1)', [id(30)])).rows
    assert.deepEqual(
      history.map(row => [row.revision, row.walls, row.doors, row.author]),
      [
        [4, 2, 2, 'Conta 1'],
        [3, 1, 0, 'Conta 1'],
        [2, 2, 2, 'Conta 1'],
        [1, 2, 2, 'Conta 1'],
      ]
    )
    await as(ANA)
    await assert.rejects(db.query('select * from public.read_tabletop_vision_history($1)', [id(30)]), denied)
    for (let i = 4; i < 26; i++) await publish(i)
    await reset()
    assert.equal((await db.query('select count(*)::int n from public.tabletop_vision_revisions')).rows[0].n, 20)

    // Trocar o mapa cobre os jogadores até o mestre publicar de novo.
    const before = (await read(ANA)).signal
    await reset()
    await db.query('update public.tabletop_scenes set width=1700 where id=$1', [id(30)])
    const moved = await read(ANA)
    assert.equal(moved.aligned, false)
    assert.equal(moved.walls, undefined)
    assert.equal(moved.signal, before + 1)
  } finally {
    await db.close()
  }
})

test('visão: Bode Rouco, portas, lanterna, pedidos e sinais', async () => {
  const {db, publish, read, door, light, ask, ping, notices, clear, signals, call, next, reset, one} = await fixture()
  try {
    await publish(0)
    const sees = async (token, [x, y]) => {
      await reset()
      return (await one('select private.vision_sees($1,$2,$3) r', [token, x, y])).r
    }
    const toEnvelope = 278.3
    await light(ANA, id(40), true, toEnvelope)
    await light(BRUNO, id(41), true, (Math.atan2(116 - 685, 1148 - 689) * 180) / Math.PI)
    // Porta fechada: ninguém vê.
    assert.equal(await sees(id(40), ENVELOPE), false)
    assert.equal(await sees(id(41), ENVELOPE), false)

    // Só o dono ou o mestre mexem na lanterna. A mira de um não avisa os outros jogadores.
    await assert.rejects(light(BRUNO, id(40), false, 0), denied)
    await assert.rejects(light(ANA, id(40), true, 'NaN'), invalid)
    const quiet = await signals(BRUNO)
    assert.deepEqual(await light(ANA, id(40), true, -81.7), {enabled: true, direction: 278.3})
    assert.deepEqual(await light(ANA, id(40), true, 359.98), {enabled: true, direction: 0})
    assert.deepEqual(await signals(BRUNO), quiet)
    // A leitura traz a lanterna dos outros jogadores: no Escuro, a luz de um ajuda o outro.
    assert.deepEqual((await read(BRUNO)).lights[id(40)], {enabled: true, direction: 0})
    assert.deepEqual((await read(ANA)).lights[id(40)], {enabled: true, direction: 0})
    await light(ANA, id(40), true, toEnvelope)

    // Pedido: perto e visível para Ana; fora do alcance ou do cone recusa igual para todos.
    await assert.rejects(ask(ANA, id(40), 'secreta'), {...denied, message: 'Porta indisponível'})
    await assert.rejects(ask(ANA, id(40), 'nao-existe'), {...denied, message: 'Porta indisponível'})
    await assert.rejects(ask(BRUNO, id(41)), {...denied, message: 'Porta indisponível'})
    await assert.rejects(ask(BRUNO, id(40)), denied)
    const first = next()
    assert.deepEqual(await ask(ANA, id(40), 'porta', first), {state: 'pending'})
    assert.equal((await ask(ANA, id(40), 'porta', first)).repeated, true)
    assert.equal((await ask(ANA, id(40))).state, 'pending')
    assert.deepEqual((await read(ANA)).asked, ['porta'])
    assert.deepEqual((await read(BRUNO)).asked, [])
    assert.deepEqual((await read(MASTER)).requests, [{id: first, door: 'porta', name: 'Ana'}])
    // Pedir não abre.
    assert.equal((await read(ANA)).doors[0].open, false)

    const decide = (n, request, accept) => call(n, 'public.decide_tabletop_door($1,$2)', [request, accept])
    await assert.rejects(decide(ANA, first, true), denied)
    assert.deepEqual(await decide(MASTER, first, false), {state: 'denied'})
    assert.deepEqual(await decide(MASTER, first, true), {state: 'denied', repeated: true})
    assert.equal((await read(ANA)).doors[0].open, false)
    await clear()
    const second = next()
    await ask(ANA, id(40), 'porta', second)
    assert.deepEqual(await decide(MASTER, second, true), {state: 'accepted'})
    assert.deepEqual(await notices(ANA), [{kind: 'door', payload: {accepted: true}}])
    assert.deepEqual(await notices(BRUNO), [])

    // Aberta: só Ana vê. Virada para o balcão, Ana perde a pista.
    assert.equal((await read(ANA)).doors[0].open, true)
    assert.equal(await sees(id(40), ENVELOPE), true)
    assert.equal(await sees(id(41), ENVELOPE), false)

    // Sinal no envelope: Ana pode, Bruno não recebe; o mestre recebe.
    await clear()
    const action = next()
    await ping(ANA, id(40), ENVELOPE, action)
    await ping(ANA, id(40), ENVELOPE, action)
    assert.equal((await notices(MASTER)).length, 1)
    assert.deepEqual(await notices(BRUNO), [])
    await assert.rejects(ping(ANA, id(40), ENVELOPE), {code: '54000'})
    await assert.rejects(ping(BRUNO, id(41), ENVELOPE), {...denied, message: 'Sinal indisponível'})
    await assert.rejects(ping(BRUNO, id(40), ENVELOPE), denied)
    await assert.rejects(ping(OUTSIDER, null, ENVELOPE), denied)
    // Ponto que os dois enxergam chega a Bruno.
    await light(BRUNO, id(41), true, 0)
    await light(ANA, id(40), true, 180)
    await clear()
    await ping(ANA, id(40), [900, 620])
    assert.equal((await notices(BRUNO))[0].payload.name, 'Conta 2')
    // Bruno vira para o outro lado, mas o ponto segue na luz de Ana e ele tem linha de visão.
    await light(BRUNO, id(41), true, 180)
    await clear()
    await ping(ANA, id(40), [900, 620])
    assert.equal((await notices(BRUNO)).length, 1)
    // O mestre aponta para o envelope e só quem enxerga recebe.
    await light(ANA, id(40), true, toEnvelope)
    await clear()
    await ping(MASTER, null, ENVELOPE)
    assert.equal((await notices(ANA)).length, 1)
    assert.deepEqual(await notices(BRUNO), [])
    assert.deepEqual(await notices(MASTER), [])

    await light(ANA, id(40), true, 100)
    assert.equal(await sees(id(40), ENVELOPE), false)
    await light(ANA, id(40), false, toEnvelope)
    // Sem luz, só o círculo pequeno em volta (90 px nesta cena).
    assert.equal(await sees(id(40), [1080, 570]), true)
    assert.equal(await sees(id(40), [1080, 460]), false)

    // Porta aberta continua aberta depois de editar o resto e fecha sem alternar por engano.
    await publish(1, {walls: [...WALLS, {id: 'w9', a: [10, 10], b: [50, 10], kind: 'wall'}]})
    assert.equal((await read(ANA)).doors[0].open, true)
    const steady = (await read(ANA)).signal
    await door(true)
    assert.equal((await read(ANA)).signal, steady)
    await door(false)
    assert.equal((await read(ANA)).doors[0].open, false)
    await assert.rejects(door(true, null, 'porta', ANA), denied)
    // Secreta revelada passa a ser porta. Secreta aberta e não revelada some das paredes, sem rótulo.
    await door(true, null, 'secreta')
    assert.deepEqual(
      (await read(BRUNO)).doors.map(d => d.id),
      ['porta']
    )
    assert.equal(
      (await read(BRUNO)).walls.some(line => line[0] === 300),
      false
    )
    await door(false, true, 'secreta')
    assert.deepEqual(
      (await read(BRUNO)).doors.map(d => d.id),
      ['porta', 'secreta']
    )
    // Sinais desligados pelo mestre.
    await call(MASTER, 'public.set_tabletop_vision_live($1,null,false)', [id(30)])
    await light(ANA, id(40), true, 180)
    await clear()
    await assert.rejects(ping(ANA, id(40), [900, 620]), denied)
    await assert.rejects(call(ANA, "public.set_tabletop_vision_live($1,'free',null)", [id(30)]), denied)
  } finally {
    await db.close()
  }
})

test('visão: ruído sem origem, ocultação manual e acesso retirado', async () => {
  const {db, publish, read, door, light, ping, noise, ask, notices, clear, call, reset} = await fixture()
  try {
    await publish(0, {mode: 'clear'})
    await door(true)
    await assert.rejects(noise(ANA, [10, 10], 'Passos'), denied)
    await assert.rejects(noise(MASTER, [10, 10], '   '), invalid)
    await noise(MASTER, [1080, 100], 'Algo arranha a madeira')
    assert.deepEqual(await notices(ANA), [{kind: 'noise', payload: {text: 'Algo arranha a madeira', sector: 6}}])
    assert.deepEqual(await notices(BRUNO), [{kind: 'noise', payload: {text: 'Algo arranha a madeira', sector: 7}}])
    await clear()
    await noise(MASTER, [1090, 590], 'Respiração')
    assert.equal((await notices(ANA))[0].payload.sector, 'near')
    assert.equal((await notices(BRUNO))[0].payload.sector, 0)
    assert.equal(JSON.stringify(await notices(ANA)).includes('0.6'), false)

    // Ocultação manual vence a visão: ponto coberto não aceita sinal nem chega a ninguém.
    await clear()
    await ping(ANA, id(40), [900, 620])
    assert.equal((await notices(BRUNO)).length, 1)
    await clear()
    const cover = {x: 800 / W, y: 560 / H, width: 200 / W, height: 120 / H, hidden: true}
    await call(MASTER, 'public.save_tabletop_fog_area($1,$2,$3,0)', [id(30), id(900), JSON.stringify(cover)])
    await assert.rejects(ping(ANA, id(40), [900, 620]), denied)
    await ping(MASTER, null, [900, 620])
    assert.deepEqual(await notices(BRUNO), [])
    // Marcador coberto pelo mestre perde lanterna, pedido e sinal.
    await call(MASTER, 'public.save_tabletop_fog_area($1,$2,$3,1)', [
      id(30),
      id(901),
      JSON.stringify({x: 1000 / W, y: 500 / H, width: 200 / W, height: 200 / H, hidden: true}),
    ])
    await assert.rejects(light(ANA, id(40), true, 10), denied)
    await assert.rejects(ask(ANA, id(40)), denied)
    await assert.rejects(ping(ANA, id(40), [1080, 400]), denied)

    // Saiu da campanha: não lê, não recebe, não age.
    await reset()
    await db.query('delete from public.campaign_members where user_id=$1', [id(BRUNO)])
    await assert.rejects(read(BRUNO), denied)
    await assert.rejects(light(BRUNO, id(41), true, 0), denied)
    await clear()
    await noise(MASTER, [10, 10], 'Porta bate')
    assert.deepEqual(await notices(BRUNO), [])
    assert.equal((await notices(ANA)).length, 1)
  } finally {
    await db.close()
  }
})

test('visão: banco e navegador concordam em 600 pontos', async () => {
  const {db, publish, light, read, reset, one, door} = await fixture()
  try {
    const walls = [...WALLS]
    let seed = 7
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    for (let i = 0; i < 40; i++)
      walls.push({
        id: 'r' + i,
        a: [Math.round(random() * W), Math.round(random() * H)],
        b: [Math.round(random() * W), Math.round(random() * H)],
        kind: i % 5 ? 'wall' : 'door',
        secret: i % 10 === 0,
      })
    await publish(0, {walls})
    await door(true, null, 'r0')
    await door(true, null, 'r5')
    let seen = 0
    for (const mode of ['clear', 'dark']) {
      await publish(mode === 'clear' ? 1 : 2, {walls, mode, aperture: 120})
      await light(ANA, id(40), true, 200)
      const record = await read(ANA)
      const view = createView({
        sceneId: id(30),
        mode,
        geo: compileWalls(blockersOf(record), W, H),
        observer: {x: 1080 / W, y: 580 / H},
        range: record.range,
        aperture: record.aperture,
        light: () => record.lights[id(40)],
        allies: [{id: id(41), x: 689 / W, y: 685 / H}],
        lightOf: token => record.lights[token] ?? {enabled: true, direction: 0},
      })
      await reset()
      for (let i = 0; i < 300; i++) {
        const x = 1080 + (random() - 0.5) * 700,
          y = 580 + (random() - 0.5) * 600
        const {r} = await one('select private.vision_sees($1,$2,$3) r', [id(40), x, y])
        assert.equal(r, view.sees(x / W, y / H), `${mode} ${x},${y}`)
        if (r) seen++
      }
    }
    assert.ok(seen > 20 && seen < 580, 'amostra com os dois resultados: ' + seen)
  } finally {
    await db.close()
  }
})

test('visão: reversão recusa cena restrita ativa e devolve o esquema anterior', async () => {
  const {db, publish, call, reset, one} = await fixture()
  try {
    await publish(0)
    const rollback = await readFile(
      new URL('../supabase/rollbacks/20261224120000_tabletop_vision.sql', import.meta.url),
      'utf8'
    )
    await reset()
    await assert.rejects(db.exec(rollback), /Claro ou Escuro/)
    await db.exec('rollback')
    await call(MASTER, "public.set_tabletop_vision_live($1,'free',null)", [id(30)])
    await reset()
    await db.exec(rollback)
    const left = await one(
      "select (select count(*)::int from pg_proc where proname like 'vision\\_%') f,(select count(*)::int from pg_class where relname like 'tabletop_vision%' and relkind='r' and relnamespace='public'::regnamespace) t,(select count(*)::int from vision_backup.tabletop_vision_revisions) b"
    )
    assert.deepEqual(left, {f: 0, t: 0, b: 1})
    assert.equal((await one('select count(*)::int n from public.tabletop_tokens')).n, 2)
    await db.query('update public.tabletop_scenes set width=1700 where id=$1', [id(30)])
  } finally {
    await db.close()
  }
})

test('visão: círculo pequeno, luz de aliado com linha de visão e reversão da parte 2', async () => {
  const {db, publish, light, reset, one} = await fixture()
  try {
    await publish(0)
    const sees = async (token, [x, y]) => {
      await reset()
      return (await one('select private.vision_sees($1,$2,$3) r', [token, x, y])).r
    }
    // Ana de luz apagada; Bruno ilumina para leste, na direção de Ana.
    await light(ANA, id(40), false, 0)
    await light(BRUNO, id(41), true, (Math.atan2(580 - 685, 1080 - 689) * 180) / Math.PI)
    assert.equal(await sees(id(40), [950, 620]), true, 'luz de Bruno, Ana enxerga o trecho')
    await light(BRUNO, id(41), false, 0)
    assert.equal(await sees(id(40), [950, 620]), false, 'tudo apagado e longe de Ana')
    assert.equal(await sees(id(40), [1040, 600]), true, 'perto de Ana')
    // Luz de Bruno do outro lado de uma parede não ajuda Ana.
    await light(BRUNO, id(41), true, -90)
    assert.equal(await sees(id(40), [689, 200]), false)

    await reset()
    await db.exec(
      await readFile(
        new URL('../supabase/rollbacks/20261225120000_tabletop_vision_allies.sql', import.meta.url),
        'utf8'
      )
    )
    assert.equal(await sees(id(40), [1040, 600]), false, 'versão anterior: sem luz, nada')
    assert.equal(
      (
        await one(
          "select to_regprocedure('private.vision_clear(public.tabletop_scene_vision,float8,float8,float8,float8)') r"
        )
      ).r,
      null
    )
  } finally {
    await db.close()
  }
})
