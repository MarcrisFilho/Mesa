import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile,readdir} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'

test('migration de vínculos aplica após todas as anteriores no PostgreSQL local',async()=>{
 const db=new PGlite()
 try{
  await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;create role supabase_auth_admin;
   create schema auth;create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb default '{}',raw_app_meta_data jsonb default '{}',encrypted_password text default 'fixture');
   create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
   grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;
   create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
   create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text references storage.buckets(id),name text,unique(bucket_id,name));
   alter table storage.objects enable row level security;grant usage on schema storage to authenticated,anon;
   grant select,insert,update,delete on storage.objects to authenticated,anon;create publication supabase_realtime;`)
  const directory=new URL('../supabase/migrations/',import.meta.url)
  const names=(await readdir(directory)).filter(name=>name.endsWith('.sql')).sort()
  assert.equal(names.at(-1),'20261204120000_survivor_initial_training.sql')
  for(const name of names)await db.exec(await readFile(new URL(name,directory),'utf8'))
  assert.equal((await db.query("select count(*)::int n from pg_proc where proname='valid_creature_document'")).rows[0].n,1)
  assert.equal((await db.query("select count(*)::int n from pg_proc where proname='copy_personal_character_as_npc'")).rows[0].n,1)
  assert.equal((await db.query("select has_column_privilege('authenticated','public.media_assets','thumbnail_data','UPDATE') allowed")).rows[0].allowed,true)
  assert.equal((await db.query("select count(*)::int n from pg_trigger where tgname='validate_survivor_campaign_sheet' and not tgisinternal")).rows[0].n,1)
  assert.equal((await db.query("select public from storage.buckets where id='mesa-images'")).rows[0].public,false)
 }finally{await db.close()}
})
