import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'

const id = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0')
const migrations = [
  '001_initial.sql',
  '002_private_auth.sql',
  '003_fix_admin_creation.sql',
  '20261105120000_character_creation_foundation.sql',
  '20261106120000_dice_roll_history.sql',
  '20261107120000_game_resource_actions.sql',
  '20261108120000_character_progression.sql',
  '20261109120000_master_center.sql',
  '20261110120000_resource_integrity.sql',
  '20261111120000_tabletop.sql',
  '20261112120000_campaign_deletion.sql',
  '20261113120000_tabletop_scene_simplification.sql',
  '20261114120000_narrative_npcs.sql',
  '20261218120000_narrative_npc_notes.sql',
]

test('NPC sem ficha: descrição e notas ficam só com o mestre da campanha', async () => {
  const db = new PGlite(),
    one = async (sql, args = []) => (await db.query(sql, args)).rows[0]
  const as = async n =>
    db.exec("reset role; set role authenticated; select set_config('request.jwt.claim.sub','" + id(n) + "',false)")
  try {
    await db.exec(
      'create role anon;create role authenticated;create role service_role bypassrls;create role supabase_auth_admin;' +
        "create schema auth;create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb default '{}',raw_app_meta_data jsonb default '{}',encrypted_password text default 'fixture');" +
        "create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;" +
        'grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;' +
        'create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);' +
        'create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text references storage.buckets(id),name text,unique(bucket_id,name));' +
        'alter table storage.objects enable row level security;grant usage on schema storage to authenticated,anon;' +
        'grant select,insert,update,delete on storage.objects to authenticated,anon;create publication supabase_realtime;'
    )
    for (const name of migrations)
      await db.exec(await readFile(new URL('../supabase/migrations/' + name, import.meta.url), 'utf8'))
    for (const [n, role] of [
      [1, 'master'],
      [2, 'player'],
      [3, 'master'],
    ]) {
      await db.query('insert into auth.users(id,email,raw_app_meta_data) values($1,$2,$3)', [
        id(n),
        'notes' + n + '@example.test',
        {mesa_username: 'notes.' + n},
      ])
      await db.query(
        'insert into public.managed_accounts(user_id,username,display_name,role,active,must_change_password) values($1,$2,$2,$3,true,false)',
        [id(n), 'notes.' + n, role]
      )
    }
    await db.query('insert into public.campaigns(id,owner_id,name) values($1,$2,$3),($4,$5,$6)', [
      id(10),
      id(1),
      'Mesa A',
      id(11),
      id(3),
      'Mesa B',
    ])
    await db.query('insert into public.campaign_members(campaign_id,user_id) values($1,$2)', [id(10), id(2)])
    await as(1)
    const npc = await one('insert into public.narrative_npcs(campaign_id,name) values($1,$2) returning *', [
      id(10),
      'Jubileu',
    ])
    const saved = await one(
      'insert into public.narrative_npc_notes(npc_id,campaign_id,description,notes) values($1,$2,$3,$4) returning *',
      [npc.id, id(10), 'Dono da livraria', 'Sabe do ritual']
    )
    assert.equal(Number(saved.revision), 1)
    const updated = await one('update public.narrative_npc_notes set notes=$1 where npc_id=$2 returning *', [
      'Mente sobre o ritual',
      npc.id,
    ])
    assert.equal(Number(updated.revision), 2)
    await assert.rejects(
      db.query('update public.narrative_npc_notes set campaign_id=$1 where npc_id=$2', [id(11), npc.id]),
      /permission denied/i
    )

    await as(2)
    assert.equal((await db.query('select * from public.narrative_npc_notes')).rows.length, 0)
    await assert.rejects(
      db.query('insert into public.narrative_npc_notes(npc_id,campaign_id,notes) values($1,$2,$3)', [
        npc.id,
        id(10),
        'x',
      ]),
      /row-level security|belong to the NPC campaign/i
    )

    await as(3)
    assert.equal((await db.query('select * from public.narrative_npc_notes')).rows.length, 0)
    const other = await one('insert into public.narrative_npcs(campaign_id,name) values($1,$2) returning *', [
      id(11),
      'Outro',
    ])
    await assert.rejects(
      db.query('insert into public.narrative_npc_notes(npc_id,campaign_id) values($1,$2)', [npc.id, id(11)]),
      /belong to the NPC campaign/i
    )
    await assert.rejects(
      db.query('insert into public.narrative_npc_notes(npc_id,campaign_id) values($1,$2)', [other.id, id(10)]),
      /row-level security|belong/i
    )

    await as(1)
    await db.query('delete from public.narrative_npcs where id=$1', [npc.id])
    assert.equal((await db.query('select * from public.narrative_npc_notes')).rows.length, 0)
  } finally {
    await db.close()
  }
})
