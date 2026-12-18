import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {emptySheet} from '../src/domain/character-sheet.js'
import {mesaDatabase} from './helpers/mesa-database.mjs'
import {canAddSheetToken, tokenImageId, tokenVariant} from '../src/domain/rules/character-token.js'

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
  '20261112120000_campaign_deletion.sql',
  '20261113120000_tabletop_scene_simplification.sql',
  '20261114120000_narrative_npcs.sql',
  '20261115120000_official_origins.sql',
  '20261116120000_character_tokens.sql',
  '20261125120000_campaign_entities.sql',
]

test('variantes priorizam Caído, Armado e Normal sem criar condições', () => {
  const sheet = emptySheet()
  sheet.modules.token_state_v1 = {
    normal_asset_id: id(50),
    armed_asset_id: id(51),
    down_asset_id: id(52),
    in_combat: true,
  }
  assert.equal(tokenVariant(sheet), 'armed')
  assert.equal(tokenImageId(sheet), id(51))
  sheet.conditions = [{id: 'caido', label: 'Caído', version: 'manual-1'}]
  assert.equal(tokenVariant(sheet), 'down')
  assert.equal(tokenImageId(sheet), id(52))
  delete sheet.modules.token_state_v1.down_asset_id
  assert.equal(tokenImageId(sheet), id(50))
  sheet.modules.condition_0 = {active: false}
  assert.equal(tokenVariant(sheet), 'armed')
  delete sheet.modules.token_state_v1.armed_asset_id
  assert.equal(tokenImageId(sheet), id(50))
  sheet.modules.token_state_v1.in_combat = false
  assert.equal(tokenVariant(sheet), 'normal')
  assert.equal(tokenImageId(sheet), id(50))
})

test('mestre acrescenta tokens ao NPC com ficha, mas não à ficha de um jogador', () => {
  const can = (row, extra = {}) => canAddSheetToken({editable: true, master: true, row, userId: id(1), ...extra})
  assert.equal(can({kind: 'npc', owner_id: null}), true)
  assert.equal(can({kind: 'player_character', owner_id: id(2)}), false)
  assert.equal(can({owner_id: id(2), liveLink: true}), false)
  assert.equal(can({owner_id: id(1)}), true)
  assert.equal(can({owner_id: id(2)}, {master: false, userId: id(2)}), true)
  assert.equal(can({kind: 'npc', owner_id: null}, {editable: false}), false)
})

