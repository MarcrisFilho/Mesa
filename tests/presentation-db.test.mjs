import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import test from 'node:test'
import {emptySheet} from '../src/domain/character-sheet.js'
import {blankCreature} from '../src/domain/rules/creature-sheet.js'
import {mesaDatabase, testId as id} from './helpers/mesa-database.mjs'

const [ANA, FORA, MESTRE, OUTRO, BRUNO] = [1, 2, 3, 4, 5].map(id)
const CASE = id(10),
  OTHER = id(11)
const A = id(20),
  B = id(21),
  FOREIGN = id(22)
const T = {ana: id(40), npc: id(41), segredo: id(42), b: id(43), sala: id(44)}
const LINK = {ana: id(30), bruno: id(31), bicho: id(32), chefe: id(33), oculto: id(34)}
const CENTER = {x: 0.5, y: 0.5, zoom: 1}

async function setup(t) {
  const db = await mesaDatabase()
  t.after(() => db.close())
  const sheet = (pv, pe, sanidade) => {
    const data = emptySheet()
    data.identity.nex = 5
    data.resources = {pv, pe, sanidade}
    data.modules.diario = {text: 'DIARIO-SECRETO'}
    return JSON.stringify(data)
  }
  const beast = {...blankCreature(), name: 'Zumbi'}
  beast.hp = {...beast.hp, current: 777, max: 777}
  const creature = JSON.stringify({modules: {creature_v1: beast}})
  const bar = (current, max) => ({current, max})
  const people = `insert into public.characters(id,owner_id,name,sheet_data) values
   ('${id(50)}','${ANA}','Ana','${sheet(bar(12, 12), bar(5, 5), bar(9, 10))}'),
   ('${id(51)}','${BRUNO}','Bruno','${sheet(bar(7, 20), bar(2, 5), bar(8, 10))}')`
  await db.exec(`insert into auth.users(id,email) values ('${ANA}','a@x.test'),('${FORA}','f@x.test'),
   ('${MESTRE}','m@x.test'),('${OUTRO}','o@x.test'),('${BRUNO}','b@x.test');
   insert into public.managed_accounts(user_id,username,display_name,role,active,must_change_password) values
   ('${ANA}','ana','Ana','player',true,false),('${FORA}','fora','Fora','player',true,false),
   ('${MESTRE}','mestre','Mestre','master',true,false),('${OUTRO}','outro','Outro','master',true,false),
   ('${BRUNO}','bruno','Bruno','player',true,false);
   insert into public.campaigns(id,owner_id,name) values ('${CASE}','${MESTRE}','Caso'),('${OTHER}','${OUTRO}','Outra');
   insert into public.campaign_members(campaign_id,user_id) values ('${CASE}','${ANA}'),('${CASE}','${BRUNO}'),('${OTHER}','${FORA}');
   ${people};
   insert into public.campaign_characters(id,campaign_id,owner_id,source_character_id,link_state,kind,name,sheet_data) values
   ('${LINK.ana}','${CASE}','${ANA}','${id(50)}','live','player_character','Ana','{}'),
   ('${LINK.bruno}','${CASE}','${BRUNO}','${id(51)}','live','player_character','Bruno','{}');
   insert into public.campaign_characters(id,campaign_id,kind,name,sheet_data) values
   ('${LINK.bicho}','${CASE}','creature','Zumbi','${creature}'),
   ('${LINK.chefe}','${CASE}','creature','CHEFE-SECRETO','{}'),
   ('${LINK.oculto}','${CASE}','creature','NOME-ESCONDIDO','{}');
   insert into public.tabletop_scenes(id,campaign_id,name,description,status,visibility,width,height) values
   ('${A}','${CASE}','Rodovia','NOTA-DO-MESTRE','active','campaign',1000,1000),
   ('${B}','${CASE}','Hotel','','prepared','master',1000,1000),
   ('${FOREIGN}','${OTHER}','Longe','','active','campaign',1000,1000);
   insert into public.tabletop_tokens(id,scene_id,campaign_character_id,display_name,name_visible,visibility,x,y) values
   ('${T.ana}','${A}','${LINK.ana}','Ana',true,'campaign',0.2,0.2),
   ('${T.npc}','${A}','${LINK.oculto}','Desconhecido',false,'campaign',0.8,0.2),
   ('${T.segredo}','${A}',null,'TOKEN-SECRETO',true,'master',0.3,0.3),
   ('${T.b}','${B}',null,'Porteiro',true,'campaign',0.5,0.5);`)
  const as = async (user, sql, args = [], role = 'authenticated') => {
    await db.exec(`select set_config('request.jwt.claim.sub','${user ?? ''}',false);set role ${role}`)
    try {
      return (await db.query(sql, args)).rows
    } finally {
      await db.exec('reset role')
    }
  }
  const call =
    name =>
    (user, ...args) =>
      as(user, `select public.${name}(${args.map((_, n) => '$' + (n + 1)).join(',')}) r`, args).then(rows => rows[0].r)
  const api = Object.fromEntries(
    [
      'start_presentation',
      'publish_presentation',
      'set_presentation',
      'end_presentation',
      'read_presentation',
      'read_presentation_control',
      'preview_presentation',
    ].map(name => [name.split('_presentation').join('').replace('read_control', 'control'), call(name)])
  )
  const denied = (promise, code) => assert.rejects(promise, error => (assert.equal(error.code, code), true))
  const revision = async () =>
    Number((await db.query('select revision from public.campaign_presentation_signals')).rows[0]?.revision ?? 0)
  const tokens = view => view.scene.tokens.map(token => token.id).sort()
  return {db, as, api, denied, revision, tokens}
}

