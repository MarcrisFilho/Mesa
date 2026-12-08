import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile, readdir} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {emptySheet} from '../src/domain/character-sheet.js'
import {tokenGallery, tokenImageId, isDown} from '../src/domain/rules/character-token.js'

const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

test('token Caído troca automaticamente e recupera o último escolhido', () => {
  const sheet = emptySheet()
  sheet.modules.token_state_v1 = {
    gallery: [
      {id: 'one', name: 'Exploração', asset_id: id(51)},
      {id: 'two', name: 'Ritual', asset_id: id(52)},
    ],
    default_id: 'one',
    active_id: 'two',
    down_asset_id: id(53),
  }
  assert.equal(tokenGallery(sheet).length, 2)
  assert.equal(tokenImageId(sheet), id(52))
  sheet.resources.pv = {current: 0, max: 10}
  assert.equal(isDown(sheet), true)
  assert.equal(tokenImageId(sheet), id(53))
  sheet.resources.pv.current = 5
  assert.equal(tokenImageId(sheet), id(52))
})

test('migração preserva tokens e retém cinco rolagens e eventos com comandos expirados', async () => {
  const db = new PGlite()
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
    const names = (await readdir(directory)).filter(name => name.endsWith('.sql')).sort()
    const target = '20261202120000_token_gallery_and_history_retention.sql'
    for (const name of names.filter(name => name < target))
      await db.exec(await readFile(new URL(name, directory), 'utf8'))
    await db.query('insert into auth.users(id,email) values($1,$2)', [id(1), 'owner@example.test'])
    await db.query(
      "insert into public.managed_accounts(user_id,username,display_name,role,active,must_change_password) values($1,'owner','Owner','master',true,false)",
      [id(1)]
    )
    const sheet = emptySheet()
    sheet.identity.nex = 5
    const character = (
      await db.query('insert into public.characters(owner_id,name,sheet_data) values($1,$2,$3) returning id', [
        id(1),
        'Heroína',
        sheet,
      ])
    ).rows[0]
    await db.exec(`select set_config('request.jwt.claim.sub','${id(1)}',false)`)
    const asset = (
      await db.query(
        "insert into public.media_assets(character_id,slot,visibility,mime_type,byte_size) values($1,'token','private','image/png',100) returning id",
        [character.id]
      )
    ).rows[0]
    sheet.modules.token_state_v1 = {normal_asset_id: asset.id}
    await db.query('update public.characters set sheet_data=$1 where id=$2', [sheet, character.id])
    await db.exec(await readFile(new URL(target, directory), 'utf8'))
    const migrated = (await db.query('select sheet_data from public.characters where id=$1', [character.id])).rows[0]
      .sheet_data.modules.token_state_v1
    assert.equal(migrated.gallery[0].asset_id, asset.id)
    assert.equal(migrated.default_id, 'normal')
    for (let i = 0; i < 7; i++)
      await db.query(
        "insert into public.dice_rolls(actor_id,command_id,request_hash,character_id,visibility,action_type,name,result) values($1,$2,$3,$4,'personal','manual','Dado',$5)",
        [id(1), id(100 + i), 'a'.repeat(64), character.id, {total: i}]
      )
    assert.equal((await db.query('select count(*)::int n from public.dice_rolls')).rows[0].n, 5)
    assert.equal((await db.query('select count(*)::int n from private.expired_dice_commands')).rows[0].n, 2)
    await assert.rejects(
      db.query(
        "insert into public.dice_rolls(actor_id,command_id,request_hash,character_id,visibility,action_type,name,result) values($1,$2,$3,$4,'personal','manual','Dado',$5)",
        [id(1), id(100), 'a'.repeat(64), character.id, {total: 999}]
      ),
      /expired/
    )
    await db.query('insert into public.campaigns(id,owner_id,name) values($1,$2,$3)', [id(20), id(1), 'Mesa'])
    const scene = (
      await db.query("insert into public.tabletop_scenes(campaign_id,name) values($1,'Cena') returning id", [id(20)])
    ).rows[0]
    assert.equal(
      (await db.query('select combat_enabled from public.tabletop_scenes where id=$1', [scene.id])).rows[0]
        .combat_enabled,
      false
    )
    for (let i = 0; i < 7; i++)
      await db.query(
        "insert into public.tabletop_events(scene_id,actor_id,command_id,event_type) values($1,$2,$3,'token_moved')",
        [scene.id, id(1), id(200 + i)]
      )
    assert.equal((await db.query('select count(*)::int n from public.tabletop_events')).rows[0].n, 5)
    assert.equal((await db.query('select count(*)::int n from private.expired_tabletop_commands')).rows[0].n, 2)
    await db.exec(await readFile(new URL('20261203120000_dice_roll_context.sql', directory), 'utf8'))
    const context = (
      await db.query('select public.load_dice_context_v1($1,$2,$3,null,$4,$5,null) as value', [
        id(1),
        id(106),
        character.id,
        id(20),
        'manual',
      ])
    ).rows[0].value
    assert.equal(context.account.role, 'master')
    assert.equal(context.prior.command_id, id(106))
    assert.equal(context.personal.id, character.id)
    assert.equal(context.campaign.owner_id, id(1))
    assert.deepEqual(context.instances, [])
    const expired = (
      await db.query('select public.load_dice_context_v1($1,$2,null,null,null,$3,null) as value', [
        id(1),
        id(100),
        'manual',
      ])
    ).rows[0].value
    assert.equal(expired.expired, 'a'.repeat(64))
    assert.equal(
      (
        await db.query(
          "select has_function_privilege('authenticated','public.load_dice_context_v1(uuid,uuid,uuid,uuid,uuid,text,uuid)','EXECUTE') allowed"
        )
      ).rows[0].allowed,
      false
    )
    assert.equal(
      (
        await db.query(
          "select has_function_privilege('service_role','public.load_dice_context_v1(uuid,uuid,uuid,uuid,uuid,text,uuid)','EXECUTE') allowed"
        )
      ).rows[0].allowed,
      true
    )

    await db.query('insert into auth.users(id,email) values($1,$2)', [id(2), 'player@example.test'])
    await db.query(
      "insert into public.managed_accounts(user_id,username,display_name,role,active,must_change_password) values($1,'player','Player','player',true,false)",
      [id(2)]
    )
    await db.query('insert into public.campaign_members(campaign_id,user_id) values($1,$2)', [id(20), id(2)])
    for (const [i, visibility] of [
      [401, 'campaign'],
      [402, 'master'],
    ])
      await db.query(
        `insert into public.dice_rolls
   (actor_id,command_id,request_hash,campaign_id,visibility,action_type,name,result) values($1,$2,$3,$4,$5,'manual','Dado',$6)`,
        [id(1), id(i), 'b'.repeat(64), id(20), visibility, {total: i}]
      )
    await db.exec('set role authenticated')
    const visible = async actor => {
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [actor])
      return (
        await db.query('select visibility from public.dice_rolls where campaign_id=$1 order by visibility', [id(20)])
      ).rows.map(row => row.visibility)
    }
    assert.deepEqual(await visible(id(1)), ['campaign', 'master'])
    assert.deepEqual(await visible(id(2)), ['campaign'])
    await db.exec('reset role')
    await db.query('delete from public.campaign_members where campaign_id=$1 and user_id=$2', [id(20), id(2)])
    await db.exec('set role authenticated')
    assert.deepEqual(await visible(id(2)), [])
  } finally {
    await db.close()
  }
})
