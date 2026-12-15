import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile, readdir} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {blankCreature} from '../src/domain/rules/creature-sheet.js'

const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

// A lixeira da aba Criaturas apaga direto em campaign_characters. Confere que o banco aceita
// a exclusão pelo mestre mesmo com token na cena, segredo, retrato e participação em combate,
// e que jogadores não conseguem apagar.
test('mestre exclui criatura com token, segredo e combate; jogador não exclui', async () => {
  const db = new PGlite()
  const one = async (sql, args = []) => (await db.query(sql, args)).rows[0]
  const count = async (sql, args = []) => Number((await one(sql, args)).n)
  const as = n =>
    db.exec(`reset role;set role authenticated;select set_config('request.jwt.claim.sub','${id(n)}',false)`)
  const reset = () => db.exec('reset role')
  await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;create role supabase_auth_admin;
   create schema auth;create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb default '{}',
    raw_app_meta_data jsonb default '{}',encrypted_password text default 'fixture');
   create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
   grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;
   create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
   create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text references storage.buckets(id),name text,unique(bucket_id,name));
   alter table storage.objects enable row level security;grant usage on schema storage to authenticated,anon;
   grant select,insert,update,delete on storage.objects to authenticated,anon;create publication supabase_realtime;`)
  const directory = new URL('../supabase/migrations/', import.meta.url)
  for (const name of (await readdir(directory)).filter(n => n.endsWith('.sql')).sort())
    await db.exec(await readFile(new URL(name, directory), 'utf8'))

  for (const [n, role] of [
    [1, 'master'],
    [2, 'player'],
  ]) {
    await db.query('insert into auth.users(id,email,raw_app_meta_data) values($1,$2,$3)', [
      id(n),
      `bicho${n}@example.test`,
      {mesa_username: `bicho.${n}`},
    ])
    await db.query(
      'insert into public.managed_accounts(user_id,username,display_name,role,active,must_change_password) values($1,$2,$2,$3,true,false)',
      [id(n), `bicho.${n}`, role]
    )
  }
  await db.query("insert into public.campaigns(id,owner_id,name) values($1,$2,'Mesa')", [id(10), id(1)])
  await db.query('insert into public.campaign_members(campaign_id,user_id) values($1,$2)', [id(10), id(2)])

  const creature = blankCreature()
  creature.name = 'Zumbi de Sangue'
  creature.hp = {current: 20, max: 20}
  const sheet = {modules: {creature_v1: creature}}
  await db.query(
    "insert into public.campaign_characters(id,campaign_id,kind,name,sheet_data) values($1,$3,'creature','Zumbi de Sangue',$4),($2,$3,'creature','O coveiro',$4)",
    [id(20), id(21), id(10), sheet]
  )
  await db.query("insert into public.entity_secrets(campaign_character_id,notes) values($1,'fraco a fogo')", [id(20)])
  await db.query(
    "insert into public.media_assets(uploaded_by,campaign_character_id,slot,visibility,mime_type,byte_size) values($1,$2,'portrait','private','image/png',100)",
    [id(1), id(20)]
  )
  await db.query(
    "insert into public.tabletop_scenes(id,campaign_id,name,status,visibility) values($1,$2,'Cena','active','campaign')",
    [id(30), id(10)]
  )
  await db.query(
    "insert into public.tabletop_tokens(id,scene_id,campaign_character_id,display_name,x,y,visibility) values($1,$2,$3,'Zumbi',.3,.4,'master')",
    [id(31), id(30), id(20)]
  )

  await as(1)
  const team = {
    id: id(101),
    name: 'Ameaças',
    color: '#cba177',
    participants: [{id: id(201), campaign_character_id: id(20), visibility: 'campaign', instance_number: 1}],
  }
  await db.query('select public.save_encounter_v2($1,$2,null,$3,$4::jsonb)', [
    id(10),
    id(100),
    'Emboscada',
    JSON.stringify([
      team,
      {
        id: id(102),
        name: 'Outras',
        color: '#7a8a99',
        participants: [{id: id(202), campaign_character_id: id(21), visibility: 'master', instance_number: 1}],
      },
    ]),
  ])

  // Jogador da campanha não apaga criatura do mestre.
  await as(2)
  const byPlayer = await db.query(
    "delete from public.campaign_characters where id=$1 and campaign_id=$2 and kind='creature' returning id",
    [id(20), id(10)]
  )
  assert.equal(byPlayer.rows.length, 0)

  // Mesma consulta que a lixeira faz pelo PostgREST.
  await as(1)
  const byMaster = await db.query(
    "delete from public.campaign_characters where id=$1 and campaign_id=$2 and kind='creature' returning id",
    [id(20), id(10)]
  )
  assert.deepEqual(
    byMaster.rows.map(r => r.id),
    [id(20)]
  )

  await reset()
  assert.equal(await count('select count(*) n from public.campaign_characters where id=$1', [id(20)]), 0)
  assert.equal(await count('select count(*) n from public.campaign_characters where id=$1', [id(21)]), 1)
  assert.equal(await count('select count(*) n from public.entity_secrets where campaign_character_id=$1', [id(20)]), 0)
  assert.equal(await count('select count(*) n from public.tabletop_tokens where id=$1', [id(31)]), 0)
  const participant = await one(
    'select campaign_character_id,visibility from public.encounter_participants where id=$1',
    [id(201)]
  )
  assert.deepEqual(participant, {campaign_character_id: null, visibility: 'master'})
})
