import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile, readdir} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {emptySheet} from '../src/domain/character-sheet.js'
import {blankCreation} from '../src/domain/creations.js'

const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

test('ingresso cria vínculo, edição usa original e remoção preserva ficha', async () => {
  const db = new PGlite()
  const one = async (sql, args = []) => (await db.query(sql, args)).rows[0]
  const as = async n =>
    db.exec(`reset role;set role authenticated;select set_config('request.jwt.claim.sub','${id(n)}',false)`)
  try {
    await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;create role supabase_auth_admin;
   create schema auth;create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb default '{}',raw_app_meta_data jsonb default '{}',encrypted_password text default 'fixture');
   create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
   grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;
   create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
   create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text references storage.buckets(id),name text,unique(bucket_id,name));
   alter table storage.objects enable row level security;grant usage on schema storage to authenticated,anon;
   grant select,insert,update,delete on storage.objects to authenticated,anon;create publication supabase_realtime;`)
    const directory = new URL('../supabase/migrations/', import.meta.url)
    for (const name of (await readdir(directory)).filter(name => name.endsWith('.sql')).sort())
      await db.exec(await readFile(new URL(name, directory), 'utf8'))
    assert.equal(
      (
        await one(
          "select count(*)::int n from pg_publication_tables where pubname='supabase_realtime' and tablename='characters'"
        )
      ).n,
      1
    )
    for (const [n, role] of [
      [1, 'master'],
      [2, 'player'],
      [3, 'player'],
      [5, 'player'],
    ]) {
      await db.query('insert into auth.users(id,email,raw_app_meta_data) values($1,$2,$3)', [
        id(n),
        `links${n}@example.test`,
        {mesa_username: `links.${n}`},
      ])
      await db.query(
        'insert into public.managed_accounts(user_id,username,display_name,role,active,must_change_password) values($1,$2,$2,$3,true,false)',
        [id(n), `links.${n}`, role]
      )
    }
    const sheet = emptySheet()
    sheet.identity.nex = 5
    sheet.resources.pv = {current: 10, max: 10}
    await db.query('insert into public.characters(id,owner_id,name,sheet_data) values($1,$2,$3,$4)', [
      id(20),
      id(2),
      'Original',
      sheet,
    ])
    await db.query('insert into public.characters(id,owner_id,name,sheet_data) values($1,$2,$3,$4)', [
      id(21),
      id(3),
      'Alheio',
      sheet,
    ])
    await db.query('insert into public.campaigns(id,owner_id,name) values($1,$2,$3),($4,$2,$5)', [
      id(10),
      id(1),
      'Mesa A',
      id(11),
      'Mesa B',
    ])
    await db.query(
      'insert into public.campaign_invites(id,campaign_id,created_by,invite_code) values($1,$2,$3,$4),($5,$6,$3,$7)',
      [id(30), id(10), id(1), id(40), id(31), id(11), id(41)]
    )
    await as(2)
    await one('select public.join_campaign_by_code($1,$2)', [id(40), id(20)])
    let link = await one('select * from public.campaign_characters where source_character_id=$1', [id(20)])
    assert.equal(link.link_state, 'live')
    assert.deepEqual(link.sheet_data, {})
    const next = {...sheet, resources: {...sheet.resources, pv: {...sheet.resources.pv, current: 3}}}
    await db.query('update public.characters set sheet_data=$1 where id=$2', [next, id(20)])
    assert.equal(
      (await one('select sheet_data from public.characters where id=$1', [id(20)])).sheet_data.resources.pv.current,
      3
    )
    await one('select public.join_campaign_by_code($1,$2)', [id(41), id(20)])
    assert.equal(
      (
        await one(
          "select count(*)::int n from public.campaign_characters where source_character_id=$1 and link_state='live'",
          [id(20)]
        )
      ).n,
      2
    )
    const asset = await one(
      "insert into public.media_assets(character_id,slot,visibility,mime_type,byte_size) values($1,'token','private','image/png',100) returning id,object_path",
      [id(20)]
    )
    await as(1)
    const scene = await one("insert into public.tabletop_scenes(campaign_id,name) values($1,'Cena') returning id", [
      id(10),
    ])
    const token = await one(
      "insert into public.tabletop_tokens(scene_id,campaign_character_id,display_name,x,y,size,visibility) values($1,$2,'Original',.3,.4,1,'campaign') returning id",
      [scene.id, link.id]
    )
    await db.exec('reset role')
    await db.query('insert into public.campaign_members(campaign_id,user_id) values($1,$2),($3,$4)', [
      id(10),
      id(5),
      id(11),
      id(3),
    ])
    await db.query(
      "insert into storage.objects(bucket_id,name) select 'mesa-images',object_path from public.media_assets where id=$1",
      [asset.id]
    )
    await as(2)
    const withToken = {
      ...next,
      modules: {...next.modules, token_state_v1: {normal_asset_id: asset.id, in_combat: false}},
    }
    await db.query('update public.characters set sheet_data=$1 where id=$2', [withToken, id(20)])
    await as(1)
    assert.equal(
      (await one('select automatic_image_asset_id from public.tabletop_tokens where id=$1', [token.id]))
        .automatic_image_asset_id,
      asset.id
    )
    const visible = async () => ({
      asset: (await one('select count(*)::int n from public.media_assets where id=$1', [asset.id])).n,
      object: (
        await one("select count(*)::int n from storage.objects where bucket_id='mesa-images' and name=$1", [
          asset.object_path,
        ])
      ).n,
    })
    assert.deepEqual(await visible(), {asset: 1, object: 1}) // mestre
    await as(2)
    assert.deepEqual(await visible(), {asset: 1, object: 1}) // proprietário
    await as(5)
    assert.deepEqual(await visible(), {asset: 0, object: 0}) // cena ainda preparada
    await db.exec('reset role')
    await db.query("update public.tabletop_scenes set status='active',visibility='campaign' where id=$1", [scene.id])
    await as(5)
    assert.deepEqual(await visible(), {asset: 1, object: 1}) // membro da cena ativa
    assert.equal((await one('select count(*)::int n from public.characters where id=$1', [id(20)])).n, 0)
    await as(3)
    assert.deepEqual(await visible(), {asset: 0, object: 0}) // membro de outra campanha
    await db.exec('reset role')
    await db.query("update public.tabletop_scenes set status='prepared',visibility='master' where id=$1", [scene.id])
    await as(5)
    assert.deepEqual(await visible(), {asset: 0, object: 0}) // acesso revogado com a cena
    await as(3)
    assert.equal((await one('select count(*)::int n from public.characters where id=$1', [id(20)])).n, 0)
    assert.equal((await one('select count(*)::int n from public.campaign_characters where id=$1', [link.id])).n, 0)
    assert.equal((await one('select count(*)::int n from public.media_assets where id=$1', [asset.id])).n, 0)
    assert.equal((await db.query("update public.characters set name='Forjado' where id=$1", [id(20)])).affectedRows, 0)
    await as(1)
    const masterSheet = await one('select sheet_data from public.characters where id=$1', [id(20)])
    assert.equal(masterSheet.sheet_data.resources.pv.current, 3)
    assert.equal((await one('select count(*)::int n from public.characters where id=$1', [id(21)])).n, 0)
    await db.query("update public.characters set name='Atualizado' where id=$1", [id(20)])
    await as(3)
    await assert.rejects(one('select public.unlink_campaign_character($1)', [link.id]))
    await as(1)
    await one('select public.unlink_campaign_character($1)', [link.id])
    assert.equal((await one('select count(*)::int n from public.campaign_characters where id=$1', [link.id])).n, 0)
    await as(2)
    assert.equal((await one('select name from public.characters where id=$1', [id(20)])).name, 'Atualizado')
    assert.equal(
      (await one('select count(*)::int n from public.campaign_characters where source_character_id=$1', [id(20)])).n,
      1
    )
    await db.exec('reset role')
    const copy = {...sheet, resources: {...sheet.resources, pv: {current: 8, max: 10}}}
    const legacy = await one(
      "insert into public.campaign_characters(campaign_id,owner_id,source_character_id,kind,name,sheet_data) values($1,$2,$3,'player_character','Cópia antiga',$4) returning id,revision",
      [id(10), id(2), id(20), copy]
    )
    const oldPortrait = await one(
      "insert into public.media_assets(uploaded_by,campaign_character_id,slot,visibility,mime_type,byte_size) values($1,$2,'portrait','target','image/png',100) returning id,object_path",
      [id(2), legacy.id]
    )
    await as(2)
    await db.query("update public.campaign_characters set name='Cópia em uso' where id=$1", [legacy.id])
    assert.equal(
      (await one('select name from public.campaign_characters where id=$1', [legacy.id])).name,
      'Cópia em uso'
    )
    const preview = await one('select public.preview_legacy_character_link($1) as data', [legacy.id])
    assert.equal(preview.data.state, 'legacy')
    assert.equal(preview.data.copy.sheet_data.resources.pv.current, 8)
    assert.equal(preview.data.original.sheet_data.resources.pv.current, 3)
    await as(3)
    await assert.rejects(one('select public.preview_legacy_character_link($1)', [legacy.id]))
    await assert.rejects(
      one("select public.confirm_legacy_link_reconciliation($1,$2,$3,'adopt_copy',true)", [
        legacy.id,
        preview.data.copy.revision,
        preview.data.original.revision,
      ])
    )
    await as(5)
    await assert.rejects(one('select public.preview_legacy_character_link($1)', [legacy.id]))
    await as(2)
    await assert.rejects(
      one("select public.confirm_legacy_link_reconciliation($1,$2,$3,'adopt_copy',false)", [
        legacy.id,
        preview.data.copy.revision,
        preview.data.original.revision,
      ])
    )
    await assert.rejects(
      one("select public.confirm_legacy_link_reconciliation($1,$2,$3,'adopt_copy',true)", [
        legacy.id,
        preview.data.copy.revision + 1,
        preview.data.original.revision,
      ])
    )
    assert.equal(
      (await one('select count(*)::int n from public.legacy_character_backups where link_id=$1', [legacy.id])).n,
      0
    )
    await one("select public.confirm_legacy_link_reconciliation($1,$2,$3,'preserve_original',true)", [
      legacy.id,
      preview.data.copy.revision,
      preview.data.original.revision,
    ])
    assert.equal(
      (await one('select link_state,sheet_data from public.campaign_characters where id=$1', [legacy.id])).link_state,
      'live'
    )
    assert.equal(
      (await one('select count(*)::int n from public.legacy_character_backups where link_id=$1', [legacy.id])).n,
      1
    )
    const movedPortrait = await one(
      'select character_id,campaign_character_id,object_path from public.media_assets where id=$1',
      [oldPortrait.id]
    )
    assert.equal(movedPortrait.character_id, id(20))
    assert.equal(movedPortrait.campaign_character_id, null)
    assert.equal(movedPortrait.object_path, oldPortrait.object_path)
    assert.equal(
      (await one('select sheet_data from public.characters where id=$1', [id(20)])).sheet_data.resources.pv.current,
      3
    )
    await one("select public.confirm_legacy_link_reconciliation($1,$2,$3,'preserve_original',true)", [
      legacy.id,
      preview.data.copy.revision,
      preview.data.original.revision,
    ])
    await db.exec('reset role;set role service_role')
    const campaign = await one('select name,revision from public.campaigns where id=$1', [id(11)])
    const job = await one('select (public.begin_campaign_deletion($1,$2,$3,$4,$5)).*', [
      id(1),
      id(11),
      campaign.name,
      campaign.revision,
      id(70),
    ])
    assert.equal(job.preserved_count, 0)
    await one('select public.finalize_campaign_deletion($1,$2)', [id(1), job.id])
    assert.equal((await one('select count(*)::int n from public.characters where id=$1', [id(20)])).n, 1)
    await db.exec('reset role')
    await db.query('insert into public.campaigns(id,owner_id,name) values($1,$2,$3)', [id(12), id(1), 'Mesa C'])
    await db.query('insert into public.campaign_members(campaign_id,user_id) values($1,$2)', [id(12), id(2)])
    const advanced = {...copy, identity: {...copy.identity, nex: 10}}
    const old = await one(
      "insert into public.campaign_characters(campaign_id,owner_id,source_character_id,kind,name,sheet_data) values($1,$2,$3,'player_character','Cópia evoluída',$4) returning id",
      [id(12), id(2), id(20), advanced]
    )
    const adoptedToken = await one(
      "insert into public.media_assets(campaign_character_id,slot,visibility,mime_type,byte_size) values($1,'token','private','image/png',100) returning id",
      [old.id]
    )
    const copiedSheet = {
      ...advanced,
      modules: {...advanced.modules, token_state_v1: {normal_asset_id: adoptedToken.id, in_combat: false}},
    }
    await db.query('update public.campaign_characters set sheet_data=$1 where id=$2', [copiedSheet, old.id])
    const copiedScene = await one(
      "insert into public.tabletop_scenes(campaign_id,name) values($1,'Cena antiga') returning id",
      [id(12)]
    )
    const copiedTabletopToken = await one(
      "insert into public.tabletop_tokens(scene_id,campaign_character_id,display_name) values($1,$2,'Cópia') returning id",
      [copiedScene.id, old.id]
    )
    assert.equal(
      (await one('select automatic_image_asset_id from public.tabletop_tokens where id=$1', [copiedTabletopToken.id]))
        .automatic_image_asset_id,
      adoptedToken.id
    )
    const originalItem = blankCreation('item')
    originalItem.name = 'Item pessoal'
    const copiedItem = blankCreation('item')
    copiedItem.name = 'Item da cópia'
    const instance = item => ({
      schema_version: 1,
      snapshot: item,
      quantity: 1,
      equipped: false,
      state: {},
      modifications: [],
      curses: [],
      adjustments: [],
      notes: '',
    })
    await db.query('insert into public.content_instances(character_id,data) values($1,$2)', [
      id(20),
      instance(originalItem),
    ])
    await db.query('insert into public.content_instances(campaign_character_id,data) values($1,$2)', [
      old.id,
      instance(copiedItem),
    ])
    await as(2)
    const adoption = await one('select public.preview_legacy_character_link($1) as data', [old.id])
    assert.equal(adoption.data.original_content[0].name, 'Item pessoal')
    assert.equal(adoption.data.copy_content[0].name, 'Item da cópia')
    await assert.rejects(
      one("select public.confirm_legacy_link_reconciliation($1,$2,$3,'adopt_copy',true)", [
        old.id,
        adoption.data.copy.revision + 1,
        adoption.data.original.revision,
      ])
    )
    await db.exec('reset role')
    assert.equal(
      (await one('select automatic_image_asset_id from public.tabletop_tokens where id=$1', [copiedTabletopToken.id]))
        .automatic_image_asset_id,
      adoptedToken.id
    )
    await as(2)
    await one("select public.confirm_legacy_link_reconciliation($1,$2,$3,'adopt_copy',true)", [
      old.id,
      adoption.data.copy.revision,
      adoption.data.original.revision,
    ])
    assert.equal(
      (await one('select sheet_data from public.characters where id=$1', [id(20)])).sheet_data.identity.nex,
      10
    )
    assert.equal(
      (await one('select sheet_data from public.characters where id=$1', [id(20)])).sheet_data.resources.pv.current,
      8
    )
    assert.equal(
      (await one('select decision from public.legacy_character_backups where link_id=$1', [old.id])).decision,
      'adopt_copy'
    )
    assert.equal(
      (await one('select data from public.content_instances where character_id=$1', [id(20)])).data.snapshot.name,
      'Item da cópia'
    )
    assert.equal(
      (
        await one(
          'select jsonb_array_length(original_instances) as n from public.legacy_character_backups where link_id=$1',
          [old.id]
        )
      ).n,
      1
    )
    await db.exec('reset role')
    assert.equal(
      (await one('select automatic_image_asset_id from public.tabletop_tokens where id=$1', [copiedTabletopToken.id]))
        .automatic_image_asset_id,
      adoptedToken.id
    )
    assert.equal(
      (await one('select character_id from public.media_assets where id=$1', [adoptedToken.id])).character_id,
      id(20)
    )
    assert.equal((await one('select name from public.characters where id=$1', [id(21)])).name, 'Alheio')
    assert.equal((await one('select count(*)::int n from private.reconcile_authorizations')).n, 0)
    await db.query('insert into public.campaigns(id,owner_id,name) values($1,$2,$3),($4,$2,$5)', [
      id(13),
      id(1),
      'Mesa com histórico',
      id(14),
      'Outra mesa',
    ])
    await db.query('insert into public.campaign_invites(id,campaign_id,created_by,invite_code) values($1,$2,$3,$4)', [
      id(35),
      id(13),
      id(1),
      id(45),
    ])
    await as(2)
    await one('select public.join_campaign_by_code($1,$2)', [id(45), id(20)])
    const historicalLink = await one(
      'select id from public.campaign_characters where campaign_id=$1 and source_character_id=$2',
      [id(13), id(20)]
    )
    await as(1)
    await one('select public.unlink_campaign_character($1)', [historicalLink.id])
    await db.exec('reset role;set role service_role')
    await db.query(
      "insert into public.dice_rolls(id,actor_id,command_id,request_hash,character_id,campaign_id,visibility,action_type,name,result) values($1,$2,$3,$4,$5,$6,'campaign','manual','Rolagem antiga',$7),($8,$2,$9,$4,$5,$10,'campaign','manual','Outra mesa',$7)",
      [id(80), id(2), id(81), 'd'.repeat(64), id(20), id(13), {total: 12}, id(82), id(83), id(14)]
    )
    const historicalCampaign = await one('select name,revision from public.campaigns where id=$1', [id(13)])
    await db.exec('reset role')
    await as(2)
    await assert.rejects(
      one('select public.begin_campaign_deletion($1,$2,$3,$4,$5)', [
        id(2),
        id(13),
        historicalCampaign.name,
        historicalCampaign.revision,
        id(84),
      ])
    )
    await db.exec('reset role;set role service_role')
    const historicalJob = await one('select (public.begin_campaign_deletion($1,$2,$3,$4,$5)).*', [
      id(1),
      id(13),
      historicalCampaign.name,
      historicalCampaign.revision,
      id(84),
    ])
    assert.equal((await one('select count(*)::int n from public.dice_rolls where id=$1', [id(80)])).n, 1)
    await one('select public.finalize_campaign_deletion($1,$2)', [id(1), historicalJob.id])
    assert.equal((await one('select count(*)::int n from public.dice_rolls where id=$1', [id(80)])).n, 0)
    assert.equal((await one('select count(*)::int n from public.dice_rolls where id=$1', [id(82)])).n, 1)
    assert.equal((await one('select count(*)::int n from public.characters where id=$1', [id(20)])).n, 1)
    await db.exec('reset role')
    await db.exec("select set_config('request.jwt.claim.sub','',false)")
    for (const n of [6, 7]) {
      await db.query('insert into auth.users(id,email,raw_app_meta_data) values($1,$2,$3)', [
        id(n),
        `team${n}@example.test`,
        {mesa_username: `team.${n}`},
      ])
      await db.query(
        "insert into public.managed_accounts(user_id,username,display_name,role,active,must_change_password) values($1,$2,$2,'player',true,false)",
        [id(n), `team.${n}`]
      )
    }
    for (const [owner, character] of [
      [5, 22],
      [6, 23],
    ])
      await db.query('insert into public.characters(id,owner_id,name,sheet_data) values($1,$2,$3,$4)', [
        id(character),
        id(owner),
        `Agente ${owner}`,
        sheet,
      ])
    for (const [owner, character] of [
      [3, 21],
      [6, 23],
    ]) {
      await as(owner)
      await one('select public.join_campaign_by_code($1,$2)', [id(40), id(character)])
    }
    await db.exec('reset role')
    await db.query(
      "insert into public.campaign_characters(campaign_id,owner_id,source_character_id,kind,name,sheet_data,link_state) values($1,$2,$3,'player_character','Agente 5','{}','live')",
      [id(10), id(5), id(22)]
    )
    await as(5)
    const teamRows = (await db.query('select * from public.tabletop_team_status where campaign_id=$1', [id(10)])).rows
    assert.equal(teamRows.length, 4)
    assert.equal((await one('select count(*)::int n from public.characters where id=$1', [id(20)])).n, 0)
    await as(7)
    assert.equal(
      (await one('select count(*)::int n from public.tabletop_team_status where campaign_id=$1', [id(10)])).n,
      0
    )
    await as(2)
    const updatedSheet = {
      ...copiedSheet,
      resources: {...copiedSheet.resources, pv: {current: 2, max: 10}},
      modules: {...copiedSheet.modules, mesa_editor_v1: {portrait_asset_id: oldPortrait.id}},
    }
    await db.query('update public.characters set sheet_data=$1 where id=$2', [updatedSheet, id(20)])
    await as(5)
    assert.equal(
      Number(
        (await one('select pv_current from public.tabletop_team_status where link_id=$1', [legacy.id])).pv_current
      ),
      2
    )
    assert.equal(
      (await one('select portrait_asset_id from public.tabletop_team_status where link_id=$1', [legacy.id]))
        .portrait_asset_id,
      oldPortrait.id
    )
    assert.equal((await one('select count(*)::int n from public.media_assets where id=$1', [oldPortrait.id])).n, 1)
    await as(7)
    assert.equal((await one('select count(*)::int n from public.media_assets where id=$1', [oldPortrait.id])).n, 0)
    await db.exec('reset role')
    await db.query("update public.tabletop_scenes set status='active',visibility='campaign' where id=$1", [scene.id])
    await as(5)
    await assert.rejects(one("select public.manage_my_tabletop_token($1,$2,'add')", [scene.id, legacy.id]))
    await as(2)
    const originalToken = await one("select public.manage_my_tabletop_token($1,$2,'add') id", [scene.id, legacy.id])
    assert.equal(
      (await one("select public.manage_my_tabletop_token($1,$2,'add') id", [scene.id, legacy.id])).id,
      originalToken.id
    )
    assert.equal(
      (await one('select count(*)::int n from public.tabletop_tokens where campaign_character_id=$1', [legacy.id])).n,
      1
    )
    const combatRevision = (await one('select revision from public.tabletop_tokens where id=$1', [originalToken.id]))
      .revision
    await one('select public.set_my_tabletop_appearance($1,$2,$3)', [originalToken.id, 'combat', combatRevision])
    assert.equal(
      (
        await one('select sheet_data #>> $1 as combat from public.characters where id=$2', [
          ['modules', 'token_state_v1', 'in_combat'],
          id(20),
        ])
      ).combat,
      'true'
    )
    await assert.rejects(
      one('select public.set_my_tabletop_appearance($1,$2,$3)', [originalToken.id, 'down', combatRevision])
    )
    const fallen = {...updatedSheet, conditions: [{id: 'caido', label: 'Caído', version: 'manual-1'}]}
    await db.query('update public.characters set sheet_data=$1 where id=$2', [fallen, id(20)])
    const fallenRevision = (await one('select revision from public.tabletop_tokens where id=$1', [originalToken.id]))
      .revision
    await one('select public.set_my_tabletop_appearance($1,$2,$3)', [originalToken.id, 'down', fallenRevision])
    assert.equal(
      (await one('select visual_state from public.tabletop_tokens where id=$1', [originalToken.id])).visual_state,
      'down'
    )
    assert.equal(
      (await one('select conditions from public.tabletop_team_status where link_id=$1', [legacy.id])).conditions[0].id,
      'caido'
    )
    await db.exec('reset role')
    const sourceScene = await one(
      "insert into public.tabletop_scenes(campaign_id,name) values($1,'Cena preparada') returning id",
      [id(10)]
    )
    const foreignScene = await one(
      "insert into public.tabletop_scenes(campaign_id,name) values($1,'Outra campanha') returning id",
      [id(14)]
    )
    await db.query("update public.tabletop_scenes set status='active',visibility='campaign' where id=$1", [
      foreignScene.id,
    ])
    await db.query('update public.tabletop_tokens set scene_id=$1,x=.37,y=.61,size=1.4 where id=$2', [
      sourceScene.id,
      originalToken.id,
    ])
    const beforePlacement = await one(
      'select id,scene_id,x,y,size,visual_state,visibility,automatic_image_asset_id,revision from public.tabletop_tokens where id=$1',
      [originalToken.id]
    )
    await as(2)
    await assert.rejects(
      one('select public.set_my_tabletop_appearance($1,$2,$3)', [originalToken.id, 'down', beforePlacement.revision])
    )
    await assert.rejects(one("select public.manage_my_tabletop_token($1,$2,'add')", [sourceScene.id, legacy.id]))
    await assert.rejects(one("select public.manage_my_tabletop_token($1,$2,'add')", [foreignScene.id, legacy.id]))
    await as(5)
    await assert.rejects(one("select public.manage_my_tabletop_token($1,$2,'add')", [scene.id, legacy.id]))
    await as(2)
    const mine = await one("select public.manage_my_tabletop_token($1,$2,'add') id", [scene.id, legacy.id])
    assert.notEqual(mine.id, originalToken.id)
    assert.equal(
      (await one("select public.manage_my_tabletop_token($1,$2,'add') id", [scene.id, legacy.id])).id,
      mine.id
    )
    const placed = await one(
      'select scene_id,x::float8,y::float8,size::float8 from public.tabletop_tokens where id=$1',
      [mine.id]
    )
    assert.deepEqual(placed, {scene_id: scene.id, x: 0.5, y: 0.5, size: 1})
    assert.equal(
      (await one('select count(*)::int n from public.tabletop_tokens where campaign_character_id=$1', [legacy.id])).n,
      1
    )
    await db.exec('reset role')
    assert.deepEqual(
      await one(
        'select id,scene_id,x,y,size,visual_state,visibility,automatic_image_asset_id,revision from public.tabletop_tokens where id=$1',
        [originalToken.id]
      ),
      beforePlacement
    )
    assert.equal(
      (await one('select count(*)::int n from public.tabletop_tokens where campaign_character_id=$1', [legacy.id])).n,
      2
    )
    await as(2)
    const downImage = await one(
      "insert into public.media_assets(character_id,slot,visibility,mime_type,byte_size) values($1,'token','private','image/png',100) returning id",
      [id(20)]
    )
    const armedImage = await one(
      "insert into public.media_assets(character_id,slot,visibility,mime_type,byte_size) values($1,'token','private','image/png',100) returning id",
      [id(20)]
    )
    const tokenSettings = {
      normal_asset_id: adoptedToken.id,
      armed_asset_id: armedImage.id,
      down_asset_id: downImage.id,
      in_combat: true,
    }
    const resources = (pv, san) => ({
      ...updatedSheet.resources,
      pv: {current: pv, max: 10},
      sanidade: {current: san, max: 10},
    })
    const tokenSheet = (pv, san, settings = tokenSettings) => ({
      ...updatedSheet,
      conditions: [],
      resources: resources(pv, san),
      modules: {...updatedSheet.modules, token_state_v1: settings},
    })
    await db.query('update public.characters set sheet_data=$1 where id=$2', [tokenSheet(0, 10), id(20)])
    assert.equal(
      (await one('select automatic_image_asset_id from public.tabletop_tokens where id=$1', [mine.id]))
        .automatic_image_asset_id,
      downImage.id
    )
    await db.query('update public.characters set sheet_data=$1 where id=$2', [tokenSheet(8, 0), id(20)])
    assert.equal(
      (await one('select automatic_image_asset_id from public.tabletop_tokens where id=$1', [mine.id]))
        .automatic_image_asset_id,
      downImage.id
    )
    await db.query('update public.characters set sheet_data=$1 where id=$2', [
      tokenSheet(0, 10, {...tokenSettings, down_asset_id: null}),
      id(20),
    ])
    assert.equal(
      (await one('select automatic_image_asset_id from public.tabletop_tokens where id=$1', [mine.id]))
        .automatic_image_asset_id,
      adoptedToken.id
    )
    await db.query('update public.characters set sheet_data=$1 where id=$2', [tokenSheet(8, 10), id(20)])
    assert.equal(
      (await one('select automatic_image_asset_id from public.tabletop_tokens where id=$1', [mine.id]))
        .automatic_image_asset_id,
      armedImage.id
    )
    const firstSize = await one('select revision from public.tabletop_tokens where id=$1', [mine.id])
    await assert.rejects(one('select public.resize_tabletop_token($1,$2,$3)', [mine.id, 3.1, firstSize.revision]))
    await as(5)
    await assert.rejects(one('select public.resize_tabletop_token($1,$2,$3)', [mine.id, 1.6, firstSize.revision]))
    await as(2)
    await one('select public.resize_tabletop_token($1,$2,$3)', [mine.id, 1.6, firstSize.revision])
    await assert.rejects(one('select public.resize_tabletop_token($1,$2,$3)', [mine.id, 1.7, firstSize.revision]))
    await as(1)
    const masterSize = await one('select revision from public.tabletop_tokens where id=$1', [mine.id])
    await one('select public.resize_tabletop_token($1,$2,$3)', [mine.id, 1.7, masterSize.revision])
    await as(2)
    assert.equal(Number((await one('select size from public.tabletop_tokens where id=$1', [mine.id])).size), 1.7)
    const mineRow = await one('select revision from public.tabletop_tokens where id=$1', [mine.id])
    await as(5)
    await assert.rejects(
      one('select public.set_my_tabletop_appearance($1,$2,$3)', [mine.id, 'normal', mineRow.revision])
    )
    await assert.rejects(
      one("select public.manage_my_tabletop_token($1,$2,'remove',$3,$4)", [
        scene.id,
        legacy.id,
        mine.id,
        mineRow.revision,
      ])
    )
    await assert.rejects(
      one('select public.move_tabletop_token($1,$2,$3,$4,$5)', [mine.id, 0.4, 0.4, mineRow.revision, id(90)])
    )
    await as(2)
    await one('select public.move_tabletop_token($1,$2,$3,$4,$5)', [mine.id, 0.4, 0.4, mineRow.revision, id(91)])
    const moved = await one('select revision from public.tabletop_tokens where id=$1', [mine.id])
    await assert.rejects(
      one("select public.manage_my_tabletop_token($1,$2,'remove',$3,$4)", [
        scene.id,
        legacy.id,
        mine.id,
        mineRow.revision,
      ])
    )
    await one("select public.manage_my_tabletop_token($1,$2,'remove',$3,$4)", [
      scene.id,
      legacy.id,
      mine.id,
      moved.revision,
    ])
    assert.equal((await one('select count(*)::int n from public.characters where id=$1', [id(20)])).n, 1)
    await db.exec('reset role')
    const npc = await one(
      "insert into public.campaign_characters(campaign_id,kind,name,sheet_data) values($1,'npc','Figura', $2) returning id",
      [id(10), sheet]
    )
    const npcNormal = await one(
      "insert into public.media_assets(campaign_character_id,slot,visibility,mime_type,byte_size) values($1,'token','private','image/png',100) returning id",
      [npc.id]
    )
    const npcDown = await one(
      "insert into public.media_assets(campaign_character_id,slot,visibility,mime_type,byte_size) values($1,'token','private','image/png',100) returning id",
      [npc.id]
    )
    const npcSheet = {
      ...sheet,
      resources: {...sheet.resources, pv: {current: 0, max: 10}, sanidade: {current: 0, max: 10}},
      modules: {...sheet.modules, token_state_v1: {normal_asset_id: npcNormal.id, down_asset_id: npcDown.id}},
    }
    await db.query('update public.campaign_characters set sheet_data=$1 where id=$2', [npcSheet, npc.id])
    const npcToken = await one(
      "insert into public.tabletop_tokens(scene_id,campaign_character_id,display_name) values($1,$2,'Figura') returning id",
      [scene.id, npc.id]
    )
    assert.deepEqual(
      await one('select automatic_image_asset_id,automatic_down from public.tabletop_tokens where id=$1', [
        npcToken.id,
      ]),
      {automatic_image_asset_id: npcDown.id, automatic_down: true}
    )
    npcSheet.resources.pv.current = 6
    await db.query('update public.campaign_characters set sheet_data=$1 where id=$2', [npcSheet, npc.id])
    assert.deepEqual(
      await one('select automatic_image_asset_id,automatic_down from public.tabletop_tokens where id=$1', [
        npcToken.id,
      ]),
      {automatic_image_asset_id: npcNormal.id, automatic_down: false}
    )
    const freeImage = await one(
      "insert into public.media_assets(campaign_id,slot,visibility,mime_type,byte_size) values($1,'token','private','image/png',100) returning id,object_path",
      [id(10)]
    )
    const sharedImage = await one(
      "insert into public.media_assets(campaign_id,slot,visibility,mime_type,byte_size) values($1,'token','private','image/png',100) returning id",
      [id(10)]
    )
    const otherImage = await one(
      "insert into public.media_assets(campaign_id,slot,visibility,mime_type,byte_size) values($1,'token','private','image/png',100) returning id",
      [id(14)]
    )
    await db.query("insert into storage.objects(bucket_id,name) values('mesa-images',$1)", [freeImage.object_path])
    await as(1)
    const narrativeNpc = await one(
      "insert into public.narrative_npcs(campaign_id,name) values($1,'Guia') returning id",
      [id(10)]
    )
    const narrativeToken = await one(
      "insert into public.tabletop_tokens(scene_id,narrative_npc_id,display_name) values($1,$2,'Guia') returning id",
      [scene.id, narrativeNpc.id]
    )
    const free = await one(
      "insert into public.tabletop_tokens(scene_id,display_name,image_asset_id,x,y,size,visibility) values($1,'Marcador livre',$2,.2,.3,1,'campaign') returning *",
      [scene.id, freeImage.id]
    )
    const emptyFree = await one(
      "insert into public.tabletop_tokens(scene_id,display_name) values($1,'Sem imagem') returning id",
      [scene.id]
    )
    assert.equal(free.campaign_character_id, null)
    assert.equal(free.narrative_npc_id, null)
    assert.equal((await one('select count(*)::int n from public.media_assets where id=$1', [freeImage.id])).n, 1)
    await one('update public.tabletop_tokens set image_asset_id=$1 where id=$2', [sharedImage.id, emptyFree.id])
    await one('update public.tabletop_tokens set image_asset_id=$1 where id=$2', [sharedImage.id, npcToken.id])
    await one('update public.tabletop_tokens set image_asset_id=$1 where id=$2', [sharedImage.id, narrativeToken.id])
    await assert.rejects(
      one('update public.tabletop_tokens set image_asset_id=$1 where id=$2', [otherImage.id, npcToken.id])
    )
    await assert.rejects(
      one('update public.tabletop_tokens set image_asset_id=$1 where id=$2', [otherImage.id, narrativeToken.id])
    )
    await assert.rejects(
      one('update public.tabletop_tokens set image_asset_id=$1 where id=$2', [otherImage.id, free.id])
    )
    await assert.rejects(
      one("insert into public.tabletop_tokens(scene_id,display_name,image_asset_id) values($1,'Imagem alheia',$2)", [
        scene.id,
        otherImage.id,
      ])
    )
    const freeRevision = (await one('select revision from public.tabletop_tokens where id=$1', [free.id])).revision
    await one('select public.move_tabletop_token($1,$2,$3,$4,$5)', [free.id, 0.65, 0.7, freeRevision, id(92)])
    const movedFree = await one('select revision,x,y from public.tabletop_tokens where id=$1', [free.id])
    assert.equal(Number(movedFree.x), 0.65)
    assert.equal(Number(movedFree.y), 0.7)
    await one('select public.resize_tabletop_token($1,$2,$3)', [free.id, 1.8, movedFree.revision])
    await as(5)
    assert.equal((await one('select count(*)::int n from public.tabletop_tokens where id=$1', [free.id])).n, 1)
    assert.equal((await one('select count(*)::int n from public.media_assets where id=$1', [freeImage.id])).n, 1)
    assert.equal(
      (
        await one("select count(*)::int n from storage.objects where bucket_id='mesa-images' and name=$1", [
          freeImage.object_path,
        ])
      ).n,
      1
    )
    await assert.rejects(
      one("insert into public.tabletop_tokens(scene_id,display_name) values($1,'Forjado')", [scene.id])
    )
    assert.equal(
      (await db.query("update public.tabletop_tokens set display_name='Forjado' where id=$1", [free.id])).affectedRows,
      0
    )
    assert.equal((await db.query('delete from public.tabletop_tokens where id=$1', [free.id])).affectedRows, 0)
    await assert.rejects(one('select public.move_tabletop_token($1,$2,$3,$4,$5)', [free.id, 0.1, 0.1, 1, id(93)]))
    await assert.rejects(one('select public.resize_tabletop_token($1,$2,$3)', [free.id, 2, 1]))
    await as(7)
    assert.equal((await one('select count(*)::int n from public.tabletop_tokens where id=$1', [free.id])).n, 0)
    assert.equal((await one('select count(*)::int n from public.media_assets where id=$1', [freeImage.id])).n, 0)
    await as(1)
    await one("update public.tabletop_tokens set display_name='Pista',visibility='master' where id=$1", [free.id])
    await as(5)
    assert.equal((await one('select count(*)::int n from public.tabletop_tokens where id=$1', [free.id])).n, 0)
    assert.equal((await one('select count(*)::int n from public.media_assets where id=$1', [freeImage.id])).n, 0)
    assert.equal(
      (
        await one("select count(*)::int n from storage.objects where bucket_id='mesa-images' and name=$1", [
          freeImage.object_path,
        ])
      ).n,
      0
    )
    await as(3)
    assert.equal((await one('select count(*)::int n from public.tabletop_tokens where id=$1', [free.id])).n, 0)
    assert.equal((await one('select count(*)::int n from public.media_assets where id=$1', [freeImage.id])).n, 0)
    await as(1)
    const editedFree = await one(
      'select display_name,size,visibility,revision from public.tabletop_tokens where id=$1',
      [free.id]
    )
    assert.equal(editedFree.display_name, 'Pista')
    assert.equal(Number(editedFree.size), 1.8)
    await one('update public.tabletop_tokens set visibility=$1,image_asset_id=null where id=$2', ['campaign', free.id])
    await as(5)
    assert.equal((await one('select count(*)::int n from public.tabletop_tokens where id=$1', [free.id])).n, 1)
    assert.equal((await one('select count(*)::int n from public.media_assets where id=$1', [freeImage.id])).n, 0)
    await as(1)
    await one('delete from public.tabletop_tokens where id=$1', [free.id])
    await one('delete from public.tabletop_tokens where id=$1', [emptyFree.id])
    assert.equal((await one('select count(*)::int n from public.media_assets where id=$1', [freeImage.id])).n, 1)
    assert.equal((await one('select count(*)::int n from public.tabletop_tokens where id=$1', [npcToken.id])).n, 1)
    assert.equal((await one('select count(*)::int n from public.characters where id=$1', [id(20)])).n, 1)
  } finally {
    await db.close()
  }
})
