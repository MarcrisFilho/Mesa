import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {emptySheet} from '../src/domain/character-sheet.js'
import {blankCreation} from '../src/domain/creations.js'
import {blankCreature} from '../src/domain/rules/creature-sheet.js'

const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const migrations = [
  '001_initial.sql',
  '002_private_auth.sql',
  '003_fix_admin_creation.sql',
  '20261105120000_character_creation_foundation.sql',
  '20261125120000_campaign_entities.sql',
]

test('NPC completo copia ficha e instâncias atomicamente, com autorização e comando idempotente', async () => {
  const db = new PGlite()
  const one = async (sql, args = []) => (await db.query(sql, args)).rows[0]
  const user = async n =>
    db.exec(`reset role; set role authenticated; select set_config('request.jwt.claim.sub','${id(n)}',false)`)
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role bypassrls; create role supabase_auth_admin;
   create schema auth; create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb default '{}',raw_app_meta_data jsonb default '{}',encrypted_password text default 'fixture');
   create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
   grant usage on schema auth to authenticated; grant execute on function auth.uid() to authenticated;
   create schema storage; create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
   create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text references storage.buckets(id),name text,unique(bucket_id,name));
   alter table storage.objects enable row level security; grant usage on schema storage to authenticated,anon;
   grant select,insert,update,delete on storage.objects to authenticated,anon;`)
    for (const name of migrations)
      await db.exec(await readFile(new URL(`../supabase/migrations/${name}`, import.meta.url), 'utf8'))
    for (const [n, role] of [
      [1, 'master'],
      [2, 'player'],
      [3, 'master'],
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
    await db.query('insert into public.campaigns(id,owner_id,name) values($1,$2,$3)', [id(20), id(1), 'Mesa'])
    const sheet = emptySheet()
    sheet.identity.nex = 10
    sheet.modules.mesa_editor_v1 = {portrait_asset_id: id(99)}
    sheet.modules.token_state_v1 = {normal_asset_id: id(98)}
    await db.query('insert into public.characters(id,owner_id,name,sheet_data) values($1,$2,$3,$4),($5,$6,$7,$8)', [
      id(10),
      id(1),
      'NPC fonte',
      sheet,
      id(11),
      id(2),
      'Alheio',
      emptySheet(),
    ])
    const item = blankCreation('item')
    item.name = 'Item original'
    const power = blankCreation('power')
    power.name = 'Poder original'
    const instance = {
      schema_version: 1,
      snapshot: item,
      quantity: 2,
      equipped: true,
      state: {},
      modifications: [],
      curses: [],
      adjustments: [],
      notes: '',
    }
    await user(1)
    await db.query('insert into public.content_instances(character_id,data) values($1,$2)', [id(10), instance])
    await db.query('insert into public.content_instances(character_id,data) values($1,$2)', [
      id(10),
      {...instance, snapshot: power, quantity: 1, equipped: false},
    ])
    const copied = (await one('select public.copy_personal_character_as_npc($1,$2,$3) id', [id(20), id(10), id(40)])).id
    assert.equal(
      (await one('select public.copy_personal_character_as_npc($1,$2,$3) id', [id(20), id(10), id(40)])).id,
      copied
    )
    assert.equal(
      (
        await one('select count(*)::int n from public.campaign_characters where campaign_id=$1 and kind=$2', [
          id(20),
          'npc',
        ])
      ).n,
      1
    )
    assert.equal(
      (await one('select count(*)::int n from public.content_instances where campaign_character_id=$1', [copied])).n,
      2
    )
    const copiedItem = await one(
      "select id,data from public.content_instances where campaign_character_id=$1 and data #>> '{snapshot,name}'='Item original'",
      [copied]
    )
    assert.deepEqual(copiedItem.data, instance)
    assert.equal(
      (
        await one(
          "select data #>> '{snapshot,name}' name from public.content_instances where campaign_character_id=$1 and data #>> '{snapshot,name}'='Poder original'",
          [copied]
        )
      ).name,
      'Poder original'
    )
    const copy = await one('select source_character_id,sheet_data from public.campaign_characters where id=$1', [
      copied,
    ])
    assert.equal(copy.source_character_id, id(10))
    assert.equal(copy.sheet_data.identity.nex, 10)
    assert.equal(copy.sheet_data.modules.mesa_editor_v1.portrait_asset_id, undefined)
    assert.equal(copy.sheet_data.modules.token_state_v1.normal_asset_id, undefined)
    assert.equal((await one('select owner_id,sheet_data from public.characters where id=$1', [id(10)])).owner_id, id(1))
    await db.query('update public.content_instances set data=$1 where id=$2', [
      {...copiedItem.data, quantity: 1},
      copiedItem.id,
    ])
    assert.equal(
      (
        await one(
          "select data from public.content_instances where character_id=$1 and data #>> '{snapshot,name}'='Item original'",
          [id(10)]
        )
      ).data.quantity,
      2
    )
    await assert.rejects(
      db.query('select public.copy_personal_character_as_npc($1,$2,$3)', [id(20), id(11), id(41)]),
      /Ficha pessoal indisponível/
    )
    await assert.rejects(
      db.query('select public.copy_personal_character_as_npc($1,$2,$3)', [id(20), id(11), id(40)]),
      /Comando já utilizado/
    )
    const originalCreature = emptySheet()
    await db.exec('reset role')
    await db.query(
      "insert into public.campaign_characters(id,campaign_id,kind,name,sheet_data) values($1,$2,'creature',$3,$4)",
      [id(50), id(20), 'Ameaça antiga', originalCreature]
    )
    await user(1)
    await db.query('update public.campaign_characters set notes=$1 where id=$2', ['Nota antiga preservada', id(50)])
    const creatureSheet = structuredClone(originalCreature),
      creature = blankCreature()
    creature.name = 'Ameaça antiga'
    creature.hp = {current: 40, max: 40}
    creature.attributes.agi = 4
    creature.tests.Iniciativa = {dice: 2, sides: 20, bonus: 5, modifier: -1, attribute: 'agi', extraDice: 1}
    creature.resistances.fogo = 10
    creature.immunities = 'medo'
    creature.vulnerabilities = 'luz'
    creature.attacks = [
      {
        id: id(60),
        name: 'Garras',
        type: 'corpo a corpo',
        range: 'curto',
        dice: 3,
        sides: 20,
        bonus: 5,
        modifier: 0,
        attribute: '',
        extraDice: 0,
        damage: '2d6+3',
        critical: '20/x2',
      },
    ]
    creatureSheet.modules.creature_v1 = creature
    await db.query('update public.campaign_characters set sheet_data=$1 where id=$2', [creatureSheet, id(50)])
    const preserved = await one('select sheet_data,revision from public.campaign_characters where id=$1', [id(50)])
    assert.equal(preserved.sheet_data.modules.creature_v1.attacks[0].name, 'Garras')
    assert.deepEqual(preserved.sheet_data.identity, originalCreature.identity)
    assert.equal(Number(preserved.revision), 3)
    assert.equal(
      (await one('select notes from public.campaign_characters where id=$1', [id(50)])).notes,
      'Nota antiga preservada'
    )
    const invalid = [
      c => {
        c.attributes.agi = '4'
      },
      c => {
        c.attributes.vig = -1
      },
      c => {
        c.hp.current = '40'
      },
      c => {
        c.hp.max = -2
      },
      c => {
        c.type = 42
      },
      c => {
        c.vd = 1.5
      },
      c => {
        c.defense = -1
      },
      c => {
        c.movement = 1000001
      },
      c => {
        c.tests.Iniciativa.bonus = '5'
      },
      c => {
        c.tests.Percepção.dice = 0
      },
      c => {
        c.tests.Vontade.attribute = 'carisma'
      },
      c => {
        c.tests.Iniciativa.extraDice = 97
      },
      c => {
        c.tests.Iniciativa.bonus = 1000000
        c.tests.Iniciativa.modifier = 1
      },
      c => {
        c.attributes.agi = null
      },
      c => {
        c.resistances.fogo = '10'
      },
      c => {
        c.resistances.inventada = 3
      },
      c => {
        c.immunities = {}
      },
      c => {
        c.vulnerabilities = []
      },
      c => {
        delete c.name
      },
      c => {
        delete c.hp
      },
      c => {
        delete c.tests.Fortitude
      },
      c => {
        c.extraSkills = [{name: '', dice: 1, sides: 20, bonus: 0, modifier: 0, attribute: ''}]
      },
      c => {
        c.extraSkills = [{name: 'Rastrear', dice: null, sides: 20, bonus: 0, modifier: 0, attribute: ''}]
      },
      c => {
        c.extraSkills = [{name: 'Iniciativa', dice: 1, sides: 20, bonus: 0, modifier: 0, attribute: ''}]
      },
      c => {
        c.alternativeMovement = [{type: 'voo', meters: '9'}]
      },
      c => {
        c.attacks[0].sides = 1
      },
      c => {
        c.attacks[0].damage = '2d0'
      },
      c => {
        c.abilities = [{name: 'Pavor', description: {}}]
      },
      c => {
        c.portraitId = 'invalido'
      },
    ]
    for (const mutate of invalid) {
      const altered = structuredClone(creature)
      mutate(altered)
      await assert.rejects(
        db.query('update public.campaign_characters set sheet_data=$1 where id=$2', [
          {...creatureSheet, modules: {...creatureSheet.modules, creature_v1: altered}},
          id(50),
        ]),
        /Invalid creature sheet/
      )
    }
    await assert.rejects(
      db.query('update public.campaign_characters set sheet_data=$1 where id=$2', [
        {...creatureSheet, modules: {...creatureSheet.modules, creature_v1: 'inválido'}},
        id(50),
      ]),
      /Invalid creature sheet/
    )
    assert.equal(
      Number((await one('select revision from public.campaign_characters where id=$1', [id(50)])).revision),
      3
    )
    await assert.rejects(
      db.query('update public.campaign_characters set sheet_data=$1 where id=$2', [
        {...creatureSheet, schema_version: 2},
        id(50),
      ]),
      /Invalid sheet contract/
    )
    await user(2)
    await assert.rejects(
      db.query('select public.copy_personal_character_as_npc($1,$2,$3)', [id(20), id(11), id(42)]),
      /Operação não autorizada/
    )
    assert.equal(
      (await db.query('update public.campaign_characters set name=$1 where id=$2', ['Intruso', id(50)])).affectedRows,
      0
    )
    await user(3)
    await assert.rejects(
      db.query('select public.copy_personal_character_as_npc($1,$2,$3)', [id(20), id(10), id(43)]),
      /Operação não autorizada/
    )
    assert.equal(
      (await db.query('update public.campaign_characters set name=$1 where id=$2', ['Outra mesa', id(50)]))
        .affectedRows,
      0
    )
  } finally {
    await db.close()
  }
})
