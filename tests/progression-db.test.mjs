import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {emptySheet} from '../src/domain/character-sheet.js'

const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const migrationNames = [
  '001_initial.sql',
  '002_private_auth.sql',
  '003_fix_admin_creation.sql',
  '20261105120000_character_creation_foundation.sql',
  '20261106120000_dice_roll_history.sql',
  '20261107120000_game_resource_actions.sql',
  '20261108120000_character_progression.sql',
]

test('progressão SQL local: guarda, revisão, idempotência e isolamento da original', async () => {
  const db = new PGlite()
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role bypassrls; create role supabase_auth_admin;
  create schema auth; create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb default '{}',raw_app_meta_data jsonb default '{}',encrypted_password text default 'fixture');
  create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
  grant usage on schema auth to authenticated; grant execute on function auth.uid() to authenticated;
  create schema storage; create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
  create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text references storage.buckets(id),name text,unique(bucket_id,name));
  alter table storage.objects enable row level security; grant usage on schema storage to authenticated,anon;
  grant select,insert,update,delete on storage.objects to authenticated,anon;`)
    for (const name of migrationNames)
      await db.exec(await readFile(new URL(`../supabase/migrations/${name}`, import.meta.url), 'utf8'))
    for (const [n, role] of [
      [1, 'master'],
      [2, 'player'],
      [3, 'player'],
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
    const sheet = emptySheet()
    sheet.identity.nex = 5
    sheet.modules.mesa_editor_v1 = {progression_mode: 'nex'}
    await db.query('insert into public.characters(id,owner_id,name,sheet_data) values($1,$2,$3,$4)', [
      id(10),
      id(2),
      'Original',
      sheet,
    ])
    await db.query('insert into public.campaigns(id,owner_id,name) values($1,$2,$3)', [id(20), id(1), 'Campanha'])
    await db.query(
      "insert into public.campaign_characters(id,campaign_id,owner_id,source_character_id,kind,name,sheet_data) values($1,$2,$3,$4,'player_character',$5,$6)",
      [id(30), id(20), id(2), id(10), 'Cópia', sheet]
    )
    await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub','${id(2)}',false)`)
    const forged = structuredClone(sheet)
    forged.identity.nex = 99
    await assert.rejects(
      db.query('update public.characters set sheet_data=$1 where id=$2', [forged, id(10)]),
      /Use progression command/
    )
    await assert.rejects(
      db.query('insert into public.characters(owner_id,name,sheet_data) values($1,$2,$3)', [
        id(2),
        'Começo forjado',
        forged,
      ]),
      /Standard characters start at NEX 5/
    )
    forged.modules.mesa_editor_v1.progression_mode = 'level'
    await assert.rejects(
      db.query('insert into public.characters(owner_id,name,sheet_data) values($1,$2,$3)', [
        id(2),
        'Perfil forjado',
        forged,
      ]),
      /Standard characters start at NEX 5/
    )
    await assert.rejects(
      db.query('insert into public.characters(owner_id,name,sheet_data) values($1,$2,$3)', [id(2), 'Legado novo', {}]),
      /Standard characters start at NEX 5/
    )
    await assert.rejects(
      db.query('update public.characters set sheet_data=$1 where id=$2', [forged, id(10)]),
      /Use progression command/
    )
    await assert.rejects(
      db.query('select public.confirm_nex_progression($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)', [
        id(2),
        id(40),
        'a'.repeat(64),
        id(10),
        null,
        1,
        5,
        10,
        [10],
        forged,
        {},
      ]),
      /permission denied/
    )
    await db.exec('reset role')
    const advanced = structuredClone(sheet)
    advanced.identity.nex = 10
    const args = [id(2), id(40), 'a'.repeat(64), id(10), null, 1, 5, 10, [10], advanced, {schema_version: 1}]
    await db.exec('set role service_role')
    const first = (
      await db.query('select (public.confirm_nex_progression($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)).id as id', args)
    ).rows[0].id
    const repeated = (
      await db.query('select (public.confirm_nex_progression($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)).id as id', args)
    ).rows[0].id
    assert.equal(repeated, first)
    assert.equal((await db.query('select count(*)::int as n from public.progression_events')).rows[0].n, 1)
    assert.equal(
      (
        await db.query("select revision,sheet_data #>> '{identity,nex}' as nex from public.characters where id=$1", [
          id(10),
        ])
      ).rows[0].nex,
      '10'
    )
    assert.equal(
      (
        await db.query("select sheet_data #>> '{identity,nex}' as nex from public.campaign_characters where id=$1", [
          id(30),
        ])
      ).rows[0].nex,
      '5'
    )
    await assert.rejects(
      db.query('select public.confirm_nex_progression($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)', [
        id(2),
        id(41),
        'b'.repeat(64),
        id(10),
        null,
        1,
        5,
        15,
        [10, 15],
        {...advanced, identity: {nex: 15}},
        {schema_version: 1},
      ]),
      /Sheet revision changed/
    )
    await assert.rejects(
      db.query('select public.confirm_nex_progression($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)', [
        id(2),
        id(42),
        'c'.repeat(64),
        id(10),
        null,
        2,
        10,
        20,
        [20],
        {...advanced, identity: {nex: 20}},
        {schema_version: 1},
      ]),
      /Invalid NEX path/
    )
    const final = structuredClone(sheet)
    final.identity.nex = 99
    await db.query('select public.confirm_nex_progression($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)', [
      id(1),
      id(43),
      'd'.repeat(64),
      null,
      id(30),
      1,
      5,
      99,
      [10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70, 75, 80, 85, 90, 95, 99],
      final,
      {schema_version: 1},
    ])
    assert.equal(
      (
        await db.query("select sheet_data #>> '{identity,nex}' as nex from public.campaign_characters where id=$1", [
          id(30),
        ])
      ).rows[0].nex,
      '99'
    )
    assert.equal(
      (await db.query("select sheet_data #>> '{identity,nex}' as nex from public.characters where id=$1", [id(10)]))
        .rows[0].nex,
      '10'
    )
    await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub','${id(3)}',false)`)
    assert.equal((await db.query('select count(*)::int n from public.progression_events')).rows[0].n, 0)
    await db.exec('reset role')
    await db.query('delete from public.characters where id=$1', [id(10)])
    assert.equal(
      (await db.query('select character_id from public.progression_events where id=$1', [first])).rows[0].character_id,
      null
    )
  } finally {
    await db.close()
  }
})