test('modo presencial: só o mestre da campanha publica e lê', async t => {
  const {as, api, denied, db} = await setup(t)
  assert.deepEqual(await api.control(MESTRE, CASE), {active: false})
  assert.equal((await api.read(MESTRE, CASE)).active, false)
  const start = await api.start(MESTRE, CASE)
  assert.equal(start.active, true)
  await api.publish(MESTRE, CASE, start.control, A, CENTER)
  for (const user of [ANA, BRUNO, FORA, OUTRO]) {
    await denied(api.start(user, CASE), '42501')
    await denied(api.read(user, CASE), '42501')
    await denied(api.control(user, CASE), '42501')
    await denied(api.publish(user, CASE, 2, B, CENTER), '42501')
    await denied(api.set(user, CASE, 2, {blackout: true}), '42501')
    await denied(api.end(user, CASE), '42501')
    await denied(api.preview(user, CASE, B), '42501')
    assert.deepEqual(await as(user, 'select * from public.campaign_presentation_signals'), [])
  }
  await denied(as(null, 'select public.read_presentation($1)', [CASE], 'anon'), '42501')
  await denied(as(null, 'select * from public.campaign_presentation_signals', [], 'anon'), '42501')
  // Nem o mestre passa por fora das funções.
  await denied(as(MESTRE, 'select * from public.campaign_presentations'), '42501')
  await denied(as(MESTRE, 'update public.campaign_presentation_signals set revision=99'), '42501')
  await denied(as(MESTRE, 'select private.presentation_scene($1)', [FOREIGN]), '42501')
  // Cena de outra campanha.
  await denied(api.publish(MESTRE, CASE, 2, FOREIGN, CENTER), '42501')
  await denied(api.preview(MESTRE, CASE, FOREIGN), '42501')
  // Conta desativada perde a leitura na hora.
  await db.query('update public.managed_accounts set active=false where user_id=$1', [MESTRE])
  await denied(api.read(MESTRE, CASE), '42501')
})

