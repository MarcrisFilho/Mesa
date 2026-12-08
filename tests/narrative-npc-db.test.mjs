import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {emptySheet} from '../src/domain/character-sheet.js'

const id = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0')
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
]

test('NPC narrativo: migração local preserva tokens, RLS, imagens, movimento e exclusão por campanha', async () => {
  const db = new PGlite(),
    one = async (sql, args = []) => (await db.query(sql, args)).rows[0]
  const as = async n =>
    db.exec("reset role; set role authenticated; select set_config('request.jwt.claim.sub','" + id(n) + "',false)")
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
      await db.exec(await readFile(new URL('../supabase/migrations/' + name, import.meta.url), 'utf8'))
    for (const [n, role] of [
      [1, 'master'],
      [2, 'player'],
      [3, 'master'],
    ]) {
      await db.query('insert into auth.users(id,email,raw_app_meta_data) values($1,$2,$3)', [
        id(n),
        'npc' + n + '@example.test',
        {mesa_username: 'npc.' + n},
      ])
      await db.query(
        'insert into public.managed_accounts(user_id,username,display_name,role,active,must_change_password) values($1,$2,$2,$3,true,false)',
        [id(n), 'npc.' + n, role]
      )
    }
    await db.query('insert into public.campaigns(id,owner_id,name) values($1,$2,$3),($4,$5,$6)', [
      id(10),
      id(1),
      'Mesa A',
      id(11),
      id(3),
      'Mesa B',
    ])
    await db.query('insert into public.campaign_members(campaign_id,user_id) values($1,$2)', [id(10), id(2)])
    await as(1)
    const scene = await one("insert into public.tabletop_scenes(campaign_id,name) values($1,'Ativa') returning *", [
      id(10),
    ])
    await db.query('select public.activate_tabletop_scene($1,$2)', [scene.id, Number(scene.revision)])
    const prepared = await one(
      "insert into public.tabletop_scenes(campaign_id,name) values($1,'Preparada') returning *",
      [id(10)]
    )
    const portrait = await one(
      "insert into public.media_assets(campaign_id,slot,visibility,mime_type,byte_size) values($1,'portrait','private','image/png',100) returning *",
      [id(10)]
    )
    const tokenImage = await one(
      "insert into public.media_assets(campaign_id,slot,visibility,mime_type,byte_size) values($1,'token','private','image/png',100) returning *",
      [id(10)]
    )
    await assert.rejects(
      db.query('insert into public.narrative_npcs(campaign_id,name) values($1,$2)', [id(10), '   ']),
      /check constraint/i
    )
    const npc = await one(
      'insert into public.narrative_npcs(campaign_id,name,portrait_asset_id,token_asset_id) values($1,$2,$3,$3) returning *',
      [id(10), 'Jubileu', portrait.id]
    )
    assert.equal(npc.created_by, id(1))
    const token = await one(
      'insert into public.tabletop_tokens(scene_id,narrative_npc_id,display_name,image_asset_id) values($1,$2,$3,$4) returning *',
      [scene.id, npc.id, npc.name, portrait.id]
    )
    await db.query(
      'insert into public.tabletop_tokens(scene_id,narrative_npc_id,display_name,image_asset_id) values($1,$2,$3,$4)',
      [prepared.id, npc.id, npc.name, portrait.id]
    )
    await assert.rejects(
      db.query('insert into public.tabletop_tokens(scene_id,narrative_npc_id,display_name) values($1,$2,$3)', [
        scene.id,
        npc.id,
        npc.name,
      ]),
      /unique|duplicate/i
    )
    await db.query('update public.narrative_npcs set name=$1 where id=$2', ['Jubileu II', npc.id])
    assert.equal(
      (await one('select display_name from public.tabletop_tokens where id=$1', [token.id])).display_name,
      'Jubileu II'
    )
    await db.query('update public.narrative_npcs set token_asset_id=$1 where id=$2', [tokenImage.id, npc.id])
    assert.equal(
      (await one('select image_asset_id from public.tabletop_tokens where id=$1', [token.id])).image_asset_id,
      tokenImage.id
    )
    await db.query('update public.narrative_npcs set portrait_asset_id=null,token_asset_id=null where id=$1', [npc.id])
    assert.equal(
      (await one('select image_asset_id from public.tabletop_tokens where id=$1', [token.id])).image_asset_id,
      null
    )
    await db.query('update public.narrative_npcs set portrait_asset_id=$1,token_asset_id=$2 where id=$3', [
      portrait.id,
      tokenImage.id,
      npc.id,
    ])
    await as(3)
    const foreignImage = await one(
      "insert into public.media_assets(campaign_id,slot,visibility,mime_type,byte_size) values($1,'portrait','private','image/png',100) returning id",
      [id(11)]
    )
    await as(1)
    await assert.rejects(
      db.query('update public.narrative_npcs set portrait_asset_id=$1 where id=$2', [foreignImage.id, npc.id]),
      /must belong to this campaign/
    )
    await assert.rejects(
      db.query("update public.media_assets set visibility='target' where id=$1", [portrait.id]),
      /must remain private/
    )
    const currentRevision = Number(
      (await one('select revision from public.tabletop_tokens where id=$1', [token.id])).revision
    )
    const moved = await one('select (public.move_tabletop_token($1,$2,$3,$4,$5)).x as x', [
      token.id,
      0.4,
      0.6,
      currentRevision,
      id(90),
    ])
    assert.equal(Number(moved.x), 0.4)
    assert.equal(
      Number(
        (
          await one('select (public.move_tabletop_token($1,$2,$3,$4,$5)).x as x', [
            token.id,
            0.4,
            0.6,
            currentRevision,
            id(90),
          ])
        ).x
      ),
      0.4
    )
    assert.equal(
      Number((await one('update public.tabletop_tokens set size=$1 where id=$2 returning size', [2.5, token.id])).size),
      2.5
    )
    await as(2)
    assert.equal((await one('select count(*)::int n from public.narrative_npcs')).n, 1)
    assert.equal((await one('select count(*)::int n from public.tabletop_tokens')).n, 1)
    assert.equal((await one('select count(*)::int n from public.media_assets where id=$1', [portrait.id])).n, 1)
    assert.equal(
      (await db.query('update public.tabletop_tokens set size=$1 where id=$2', [1, token.id])).affectedRows,
      0
    )
    await as(1)
    await db.query("update public.tabletop_tokens set name_visible=false,display_name='Desconhecido' where id=$1", [
      token.id,
    ])
    await as(2)
    assert.equal((await one('select count(*)::int n from public.narrative_npcs')).n, 0)
    assert.equal((await one('select count(*)::int n from public.media_assets where id=$1', [portrait.id])).n, 0)
    assert.equal((await one('select count(*)::int n from public.media_assets where id=$1', [tokenImage.id])).n, 1)
    await as(1)
    await db.query("update public.tabletop_tokens set name_visible=true,display_name='Jubileu II' where id=$1", [
      token.id,
    ])
    await db.exec('reset role;set role service_role')
    const roll = await one(
      "insert into public.dice_rolls(actor_id,command_id,request_hash,campaign_id,visibility,action_type,name,result) values($1,$2,$3,$4,'campaign','attack','Ataque','{}') returning id",
      [id(1), id(92), 'a'.repeat(64), id(10)]
    )
    await db.exec('reset role')
    await assert.rejects(
      db.query(
        "insert into public.tabletop_attack_requests(scene_id,actor_id,command_id,attacker_token_id,attack_id,attack_roll_id) values($1,$2,$3,$4,'golpe',$5)",
        [scene.id, id(1), id(93), token.id, roll.id]
      ),
      /Narrative NPCs/
    )
    await as(2)
    await assert.rejects(
      db.query('insert into public.narrative_npcs(campaign_id,name) values($1,$2)', [id(10), 'Outro']),
      /row-level security|permission denied/i
    )
    await assert.rejects(
      db.query('select public.move_tabletop_token($1,$2,$3,$4,$5)', [
        token.id,
        0.5,
        0.5,
        Number(token.revision) + 2,
        id(91),
      ]),
      /Move not authorized/
    )
    await as(3)
    assert.equal((await one('select count(*)::int n from public.narrative_npcs')).n, 0)
    await assert.rejects(
      db.query('insert into public.narrative_npcs(campaign_id,name) values($1,$2)', [id(10), 'Outro']),
      /row-level security|permission denied/i
    )
    await as(1)
    const fighterA = await one(
      "insert into public.campaign_characters(campaign_id,kind,name) values($1,'npc','Combatente A') returning id",
      [id(10)]
    )
    const fighterB = await one(
      "insert into public.campaign_characters(campaign_id,kind,name) values($1,'creature','Combatente B') returning id",
      [id(10)]
    )
    const playerSheet = emptySheet()
    await db.exec('reset role')
    const playerCharacter = await one(
      "insert into public.campaign_characters(campaign_id,owner_id,kind,name,sheet_data) values($1,$2,'player_character','Jogadora',$3) returning id",
      [id(10), id(2), playerSheet]
    )
    await as(1)
    const fighterTokenA = await one(
      'insert into public.tabletop_tokens(scene_id,campaign_character_id,display_name) values($1,$2,$3) returning id',
      [scene.id, fighterA.id, 'Combatente A']
    )
    const fighterTokenB = await one(
      'insert into public.tabletop_tokens(scene_id,campaign_character_id,display_name) values($1,$2,$3) returning id',
      [scene.id, fighterB.id, 'Combatente B']
    )
    await db.exec('reset role')
    const mechanicalAttack = await one(
      "insert into public.tabletop_attack_requests(scene_id,actor_id,command_id,attacker_token_id,target_token_id,attack_id,attack_roll_id) values($1,$2,$3,$4,$5,'golpe',$6) returning id",
      [scene.id, id(1), id(95), fighterTokenA.id, fighterTokenB.id, roll.id]
    )
    await assert.rejects(
      db.query('update public.tabletop_attack_requests set attacker_token_id=$1 where id=$2', [
        token.id,
        mechanicalAttack.id,
      ]),
      /Narrative NPCs/
    )
    await assert.rejects(
      db.query('update public.tabletop_attack_requests set target_token_id=$1 where id=$2', [
        token.id,
        mechanicalAttack.id,
      ]),
      /Narrative NPCs/
    )
    await db.query(
      "update public.tabletop_attack_requests set status='missed',resolved_by=$1,resolution_command=$2,resolved_at=now() where id=$3",
      [id(1), id(96), mechanicalAttack.id]
    )
    await assert.rejects(
      db.query('update public.tabletop_attack_requests set target_token_id=$1 where id=$2', [
        token.id,
        mechanicalAttack.id,
      ]),
      /Narrative NPCs/
    )
    await as(1)
    await db.query('delete from public.narrative_npcs where id=$1', [npc.id])
    assert.equal(
      (await one('select count(*)::int n from public.tabletop_tokens where narrative_npc_id=$1', [npc.id])).n,
      0
    )
    assert.equal((await one('select count(*)::int n from public.media_assets where id=$1', [portrait.id])).n, 1)
    const npcForDeletion = await one(
      'insert into public.narrative_npcs(campaign_id,name,portrait_asset_id,token_asset_id) values($1,$2,$3,$4) returning id',
      [id(10), 'Narrador', portrait.id, tokenImage.id]
    )
    await db.query(
      'insert into public.tabletop_tokens(scene_id,narrative_npc_id,display_name,image_asset_id) values($1,$2,$3,$4)',
      [scene.id, npcForDeletion.id, 'Narrador', tokenImage.id]
    )
    await db.query(
      'insert into public.tabletop_tokens(scene_id,narrative_npc_id,display_name,image_asset_id) values($1,$2,$3,$4)',
      [prepared.id, npcForDeletion.id, 'Narrador', tokenImage.id]
    )
    await db.exec('reset role;set role service_role')
    const revision = Number((await one('select revision from public.campaigns where id=$1', [id(10)])).revision)
    const job = await one('select (public.begin_campaign_deletion($1,$2,$3,$4,$5)).id as id', [
      id(1),
      id(10),
      'Mesa A',
      revision,
      id(94),
    ])
    assert.equal(
      (await one('select preserved_count from public.campaign_deletion_jobs where id=$1', [job.id])).preserved_count,
      1
    )
    assert.equal(
      (
        await one('select count(*)::int n from public.campaign_deletion_files where job_id=$1 and source_asset_id=$2', [
          job.id,
          tokenImage.id,
        ])
      ).n,
      1
    )
    assert.equal(
      (
        await one('select count(*)::int n from public.campaign_deletion_files where job_id=$1 and source_asset_id=$2', [
          job.id,
          portrait.id,
        ])
      ).n,
      1
    )
    await as(1)
    await assert.rejects(
      db.query('insert into public.narrative_npcs(campaign_id,name) values($1,$2)', [id(10), 'Novo durante cópia']),
      /Campaign deletion preparation is active/
    )
    await assert.rejects(
      db.query('update public.narrative_npcs set name=$1 where id=$2', ['Alteração tardia', npcForDeletion.id]),
      /Campaign deletion preparation is active/
    )
    await assert.rejects(
      db.query('delete from public.narrative_npcs where id=$1', [npcForDeletion.id]),
      /Campaign deletion preparation is active/
    )
    await db.exec('reset role')
    await db.exec(
      'create temp table npc_token_cleanup_probe(token_id uuid,x numeric);' +
        'create function pg_temp.npc_token_cleanup_probe_fn() returns trigger language plpgsql as $$begin update public.tabletop_tokens set image_asset_id=null,x=new.x where id=new.token_id;return new;end$$;' +
        'create trigger npc_token_cleanup_probe before insert on npc_token_cleanup_probe for each row execute function pg_temp.npc_token_cleanup_probe_fn()'
    )
    const deletionToken = await one(
      'select id,x,revision from public.tabletop_tokens where narrative_npc_id=$1 and scene_id=$2',
      [npcForDeletion.id, scene.id]
    )
    await db.exec('begin')
    await db.query("update public.campaign_deletion_jobs set status='finalizing' where id=$1", [job.id])
    await assert.rejects(
      db.query('insert into npc_token_cleanup_probe(token_id,x) values($1,$2)', [deletionToken.id, 0.3]),
      /Campaign cleanup may only unlink the token image/
    )
    await db.exec('rollback')
    await db.exec('begin')
    await db.query("update public.campaign_deletion_jobs set status='finalizing' where id=$1", [job.id])
    await db.query('insert into npc_token_cleanup_probe(token_id,x) values($1,$2)', [deletionToken.id, deletionToken.x])
    const cleanedToken = await one('select image_asset_id,revision from public.tabletop_tokens where id=$1', [
      deletionToken.id,
    ])
    assert.equal(cleanedToken.image_asset_id, null)
    assert.equal(Number(cleanedToken.revision), Number(deletionToken.revision) + 1)
    await db.exec('rollback')
    await db.exec('reset role;set role service_role')
    assert.equal(
      (await one('select (public.finalize_campaign_deletion($1,$2)).status as status', [id(1), job.id])).status,
      'cleanup'
    )
    assert.equal((await one('select count(*)::int n from public.narrative_npcs where id=$1', [npcForDeletion.id])).n, 0)
    assert.equal(
      (await one('select count(*)::int n from public.tabletop_tokens where narrative_npc_id=$1', [npcForDeletion.id]))
        .n,
      0
    )
    assert.equal((await one('select count(*)::int n from public.media_assets where id=$1', [tokenImage.id])).n, 0)
    assert.equal((await one('select count(*)::int n from public.media_assets where id=$1', [portrait.id])).n, 0)
    assert.equal((await one('select count(*)::int n from public.campaigns where id=$1', [id(10)])).n, 0)
    assert.equal(
      (await one('select count(*)::int n from public.tabletop_scenes where id in ($1,$2)', [scene.id, prepared.id])).n,
      0
    )
    assert.equal(
      (
        await one('select count(*)::int n from public.tabletop_tokens where scene_id in ($1,$2)', [
          scene.id,
          prepared.id,
        ])
      ).n,
      0
    )
    assert.equal(
      (
        await one(
          'select count(*)::int n from public.characters where preserved_from_campaign_character_id=$1 and owner_id=$2',
          [playerCharacter.id, id(2)]
        )
      ).n,
      1
    )
  } finally {
    await db.close()
  }
})
