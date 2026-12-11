import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {creationDraft} from '../src/domain/character-creation.js'
import {validateDocument} from '../src/domain/contracts.js'
import {
  filterOfficialRituals,
  ritualCircleAvailable,
  ritualClaimBlockReason,
  ritualClaimWarning,
} from '../src/domain/rules/official-ritual.js'
import {seededCatalog} from './helpers/official-catalogs.mjs'

const read = name => readFile(new URL(`../${name}`, import.meta.url), 'utf8')
const seed = await seededCatalog('20261119120000_official_rituals.sql', 'official_rituals')
const groups = [1, 2, 3, 4].map(circle => seed.filter(({data}) => data.circulo === circle).map(({data}) => data))
const records = groups.flat()
const rows = records.map(data => ({id: data.id, name: data.nome, circle: data.circulo, element: data.elemento, data}))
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
  '20261117120000_official_items.sql',
  '20261118120000_official_abilities.sql',
]

test('82 rituais únicos, filtros e versões sem custo base inventado', () => {
  assert.deepEqual(
    groups.map(group => group.length),
    [26, 22, 17, 17]
  )
  assert.equal(records.length, 82)
  assert.equal(new Set(records.map(row => row.id)).size, 82)
  assert.deepEqual(
    Object.fromEntries(
      ['Conhecimento', 'Energia', 'Morte', 'Sangue', 'Medo', 'Varia'].map(element => [
        element,
        rows.filter(row => row.element === element).length,
      ])
    ),
    {Conhecimento: 18, Energia: 18, Morte: 18, Sangue: 18, Medo: 9, Varia: 1}
  )
  assert.equal(
    records.every(
      row =>
        Number.isInteger(row.custo_pe_base) && row.custo_pe_base > 0 && row.automatizacao === 'manual_ate_validacao'
    ),
    true
  )
  assert.equal(filterOfficialRituals(rows, {element: 'Conhecimento'}).length, 19) // inclui Amaldiçoar Arma
  assert.equal(filterOfficialRituals(rows, {element: 'Varia'}).length, 1)
  assert.equal(filterOfficialRituals(rows, {circle: 4}).length, 17)
  assert.equal(filterOfficialRituals(rows, {search: 'AMALDIÇOAR ARMA'}).length, 1)
  assert.equal(filterOfficialRituals(rows, {element: 'Medo', circle: 4}).length, 5)
  const sheet = creationDraft().sheet_data
  sheet.identity.class = {id: 'ocultista', version: '1', label: 'Ocultista'}
  sheet.identity.nex = 5
  assert.equal(ritualCircleAvailable(sheet), 1)
  // Círculo, Medo e classe só avisam; o botão Aprender continua liberado.
  assert.equal(
    ritualClaimBlockReason(
      rows.find(row => row.id === 'controle_mental'),
      sheet
    ),
    ''
  )
  assert.match(
    ritualClaimWarning(
      rows.find(row => row.id === 'controle_mental'),
      sheet
    ),
    /4º círculo/
  )
  assert.match(
    ritualClaimWarning(
      rows.find(row => row.id === 'cineraria'),
      sheet
    ),
    /Medo/
  )
  const fighter = structuredClone(sheet)
  fighter.identity.class = {id: 'combatente', version: '1', label: 'Combatente'}
  assert.match(
    ritualClaimWarning(
      rows.find(row => row.id === 'luz'),
      fighter
    ),
    /Ocultista/
  )
  assert.match(
    ritualClaimBlockReason(
      rows.find(row => row.id === 'luz'),
      sheet,
      [{data: {snapshot: {origin: {id: 'official-ritual:luz'}}}}]
    ),
    /já conhecido/
  )
  sheet.identity.nex = 25
  assert.equal(ritualCircleAvailable(sheet), 2)
  sheet.identity.nex = 55
  assert.equal(ritualCircleAvailable(sheet), 3)
  sheet.identity.nex = 85
  assert.equal(ritualCircleAvailable(sheet), 4)
})