test('modo presencial: preparar, publicar, congelar, tela preta e encerrar', async t => {
  const {db, api, denied, revision, tokens} = await setup(t)
  let state = await api.start(MESTRE, CASE)
  // Iniciar não publica nada, nem a cena aberta para os jogadores.
  assert.equal((await api.read(MESTRE, CASE)).scene, undefined)
  state = await api.publish(MESTRE, CASE, state.control, A, {x: 0.3, y: 2, zoom: 99})
  let view = await api.read(MESTRE, CASE)
  assert.deepEqual(view.camera, {x: 0.3, y: 1, zoom: 8})
  assert.deepEqual(tokens(view), [T.ana, T.npc])
  for (const secret of ['TOKEN-SECRETO', 'NOME-ESCONDIDO', 'NOTA-DO-MESTRE', 'DIARIO-SECRETO', 'Hotel', T.segredo])
    assert.ok(!JSON.stringify(view).includes(secret), secret)

  // Preparar a cena B e mexer em token oculto não toca a campainha da TV.
  let before = await revision()
  await db.query("update public.tabletop_tokens set x=0.6,display_name='Outro' where id=any($1)", [[T.segredo, T.b]])
  await api.preview(MESTRE, CASE, B)
  await db.query("update public.tabletop_scenes set description='mais notas' where id=$1", [A])
  assert.equal(await revision(), before)
  assert.equal((await api.read(MESTRE, CASE)).scene.id, A)

  // Revelar e esconder muda só a projeção autorizada.
  await db.query("update public.tabletop_tokens set visibility='campaign' where id=$1", [T.segredo])
  assert.equal(await revision(), before + 1)
  assert.deepEqual(tokens(await api.read(MESTRE, CASE)), [T.ana, T.npc, T.segredo])
  await db.query("update public.tabletop_tokens set visibility='master' where id=$1", [T.segredo])
  assert.equal(await revision(), before + 2)
  assert.deepEqual(tokens(await api.read(MESTRE, CASE)), [T.ana, T.npc])

  // Área coberta tira o token da resposta; área descoberta não é contada à TV.
  await db.query('insert into public.tabletop_scene_fog(scene_id,revision,areas) values($1,1,$2)', [
    A,
    {
      f1: {x: 0.7, y: 0.1, width: 0.2, height: 0.2, hidden: true},
      f2: {x: 0.1, y: 0.7, width: 0.1, height: 0.1, hidden: false},
    },
  ])
  view = await api.read(MESTRE, CASE)
  assert.deepEqual(tokens(view), [T.ana])
  assert.deepEqual(view.scene.fog, [{x: 0.7, y: 0.1, width: 0.2, height: 0.2}])
  await db.query('delete from public.tabletop_scene_fog')

  // Congelar: a cena para na TV e a mudança fica pendente até publicar.
  state = await api.set(MESTRE, CASE, state.control, {live: false})
  assert.equal(state.pending, false)
  before = await revision()
  await db.query('update public.tabletop_tokens set x=0.4 where id=$1', [T.ana])
  assert.equal(await revision(), before)
  assert.equal((await api.control(MESTRE, CASE)).pending, true)
  const where = async () => Number((await api.read(MESTRE, CASE)).scene.tokens.find(token => token.id === T.ana).x)
  assert.equal(await where(), 0.2)
  state = await api.publish(MESTRE, CASE, state.control, A, CENTER)
  assert.equal(state.pending, false)
  assert.equal(await where(), 0.4)
  state = await api.set(MESTRE, CASE, state.control, {live: true})

  // Duas janelas do mestre: a segunda, desatualizada, recebe conflito e nada muda.
  await denied(api.publish(MESTRE, CASE, state.control - 1, B, CENTER), '40001')
  assert.equal((await api.read(MESTRE, CASE)).scene.id, A)

  // Troca de cena: tudo do mesmo instante.
  state = await api.publish(MESTRE, CASE, state.control, B, {x: 0.1, y: 0.2, zoom: 2})
  view = await api.read(MESTRE, CASE)
  assert.deepEqual([view.scene.id, view.camera.zoom, tokens(view)], [B, 2, [T.b]])

  // Tela preta: nada da cena na resposta.
  state = await api.set(MESTRE, CASE, state.control, {blackout: true})
  view = await api.read(MESTRE, CASE)
  assert.deepEqual(Object.keys(view).sort(), ['active', 'blackout', 'expires_at', 'revision', 'session'])
  state = await api.set(MESTRE, CASE, state.control, {blackout: false})
  assert.equal((await api.read(MESTRE, CASE)).scene.id, B)

  for (const bad of [{scene_id: A}, {live: 'sim'}, {camera: {x: 1}}, {hud: {style: 'tudo', off: []}}, [], null])
    await denied(api.set(MESTRE, CASE, state.control, bad && JSON.stringify(bad)), '22023')

  // Apagar a cena no ar volta para a espera.
  await db.query('delete from public.tabletop_scenes where id=$1', [B])
  assert.equal((await api.read(MESTRE, CASE)).scene, undefined)
  state = await api.control(MESTRE, CASE)
  state = await api.publish(MESTRE, CASE, state.control, A, CENTER)

  // Encerrar e vencer cortam a leitura; reabrir começa sem nada publicado.
  before = await revision()
  await api.end(MESTRE, CASE)
  assert.ok((await revision()) > before)
  assert.equal((await api.read(MESTRE, CASE)).active, false)
  await denied(api.publish(MESTRE, CASE, state.control, A, CENTER), 'P0002')
  before = await revision()
  await db.query('update public.tabletop_tokens set x=0.5 where id=$1', [T.ana])
  assert.equal(await revision(), before, 'sem sessão, nenhum aviso')
  const again = await api.start(MESTRE, CASE)
  assert.notEqual(again.session, state.session)
  assert.equal(again.scene_id, null)
  await db.query("update public.campaign_presentations set expires_at=now()-interval '1 second'")
  assert.equal((await api.read(MESTRE, CASE)).active, false)
})

