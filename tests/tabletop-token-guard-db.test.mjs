import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile, readdir} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {blankCreature} from '../src/domain/rules/creature-sheet.js'
import {copiedSheet, copiedTokenRow} from '../src/lib/tabletop-token-copy.js'
// Regressão: guard_tabletop_token lia campaign_deletion_jobs como authenticated e,
// depois de 5 execuções (plano genérico do PL/pgSQL), o INSERT falhava.
test('mestre cria e edita vários tokens seguidos sem erro de permissão', async () => {
  const db = new PGlite()
  await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;create role supabase_auth_admin;
   create schema auth;create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb default '{}',raw_app_meta_data jsonb default '{}',encrypted_password text default 'fixture');
   create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
   grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;
   create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
   create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text references storage.buckets(id),name text,unique(bucket_id,name));
   alter table storage.objects enable row level security;grant usage on schema storage to authenticated,anon;
   grant select,insert,update,delete on storage.objects to authenticated,anon;create publication supabase_realtime;`)
  const directory = new URL('../supabase/migrations/', import.meta.url)
  const names = (await readdir(directory)).filter(n => n.endsWith('.sql')).sort()
  for (const name of names) await db.exec(await readFile(new URL(name, directory), 'utf8'))
  const id = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0')
  await db.query('insert into auth.users(id,email,raw_app_meta_data) values($1,$2,$3)', [
    id(1),
    'jogo.1@example.test',
    {mesa_username: 'jogo.1'},
  ])
  await db.query(
    "insert into public.managed_accounts(user_id,username,display_name,role,active,must_change_password) values($1,'jogo.1','jogo.1','master',true,false)",
    [id(1)]
  )
  await db.query("insert into public.campaigns(id,owner_id,name) values($1,$2,'Mesa')", [id(10), id(1)])
  await db.exec("set role authenticated;select set_config('request.jwt.claim.sub','" + id(1) + "',false)")
  const scene = (
    await db.query("insert into public.tabletop_scenes(campaign_id,name) values($1,'C') returning id", [id(10)])
  ).rows[0]
  const errors = []
  for (let i = 0; i < 12; i++) {
    try {
      await db.query('insert into public.tabletop_tokens(scene_id,display_name,x,y) values($1,$2,.5,.5)', [
        scene.id,
        'T' + i,
      ])
      const r = (await db.query('select id from public.tabletop_tokens where display_name=$1', ['T' + i])).rows[0]
      await db.query('update public.tabletop_tokens set display_name=$2 where id=$1', [r.id, 'U' + i])
    } catch (e) {
      errors.push(i + ': ' + e.message)
    }
  }
  assert.deepEqual(errors, [])

  // Ctrl+C / Ctrl+V do mestre: a cópia entra pelas mesmas permissões, avulsa e com ficha própria.
  const image = (
    await db.query(
      "insert into public.media_assets(campaign_id,slot,visibility,mime_type,byte_size) values($1,'token','private','image/png',10) returning id",
      [id(10)]
    )
  ).rows[0].id
  const source = {display_name: 'Zumbi', name_visible: true, visibility: 'master', visual_state: 'normal', size: 1.5}
  const paste = async entityId => {
    const row = copiedTokenRow(source, {
      sceneId: scene.id,
      spot: {x: 0.2, y: 0.3},
      name: 'Zumbi 2',
      imageId: image,
      entityId,
    })
    const columns = Object.keys(row)
    return (
      await db.query(
        `insert into public.tabletop_tokens(${columns}) values(${columns.map((_, n) => '$' + (n + 1))}) returning *`,
        Object.values(row)
      )
    ).rows[0]
  }
  const sheet = {modules: {creature_v1: {...blankCreature(), name: 'Zumbi'}}}
  const copies = []
  for (const name of ['Zumbi 2', 'Zumbi 3'])
    copies.push(
      (
        await db.query(
          "insert into public.campaign_characters(campaign_id,kind,name,notes,sheet_data) values($1,'creature',$2,'',$3) returning id",
          [id(10), name, copiedSheet(sheet, name)]
        )
      ).rows[0].id
    )
  for (const entityId of [null, null, ...copies]) {
    const pasted = await paste(entityId)
    assert.equal(pasted.image_asset_id, image)
    assert.equal(pasted.campaign_character_id, entityId)
    assert.equal(pasted.visibility, 'master')
    const {rows} = await db.query('select * from public.transform_tabletop_token($1,$2,null,90,true)', [
      pasted.id,
      (await db.query('select revision from public.tabletop_tokens where id=$1', [pasted.id])).rows[0].revision,
    ])
    assert.equal(Number(rows[0].rotation), 90)
  }
})
