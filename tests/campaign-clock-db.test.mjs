import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import test from 'node:test'
import {mesaDatabase, testId as id} from './helpers/mesa-database.mjs'

const [ANA, FORA, MESTRE, OUTRO, TROCA] = [1, 2, 3, 4, 5].map(id)
const CASE = id(10),
  OTHER = id(11)

test('calendário da campanha: todos da campanha leem, só o mestre dela grava', async t => {
  const db = await mesaDatabase()
  t.after(() => db.close())
  await db.exec(`insert into auth.users(id,email) values ('${ANA}','a@x.test'),('${FORA}','f@x.test'),
   ('${MESTRE}','m@x.test'),('${OUTRO}','o@x.test'),('${TROCA}','t@x.test');
   insert into public.managed_accounts(user_id,username,display_name,role,active,must_change_password) values
   ('${ANA}','ana','Ana','player',true,false),('${FORA}','fora','Fora','player',true,false),
   ('${MESTRE}','mestre','Mestre','master',true,false),('${OUTRO}','outro','Outro','master',true,false),
   ('${TROCA}','troca','Troca','player',true,true);
   insert into public.campaigns(id,owner_id,name) values ('${CASE}','${MESTRE}','Caso'),('${OTHER}','${OUTRO}','Outra');
   insert into public.campaign_members(campaign_id,user_id) values ('${CASE}','${ANA}'),('${CASE}','${TROCA}');`)
  async function as(user, sql, args = [], role = 'authenticated') {
    await db.exec(`select set_config('request.jwt.claim.sub','${user ?? ''}',false);set role ${role}`)
    try {
      return (await db.query(sql, args)).rows
    } finally {
      await db.exec('reset role')
    }
  }
  const save = (user, revision, moment, {approximate = true, campaign = CASE, role} = {}) =>
    as(
      user,
      'select public.save_campaign_clock($1,$2,$3::text::timestamp,$4) r',
      [campaign, revision, moment, approximate],
      role
    ).then(rows => rows[0].r)
  const read = (user, role) =>
    as(user, 'select moment::text,approximate,revision from public.campaign_clocks', [], role)
  const denied = (promise, code) => assert.rejects(promise, error => (assert.equal(error.code, code), true))

  assert.deepEqual(await save(MESTRE, 0, '1998-05-12 22:30:41'), {
    moment: '1998-05-12T22:30:00',
    approximate: true,
    revision: 1,
  })
  assert.equal((await save(MESTRE, 1, '1998-05-13 01:00', {approximate: false})).revision, 2)
  const current = [{moment: '1998-05-13 01:00:00', approximate: false, revision: 2}]
  assert.deepEqual(await read(MESTRE), current)
  assert.deepEqual(await read(ANA), current)

  // Quem não participa, outro mestre e conta com senha provisória não leem.
  for (const user of [FORA, OUTRO, TROCA]) assert.deepEqual(await read(user), [])
  await denied(read(null, 'anon'), '42501')

  for (const user of [ANA, FORA, OUTRO, TROCA]) await denied(save(user, 2, '2000-01-01'), '42501')
  await denied(save(MESTRE, 0, '2000-01-01', {campaign: OTHER}), '42501')
  await denied(save(null, 2, '2000-01-01', {role: 'anon'}), '42501')
  // Sem caminho por fora da função, nem para o mestre.
  for (const user of [MESTRE, ANA]) {
    await denied(as(user, "update public.campaign_clocks set moment='2000-01-01'"), '42501')
    await denied(as(user, 'delete from public.campaign_clocks'), '42501')
    await denied(
      as(user, `insert into public.campaign_clocks(campaign_id,moment) values('${CASE}','2000-01-01')`),
      '42501'
    )
  }

  // Revisão antiga e valores inválidos não passam.
  await denied(save(MESTRE, 1, '2000-01-01'), '40001')
  await denied(save(MESTRE, 0, '2000-01-01'), '40001')
  for (const bad of ['infinity', '-infinity', '10000-01-01', '0044-03-15 BC', null])
    await denied(save(MESTRE, 2, bad), '22023')
  assert.deepEqual(await read(ANA), current)

  // Reversão guarda uma cópia; apagar a campanha leva a data junto.
  await save(OUTRO, 0, '1920-01-01', {campaign: OTHER})
  await db.query('delete from public.campaigns where id=$1', [OTHER])
  assert.equal((await db.query('select count(*)::int n from public.campaign_clocks')).rows[0].n, 1)
  await db.exec(
    await readFile(new URL('../supabase/rollbacks/20261229120000_campaign_clock.sql', import.meta.url), 'utf8')
  )
  assert.equal((await db.query('select count(*)::int n from campaign_clock_backup.campaign_clocks')).rows[0].n, 1)
  assert.equal((await db.query("select to_regclass('public.campaign_clocks') r")).rows[0].r, null)
})