test('modo presencial: HUD, combate e rolagens só com o que é público', async t => {
  const {db, api, revision} = await setup(t)
  let state = await api.start(MESTRE, CASE)
  state = await api.publish(MESTRE, CASE, state.control, A, CENTER)
  const read = () => api.read(MESTRE, CASE)
  assert.deepEqual(
    (await read()).hud.map(item => [item.name, item.pv, 'pe' in item, 'san' in item]),
    [
      ['Ana', [12, 12], false, false],
      ['Bruno', [7, 20], false, false],
    ]
  )
  let before = await revision()
  await db.query(
    "update public.characters set sheet_data=jsonb_set(sheet_data,'{resources,pv,current}','4') where id=$1",
    [id(50)]
  )
  assert.equal(await revision(), before + 1)
  assert.deepEqual((await read()).hud[0].pv, [4, 12])
  before = await revision()
  await db.query(
    'update public.characters set sheet_data=jsonb_set(sheet_data,\'{modules,diario}\',\'{"text":"outra"}\') where id=$1',
    [id(50)]
  )
  assert.equal(await revision(), before, 'anotação da ficha não avisa a TV')
  const hud = {...state.hud, pe: true, off: [LINK.bruno]}
  state = await api.set(MESTRE, CASE, state.control, {hud})
  assert.deepEqual(
    (await read()).hud.map(item => [item.name, item.pe]),
    [['Ana', [5, 5]]]
  )

  // Combate: turno do inimigo oculto não aparece, nem o nome, nem o PV de ninguém do outro lado.
  await db.exec(`insert into public.campaign_encounters(id,campaign_id,title,combat_v2,status,round_number,turn_index,created_by)
    values('${id(60)}','${CASE}','EMBOSCADA-SECRETA',true,'active',2,1,'${MESTRE}');`)
  await db.exec(`insert into public.encounter_teams(id,encounter_id,position,name,color) values('${id(61)}','${id(60)}',1,'A','#aa3333');
   insert into public.encounter_participants(id,encounter_id,campaign_character_id,display_name,kind,visibility,turn_order,team_id,instance_number,instance_pv_current,instance_pv_max) values
   ('${id(70)}','${id(60)}','${LINK.ana}','Ana','player_character','campaign',0,'${id(61)}',null,null,null),
   ('${id(71)}','${id(60)}','${LINK.chefe}','CHEFE-SECRETO','creature','master',1,'${id(61)}',1,666,666),
   ('${id(72)}','${id(60)}','${LINK.bicho}','Zumbi','creature','campaign',2,'${id(61)}',1,777,777);
   insert into public.encounter_live_cards(participant_id,encounter_id,campaign_id,card) values
   ('${id(72)}','${id(60)}','${CASE}','{"name":"Zumbi","pv_current":777,"pv_max":777}') on conflict do nothing;`)
  let view = await read()
  assert.deepEqual(view.combat, {
    round: 2,
    order: [
      {name: 'Ana', player: true, turn: false},
      {name: 'Zumbi', player: false, turn: false},
    ],
  })
  for (const secret of ['CHEFE-SECRETO', 'EMBOSCADA-SECRETA', '666', '777'])
    assert.ok(!JSON.stringify(view).includes(secret), secret)
  before = await revision()
  await db.query('update public.campaign_encounters set turn_index=2 where id=$1', [id(60)])
  assert.ok((await revision()) > before)
  assert.equal((await read()).combat.order[1].turn, true)

  // Rolagem do mestre nunca vai; a pública do jogador vai.
  const roll = (n, actor, visibility, total) =>
    db.query(
      `insert into public.dice_rolls(id,actor_id,command_id,request_hash,campaign_character_id,campaign_id,visibility,action_type,name,result)
       values($1,$2,$1,repeat('a',64),$3,$4,$5,'skill','Percepção',$6)`,
      [id(n), actor, LINK.ana, CASE, visibility, {name: 'Percepção', total, dice: [total]}]
    )
  before = await revision()
  await roll(80, MESTRE, 'campaign', 31)
  await roll(81, ANA, 'master', 32)
  assert.equal(await revision(), before)
  assert.equal((await read()).roll, null)
  await roll(82, ANA, 'campaign', 18)
  assert.equal(await revision(), before + 1)
  assert.deepEqual((await read()).roll, {id: id(82), who: 'Ana', name: 'Percepção', total: 18})
  await api.set(MESTRE, CASE, state.control, {hud: {...hud, rolls: false, combat: false, style: 'none'}})
  view = await read()
  assert.deepEqual([view.roll, view.combat, view.hud], [null, null, []])
})

