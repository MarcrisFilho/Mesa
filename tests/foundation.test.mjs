import {creationDraft, finishCreation} from '../src/domain/character-creation.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {execFileSync} from 'node:child_process'
import {PGlite} from '@electric-sql/pglite'
import {contracts, validateDocument} from '../src/domain/contracts.js'

const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const rules = {system: 'manual-test', version: '1', modules: [], options: {}}
const creation = (name = 'Local fixture') => ({
  schema_version: 1,
  name,
  type: 'weapon',
  description: 'Fictitious test content',
  secondary_elements: [],
  rules,
  mechanics: {},
  effects: [],
})
const sheet = () => ({
  schema_version: 1,
  rules,
  identity: {},
  attributes: {},
  skills: [],
  resources: {pv: {current: 4, max: 8}},
  combat: {},
  progression: [],
  effects: [],
  conditions: [],
  annotations: [],
  modules: {},
  extensions: {},
})
const instance = () => ({
  schema_version: 1,
  snapshot: creation(),
  quantity: 1,
  equipped: false,
  state: {},
  modifications: [],
  curses: [],
  adjustments: [],
  notes: '',
})
const effect = () => ({
  schema_version: 1,
  id: 'fixture',
  source: {id: 'manual', version: '1'},
  target: {kind: 'defense', key: 'base'},
  operation: 'add',
  value: 2,
  bonus_type: 'manual',
  trigger: 'always',
  duration: {unit: 'until_removed'},
  conditions: [],
  priority: 0,
  stacking: 'stack',
  active: true,
})
const documentedExamples = JSON.parse(
  await readFile(new URL('../docs/contratos-etapa-02.exemplos.json', import.meta.url), 'utf8')
)

test('Contracts synchronized; malformed data, unknown operations and incompatible types rejected', () => {
  execFileSync(process.execPath, ['scripts/sync-contracts.mjs', '--check'])
  assert.equal(validateDocument('sheet', sheet()), true)
  assert.equal(validateDocument('creation', creation()), true)
  assert.equal(validateDocument('instance', instance()), true)
  assert.equal(validateDocument('effect', effect()), true)
  for (const value of [
    {...effect(), operation: 'execute'},
    {...effect(), value: '2'},
    {...effect(), value: Infinity},
    {...effect(), value: null},
    {...effect(), operation: 'modify_dice'},
    {...effect(), script: 'alert(1)'},
  ])
    assert.equal(validateDocument('effect', value), false)
  assert.equal(validateDocument('sheet', {...sheet(), schema_version: 2}), false)
  assert.equal(validateDocument('creation', {...creation(), mechanics: {damage: '4d6'}}), false)
  assert.equal(
    validateDocument('creation', {...creation(), type: 'custom:tool', mechanics: {fields: {quality: 'manual'}}}),
    true
  )
  assert.equal(
    validateDocument('creation', {...creation(), type: 'custom:tool', mechanics: {fields: {code: {run: 'anything'}}}}),
    false
  )
  assert.equal(validateDocument('sheet', {...sheet(), name: 'Duplicate source of truth'}), false)
  for (const example of documentedExamples)
    assert.equal(validateDocument(example.kind, example.data), example.valid, example.note)
})

