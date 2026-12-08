import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {creationDraft} from '../src/domain/character-creation.js'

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
]
const read = name => readFile(new URL(`../supabase/migrations/${name}`, import.meta.url), 'utf8')

test('RPC local confirma ficha, evento e ritual em uma transação; repetição não duplica', async () => {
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
    for (const name of names) await db.exec(await read(name))
    assert.equal((await db.query('select count(*)::int n from public.official_nex_milestones')).rows[0].n, 60)
    assert.match(
      (await db.query("select label from public.official_nex_milestones where class_id='especialista' and nex=40"))
        .rows[0].label,
      /Engenhosidade/
    )
    await db.query('insert into auth.users(id,email) values($1,$2),($3,$4)', [
      id(1),
      'master@test.local',
      id(2),
      'player@test.local',
    ])
    for (const [n, role] of [
      [1, 'master'],
      [2, 'player'],
    ])
      await db.query(
        'insert into public.managed_accounts(user_id,username,display_name,role,active,must_change_password) values($1,$2,$2,$3,true,false)',
        [id(n), `agent.${n}`, role]
      )
    const sheet = creationDraft().sheet_data
    sheet.identity.class = {id: 'ocultista', label: 'Ocultista', version: '1'}
    sheet.identity.nex = 5
    await db.query('insert into public.characters(id,owner_id,name,sheet_data) values($1,$2,$3,$4)', [
      id(10),
      id(2),
      'Ocultista',
      sheet,
    ])
    const progressed = structuredClone(sheet)
    progressed.identity.nex = 10
    progressed.identity.path = {id: 'ocultista_trilha_ampliar_ritual', label: 'Conduíte', version: '1'}
    const selected = [{id: 'luz', element: 'Energia', kind: 'normal'}]
    const snapshot = {schema_version: 1, rituals: selected}
    const args = [id(2), id(40), 'a'.repeat(64), id(10), null, 1, 5, 10, [10], progressed, snapshot, selected]
    await db.exec('set role authenticated')
    await assert.rejects(
      db.query('select public.confirm_nex_progression_v2($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)', args),
      /permission denied/
    )
    await db.exec('reset role;set role service_role')
    const call = values =>
      db.query('select (public.confirm_nex_progression_v2($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)).id as id', values)
    const badRitual = [{id: 'ritual_inexistente', element: 'Energia', kind: 'normal'}]
    await assert.rejects(
      call([...args.slice(0, 10), {schema_version: 1, rituals: badRitual}, badRitual]),
      /Ritual unavailable/
    )
    assert.equal(
      (await db.query("select sheet_data #>> '{identity,nex}' as nex from public.characters where id=$1", [id(10)]))
        .rows[0].nex,
      '5'
    )
    assert.equal((await db.query('select count(*)::int n from public.progression_events')).rows[0].n, 0)
    const first = (await call(args)).rows[0].id
    assert.equal((await call(args)).rows[0].id, first)
    assert.equal((await db.query('select count(*)::int n from public.progression_events')).rows[0].n, 1)
    assert.equal((await db.query('select count(*)::int n from public.official_ritual_claims')).rows[0].n, 1)
    assert.equal(
      (await db.query('select count(*)::int n from public.content_instances where character_id=$1', [id(10)])).rows[0]
        .n,
      1
    )
    assert.equal(
      (await db.query("select sheet_data #>> '{identity,nex}' as nex from public.characters where id=$1", [id(10)]))
        .rows[0].nex,
      '10'
    )
    const duplicateSheet = structuredClone(progressed)
    duplicateSheet.identity.nex = 15
    const revision = (await db.query('select revision from public.characters where id=$1', [id(10)])).rows[0].revision
    await assert.rejects(
      call([id(2), id(44), 'e'.repeat(64), id(10), null, revision, 10, 15, [15], duplicateSheet, snapshot, selected]),
      /Ritual already known/
    )
    assert.equal(
      (await db.query("select sheet_data #>> '{identity,nex}' as nex from public.characters where id=$1", [id(10)]))
        .rows[0].nex,
      '10'
    )
    await db.exec('reset role')
    await db.query('insert into public.campaigns(id,owner_id,name) values($1,$2,$3)', [id(20), id(1), 'Campanha'])
    await db.query(
      "insert into public.campaign_characters(id,campaign_id,owner_id,kind,name,sheet_data) values($1,$2,$3,'player_character',$4,$5)",
      [id(30), id(20), id(2), 'Cópia', sheet]
    )
    await db.exec('set role service_role')
    const campaignArgs = [id(1), id(42), 'c'.repeat(64), null, id(30), 1, 5, 10, [10], progressed, snapshot, selected]
    await call(campaignArgs)
    assert.equal(
      (
        await db.query("select sheet_data #>> '{identity,nex}' as nex from public.campaign_characters where id=$1", [
          id(30),
        ])
      ).rows[0].nex,
      '10'
    )
    assert.equal(
      (await db.query('select count(*)::int n from public.content_instances where campaign_character_id=$1', [id(30)]))
        .rows[0].n,
      1
    )
    assert.equal(
      (await db.query('select count(*)::int n from public.content_instances where character_id=$1', [id(10)])).rows[0]
        .n,
      1
    )
    await db.exec('reset role')
    const nearFinal = structuredClone(sheet)
    nearFinal.identity.nex = 95
    nearFinal.identity.path = {id: 'ocultista_trilha_saber_ampliado', label: 'Graduado', version: '1'}
    const finalSheet = structuredClone(nearFinal)
    finalSheet.identity.nex = 99
    await db.query('insert into public.characters(id,owner_id,name,sheet_data) values($1,$2,$3,$4)', [
      id(11),
      id(2),
      'Final',
      sheet,
    ])
    await db.exec('set role service_role')
    await db.query('update public.characters set sheet_data=$1 where id=$2', [nearFinal, id(11)])
    const finalRituals = [
      {id: 'luz', element: 'Energia', kind: 'normal'},
      {id: 'conhecendo_o_medo', element: 'Medo', kind: 'fixed'},
    ]
    await call([
      id(2),
      id(43),
      'd'.repeat(64),
      id(11),
      null,
      2,
      95,
      99,
      [99],
      finalSheet,
      {schema_version: 1, rituals: finalRituals},
      finalRituals,
    ])
    assert.equal(
      (await db.query('select count(*)::int n from public.official_ritual_claims where character_id=$1', [id(11)]))
        .rows[0].n,
      2
    )
    await assert.rejects(
      call([id(2), id(41), 'b'.repeat(64), id(10), null, 1, 5, 10, [10], progressed, snapshot, selected]),
      /Sheet revision changed/
    )
    await assert.rejects(
      call([id(2), id(40), 'b'.repeat(64), id(10), null, 1, 5, 10, [10], progressed, snapshot, selected]),
      /Command reused/
    )
  } finally {
    await db.close()
  }
})