test('SQL local sincroniza imagens para a mesa, preserva geometria e limita edição do jogador', async () => {
  const db = new PGlite(),
    one = async (sql, args = []) => (await db.query(sql, args)).rows[0]
  const as = async n =>
    db.exec(`reset role;set role authenticated;select set_config('request.jwt.claim.sub','${id(n)}',false)`)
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
      await db.exec(await readFile(new URL(`../supabase/migrations/${name}`, import.meta.url), 'utf8'))
    for (const [n, role] of [
      [1, 'master'],
      [2, 'player'],
      [3, 'player'],
      [4, 'master'],
    ]) {
      await db.query('insert into auth.users(id,email,raw_app_meta_data) values($1,$2,$3)', [
        id(n),
        `tokens${n}@example.test`,
        {mesa_username: `tokens.${n}`},
      ])
      await db.query(
        'insert into public.managed_accounts(user_id,username,display_name,role,active,must_change_password) values($1,$2,$2,$3,true,false)',
        [id(n), `tokens.${n}`, role]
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
    await db.query('insert into public.campaign_members(campaign_id,user_id) values($1,$2),($1,$3)', [
      id(10),
      id(2),
      id(3),
    ])
    const sheet = emptySheet()
    await db.query(
      "insert into public.campaign_characters(id,campaign_id,owner_id,kind,name,sheet_data) values($1,$2,$3,'player_character','Um',$4),($5,$2,$6,'player_character','Dois',$4)",
      [id(20), id(10), id(2), sheet, id(21), id(3)]
    )
    await as(1)
    const scene = await one("insert into public.tabletop_scenes(campaign_id,name) values($1,'Ativa') returning *", [
      id(10),
    ])
    await db.query('select public.activate_tabletop_scene($1,$2)', [scene.id, Number(scene.revision)])
    const manual = await one(
      "insert into public.media_assets(campaign_id,slot,visibility,mime_type,byte_size) values($1,'token','private','image/png',100) returning id",
      [id(10)]
    )
    const token = await one(
      'insert into public.tabletop_tokens(scene_id,campaign_character_id,display_name,x,y,size,image_asset_id) values($1,$2,$3,.3,.4,1.7,$4) returning *',
      [scene.id, id(20), 'Um', manual.id]
    )
    await as(2)
    const add = async character =>
      (
        await one(
          "insert into public.media_assets(campaign_character_id,slot,visibility,mime_type,byte_size) values($1,'token','private','image/png',100) returning id",
          [character]
        )
      ).id
    const normal = await add(id(20)),
      armed = await add(id(20)),
      down = await add(id(20))
    assert.equal(
      (await db.query("update public.campaign_characters set name='Inválido' where id=$1", [id(20)])).affectedRows,
      0
    )
    const set = async (field, value, character = id(20)) => {
      const revision = Number(
        (await one('select revision from public.campaign_characters where id=$1', [character])).revision
      )
      return one('select public.set_campaign_character_token_setting($1,$2,$3,$4) as revision', [
        character,
        field,
        value,
        revision,
      ])
    }
    await set('normal_asset_id', normal)
    let updated = await one('select * from public.tabletop_tokens where id=$1', [token.id])
    assert.equal(updated.automatic_image_asset_id, normal)
    assert.equal(updated.image_asset_id, manual.id)
    assert.equal(Number(updated.x), 0.3)
    assert.equal(Number(updated.y), 0.4)
    assert.equal(Number(updated.size), 1.7)
    await assert.rejects(
      db.query('update public.tabletop_tokens set automatic_image_asset_id=$1 where id=$2', [down, token.id]),
      /permission denied/i
    )
    await set('armed_asset_id', armed)
    await set('down_asset_id', down)
    await set('in_combat', 'true')
    assert.equal(
      (await one('select automatic_image_asset_id from public.tabletop_tokens where id=$1', [token.id]))
        .automatic_image_asset_id,
      armed
    )
    const currentRevision = Number(
      (await one('select revision from public.campaign_characters where id=$1', [id(20)])).revision
    )
    await as(3)
    assert.equal((await one('select count(*)::int n from public.media_assets where id=$1', [armed])).n, 1)
    assert.equal((await one('select count(*)::int n from public.media_assets where id=$1', [normal])).n, 0)
    await assert.rejects(
      db.query('select public.set_campaign_character_token_setting($1,$2,$3,$4)', [
        id(20),
        'in_combat',
        'false',
        currentRevision,
      ]),
      /unavailable|stale/i
    )
    await as(1)
    const current = (await one('select sheet_data from public.campaign_characters where id=$1', [id(20)])).sheet_data
    current.conditions = [{id: 'caido', label: 'Caído', version: 'manual-1'}]
    await db.query('update public.campaign_characters set sheet_data=$1 where id=$2', [current, id(20)])
    updated = await one('select * from public.tabletop_tokens where id=$1', [token.id])
    assert.equal(updated.automatic_image_asset_id, down)
    assert.equal(updated.image_asset_id, manual.id)
    assert.equal(Number(updated.x), 0.3)
    assert.equal(Number(updated.y), 0.4)
    assert.equal(Number(updated.size), 1.7)
    await as(2)
    await set('down_asset_id', null)
    assert.equal(
      (await one('select automatic_image_asset_id from public.tabletop_tokens where id=$1', [token.id]))
        .automatic_image_asset_id,
      normal
    )
    await assert.rejects(set('normal_asset_id', manual.id), /Token image unavailable/i)
    await assert.rejects(set('armed_asset_id', id(99)), /Token image unavailable/i)
    await as(1)
    const otherAsset = await one(
      "insert into public.media_assets(campaign_character_id,slot,visibility,mime_type,byte_size) values($1,'token','private','image/png',100) returning id",
      [id(21)]
    )
    await as(2)
    await assert.rejects(set('normal_asset_id', otherAsset.id), /Token image unavailable/i)
    assert.equal(
      (
        await one(
          "select count(*)::int n from pg_publication_tables where pubname='supabase_realtime' and tablename='tabletop_tokens'"
        )
      ).n,
      1
    )
    await db.exec('reset role;set role service_role')
    const campaignRevision = Number((await one('select revision from public.campaigns where id=$1', [id(10)])).revision)
    const job = await one('select (public.begin_campaign_deletion($1,$2,$3,$4,$5)).*', [
      id(1),
      id(10),
      'Mesa A',
      campaignRevision,
      id(70),
    ])
    const files = (
      await db.query(
        'select * from public.campaign_deletion_files where job_id=$1 and target_asset_id is not null order by id',
        [job.id]
      )
    ).rows
    for (const [index, file] of files.entries()) {
      const lease = id(100 + index)
      await db.query('select public.claim_campaign_file_copy($1,$2,$3)', [id(1), job.id, lease])
      await db.query('select public.mark_campaign_file_copied($1,$2,$3,$4,$5)', [
        id(1),
        job.id,
        file.id,
        lease,
        'a'.repeat(64),
      ])
    }
    const finished = await one('select (public.finalize_campaign_deletion($1,$2)).status status', [id(1), job.id])
    assert.equal(finished.status, 'cleanup')
    assert.equal(
      (
        await one('select count(*)::int n from public.characters where preserved_from_campaign_character_id=$1', [
          id(20),
        ])
      ).n,
      1
    )
    const preserved = await one(
      'select id,sheet_data from public.characters where preserved_from_campaign_character_id=$1',
      [id(20)]
    )
    const copied = (
      await db.query(
        "select source_asset_id,target_asset_id from public.campaign_deletion_files where job_id=$1 and target_kind='character'",
        [job.id]
      )
    ).rows
    const replacement = new Map(copied.map(file => [file.source_asset_id, file.target_asset_id]))
    assert.equal(preserved.sheet_data.modules.token_state_v1.normal_asset_id, replacement.get(normal))
    assert.equal(preserved.sheet_data.modules.token_state_v1.armed_asset_id, replacement.get(armed))
    assert.equal(preserved.sheet_data.modules.token_state_v1.down_asset_id, null)
    assert.equal(
      (await one('select count(*)::int n from public.media_assets where character_id=$1', [preserved.id])).n,
      3
    )
  } finally {
    await db.close()
  }
})

test('token avulso do NPC com ficha é aceito pelo banco atual e aparece no Tabletop', async () => {
  const db = await mesaDatabase(),
    one = async (sql, args = []) => (await db.query(sql, args)).rows[0]
  try {
    await db.query('insert into auth.users(id,email,raw_app_meta_data) values($1,$2,$3)', [
      id(1),
      'tokens1@example.test',
      {mesa_username: 'tokens.1'},
    ])
    await db.query(
      "insert into public.managed_accounts(user_id,username,display_name,role,active,must_change_password) values($1,'tokens.1','tokens.1','master',true,false)",
      [id(1)]
    )
    await db.query('insert into public.campaigns(id,owner_id,name) values($1,$2,$3)', [id(10), id(1), 'Mesa'])
    await db.exec(`set role authenticated;select set_config('request.jwt.claim.sub','${id(1)}',false)`)
    const sheet = emptySheet()
    const npc = await one(
      "insert into public.campaign_characters(campaign_id,kind,name,sheet_data) values($1,'npc','Helena',$2) returning *",
      [id(10), sheet]
    )
    assert.equal(canAddSheetToken({editable: true, master: true, row: npc, userId: id(1)}), true)
    const asset = await one(
      "insert into public.media_assets(campaign_character_id,slot,visibility,mime_type,byte_size) values($1,'token','private','image/png',100) returning id",
      [npc.id]
    )
    sheet.modules.token_state_v1 = {gallery: [{id: id(60), name: 'Disfarce', asset_id: asset.id}]}
    const saved = await db.query(
      'update public.campaign_characters set sheet_data=$1 where id=$2 and revision=$3 returning id',
      [sheet, npc.id, npc.revision]
    )
    assert.equal(saved.rows.length, 1)
    const looks = (await db.query('select * from public.list_tabletop_token_appearances($1,null)', [npc.id])).rows
    assert.ok(looks.some(row => row.name === 'Disfarce'))
  } finally {
    await db.close()
  }
})