test('Foundation migration: local PostgreSQL authorization, preservation and Storage policy model', async t => {
  const db = new PGlite()
  const root = () => db.exec('reset role')
  const user = async n =>
    db.exec(`reset role; set role authenticated; select set_config('request.jwt.claim.sub','${id(n)}',false)`)
  const one = async (sql, args = []) => (await db.query(sql, args)).rows[0]
  const count = async table => (await one(`select count(*)::int n from public.${table}`)).n
  const create = async (campaign = null, doc = creation()) =>
    (await one('insert into public.creations(campaign_id,document) values($1,$2) returning id', [campaign, doc])).id
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role bypassrls; create role supabase_auth_admin;
 create schema auth; create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb default '{}',raw_app_meta_data jsonb default '{}',encrypted_password text default 'fixture');
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 grant usage on schema auth to authenticated; grant execute on function auth.uid() to authenticated;
 create schema storage; create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
 create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text references storage.buckets(id),name text,unique(bucket_id,name));
 alter table storage.objects enable row level security;
 grant usage on schema storage to authenticated,anon; grant select,insert,update,delete on storage.objects to authenticated,anon;
 -- Deliberately broad preexisting policy: restrictive guards must still protect our bucket.
 create policy broad_fixture on storage.objects for all to authenticated,anon using(true) with check(true);`)
    for (const file of ['001_initial.sql', '002_private_auth.sql', '003_fix_admin_creation.sql'])
      await db.exec(await readFile(new URL(`../supabase/migrations/${file}`, import.meta.url), 'utf8'))
    for (let n = 1; n <= 6; n++) {
      await db.query('insert into auth.users(id,email) values($1,$2)', [id(n), `fixture${n}@example.test`])
      await db.query(
        'insert into public.managed_accounts(user_id,username,display_name,role,active,must_change_password) values($1,$2,$2,$3,$4,$5)',
        [id(n), `fixture.${n}`, n === 1 ? 'master' : n === 3 ? 'admin' : 'player', n !== 5, n === 6]
      )
    }
    await db.exec(`insert into public.campaigns(id,owner_id,name) values('${id(20)}','${id(1)}','Local A'),('${id(21)}','${id(3)}','Local B');
 insert into public.characters(id,owner_id,name,sheet_data) values('${id(10)}','${id(2)}','Original','{"legacy":{"anything":[1,2]},"resources":{"pv":{"current":3,"max":9}}}'),('${id(11)}','${id(4)}','Other','{}');
 insert into public.campaign_members(campaign_id,user_id) values('${id(20)}','${id(2)}');
 insert into public.campaign_characters(id,campaign_id,owner_id,source_character_id,kind,name,sheet_data) select '${id(30)}','${id(20)}',owner_id,id,'player_character',name,sheet_data from public.characters where id='${id(10)}';
 insert into public.campaign_characters(id,campaign_id,kind,name) values('${id(31)}','${id(20)}','npc','Secret NPC');`)
    const before = {}
    for (const table of ['characters', 'campaign_characters', 'campaigns', 'campaign_members', 'managed_accounts'])
      before[table] = (await db.query(`select * from public.${table} order by 1`)).rows
    await db.exec(
      await readFile(
        new URL('../supabase/migrations/20261105120000_character_creation_foundation.sql', import.meta.url),
        'utf8'
      )
    )

    await t.test('L: existing columns, UUIDs, ownership and JSON preserved', async () => {
      for (const [table, rows] of Object.entries(before)) {
        const after = (await db.query(`select * from public.${table} order by 1`)).rows
        assert.deepEqual(
          after.map(row => Object.fromEntries(Object.keys(rows[0]).map(k => [k, row[k]]))),
          rows
        )
      }
      assert.equal((await one("select count(*)::int n from pg_trigger where tgname='mesa_managed_creation'")).n, 0)
    })
    let personal, other, campaignContent, share, copy, item, asset, path
    await t.test('A/B/E: private library and immutable ownership', async () => {
      await user(2)
      personal = await create()
      await user(4)
      other = await create(null, creation('Other'))
      assert.equal(await count('creations'), 1)
      assert.equal(
        (
          await db.query('update public.creations set document=$1 where id=$2 returning id', [
            creation('Attack'),
            personal,
          ])
        ).rows.length,
        0
      )
      await assert.rejects(db.query('update public.creations set author_id=$1', [id(2)]), /permission denied/)
      await assert.rejects(
        db.query('insert into public.creations(author_id,document) values($1,$2)', [id(2), creation()]),
        /permission denied/
      )
      await user(3)
      assert.equal(await count('creations'), 0) // Admin is not a data superuser.
    })
    await t.test('C/D: own campaign administration, cross-campaign and secret isolation', async () => {
      await user(1)
      campaignContent = await create(id(20))
      await db.query('insert into public.entity_secrets(creation_id,notes) values($1,$2)', [
        campaignContent,
        'Secret fixture',
      ])
      await user(3)
      assert.equal(await count('creations'), 0)
      assert.equal(await count('entity_secrets'), 0)
      await assert.rejects(create(id(20)), /row-level security/)
      await user(2)
      assert.equal(await count('creations'), 1)
      assert.equal(await count('entity_secrets'), 0)
      await assert.rejects(
        db.query('insert into public.entity_secrets(campaign_character_id,notes) values($1,$2)', [id(30), 'Attack']),
        /row-level security/
      )
      await user(1)
      await db.query("update public.creations set visibility='campaign' where id=$1", [campaignContent])
      await user(2)
      assert.equal(await count('creations'), 2)
      assert.equal(await count('entity_secrets'), 0)
      assert.equal(
        (
          await db.query('update public.creations set document=$1 where id=$2 returning id', [
            creation('Attack'),
            campaignContent,
          ])
        ).rows.length,
        0
      )
    })
    await t.test('Sharing freezes source, approval is master-only, independent campaign copy', async () => {
      await user(4)
      await assert.rejects(
        db.query('insert into public.creation_shares(creation_id,campaign_id) values($1,$2)', [other, id(20)]),
        /row-level security/
      )
      await user(2)
      share = (
        await one('insert into public.creation_shares(creation_id,campaign_id) values($1,$2) returning id', [
          personal,
          id(20),
        ])
      ).id
      assert.equal((await db.query("update public.creation_shares set status='approved' returning id")).rows.length, 0)
      await db.query('update public.creations set document=$1 where id=$2', [creation('Edited source'), personal])
      await user(1)
      await assert.rejects(
        db.query('insert into public.creations(campaign_id,source_share_id) values($1,$2)', [id(20), share]),
        /Invalid approved share/
      )
      await db.query("update public.creation_shares set status='approved' where id=$1", [share])
      copy = (
        await one('insert into public.creations(campaign_id,source_share_id) values($1,$2) returning id,document', [
          id(20),
          share,
        ])
      ).id
      assert.equal(
        (await one('select document from public.creations where id=$1', [copy])).document.name,
        'Local fixture'
      )
      await user(3)
      await assert.rejects(
        db.query('insert into public.creations(campaign_id,source_share_id) values($1,$2)', [id(21), share]),
        /Invalid approved share/
      )
    })
    await t.test('F/G: blocked and temporary-password accounts cannot read or write', async () => {
      for (const n of [5, 6]) {
        await user(n)
        for (const table of ['creations', 'creation_shares', 'content_instances', 'entity_secrets', 'media_assets'])
          assert.equal(await count(table), 0)
        await assert.rejects(create(), /row-level security/)
      }
      await root()
      await db.exec(`update public.managed_accounts set active=false where user_id='${id(2)}'`)
      await user(2)
      assert.equal(await count('creations'), 0)
      await root()
      await db.exec(`update public.managed_accounts set active=true where user_id='${id(2)}'`)
    })
    await t.test('H/N: independent sheet data, versioned modules and legacy editor compatibility', async () => {
      await user(1)
      await db.query('update public.campaign_characters set sheet_data=$1 where id=$2', [sheet(), id(30)])
      await user(2)
      assert.deepEqual(
        (await one('select sheet_data from public.characters where id=$1', [id(10)])).sheet_data,
        before.characters[0].sheet_data
      )
      const newer = sheet()
      newer.rules = {...rules, version: '2', modules: [{id: 'alternative-resources', version: '1'}]}
      newer.resources = {custom: {current: null, max: null}}
      await db.query('update public.characters set sheet_data=$1 where id=$2', [newer, id(10)])
      assert.equal(
        (await one('select sheet_data from public.campaign_characters where id=$1', [id(30)])).sheet_data.rules.version,
        '1'
      )
      await assert.rejects(
        db.query('update public.characters set sheet_data=$1 where id=$2', [{}, id(10)]),
        /downgrade/
      )
      await user(1)
      const existing = (await one('select sheet_data from public.campaign_characters where id=$1', [id(30)])).sheet_data
      existing.resources.pv = {current: 2, max: 8}
      await db.query('update public.campaign_characters set sheet_data=$1 where id=$2', [existing, id(30)])
    })
    await t.test('J: database validation matches JS and rejects direct invalid API payloads', async () => {
      await user(2)
      for (const value of [
        effect(),
        {...effect(), operation: 'execute'},
        {...effect(), value: null},
        {...effect(), value: '2'},
        {...effect(), operation: 'modify_dice', value: 2},
      ]) {
        assert.equal(
          (await one("select private.valid_document('effect',$1) ok", [value])).ok,
          validateDocument('effect', value)
        )
      }
      for (const kind of Object.keys(contracts))
        assert.ok((await one('select private.contract_schema($1) s', [kind])).s.$ref)
      for (const example of documentedExamples)
        assert.equal(
          (await one('select private.valid_document($1,$2) ok', [example.kind, example.data])).ok,
          example.valid,
          example.note
        )
      await assert.rejects(
        create(null, {...creation(), effects: [{...effect(), operation: 'execute'}]}),
        /check constraint/
      )
      await assert.rejects(create(null, {...creation(), mechanics: {damage: 'arbitrary-code()'}}), /check constraint/)
    })
    await t.test('Connected creator payload persists and reloads through deployed v1 SQL contract', async () => {
      await user(2)
      const draft = creationDraft('Local fixture'),
        s = draft.sheet_data
      draft.name = 'Connected fixture'
      s.attributes.agility.base = 3
      s.attributes.vigor.base = 3
      s.identity.class = {id: 'combatente', label: 'Combatente', version: 'manual-1'}
      s.identity.origin = {id: 'custom-origin', label: 'Fixture', version: 'mesa-origin-v1'}
      Object.assign(s.modules.origin_v1, {
        description: 'Fixture',
        ability: 'Fixture',
        skill_1: 'acrobacia',
        skill_2: 'investigacao',
        effects: JSON.stringify([{id: 'fixture', kind: 'skill', target: 'acrobacia', value: 2, context: ''}]),
      })
      Object.assign(s.modules.initial_training_v1, {
        combat_style: 'luta',
        combat_resistance: 'fortitude',
        free_skills: JSON.stringify(['sobrevivencia', 'tatica']),
      })
      const prepared = finishCreation(draft)
      const created = await one(
        'insert into public.characters(owner_id,name,concept,ruleset,sheet_data) values($1,$2,$3,$4,$5) returning id',
        [id(2), prepared.name, prepared.concept, prepared.ruleset, prepared.sheet_data]
      )
      assert.deepEqual(
        (await one('select sheet_data from public.characters where id=$1', [created.id])).sheet_data,
        prepared.sheet_data
      )
      await user(3)
      assert.equal((await db.query('select id from public.characters where id=$1', [created.id])).rows.length, 0)
    })
    await t.test('Conditional revision prevents stale sheet writes; reopening keeps confirmed data', async () => {
      await user(2)
      const original = await one('select * from public.characters where id=$1', [id(10)])
      const updated = await one('update public.characters set name=$1 where id=$2 and revision=$3 returning *', [
        'CAS fixture',
        id(10),
        original.revision,
      ])
      assert.equal(Number(updated.revision), Number(original.revision) + 1)
      assert.equal(
        (
          await db.query('update public.characters set name=$1 where id=$2 and revision=$3 returning id', [
            'Stale',
            id(10),
            original.revision,
          ])
        ).rows.length,
        0
      )
      assert.equal((await one('select name from public.characters where id=$1', [id(10)])).name, 'CAS fixture')
    })
    await t.test(
      'K: item references require correct owner/campaign and snapshots do not follow template edits',
      async () => {
        await user(2)
        item = (
          await one(
            'insert into public.content_instances(character_id,source_creation_id,data) values($1,$2,$3) returning id',
            [id(10), personal, instance()]
          )
        ).id
        await assert.rejects(
          db.query('insert into public.content_instances(character_id,source_creation_id,data) values($1,$2,$3)', [
            id(11),
            personal,
            instance(),
          ]),
          /row-level security/
        )
        await assert.rejects(
          db.query('insert into public.content_instances(character_id,source_creation_id,data) values($1,$2,$3)', [
            id(10),
            other,
            instance(),
          ]),
          /Invalid instance source/
        )
        await db.query('update public.creations set document=$1 where id=$2', [creation('Later edit'), personal])
        assert.equal(
          (await one('select data from public.content_instances where id=$1', [item])).data.snapshot.name,
          'Edited source'
        )
        await assert.rejects(
          db.query('update public.content_instances set data=$1 where id=$2', [instance(), item]),
          /Immutable instance snapshot/
        )
        await user(1)
        await assert.rejects(
          db.query(
            'insert into public.content_instances(campaign_character_id,source_creation_id,data) values($1,$2,$3)',
            [id(30), personal, instance()]
          ),
          /Invalid instance source/
        )
        await db.query(
          'insert into public.content_instances(campaign_character_id,source_creation_id,data) values($1,$2,$3)',
          [id(30), copy, instance()]
        )
        await user(3)
        const foreign = await create(id(21))
        await root()
        await db.query("update public.creations set visibility='campaign' where id=$1", [foreign])
        await db.exec(`insert into public.campaign_members values('${id(21)}','${id(1)}',now())`)
        await user(1)
        await assert.rejects(
          db.query(
            'insert into public.content_instances(campaign_character_id,source_creation_id,data) values($1,$2,$3)',
            [id(30), foreign, instance()]
          ),
          /Invalid campaign source/
        )
      }
    )
    await t.test('Joining copies new inventory atomically, without later synchronization', async () => {
      await user(1)
      const invite = (
        await one('insert into public.campaign_invites(campaign_id,created_by) values($1,$2) returning invite_code', [
          id(20),
          id(1),
        ])
      ).invite_code
      await user(4)
      await db.query('insert into public.content_instances(character_id,source_creation_id,data) values($1,$2,$3)', [
        id(11),
        other,
        instance(),
      ])
      await db.query('select public.join_campaign_by_code($1,$2)', [invite, id(11)])
      const linked = (await one('select id from public.campaign_characters where source_character_id=$1', [id(11)])).id
      assert.equal(
        (await one('select count(*)::int n from public.content_instances where campaign_character_id=$1', [linked])).n,
        1
      )
      await user(1)
      await db.query(
        "update public.content_instances set data=jsonb_set(data,'{quantity}','3') where campaign_character_id=$1",
        [linked]
      )
      await user(4)
      assert.equal(
        (await one('select data from public.content_instances where character_id=$1', [id(11)])).data.quantity,
        1
      )
    })
    await t.test(
      'I/M: private image metadata, exact paths, restrictive guards, no overwritten or foreign objects',
      async () => {
        await user(2)
        const media = await one(
          "insert into public.media_assets(character_id,mime_type,byte_size) values($1,'image/png',100) returning *",
          [id(10)]
        )
        asset = media.id
        path = media.object_path
        assert.equal(path, `${id(2)}/${asset}.png`)
        assert.equal(Object.hasOwn(media, 'bytes'), false)
        await db.query("insert into storage.objects(bucket_id,name) values('mesa-images',$1)", [path])
        await assert.rejects(
          db.query("insert into storage.objects(bucket_id,name) values('mesa-images',$1)", [`${id(2)}/../bad.png`]),
          /row-level security/
        )
        assert.equal((await db.exec("update storage.objects set name='overwrite.png'"))[0].affectedRows, 0)
        await user(4)
        assert.equal((await one('select count(*)::int n from storage.objects')).n, 0)
        await assert.rejects(
          db.query("insert into public.media_assets(character_id,mime_type,byte_size) values($1,'image/png',100)", [
            id(10),
          ]),
          /row-level security/
        )
        assert.equal((await db.exec('delete from storage.objects'))[0].affectedRows, 0)
        await root()
        await db.exec('set role anon')
        assert.equal((await one('select count(*)::int n from storage.objects')).n, 0)
        await user(1)
        const hidden = await one(
          "insert into public.media_assets(campaign_character_id,mime_type,byte_size,visibility) values($1,'image/png',100,'target') returning object_path",
          [id(31)]
        )
        await db.query("insert into storage.objects(bucket_id,name) values('mesa-images',$1)", [hidden.object_path])
        const shared = await one(
          "insert into public.media_assets(campaign_id,mime_type,byte_size,visibility) values($1,'image/webp',100,'target') returning object_path",
          [id(20)]
        )
        await db.query("insert into storage.objects(bucket_id,name) values('mesa-images',$1)", [shared.object_path])
        await user(2)
        assert.equal((await one('select count(*)::int n from storage.objects')).n, 2)
        assert.equal(
          (await db.query('delete from storage.objects where name=$1 returning id', [shared.object_path])).rows.length,
          0
        )
        await root()
        await db.exec(`update public.managed_accounts set must_change_password=true where user_id='${id(2)}'`)
        await user(2)
        assert.equal((await one('select count(*)::int n from storage.objects')).n, 0)
        await root()
        await db.exec(`update public.managed_accounts set must_change_password=false where user_id='${id(2)}'`)
        await user(2)
        await assert.rejects(
          db.query("insert into public.media_assets(character_id,mime_type,byte_size) values($1,'image/svg+xml',100)", [
            id(10),
          ]),
          /check constraint/
        )
        await assert.rejects(
          db.query("insert into public.media_assets(character_id,mime_type,byte_size) values($1,'image/png',5242881)", [
            id(10),
          ]),
          /check constraint/
        )
      }
    )
    await t.test('Minimal grants: no truncate, ownership changes or public helpers', async () => {
      await root()
      for (const table of ['creations', 'creation_shares', 'content_instances', 'entity_secrets', 'media_assets'])
        assert.equal(
          (await one('select has_table_privilege($1,$2,$3) ok', ['authenticated', `public.${table}`, 'TRUNCATE'])).ok,
          false
        )
      assert.equal(
        (await one("select has_function_privilege('anon','private.image_access(text,boolean)','EXECUTE') ok")).ok,
        false
      )
      assert.equal(
        (
          await one(
            "select count(*)::int n from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='private' and p.proname in ('can_edit_creation','can_edit_sheet','can_read_sheet','image_access','prepare_share','prepare_creation','prepare_instance') and p.prosecdef"
          )
        ).n,
        0
      )
    })
  } finally {
    await db.close()
  }
})
