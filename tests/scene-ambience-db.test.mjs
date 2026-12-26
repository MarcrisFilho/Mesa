import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import test from 'node:test'
import {mesaDatabase, testId as id} from './helpers/mesa-database.mjs'

const [ANA, FORA, MESTRE, OUTRO, TROCA] = [1, 2, 3, 4, 5].map(id)
const CASE = id(10),
  OTHER = id(11)
const ACTIVE = id(20),
  PREPARED = id(21),
  FOREIGN = id(22)

test('ambiente da cena: quem vê a cena lê, só o mestre da campanha grava', async t => {
  const db = await mesaDatabase()
  t.after(() => db.close())
  await db.exec(`insert into auth.users(id,email) values ('${ANA}','a@x.test'),('${FORA}','f@x.test'),
   ('${MESTRE}','m@x.test'),('${OUTRO}','o@x.test'),('${TROCA}','t@x.test');
   insert into public.managed_accounts(user_id,username,display_name,role,active,must_change_password) values
   ('${ANA}','ana','Ana','player',true,false),('${FORA}','fora','Fora','player',true,false),
   ('${MESTRE}','mestre','Mestre','master',true,false),('${OUTRO}','outro','Outro','master',true,false),
   ('${TROCA}','troca','Troca','player',true,true);
   insert into public.campaigns(id,owner_id,name) values ('${CASE}','${MESTRE}','Caso'),('${OTHER}','${OUTRO}','Outra');
   insert into public.campaign_members(campaign_id,user_id) values ('${CASE}','${ANA}'),('${CASE}','${TROCA}'),('${OTHER}','${FORA}');
   insert into public.tabletop_scenes(id,campaign_id,name,status,visibility,width,height) values
   ('${ACTIVE}','${CASE}','Rodovia','active','campaign',1600,900),
   ('${PREPARED}','${CASE}','Hotel','prepared','master',1600,900),
   ('${FOREIGN}','${OTHER}','Longe','active','campaign',1600,900);`)
  async function as(user, sql, args = [], role = 'authenticated') {
    await db.exec(`select set_config('request.jwt.claim.sub','${user ?? ''}',false);set role ${role}`)
    try {
      return (await db.query(sql, args)).rows
    } finally {
      await db.exec('reset role')
    }
  }
  const save = (user, revision, [period, weather, level], {scene = ACTIVE, role} = {}) =>
    as(
      user,
      'select public.save_tabletop_scene_environment($1,$2,$3,$4,$5) r',
      [scene, revision, period, weather, level],
      role
    ).then(rows => rows[0].r)
  const read = (user, role) =>
    as(
      user,
      'select scene_id,revision,period,weather,level from public.tabletop_scene_environment order by scene_id',
      [],
      role
    )
  const denied = (promise, code) => assert.rejects(promise, error => (assert.equal(error.code, code), true))
  const sceneRevision = async () =>
    (await db.query('select revision,updated_at from public.tabletop_scenes where id=$1', [ACTIVE])).rows[0]

  // Cena antiga não ganha linha, nem quando o mestre "aplica" o que ela já é.
  assert.deepEqual(await read(MESTRE), [])
  assert.equal((await save(MESTRE, 0, ['original', 'clear', 0])).revision, 0)
  assert.deepEqual(await read(MESTRE), [])

  const before = await sceneRevision()
  const rain = {scene_id: ACTIVE, revision: 1, period: 'night', weather: 'rain', level: 2}
  assert.deepEqual(await save(MESTRE, 0, ['night', 'rain', 2]), rain)
  assert.deepEqual(await sceneRevision(), before, 'a linha da cena não é regravada')
  assert.deepEqual(await read(ANA), [rain])

  // Repetir o mesmo valor não gera revisão nova.
  assert.equal((await save(MESTRE, 1, ['night', 'rain', 2])).revision, 1)

  // Cada cena guarda a sua. O jogador só lê a da cena que o mestre abriu.
  await save(MESTRE, 0, ['day', 'clear', 0], {scene: PREPARED})
  assert.equal((await read(MESTRE)).length, 2)
  assert.deepEqual(await read(ANA), [rain])
  await save(OUTRO, 0, ['dusk', 'fog', 1], {scene: FOREIGN})
  assert.deepEqual(await read(ANA), [rain])
  assert.deepEqual(
    (await read(FORA)).map(row => row.scene_id),
    [FOREIGN]
  )
  assert.deepEqual(
    (await read(OUTRO)).map(row => row.scene_id),
    [FOREIGN]
  )
  assert.deepEqual(await read(TROCA), [])
  await denied(read(null, 'anon'), '42501')

  for (const user of [ANA, FORA, OUTRO, TROCA]) await denied(save(user, 1, ['day', 'clear', 0]), '42501')
  await denied(save(MESTRE, 1, ['day', 'clear', 0], {scene: FOREIGN}), '42501')
  await denied(save(MESTRE, 0, ['day', 'clear', 0], {scene: id(99)}), '42501')
  await denied(save(null, 1, ['day', 'clear', 0], {role: 'anon'}), '42501')
  // Sem caminho por fora da função, nem para o mestre.
  for (const user of [MESTRE, ANA]) {
    await denied(as(user, "update public.tabletop_scene_environment set period='day'"), '42501')
    await denied(as(user, 'delete from public.tabletop_scene_environment'), '42501')
    await denied(
      as(
        user,
        `insert into public.tabletop_scene_environment(scene_id,period,weather,level) values('${PREPARED}','day','clear',0)`
      ),
      '42501'
    )
  }

  // Revisão desatualizada: o segundo a gravar é avisado e nada se perde.
  await denied(save(MESTRE, 0, ['day', 'clear', 0]), '40001')
  assert.equal((await save(MESTRE, 1, ['day', 'fog', 3])).revision, 2)
  await denied(save(MESTRE, 1, ['dusk', 'clear', 0]), '40001')

  for (const bad of [
    ['noite', 'rain', 2],
    ['night', 'vento', 2],
    ['night', 'rain', 0],
    ['night', 'rain', 4],
    ['night', 'clear', 1],
    ['night', 'fog', null],
    [null, 'clear', 0],
    ['night', null, 0],
  ])
    await denied(save(MESTRE, 2, bad), '22023')
  await denied(save(MESTRE, null, ['day', 'clear', 0]), '22023')
  await denied(save(MESTRE, -1, ['day', 'clear', 0]), '22023')

  // Restaurar grava o padrão e a contagem continua.
  assert.equal((await save(MESTRE, 2, ['original', 'clear', 0])).revision, 3)

  // Fechar a cena tira o acesso do jogador na hora.
  await db.query("update public.tabletop_scenes set status='prepared',visibility='master' where id=$1", [ACTIVE])
  assert.deepEqual(await read(ANA), [])

  assert.equal(
    (
      await db.query(
        "select count(*)::int n from pg_publication_tables where pubname='supabase_realtime' and tablename='tabletop_scene_environment'"
      )
    ).rows[0].n,
    1
  )

  // Apagar a cena leva o ambiente junto; a reversão guarda uma cópia.
  await db.query('delete from public.tabletop_scenes where id=$1', [FOREIGN])
  await db.exec(
    await readFile(
      new URL('../supabase/rollbacks/20261231120000_tabletop_scene_environment.sql', import.meta.url),
      'utf8'
    )
  )
  assert.equal((await db.query('select count(*)::int n from scene_environment_backup.environments')).rows[0].n, 2)
  assert.equal((await db.query("select to_regclass('public.tabletop_scene_environment') r")).rows[0].r, null)
})
