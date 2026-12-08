import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {emptySheet} from '../src/domain/character-sheet.js'
import {blankCreation} from '../src/domain/creations.js'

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
]

test('campaign deletion preserves players, inventory, images and unrelated records', async () => {
  const db = new PGlite()
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role bypassrls; create role supabase_auth_admin;
   create schema auth; create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb default '{}',raw_app_meta_data jsonb default '{}',encrypted_password text default 'fixture');
   create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
   grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;
   create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
   create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text references storage.buckets(id),name text,unique(bucket_id,name));
   alter table storage.objects enable row level security;grant usage on schema storage to authenticated,anon;
   grant select,insert,update,delete on storage.objects to authenticated,anon;`)
    for (const name of migrations)
      await db.exec(await readFile(new URL(`../supabase/migrations/${name}`, import.meta.url), 'utf8'))
    assert.ok((await db.query("select 1 from pg_proc where proname='finalize_campaign_deletion'")).rows.length)
    const migration = await readFile(
      new URL('../supabase/migrations/20261112120000_campaign_deletion.sql', import.meta.url),
      'utf8'
    )
    await db.exec(
      migration.slice(migration.indexOf('do $$'), migration.indexOf('create table public.campaign_deletion_jobs'))
    )
    assert.equal(
      (
        await db.query(
          "select count(*)::int n from pg_constraint where conrelid='public.game_actions'::regclass and pg_get_constraintdef(oid) like '%num_nonnulls%' "
        )
      ).rows[0].n,
      1
    )
    const one = async (sql, args = []) => (await db.query(sql, args)).rows[0]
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
    const sheet = emptySheet()
    sheet.identity.nex = 40
    sheet.resources.pv = {current: 27, max: 40}
    sheet.resources.pe = {current: 7, max: 20}
    sheet.resources.sanidade = {current: 18, max: 40}
    sheet.effects = [
      {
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
      },
    ]
    sheet.progression = [
      {
        id: 'evolution_fixture',
        at: '2026-11-08T00:00:00.000Z',
        kind: 'manual_choice',
        choices: [],
        resource_changes: {},
        notes: 'Evolução da campanha',
      },
    ]
    const original = emptySheet()
    original.identity.nex = 5
    await db.query('insert into public.characters(id,owner_id,name,sheet_data) values($1,$2,$3,$4)', [
      id(20),
      id(2),
      'Original',
      original,
    ])
    await db.query(
      "insert into public.campaign_characters(id,campaign_id,owner_id,source_character_id,kind,name,notes,sheet_data) values($1,$2,$3,$4,'player_character','Kairos','Memória longa',$5),($6,$2,$7,null,'player_character','Helena','',$5),($8,$2,null,null,'npc','Sombra','',$5)",
      [id(30), id(10), id(2), id(20), sheet, id(31), id(3), id(32)]
    )
    await db.query(
      "insert into public.campaign_characters(id,campaign_id,kind,name,sheet_data) values($1,$2,'creature','Aparição',$3)",
      [id(35), id(10), sheet]
    )
    await db.query(
      "insert into public.campaign_characters(id,campaign_id,owner_id,source_character_id,kind,name,sheet_data) values($1,$2,$3,$4,'player_character','Outra cópia',$5)",
      [id(34), id(11), id(2), id(20), sheet]
    )
    const item = blankCreation('item')
    item.name = 'Espada'
    const personal = await one(
      "insert into public.creations(id,author_id,visibility,document) values($1,$2,'private',$3) returning id",
      [id(40), id(2), item]
    )
    const campaignCreation = await one(
      "insert into public.creations(id,author_id,campaign_id,visibility,document) values($1,$2,$3,'campaign',$4) returning id",
      [id(41), id(1), id(10), item]
    )
    const data = {
      schema_version: 1,
      snapshot: item,
      quantity: 1,
      equipped: true,
      state: {},
      modifications: [],
      curses: [],
      adjustments: [],
      notes: 'customização',
    }
    await db.query(
      'insert into public.content_instances(id,campaign_character_id,source_creation_id,data) values($1,$2,$3,$4),($5,$2,null,$4)',
      [id(50), id(30), campaignCreation.id, data, id(51)]
    )
    const portrait = await one(
      "insert into public.media_assets(id,uploaded_by,campaign_character_id,slot,visibility,mime_type,byte_size) values($1,$2,$3,'portrait','target','image/png',10) returning *",
      [id(60), id(2), id(30)]
    )
    const image = await one(
      "insert into public.media_assets(id,uploaded_by,creation_id,slot,visibility,mime_type,byte_size) values($1,$2,$3,'image','target','image/png',10) returning *",
      [id(61), id(1), id(41)]
    )
    await db.query(
      "insert into public.media_assets(id,uploaded_by,campaign_id,slot,visibility,mime_type,byte_size) values($1,$2,$3,'cover','private','image/png',10),($4,$5,$6,'cover','private','image/png',10)",
      [id(62), id(1), id(10), id(63), id(4), id(11)]
    )
    await db.query(
      "insert into public.media_assets(id,uploaded_by,character_id,slot,visibility,mime_type,byte_size) values($1,$2,$3,'portrait','target','image/png',10)",
      [id(64), id(2), id(20)]
    )
    await db.query(
      "insert into public.media_assets(id,uploaded_by,campaign_character_id,slot,visibility,mime_type,byte_size) values($1,$2,$3,'portrait','target','image/png',10)",
      [id(65), id(4), id(34)]
    )
    await db.query(
      "insert into public.game_actions(actor_id,command_id,request_hash,character_id,campaign_character_id,campaign_id,action_type,resource_key,before_value,delta,after_value,resulting_revision) values($1,$2,$3,null,$4,$5,'resource','pv',30,-5,25,2),($1,$6,$3,$7,null,null,'resource','pv',40,-5,35,2)",
      [id(2), id(80), 'a'.repeat(64), id(30), id(10), id(81), id(20)]
    )
    await db.query(
      "insert into public.dice_rolls(actor_id,command_id,request_hash,campaign_character_id,campaign_id,visibility,action_type,name,result) values($1,$2,$3,$4,$5,'campaign','manual','Teste',$6)",
      [id(2), id(82), 'b'.repeat(64), id(30), id(10), {total: 12}]
    )
    await db.query(
      'insert into public.progression_events(actor_id,command_id,request_hash,campaign_character_id,campaign_id,before_nex,after_nex,path,snapshot,resulting_revision) values($1,$2,$3,$4,$5,35,40,$6,$7,2)',
      [id(1), id(83), 'c'.repeat(64), id(30), id(10), [40], {}]
    )
    await db.query('insert into public.campaign_members(campaign_id,user_id) values($1,$2)', [id(10), id(3)])
    await db.query('insert into public.campaign_invites(id,campaign_id,created_by) values($1,$2,$3)', [
      id(90),
      id(10),
      id(1),
    ])
    await db.query(
      'insert into public.campaign_sessions(id,campaign_id,session_number,title,created_by) values($1,$2,1,$3,$4)',
      [id(91), id(10), 'Sessão', id(1)]
    )
    await db.query(
      'insert into public.campaign_clues(id,campaign_id,session_id,title,media_asset_id,created_by) values($1,$2,$3,$4,$5,$6)',
      [id(92), id(10), id(91), 'Pista', id(62), id(1)]
    )
    await db.query(
      'insert into public.clue_revelations(id,clue_id,campaign_id,actor_id,command_id,title,description,media_asset_id) values($1,$2,$3,$4,$5,$6,$7,$8)',
      [id(93), id(92), id(10), id(1), id(94), 'Pista revelada', 'Resumo', id(62)]
    )
    await db.query('insert into public.entity_secrets(campaign_id,notes) values($1,$2)', [id(10), 'Segredo'])
    await db.query(
      "insert into public.campaign_encounters(id,campaign_id,title,created_by) values($1,$2,'Encontro',$3)",
      [id(95), id(10), id(1)]
    )
    await db.query(
      "insert into public.encounter_participants(encounter_id,campaign_character_id,display_name,kind) values($1,$2,'Sombra','npc')",
      [id(95), id(32)]
    )
    await db.query(
      "insert into public.campaign_events(campaign_id,actor_id,command_id,event_type,entity_type,visibility) values($1,$2,$3,'test','campaign','master')",
      [id(10), id(1), id(96)]
    )
    await db.query(
      "insert into public.tabletop_scenes(id,campaign_id,name,status,visibility) values($1,$2,'Cena A','active','campaign'),($3,$2,'Cena B','prepared','master')",
      [id(100), id(10), id(101)]
    )
    await db.query(
      "insert into public.tabletop_tokens(id,scene_id,campaign_character_id,display_name) values($1,$2,$3,'Sombra')",
      [id(102), id(100), id(32)]
    )
    await db.query(
      "insert into public.tabletop_tokens(id,scene_id,campaign_character_id,display_name) values($1,$2,$3,'Kairos')",
      [id(107), id(100), id(30)]
    )
    await db.query(
      "insert into public.tabletop_links(source_scene_id,destination_scene_id,name,x,y) values($1,$2,'Passagem',.5,.5)",
      [id(100), id(101)]
    )
    await db.query("insert into public.tabletop_objects(scene_id,name,x,y) values($1,'Objeto',.5,.5)", [id(100)])
    await db.query(
      "insert into public.tabletop_events(scene_id,actor_id,command_id,event_type) values($1,$2,$3,'token_moved')",
      [id(100), id(1), id(103)]
    )
    await db.query(
      "insert into public.dice_rolls(id,actor_id,command_id,request_hash,campaign_character_id,campaign_id,visibility,action_type,name,result) values($1,$2,$3,$4,$5,$6,'campaign','attack','Ataque',$7)",
      [id(104), id(2), id(105), 'd'.repeat(64), id(30), id(10), {total: 12}]
    )
    await db.query(
      "insert into public.tabletop_attack_requests(scene_id,actor_id,command_id,attacker_token_id,target_token_id,attack_id,attack_roll_id) values($1,$2,$3,$4,$5,'strike',$6)",
      [id(100), id(2), id(106), id(107), id(102), id(104)]
    )
    const revision = (await one('select revision from public.campaigns where id=$1', [id(10)])).revision
    await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub','${id(1)}',false)`)
    await assert.rejects(
      db.query('select public.begin_campaign_deletion($1,$2,$3,$4,$5)', [id(1), id(10), 'Mesa A', revision, id(70)]),
      /permission denied/
    )
    await db.exec('reset role')
    await db.exec('set role service_role')
    await assert.rejects(
      db.query('select public.begin_campaign_deletion($1,$2,$3,$4,$5)', [id(2), id(10), 'Mesa A', revision, id(70)]),
      /Master required/
    )
    await assert.rejects(
      db.query('select public.begin_campaign_deletion($1,$2,$3,$4,$5)', [id(4), id(10), 'Mesa A', revision, id(70)]),
      /Campaign or revision changed/
    )
    const job = await one('select (public.begin_campaign_deletion($1,$2,$3,$4,$5)).*', [
      id(1),
      id(10),
      'Mesa A',
      revision,
      id(70),
    ])
    assert.equal(job.preserved_count, 2)
    assert.equal(job.file_count, 3)
    await db.exec(`reset role; set role authenticated; select set_config('request.jwt.claim.sub','${id(1)}',false)`)
    await assert.rejects(
      db.query("update public.campaign_characters set notes='alterada' where id=$1", [id(30)]),
      /Campaign deletion preparation is active/
    )
    await db.exec('reset role')
    await assert.rejects(
      db.query('delete from public.media_assets where id=$1', [portrait.id]),
      /Campaign deletion preparation is active/
    )
    await db.exec('set role service_role')
    assert.equal(
      (
        await one('select (public.begin_campaign_deletion($1,$2,$3,$4,$5)).id as id', [
          id(1),
          id(10),
          'Mesa A',
          revision,
          id(70),
        ])
      ).id,
      job.id
    )
    await assert.rejects(
      db.query('select public.finalize_campaign_deletion($1,$2)', [id(1), job.id]),
      /Required image copy not confirmed/
    )
    const files = (
      await db.query(
        'select * from public.campaign_deletion_files where job_id=$1 and target_asset_id is not null order by id',
        [job.id]
      )
    ).rows
    assert.equal(files.length, 2)
    for (const [index, file] of files.entries()) {
      const lease = id(220 + index)
      assert.equal(
        (await one('select (public.claim_campaign_file_copy($1,$2,$3)).id id', [id(1), job.id, lease])).id,
        file.id
      )
      await assert.rejects(
        db.query('select public.claim_campaign_file_copy($1,$2,$3)', [id(1), job.id, id(230)]),
        /Image copy already in progress/
      )
      await assert.rejects(
        db.query('select public.abort_campaign_deletion($1,$2)', [id(1), job.id]),
        /Image copy already in progress/
      )
      await db.query('select public.mark_campaign_file_copied($1,$2,$3,$4,$5)', [
        id(1),
        job.id,
        file.id,
        lease,
        'a'.repeat(64),
      ])
    }
    const collision = (
      await one('select target_id from public.campaign_deletion_instances where job_id=$1 limit 1', [job.id])
    ).target_id
    await db.exec('reset role')
    await db.query('insert into public.content_instances(id,character_id,data) values($1,$2,$3)', [
      collision,
      id(20),
      data,
    ])
    await db.exec('set role service_role')
    await assert.rejects(db.query('select public.finalize_campaign_deletion($1,$2)', [id(1), job.id]), /duplicate key/)
    assert.equal((await one('select count(*)::int n from public.campaigns where id=$1', [id(10)])).n, 1)
    assert.equal(
      (await one('select count(*)::int n from public.characters where preserved_from_campaign_id=$1', [id(10)])).n,
      0
    )
    await db.exec('reset role')
    await db.query('delete from public.content_instances where id=$1', [collision])
    await db.exec('set role service_role')
    const done = await one('select (public.finalize_campaign_deletion($1,$2)).*', [id(1), job.id])
    assert.equal(done.status, 'cleanup')
    assert.equal(
      (await one('select (public.finalize_campaign_deletion($1,$2)).status status', [id(1), job.id])).status,
      'cleanup'
    )
    assert.equal((await one('select count(*)::int n from public.campaigns where id=$1', [id(10)])).n, 0)
    assert.equal((await one('select count(*)::int n from public.campaigns where id=$1', [id(11)])).n, 1)
    assert.equal((await one('select count(*)::int n from public.campaign_characters where id=$1', [id(34)])).n, 1)
    assert.equal((await one('select count(*)::int n from public.game_actions where campaign_id=$1', [id(10)])).n, 0)
    assert.equal((await one('select count(*)::int n from public.game_actions where character_id=$1', [id(20)])).n, 1)
    assert.equal((await one('select count(*)::int n from public.dice_rolls where command_id=$1', [id(82)])).n, 0)
    assert.equal(
      (await one('select count(*)::int n from public.progression_events where command_id=$1', [id(83)])).n,
      0
    )
    for (const table of [
      'campaign_members',
      'campaign_invites',
      'campaign_sessions',
      'campaign_clues',
      'clue_revelations',
      'campaign_encounters',
      'campaign_events',
      'tabletop_scenes',
    ])
      assert.equal(
        (await one(`select count(*)::int n from public.${table} where campaign_id=$1`, [id(10)])).n,
        0,
        table
      )
    for (const table of [
      'tabletop_tokens',
      'tabletop_links',
      'tabletop_objects',
      'tabletop_events',
      'tabletop_attack_requests',
      'encounter_participants',
    ])
      assert.equal((await one(`select count(*)::int n from public.${table}`)).n, 0, table)
    assert.equal((await one('select count(*)::int n from public.entity_secrets where campaign_id=$1', [id(10)])).n, 0)
    const copies = (
      await db.query('select * from public.characters where preserved_from_campaign_id=$1 order by name', [id(10)])
    ).rows
    assert.equal(copies.length, 2)
    assert.equal(copies[0].owner_id, id(3))
    assert.equal(copies[1].owner_id, id(2))
    assert.deepEqual(copies[1].sheet_data, sheet)
    assert.deepEqual(copies[1].sheet_data.resources, {
      pv: {current: 27, max: 40},
      pe: {current: 7, max: 20},
      sanidade: {current: 18, max: 40},
    })
    assert.equal(copies[1].sheet_data.identity.nex, 40)
    assert.equal(copies[1].sheet_data.effects.length, 1)
    assert.equal(copies[1].sheet_data.progression.length, 1)
    assert.equal(copies[1].preserved_campaign_notes, 'Memória longa')
    assert.deepEqual((await one('select sheet_data from public.characters where id=$1', [id(20)])).sheet_data, original)
    const items = (
      await db.query('select * from public.content_instances where character_id=$1 order by id', [copies[1].id])
    ).rows
    assert.equal(items.length, 2)
    assert.ok(items.every(i => i.data.notes === 'customização'))
    assert.ok(items.some(i => i.source_creation_id === null))
    assert.ok(items.some(i => i.source_creation_id !== personal.id && i.source_creation_id !== null))
    assert.equal(
      (await one('select count(*)::int n from public.media_assets where character_id=$1', [copies[1].id])).n,
      1
    )
    assert.equal(
      (
        await one('select count(*)::int n from public.media_assets where creation_id=$1', [
          items.find(i => i.source_creation_id !== personal.id && i.source_creation_id !== null).source_creation_id,
        ])
      ).n,
      1
    )
    assert.equal((await one('select count(*)::int n from public.media_assets where id=$1', [portrait.id])).n, 0)
    assert.equal((await one('select count(*)::int n from public.media_assets where id=$1', [image.id])).n, 0)
    assert.equal((await one('select count(*)::int n from public.media_assets where id=$1', [id(64)])).n, 1)
    const cleanup = (
      await db.query('select id from public.campaign_deletion_files where job_id=$1 and target_asset_id is null', [
        job.id,
      ])
    ).rows
    for (const file of cleanup)
      await db.query('select public.mark_campaign_file_removed($1,$2,$3)', [id(1), job.id, file.id])
    assert.equal(
      (await one('select (public.complete_campaign_deletion($1,$2)).status status', [id(1), job.id])).status,
      'complete'
    )
    assert.equal(
      (await one('select (public.complete_campaign_deletion($1,$2)).status status', [id(1), job.id])).status,
      'complete'
    )
    const otherRevision = (await one('select revision from public.campaigns where id=$1', [id(11)])).revision
    const otherJob = await one('select (public.begin_campaign_deletion($1,$2,$3,$4,$5)).*', [
      id(4),
      id(11),
      'Mesa B',
      otherRevision,
      id(71),
    ])
    assert.equal(
      (await one('select (public.abort_campaign_deletion($1,$2)).status status', [id(4), otherJob.id])).status,
      'aborting'
    )
    await assert.rejects(
      db.query('select public.complete_campaign_deletion_abort($1,$2)', [id(4), otherJob.id]),
      /Copied Storage cleanup pending/
    )
    for (const file of (
      await db.query('select id from public.campaign_deletion_files where job_id=$1 and target_asset_id is not null', [
        otherJob.id,
      ])
    ).rows)
      await db.query('select public.mark_campaign_copy_removed($1,$2,$3)', [id(4), otherJob.id, file.id])
    assert.equal(
      (await one('select public.complete_campaign_deletion_abort($1,$2) done', [id(4), otherJob.id])).done,
      true
    )
    assert.equal((await one('select count(*)::int n from public.campaigns where id=$1', [id(11)])).n, 1)
    await db.exec('reset role')
    await db.query('insert into public.campaigns(id,owner_id,name) values($1,$2,$3)', [id(12), id(1), 'Vazia'])
    await db.exec('set role service_role')
    const empty = await one('select (public.begin_campaign_deletion($1,$2,$3,$4,$5)).*', [
      id(1),
      id(12),
      'Vazia',
      1,
      id(72),
    ])
    assert.equal(empty.preserved_count, 0)
    assert.equal(empty.file_count, 0)
    const emptyClaim = await one('select (public.claim_campaign_file_copy($1,$2,$3)).*', [id(1), empty.id, id(250)])
    assert.equal(emptyClaim.id, null)
    assert.equal(emptyClaim.source_path, null)
    assert.equal(
      (await one('select (public.finalize_campaign_deletion($1,$2)).status status', [id(1), empty.id])).status,
      'cleanup'
    )
    assert.equal(
      (await one('select (public.complete_campaign_deletion($1,$2)).status status', [id(1), empty.id])).status,
      'complete'
    )
    await db.exec('reset role')
    await db.query('insert into public.campaigns(id,owner_id,name) values($1,$2,$3)', [id(13), id(1), 'Solo'])
    await db.query(
      "insert into public.campaign_characters(id,campaign_id,owner_id,kind,name,sheet_data) values($1,$2,$3,'player_character','Dante',$4)",
      [id(33), id(13), id(3), sheet]
    )
    await db.query('update public.managed_accounts set active=false where user_id=$1', [id(1)])
    await db.exec('set role service_role')
    await assert.rejects(
      db.query('select public.begin_campaign_deletion($1,$2,$3,$4,$5)', [id(1), id(13), 'Solo', 1, id(73)]),
      /Master required/
    )
    await db.exec('reset role')
    await db.query('update public.managed_accounts set active=true where user_id=$1', [id(1)])
    await db.exec('set role service_role')
    const solo = await one('select (public.begin_campaign_deletion($1,$2,$3,$4,$5)).*', [
      id(1),
      id(13),
      'Solo',
      1,
      id(73),
    ])
    assert.equal(solo.preserved_count, 1)
    const soloClaim = await one('select (public.claim_campaign_file_copy($1,$2,$3)).*', [id(1), solo.id, id(251)])
    assert.equal(soloClaim.id, null)
    assert.equal(soloClaim.source_path, null)
    await db.query('select public.finalize_campaign_deletion($1,$2)', [id(1), solo.id])
    await db.query('select public.complete_campaign_deletion($1,$2)', [id(1), solo.id])
    assert.equal(
      (
        await one(
          'select count(*)::int n from public.characters where preserved_from_campaign_character_id=$1 and owner_id=$2',
          [id(33), id(3)]
        )
      ).n,
      1
    )
    await db.exec('reset role')
    await db.query('delete from public.characters where id=$1', [id(20)])
    assert.equal(
      (
        await one('select count(*)::int n from public.game_actions where command_id=$1 and character_id is null', [
          id(81),
        ])
      ).n,
      1
    )
  } finally {
    await db.close()
  }
})
