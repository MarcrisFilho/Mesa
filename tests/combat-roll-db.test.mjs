import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {emptySheet} from '../src/domain/character-sheet.js'
import {manualCatalogInstance} from '../src/domain/rules/manual-catalog-content.js'

const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const names = [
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
  '20261117120000_official_items.sql',
  '20261118120000_official_abilities.sql',
  '20261119120000_official_rituals.sql',
  '20261120120000_initial_training_and_occultist_powers.sql',
  '20261121120000_fix_initial_training_origin.sql',
  '20261122120000_interactive_nex_progression.sql',
  '20261123120000_combat_roll_critical.sql',
  '20261124120000_dice_roll_critical_read_lock.sql',
]

test('SQL local: crítico é consumido uma vez e funções antigas de alvo são revogadas', async () => {
  const db = new PGlite()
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
    for (const name of names)
      await db.exec(await readFile(new URL(`../supabase/migrations/${name}`, import.meta.url), 'utf8'))
    await db.exec(
      await readFile(
        new URL('../supabase/migrations/20261124120000_dice_roll_critical_read_lock.sql', import.meta.url),
        'utf8'
      )
    )
    assert.equal(
      (await db.query("select has_table_privilege('service_role','public.dice_rolls','UPDATE') as allowed")).rows[0]
        .allowed,
      false
    )
    await db.query('insert into auth.users(id,email) values($1,$2)', [id(1), 'player@test.local'])
    await db.query(
      'insert into public.managed_accounts(user_id,username,display_name,role,active,must_change_password) values($1,$2,$2,$3,true,false)',
      [id(1), 'player.1', 'player']
    )
    const sheet = emptySheet()
    sheet.identity.nex = 5
    await db.query('insert into public.characters(id,owner_id,name,sheet_data) values($1,$2,$3,$4)', [
      id(2),
      id(1),
      'Teste',
      sheet,
    ])
    const revision = (await db.query('select revision from public.characters where id=$1', [id(2)])).rows[0].revision
    const call = (command, type, result, source = null, actor = id(1)) =>
      db.query('select (public.record_dice_roll_v2($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)).id as id', [
        actor,
        command,
        'a'.repeat(64),
        id(2),
        null,
        null,
        'personal',
        type,
        type,
        result,
        revision,
        source,
      ])
    const attackResult = {details: {attack: 'unarmed', revision, critical: {isCritical: true}}}
    const damageResult = {details: {attack: 'unarmed', critical: {multiplier: 2}}}
    await db.exec('set role service_role')
    const attack = (await call(id(10), 'attack', attackResult)).rows[0]
    const damage = (await call(id(11), 'damage', damageResult, attack.id)).rows[0]
    const history = (
      await db.query('select action_type,result,critical_source_roll_id from public.dice_rolls where id=$1', [
        damage.id,
      ])
    ).rows[0]
    assert.equal(history.action_type, 'damage')
    assert.equal(history.result.details.attack, 'unarmed')
    assert.equal(history.critical_source_roll_id, attack.id)
    assert.equal((await call(id(11), 'damage', damageResult, attack.id)).rows[0].id, damage.id)
    await assert.rejects(call(id(12), 'damage', damageResult, attack.id), /unique|duplicate/i)
    await assert.rejects(call(id(13), 'damage', damageResult, attack.id, id(3)), /invalid/i)
    const second = (await call(id(15), 'attack', attackResult)).rows[0]
    await call(id(16), 'attack', {details: {attack: 'unarmed', revision, critical: {isCritical: false}}})
    await assert.rejects(call(id(17), 'damage', damageResult, second.id), /stale|invalid/i)
    const combinedResult = {
      type: 'attack_action',
      details: {
        attack: 'unarmed',
        revision,
        critical: {natural: 20, threshold: 20, multiplier: 2, automaticCritical: true},
        damageRoll: {type: 'damage', total: 8, dice: [{sides: 3, value: 3, selected: true}]},
      },
    }
    const combined = (await call(id(18), 'attack', combinedResult)).rows[0]
    assert.equal(
      (
        await db.query("select result #>> '{details,damageRoll,total}' as damage from public.dice_rolls where id=$1", [
          combined.id,
        ])
      ).rows[0].damage,
      '8'
    )
    await assert.rejects(call(id(19), 'damage', damageResult, combined.id), /stale|invalid/i)
    await db.exec('reset role;set role authenticated')
    await assert.rejects(call(id(14), 'damage', damageResult, attack.id), /permission denied/i)
    await assert.rejects(
      db.query('select public.request_tabletop_attack($1,$2,$3,$4,$5,$6)', [
        id(1),
        id(20),
        id(21),
        id(22),
        'unarmed',
        attack.id,
      ]),
      /permission denied/i
    )
    await db.exec('reset role;set role service_role')
    await assert.rejects(
      db.query('select public.request_tabletop_attack($1,$2,$3,$4,$5,$6)', [
        id(1),
        id(20),
        id(21),
        id(22),
        'unarmed',
        attack.id,
      ]),
      /permission denied/i
    )
    await db.exec('reset role;set role authenticated')
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id(1)])
    const manual = manualCatalogInstance(
      {id: 'ritual_teste', name: 'Teste', circle: 4, data: {descricao: 'Manual.'}},
      'rituals',
      'Energia',
      sheet.rules
    )
    const added = (
      await db.query('insert into public.content_instances(character_id,data) values($1,$2) returning id', [
        id(2),
        manual,
      ])
    ).rows[0]
    assert.ok(added.id)
    assert.equal(
      (await db.query('select count(*)::int n from public.official_ritual_claims where instance_id=$1', [added.id]))
        .rows[0].n,
      0
    )
  } finally {
    await db.close()
  }
})
