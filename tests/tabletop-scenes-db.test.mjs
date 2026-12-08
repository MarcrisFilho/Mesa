import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {emptySheet} from '../src/domain/character-sheet.js'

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
]

test('tabletop simplificado: migração preserva dados, ativa uma cena e isola preparação', async () => {
  const db = new PGlite(),
    one = async (sql, args = []) => (await db.query(sql, args)).rows[0]
  const as = async n =>
    db.exec("reset role; set role authenticated; select set_config('request.jwt.claim.sub','" + id(n) + "',false)")
  try {
    await db.exec(
      'create role anon; create role authenticated; create role service_role bypassrls; create role supabase_auth_admin;' +
        "create schema auth; create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb default '{}',raw_app_meta_data jsonb default '{}',encrypted_password text default 'fixture');" +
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
      [3, 'player'],
      [4, 'master'],
    ]) {
      await db.query('insert into auth.users(id,email,raw_app_meta_data) values($1,$2,$3)', [
        id(n),
        'fixture' + n + '@example.test',
        {mesa_username: 'fixture.' + n},
      ])
      await db.query(
        'insert into public.managed_accounts(user_id,username,display_name,role,active,must_change_password) values($1,$2,$2,$3,true,false)',
        [id(n), 'fixture.' + n, role]
      )
    }
    await db.query('insert into public.campaigns(id,owner_id,name) values($1,$2,$3),($4,$5,$6)', [
      id(10),
      id(1),
      'Mesa A',
      id(11),
      id(4),
      'Mesa B',
    ])
    await db.query('insert into public.campaign_members(campaign_id,user_id) values($1,$2),($3,$4)', [
      id(10),
      id(2),
      id(11),
      id(3),
    ])
    await db.query(
      "insert into public.campaign_characters(id,campaign_id,owner_id,kind,name,sheet_data) values($1,$2,$3,'player_character','Kairos',$4)",
      [id(20), id(10), id(2), emptySheet()]
    )
    await as(1)
    const first = await one(
      "insert into public.tabletop_scenes(campaign_id,name,status,visibility) values($1,'Mansão','active','selected') returning *",
      [id(10)]
    )
    const second = await one(
      "insert into public.tabletop_scenes(campaign_id,name,status,visibility) values($1,'Floresta','active','master') returning *",
      [id(10)]
    )
    const third = await one("insert into public.tabletop_scenes(campaign_id,name) values($1,'Porão') returning *", [
      id(10),
    ])
    await db.exec('reset role')
    await db.query("update public.tabletop_scenes set created_at=now()-interval '2 days' where id=$1", [first.id])
    await db.query("update public.tabletop_scenes set created_at=now()-interval '1 day' where id=$1", [second.id])
    await as(1)
    const asset = await one(
      "insert into public.media_assets(campaign_id,slot,visibility,mime_type,byte_size) values($1,'image','private','image/png',1024) returning *",
      [id(10)]
    )
    await db.query('update public.tabletop_scenes set map_asset_id=$1 where id=$2', [asset.id, first.id])
    await db.query("insert into storage.objects(bucket_id,name) values('mesa-images',$1)", [asset.object_path])
    const token = await one(
      "insert into public.tabletop_tokens(scene_id,campaign_character_id,display_name,x,y) values($1,$2,'Kairos',.3,.7) returning *",
      [first.id, id(20)]
    )
    await db.query('insert into public.tabletop_scene_access(scene_id,user_id) values($1,$2)', [first.id, id(2)])
    await db.query(
      "insert into public.tabletop_links(source_scene_id,destination_scene_id,name,x,y) values($1,$2,'Porta',.2,.3)",
      [first.id, third.id]
    )
    await db.query("insert into public.tabletop_objects(scene_id,name,x,y) values($1,'Marcador',.4,.5)", [first.id])
    await db.exec('reset role')
    await db.exec(
      await readFile(
        new URL('../supabase/migrations/20261113120000_tabletop_scene_simplification.sql', import.meta.url),
        'utf8'
      )
    )
    assert.equal(
      (
        await one(
          "select count(*)::int n from pg_publication_tables where pubname='supabase_realtime' and tablename='tabletop_scenes'"
        )
      ).n,
      1
    )
    assert.equal(
      (
        await one(
          "select count(*)::int n from pg_publication_tables where pubname='supabase_realtime' and tablename='campaigns'"
        )
      ).n,
      1
    )
    assert.equal(
      (
        await one("select count(*)::int n from public.tabletop_scenes where campaign_id=$1 and status='active'", [
          id(10),
        ])
      ).n,
      1
    )
    assert.equal((await one('select status from public.tabletop_scenes where id=$1', [second.id])).status, 'active')
    assert.equal((await one('select status from public.tabletop_scenes where id=$1', [first.id])).status, 'prepared')
    assert.equal((await one('select count(*)::int n from public.tabletop_links')).n, 1)
    assert.equal((await one('select count(*)::int n from public.tabletop_objects')).n, 1)
    assert.equal((await one('select count(*)::int n from public.tabletop_scene_access')).n, 1)
    assert.equal(Number((await one('select x from public.tabletop_tokens where id=$1', [token.id])).x), 0.3)
    assert.equal(
      (await one('select map_asset_id from public.tabletop_scenes where id=$1', [first.id])).map_asset_id,
      asset.id
    )
    await assert.rejects(
      db.query("update public.tabletop_scenes set status='active',visibility='campaign' where id=$1", [first.id]),
      /duplicate key/
    )
    await as(2)
    assert.deepEqual(
      (await db.query('select id from public.tabletop_scenes where campaign_id=$1', [id(10)])).rows.map(row => row.id),
      [second.id]
    )
    assert.equal((await one('select count(*)::int n from public.tabletop_scenes where id=$1', [first.id])).n, 0)
    assert.equal((await one('select count(*)::int n from public.media_assets where id=$1', [asset.id])).n, 0)
    assert.equal((await one('select count(*)::int n from storage.objects where name=$1', [asset.object_path])).n, 0)
    await assert.rejects(
      db.query("insert into public.tabletop_scenes(campaign_id,name) values($1,'Ilegal')", [id(10)]),
      /row-level security|permission denied/i
    )
    await assert.rejects(db.query('select public.activate_tabletop_scene($1,$2)', [third.id, 1]), /Scene unavailable/)
    await assert.rejects(db.query('select * from public.tabletop_links'), /permission denied/)
    await assert.rejects(
      db.query('select public.traverse_tabletop_link($1,$2,$3)', [id(90), [token.id], id(91)]),
      /permission denied/
    )
    await as(4)
    await assert.rejects(db.query('select public.activate_tabletop_scene($1,$2)', [third.id, 1]), /Scene unavailable/)
    await as(1)
    await assert.rejects(
      db.query("insert into public.tabletop_scenes(campaign_id,name,status) values($1,'Ilegal','active')", [id(10)]),
      /permission denied/
    )
    await assert.rejects(
      db.query("update public.tabletop_scenes set status='active' where id=$1", [third.id]),
      /permission denied/
    )
    await assert.rejects(
      db.query('select public.delete_empty_tabletop_scene($1,$2)', [second.id, second.revision + 1]),
      /Scene still contains linked data or is active|Scene revision changed/
    )
    const created = await one(
      "insert into public.tabletop_scenes(campaign_id,name) values($1,'Laboratório') returning *",
      [id(10)]
    )
    assert.equal(created.status, 'prepared')
    assert.equal(Number(created.sort_order), 0)
    const beforeOrder = await one('select sort_order from public.tabletop_scenes where id=$1', [third.id])
    await db.query('select public.order_tabletop_scene($1,$2)', [created.id, third.id])
    assert.equal(
      Number((await one('select sort_order from public.tabletop_scenes where id=$1', [created.id])).sort_order),
      Number(beforeOrder.sort_order)
    )
    assert.equal(
      Number((await one('select sort_order from public.tabletop_scenes where id=$1', [third.id])).sort_order),
      0
    )
    await db.query('select public.activate_tabletop_scene($1,$2)', [
      third.id,
      Number((await one('select revision from public.tabletop_scenes where id=$1', [third.id])).revision),
    ])
    const activated = await one('select * from public.tabletop_scenes where id=$1', [third.id])
    assert.equal(activated.status, 'active')
    assert.equal(
      (
        await one("select count(*)::int n from public.tabletop_scenes where campaign_id=$1 and status='active'", [
          id(10),
        ])
      ).n,
      1
    )
    assert.equal((await one('select status from public.tabletop_scenes where id=$1', [second.id])).status, 'prepared')
    assert.ok(Number((await one('select revision from public.campaigns where id=$1', [id(10)])).revision) > 1)
    assert.equal((await one('select scene_id from public.tabletop_tokens where id=$1', [token.id])).scene_id, first.id)
    await db.query('select public.move_tabletop_token($1,$2,$3,$4,$5)', [token.id, 0.4, 0.6, 1, id(96)])
    assert.equal(Number((await one('select x from public.tabletop_tokens where id=$1', [token.id])).x), 0.4)
    assert.equal((await one('select scene_id from public.tabletop_tokens where id=$1', [token.id])).scene_id, first.id)
    assert.equal(
      (
        await one('select (public.activate_tabletop_scene($1,$2)).revision as revision', [
          third.id,
          Number(activated.revision),
        ])
      ).revision,
      activated.revision
    )
    await assert.rejects(
      db.query('select public.delete_empty_tabletop_scene($1,$2)', [third.id, Number(activated.revision)]),
      /Scene still contains linked data or is active/
    )
    await as(2)
    assert.deepEqual(
      (await db.query('select id from public.tabletop_scenes where campaign_id=$1', [id(10)])).rows.map(row => row.id),
      [third.id]
    )
    await as(1)
    await db.query('select public.activate_tabletop_scene($1,$2)', [
      first.id,
      Number((await one('select revision from public.tabletop_scenes where id=$1', [first.id])).revision),
    ])
    await as(2)
    assert.deepEqual(
      (await db.query('select id from public.tabletop_scenes where campaign_id=$1', [id(10)])).rows.map(row => row.id),
      [first.id]
    )
    assert.equal((await one('select count(*)::int n from storage.objects where name=$1', [asset.object_path])).n, 1)
    await db.exec('reset role')
    await db.query(
      "insert into public.campaign_deletion_jobs(campaign_id,owner_id,command_id,campaign_name,source_fingerprint) values($1,$2,$3,'Mesa A',md5('fixture'))",
      [id(10), id(1), id(95)]
    )
    await as(1)
    await assert.rejects(
      db.query('select public.activate_tabletop_scene($1,$2)', [
        third.id,
        Number((await one('select revision from public.tabletop_scenes where id=$1', [third.id])).revision),
      ]),
      /Scene unavailable/
    )
    assert.equal((await one('select status from public.tabletop_scenes where id=$1', [first.id])).status, 'active')
    await db.exec('reset role')
    await assert.rejects(
      db.exec(
        await readFile(
          new URL('../supabase/migrations/20261113120000_tabletop_scene_simplification.sql', import.meta.url),
          'utf8'
        )
      ),
      /Conclua ou cancele/
    )
    await db.exec('rollback')
  } finally {
    await db.close()
  }
})
