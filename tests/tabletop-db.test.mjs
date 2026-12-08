import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {emptySheet} from '../src/domain/character-sheet.js'

const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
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
]

test('tabletop: SQL local, cenas privadas, tokens vinculados e movimento autorizado', async () => {
  const db = new PGlite(),
    one = async (sql, args = []) => (await db.query(sql, args)).rows[0]
  const user = async n =>
    db.exec(`reset role; set role authenticated; select set_config('request.jwt.claim.sub','${id(n)}',false)`)
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role bypassrls; create role supabase_auth_admin;
   create schema auth; create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb default '{}',raw_app_meta_data jsonb default '{}',encrypted_password text default 'fixture');
   create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
   grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;
   create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
   create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text references storage.buckets(id),name text,unique(bucket_id,name));
   alter table storage.objects enable row level security;grant usage on schema storage to authenticated,anon;
   grant select,insert,update,delete on storage.objects to authenticated,anon;
   create publication supabase_realtime;`)
    for (const name of migrations)
      await db.exec(await readFile(new URL(`../supabase/migrations/${name}`, import.meta.url), 'utf8'))
    for (const [n, role] of [
      [1, 'master'],
      [2, 'player'],
      [3, 'player'],
      [4, 'master'],
    ]) {
      await db.query('insert into auth.users(id,email,raw_app_meta_data) values($1,$2,$3)', [
        id(n),
        `fixture${n}@example.test`,
        {mesa_username: `fixture.${n}`},
      ])
      await db.query(
        'insert into public.managed_accounts(user_id,username,display_name,role,active,must_change_password) values($1,$2,$2,$3,true,false)',
        [id(n), `fixture.${n}`, role]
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
    const sheet = emptySheet()
    sheet.resources.pv = {current: 27, max: 40}
    sheet.combat.resistances = {sangue: 5}
    await db.query(
      "insert into public.campaign_characters(id,campaign_id,owner_id,kind,name,sheet_data) values($1,$2,$3,'player_character','Kairos',$4),($5,$6,null,'creature','Sombra',$4)",
      [id(20), id(10), id(2), sheet, id(21), id(10)]
    )
    await user(1)
    const scene = await one(
      "insert into public.tabletop_scenes(campaign_id,name,status,visibility) values($1,'Vila','active','selected') returning *",
      [id(10)]
    )
    const other = await one(
      "insert into public.tabletop_scenes(campaign_id,name,status,visibility) values($1,'Porão','prepared','master') returning *",
      [id(10)]
    )
    const spare = await one(
      "insert into public.tabletop_scenes(campaign_id,name) values($1,'Rascunho vazio') returning *",
      [id(10)]
    )
    await assert.rejects(db.query('delete from public.tabletop_scenes where id=$1', [spare.id]), /permission denied/)
    assert.equal(
      (await one('select public.delete_empty_tabletop_scene($1,$2) as deleted', [spare.id, 1])).deleted,
      true
    )
    await db.query('insert into public.tabletop_scene_access(scene_id,user_id) values($1,$2)', [scene.id, id(2)])
    const asset = await one(
      "insert into public.media_assets(campaign_id,slot,visibility,mime_type,byte_size) values($1,'image','private','image/png',1024) returning *",
      [id(10)]
    )
    await db.query('update public.tabletop_scenes set map_asset_id=$1 where id=$2', [asset.id, scene.id])
    const token = await one(
      'insert into public.tabletop_tokens(scene_id,campaign_character_id,display_name) values($1,$2,$3) returning *',
      [scene.id, id(20), 'Kairos']
    )
    const creature = await one(
      'insert into public.tabletop_tokens(scene_id,campaign_character_id,display_name,visibility) values($1,$2,$3,$4) returning *',
      [scene.id, id(21), 'Sombra', 'master']
    )
    assert.equal(Number(creature.size), 1)
    const enlarged = await one('update public.tabletop_tokens set size=$1 where id=$2 returning size,revision', [
      2.75,
      creature.id,
    ])
    assert.equal(Number(enlarged.size), 2.75)
    assert.equal(Number(enlarged.revision), 2)
    assert.equal(
      Number(
        (await one('update public.tabletop_tokens set size=$1 where id=$2 returning size', [0.4, creature.id])).size
      ),
      0.4
    )
    await assert.rejects(
      db.query('update public.tabletop_tokens set size=$1 where id=$2', [3.1, creature.id]),
      /check constraint/i
    )
    assert.equal(
      (
        await one(
          "select count(*)::int n from pg_publication_tables where pubname='supabase_realtime' and tablename='tabletop_tokens'"
        )
      ).n,
      1
    )
    const link = await one(
      "insert into public.tabletop_links(source_scene_id,destination_scene_id,name,kind,x,y) values($1,$2,'Porta','door',.2,.3) returning *",
      [scene.id, other.id]
    )
    await assert.rejects(
      db.query('insert into public.tabletop_tokens(scene_id,campaign_character_id,display_name) values($1,$2,$3)', [
        scene.id,
        id(20),
        'Outro',
      ]),
      /duplicate key/
    )
    await assert.rejects(
      db.query('insert into public.tabletop_tokens(scene_id,campaign_character_id,display_name) values($1,$2,$3)', [
        scene.id,
        id(30),
        'Inexistente',
      ]),
      /Token and entity/
    )
    await user(2)
    assert.equal((await one('select count(*)::int n from public.tabletop_scenes')).n, 1)
    assert.equal((await one('select count(*)::int n from public.media_assets where id=$1', [asset.id])).n, 1)
    assert.equal((await one('select count(*)::int n from public.tabletop_tokens')).n, 1)
    assert.equal(
      (await db.query('update public.tabletop_tokens set size=$1 where id=$2', [2, token.id])).affectedRows,
      0
    )
    assert.equal(Number((await one('select size from public.tabletop_tokens where id=$1', [token.id])).size), 1)
    assert.equal((await one('select count(*)::int n from public.tabletop_links')).n, 0)
    await assert.rejects(
      db.query('select public.traverse_tabletop_link($1,$2,$3)', [link.id, [token.id], id(62)]),
      /Passage unavailable/
    )
    await assert.rejects(
      db.query('update public.tabletop_tokens set x=.8 where id=$1', [token.id]),
      /permission denied/
    )
    const moved = await one('select (public.move_tabletop_token($1,$2,$3,$4,$5)).*', [token.id, 0.8, 0.4, 1, id(60)])
    assert.equal(Number(moved.x), 0.8)
    assert.equal(Number(moved.revision), 2)
    assert.equal(
      Number(
        (
          await one('select (public.move_tabletop_token($1,$2,$3,$4,$5)).revision as revision', [
            token.id,
            0.8,
            0.4,
            1,
            id(60),
          ])
        ).revision
      ),
      2
    )
    await assert.rejects(
      db.query('select public.move_tabletop_token($1,$2,$3,$4,$5)', [token.id, 0.2, 0.4, 1, id(60)]),
      /Command reused/
    )
    await db.query('reset role')
    const attackRoll = await one(
      "insert into public.dice_rolls(actor_id,command_id,request_hash,campaign_character_id,campaign_id,visibility,action_type,name,result) values($1,$2,$3,$4,$5,'campaign','attack','Ataque',$6) returning id",
      [id(2), id(70), 'a'.repeat(64), id(20), id(10), {total: 15, details: {attack: 'attack_test', revision: 1}}]
    )
    const damageRoll = await one(
      "insert into public.dice_rolls(actor_id,command_id,request_hash,campaign_character_id,campaign_id,visibility,action_type,name,result) values($1,$2,$3,$4,$5,'campaign','damage','Dano',$6) returning id",
      [
        id(1),
        id(71),
        'b'.repeat(64),
        id(20),
        id(10),
        {total: 15, details: {attack: 'attack_test', damageType: 'sangue', revision: 1}},
      ]
    )
    await user(2)
    await assert.rejects(
      db.query('select public.request_tabletop_attack($1,$2,$3,$4,$5,$6)', [
        id(2),
        id(70),
        token.id,
        creature.id,
        'attack_test',
        attackRoll.id,
      ]),
      /permission denied/
    )
    await db.exec('set role service_role')
    await assert.rejects(
      db.query('select public.request_tabletop_attack($1,$2,$3,$4,$5,$6)', [
        id(2),
        id(70),
        token.id,
        creature.id,
        'attack_test',
        attackRoll.id,
      ]),
      /Attack not authorized/
    )
    await user(1)
    await db.query("update public.tabletop_tokens set visibility='campaign' where id=$1", [creature.id])
    await db.exec('set role service_role')
    const intent = await one('select (public.request_tabletop_attack($1,$2,$3,$4,$5,$6)).*', [
      id(2),
      id(70),
      token.id,
      creature.id,
      'attack_test',
      attackRoll.id,
    ])
    assert.equal(intent.status, 'pending')
    await user(2)
    await assert.rejects(
      db.query('select public.resolve_tabletop_attack($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)', [
        id(1),
        intent.id,
        id(72),
        true,
        damageRoll.id,
        15,
        5,
        40,
        1,
        'c'.repeat(64),
      ]),
      /permission denied/
    )
    await db.exec('set role service_role')
    await assert.rejects(
      db.query('select public.resolve_tabletop_attack($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)', [
        id(2),
        intent.id,
        id(72),
        true,
        damageRoll.id,
        15,
        5,
        40,
        1,
        'c'.repeat(64),
      ]),
      /Master required/
    )
    const resolved = await one('select (public.resolve_tabletop_attack($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)).*', [
      id(1),
      intent.id,
      id(72),
      true,
      damageRoll.id,
      15,
      5,
      40,
      1,
      'c'.repeat(64),
    ])
    assert.equal(resolved.status, 'hit')
    assert.equal(resolved.resolution.effective, 10)
    assert.equal(
      (
        await one(
          "select (sheet_data #>> '{resources,pv,current}')::int as pv from public.campaign_characters where id=$1",
          [id(21)]
        )
      ).pv,
      17
    )
    assert.equal(
      (
        await one('select (public.resolve_tabletop_attack($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)).status as status', [
          id(1),
          intent.id,
          id(72),
          true,
          damageRoll.id,
          15,
          5,
          40,
          1,
          'c'.repeat(64),
        ])
      ).status,
      'hit'
    )
    assert.equal((await one('select count(*)::int n from public.game_actions')).n, 1)
    assert.deepEqual(
      await one('select before_value::int,after_value::int,resulting_revision from public.game_actions'),
      {before_value: 27, after_value: 17, resulting_revision: 2}
    )
    await user(1)
    const portrait = await one(
      "insert into public.media_assets(campaign_id,slot,visibility,mime_type,byte_size) values($1,'token','private','image/png',1024) returning *",
      [id(10)]
    )
    await db.query('update public.tabletop_tokens set image_asset_id=$1,visual_state=$2 where id=$3', [
      portrait.id,
      'wounded',
      token.id,
    ])
    await assert.rejects(
      db.query("update public.media_assets set visibility='target' where id=$1", [portrait.id]),
      /Tabletop images must remain private/
    )
    await user(4)
    const foreignImage = await one(
      "insert into public.media_assets(campaign_id,slot,visibility,mime_type,byte_size) values($1,'token','private','image/png',1024) returning id",
      [id(11)]
    )
    await user(1)
    await assert.rejects(
      db.query('update public.tabletop_tokens set image_asset_id=$1 where id=$2', [foreignImage.id, token.id]),
      /Token image must be private and belong to this campaign/
    )
    await user(2)
    assert.equal((await one('select count(*)::int n from public.media_assets where id=$1', [portrait.id])).n, 1)
    await user(3)
    assert.equal((await one('select count(*)::int n from public.tabletop_scenes')).n, 0)
    assert.equal((await one('select count(*)::int n from public.media_assets where id=$1', [asset.id])).n, 0)
    assert.equal((await one('select count(*)::int n from public.media_assets where id=$1', [portrait.id])).n, 0)
    await assert.rejects(
      db.query('select public.move_tabletop_token($1,$2,$3,$4,$5)', [token.id, 0.1, 0.1, 2, id(61)]),
      /Move not authorized/
    )
    await user(1)
    assert.equal((await one('select count(*)::int n from public.tabletop_scenes')).n, 2)
    assert.equal((await one('select count(*)::int n from public.tabletop_events')).n, 1)
    await db.query("update public.tabletop_scenes set status='active',visibility='selected' where id=$1", [other.id])
    await db.query('update public.tabletop_links set visible=true where id=$1', [link.id])
    assert.equal(
      (await one("select count(*)::int n from public.tabletop_events where event_type='passage_revealed'")).n,
      1
    )
    await assert.rejects(
      db.query('select public.delete_empty_tabletop_scene($1,$2)', [scene.id, 2]),
      /Scene still contains linked data/
    )
    await user(2)
    assert.equal(
      (await one('select public.traverse_tabletop_link($1,$2,$3) as destination', [link.id, [token.id], id(63)]))
        .destination,
      other.id
    )
    assert.equal((await one('select count(*)::int n from public.tabletop_scenes')).n, 2)
    assert.equal((await one('select scene_id from public.tabletop_tokens where id=$1', [token.id])).scene_id, other.id)
    assert.equal(
      (await one('select public.traverse_tabletop_link($1,$2,$3) as destination', [link.id, [token.id], id(63)]))
        .destination,
      other.id
    )
    await assert.rejects(
      db.query('select public.traverse_tabletop_link($1,$2,$3)', [link.id, [creature.id], id(64)]),
      /Tokens unavailable/
    )
    await user(1)
    assert.equal(
      (await one('select public.traverse_tabletop_link($1,$2,$3) as destination', [link.id, [creature.id], id(65)]))
        .destination,
      other.id
    )
    assert.equal((await one('select count(*)::int n from public.tabletop_events')).n, 4)
    await db.exec('reset role')
    const missRoll = await one(
      "insert into public.dice_rolls(actor_id,command_id,request_hash,campaign_character_id,campaign_id,visibility,action_type,name,result) values($1,$2,$3,$4,$5,'campaign','attack','Ataque',$6) returning id",
      [id(2), id(73), 'd'.repeat(64), id(20), id(10), {total: 4, details: {attack: 'attack_test', revision: 1}}]
    )
    const pendingRoll = await one(
      "insert into public.dice_rolls(actor_id,command_id,request_hash,campaign_character_id,campaign_id,visibility,action_type,name,result) values($1,$2,$3,$4,$5,'campaign','attack','Ataque',$6) returning id",
      [id(2), id(74), 'e'.repeat(64), id(20), id(10), {total: 9, details: {attack: 'attack_test', revision: 1}}]
    )
    await db.exec('set role service_role')
    const missed = await one('select (public.request_tabletop_attack($1,$2,$3,$4,$5,$6)).*', [
      id(2),
      id(73),
      token.id,
      creature.id,
      'attack_test',
      missRoll.id,
    ])
    assert.equal(
      (
        await one('select (public.resolve_tabletop_attack($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)).status as status', [
          id(1),
          missed.id,
          id(75),
          false,
          null,
          null,
          null,
          null,
          null,
          'f'.repeat(64),
        ])
      ).status,
      'missed'
    )
    const pending = await one('select (public.request_tabletop_attack($1,$2,$3,$4,$5,$6)).*', [
      id(2),
      id(74),
      token.id,
      creature.id,
      'attack_test',
      pendingRoll.id,
    ])
    await user(1)
    await db.query('delete from public.tabletop_tokens where id=$1', [creature.id])
    assert.equal(
      (await one('select status from public.tabletop_attack_requests where id=$1', [pending.id])).status,
      'cancelled'
    )
    assert.equal((await one('select count(*)::int n from public.campaign_characters where id=$1', [id(21)])).n, 1)
    assert.equal((await one('select count(*)::int n from public.game_actions')).n, 1)
    assert.equal(other.status, 'prepared')
  } finally {
    await db.close()
  }
})