test('modo presencial: visão coletiva, salas fechadas e reversão', async t => {
  const {db, api, tokens} = await setup(t)
  let state = await api.start(MESTRE, CASE)
  state = await api.publish(MESTRE, CASE, state.control, A, CENTER)
  const wall = (n, a, b, kind = 'wall', secret = false) => ({id: n, a, b, kind, ...(kind === 'door' ? {secret} : {})})
  // Parede vertical no meio, com porta secreta. Uma sala fechada no canto de baixo.
  const walls = [
    wall('w1', [500, 0], [500, 100]),
    wall('passagem-secreta', [500, 100], [500, 200], 'door', true),
    wall('w2', [500, 200], [500, 1000]),
    wall('s1', [100, 600], [300, 600]),
    wall('s2', [300, 600], [300, 800]),
    wall('s3', [300, 800], [100, 800]),
    wall('porta-sala', [100, 800], [100, 600], 'door'),
    wall('miolo', [150, 700], [250, 700]),
  ]
  const rooms = [
    {
      id: 'sala',
      name: 'COFRE-SECRETO',
      doors: ['porta-sala'],
      points: [
        [100, 600],
        [300, 600],
        [300, 800],
        [100, 800],
      ],
    },
  ]
  await db.query(
    `insert into public.tabletop_scene_vision(scene_id,mode,width,height,range_px,aperture,reach_px,walls,rooms)
     values($1,'clear',1000,1000,450,60,250,$2,$3)`,
    [A, JSON.stringify(walls), JSON.stringify(rooms)]
  )
  await db.query(
    "insert into public.tabletop_tokens(id,scene_id,display_name,name_visible,visibility,x,y) values($1,$2,'Refém',true,'campaign',0.2,0.65)",
    [T.sala, A]
  )
  let view = await api.read(MESTRE, CASE)
  assert.deepEqual(tokens(view), [T.ana], 'atrás da parede e dentro da sala não vão')
  assert.equal(view.scene.rooms.length, 1)
  assert.equal(view.scene.walls.length, 7, 'o miolo da sala oculta fica de fora')
  for (const secret of ['COFRE', 'secreta', 'door', 'porta', 'secret', 'Refém'])
    assert.ok(!JSON.stringify(view).includes(secret), secret)

  await db.query(
    "update public.tabletop_scene_vision set open_doors='{passagem-secreta,porta-sala}' where scene_id=$1",
    [A]
  )
  await db.query('update public.tabletop_tokens set y=0.15,x=0.4 where id=$1', [T.ana])
  view = await api.read(MESTRE, CASE)
  assert.ok(tokens(view).includes(T.npc), 'porta aberta mostra quem está atrás')
  assert.deepEqual(view.scene.rooms, [])

  // Escuro: só o que alguma lanterna alcança.
  await db.query("update public.tabletop_scene_vision set mode='dark' where scene_id=$1", [A])
  await db.query('insert into public.tabletop_token_lights(token_id,enabled,direction) values($1,true,0)', [T.ana])
  assert.ok(tokens(await api.read(MESTRE, CASE)).includes(T.npc))
  await db.query('update public.tabletop_token_lights set direction=180')
  assert.deepEqual(tokens(await api.read(MESTRE, CASE)), [T.ana])

  // Ninguém em cena: coberta e sem tokens.
  await db.query("update public.tabletop_tokens set visibility='master' where id=$1", [T.ana])
  view = await api.read(MESTRE, CASE)
  assert.deepEqual([view.scene.covered, view.scene.tokens, view.scene.walls], ['no-token', [], undefined])

  // Em Livre, a sala fechada continua escondendo quem está dentro.
  await db.query("update public.tabletop_scene_vision set mode='free',open_doors='{}' where scene_id=$1", [A])
  view = await api.read(MESTRE, CASE)
  assert.ok(!tokens(view).includes(T.sala))
  assert.equal(view.scene.walls, undefined)

  await db.exec(
    await readFile(new URL('../supabase/rollbacks/20270102120000_campaign_presentation.sql', import.meta.url), 'utf8')
  )
  await db.query('update public.tabletop_tokens set x=0.1 where id=$1', [T.ana])
  const left = await db.query(
    "select count(*)::int n from pg_proc where proname like '%presentation%' union all select count(*)::int from pg_trigger where tgname like 'zz_presentation%'"
  )
  assert.deepEqual(
    left.rows.map(row => row.n),
    [0, 0]
  )
})