test('SQL local preserva criações e protege seleção oficial, cópias e isolamento', async () => {
  const db = new PGlite()
  const user = async n =>
    db.exec(`reset role;set role authenticated;select set_config('request.jwt.claim.sub','${id(n)}',false)`)
  const claim = async (personal, campaign, ritual, element = null) =>
    (await db.query('select public.claim_official_ritual($1,$2,$3,$4) as id', [personal, campaign, ritual, element]))
      .rows[0].id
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
    for (const name of migrations) await db.exec(await read(`supabase/migrations/${name}`))
    const sheet = creationDraft().sheet_data
    sheet.identity.class = {id: 'ocultista', version: '1', label: 'Ocultista'}
    sheet.identity.nex = 5
    await db.query('insert into auth.users(id,email) values($1,$2),($3,$4),($5,$6)', [
      id(1),
      'master@test.local',
      id(2),
      'player@test.local',
      id(3),
      'other@test.local',
    ])
    for (const [n, role] of [
      [1, 'master'],
      [2, 'player'],
      [3, 'player'],
    ])
      await db.query(
        'insert into public.managed_accounts(user_id,username,display_name,role,active,must_change_password) values($1,$2,$2,$3,true,false)',
        [id(n), `ritual.${n}`, role]
      )
    await db.query('insert into public.campaigns(id,owner_id,name) values($1,$2,$3)', [id(20), id(1), 'Ritual local'])
    await db.query('insert into public.characters(id,owner_id,name,sheet_data) values($1,$2,$3,$4),($5,$6,$7,$4)', [
      id(10),
      id(2),
      'Ocultista',
      sheet,
      id(11),
      id(3),
      'Outro',
    ])
    await db.query(
      'insert into public.campaign_characters(id,campaign_id,owner_id,kind,name,sheet_data) values($1,$2,$3,$4,$5,$6)',
      [id(30), id(20), id(2), 'player_character', 'Cópia', sheet]
    )
    const custom = {
      schema_version: 1,
      snapshot: {
        schema_version: 1,
        name: 'Ritual homebrew',
        type: 'ritual',
        description: 'Preservar.',
        secondary_elements: [],
        rules: sheet.rules,
        mechanics: {},
        effects: [],
      },
      quantity: 1,
      equipped: false,
      state: {},
      modifications: [],
      curses: [],
      adjustments: [],
      notes: '',
    }
    await db.query('insert into public.content_instances(character_id,data) values($1,$2)', [id(10), custom])
    await db.exec(await read('supabase/migrations/20261119120000_official_rituals.sql'))
    assert.equal((await db.query('select count(*)::int n from public.official_rituals')).rows[0].n, 82)
    const seed = await read('supabase/migrations/20261119120000_official_rituals.sql')
    await db.exec(seed)
    assert.equal((await db.query('select count(*)::int n from public.official_rituals')).rows[0].n, 82)
    assert.deepEqual(
      (await db.query("select data from public.content_instances where data #>> '{snapshot,name}'='Ritual homebrew'"))
        .rows[0].data,
      custom
    )
    await user(2)
    assert.equal((await db.query('select count(*)::int n from public.official_rituals')).rows[0].n, 82)
    await assert.rejects(
      db.query("update public.official_rituals set name='Forjado' where id='luz'"),
      /permission denied/i
    )
    await assert.rejects(claim(id(11), null, 'luz', 'Energia'), /indisponível|autorizado/i)
    await assert.rejects(claim(null, id(30), 'luz', 'Energia'), /indisponível/i)
    await assert.rejects(claim(id(10), null, 'controle_mental', 'Conhecimento'), /Círculo/i)
    await assert.rejects(claim(id(10), null, 'cineraria', 'Medo'), /Medo/i)
    await assert.rejects(claim(id(10), null, 'amaldicoar_arma', null), /elemento/i)
    const first = await claim(id(10), null, 'amaldicoar_arma', 'Energia')
    assert.equal(await claim(id(10), null, 'amaldicoar_arma', 'Energia'), first)
    const variant = await claim(id(10), null, 'amaldicoar_arma', 'Morte')
    assert.notEqual(variant, first)
    assert.equal(await claim(id(10), null, 'amaldicoar_arma', 'Morte'), variant)
    await assert.rejects(claim(id(10), null, 'cicatrizacao', 'Morte'), /Limite/i)
    await assert.rejects(claim(id(10), null, 'enfeiticar', 'Conhecimento'), /Limite/i)
    const instance = (await db.query('select data from public.content_instances where id=$1', [first])).rows[0].data
    assert.equal(validateDocument('instance', instance), true)
    assert.equal(instance.snapshot.mechanics.extensions.catalog_json.includes('amaldicoar_arma'), true)
    assert.equal(instance.snapshot.effects.length, 0)
    assert.equal((await db.query('select count(*)::int n from public.official_ritual_claims')).rows[0].n, 2)
    await assert.rejects(
      db.query('insert into public.content_instances(character_id,data) values($1,$2)', [id(10), instance]),
      /claim_official_ritual/i
    )
    const forged = structuredClone(custom.snapshot)
    forged.origin = {id: 'official-ritual:luz', version: '1', label: 'Luz'}
    const creationId = (await db.query('insert into public.creations(document) values($1) returning id', [forged]))
      .rows[0].id
    await assert.rejects(
      db.query('insert into public.content_instances(character_id,source_creation_id,data) values($1,$2,$3)', [
        id(10),
        creationId,
        custom,
      ]),
      /claim_official_ritual/i
    )
    await assert.rejects(
      db.query(
        'insert into public.official_ritual_claims(character_id,ritual_id,instance_id,selected_element) values($1,$2,$3,$4)',
        [id(10), 'luz', first, 'Energia']
      ),
      /permission denied/i
    )
    await db.exec('reset role')
    await db.query('insert into public.campaigns(id,owner_id,name) values($1,$2,$3)', [
      id(21),
      id(1),
      'Outra campanha local',
    ])
    await db.query(
      'insert into public.campaign_characters(id,campaign_id,owner_id,source_character_id,kind,name,sheet_data) values($1,$2,$3,$4,$5,$6,$7)',
      [id(31), id(21), id(2), id(10), 'player_character', 'Cópia com rituais', sheet]
    )
    const copied = (
      await db.query(
        "select id,data from public.content_instances where campaign_character_id=$1 and data #>> '{snapshot,origin,id}'='official-ritual:amaldicoar_arma'",
        [id(31)]
      )
    ).rows[0]
    assert.ok(copied)
    assert.deepEqual(copied.data.snapshot, instance.snapshot)
    await user(1)
    await claim(null, id(30), 'luz', 'Energia')
    assert.equal(await claim(null, id(31), 'amaldicoar_arma', 'Energia'), copied.id)
    assert.equal(
      (
        await db.query('select count(*)::int n from public.official_ritual_claims where campaign_character_id=$1', [
          id(30),
        ])
      ).rows[0].n,
      1
    )
    await db.exec('reset role;set role anon')
    await assert.rejects(db.query('select * from public.official_rituals'), /permission denied/i)
    await assert.rejects(claim(id(10), null, 'luz', 'Energia'), /permission denied/i)
  } finally {
    await db.close()
  }
})
