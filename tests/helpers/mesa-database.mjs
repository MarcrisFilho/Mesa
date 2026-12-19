import {readFile, readdir} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'

export const testId = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0')

// Banco local com a cadeia inteira de migrações, igual ao publicado. Não acessa o Supabase.
export async function mesaDatabase({before = '~'} = {}) {
  const db = new PGlite()
  await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;create role supabase_auth_admin;
   create schema auth;create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb default '{}',raw_app_meta_data jsonb default '{}',encrypted_password text default 'fixture');
   create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
   grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;
   create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
   create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text references storage.buckets(id),name text,unique(bucket_id,name));
   alter table storage.objects enable row level security;grant usage on schema storage to authenticated,anon;
   grant select,insert,update,delete on storage.objects to authenticated,anon;create publication supabase_realtime;`)
  const directory = new URL('../../supabase/migrations/', import.meta.url)
  for (const name of (await readdir(directory)).filter(file => file.endsWith('.sql') && file < before).sort())
    await db.exec(await readFile(new URL(name, directory), 'utf8'))
  return db
}

// Os mesmos catálogos que a tela recebe do banco.
export async function mesaCatalogs(db) {
  const rows = async sql => JSON.parse(JSON.stringify((await db.query(sql)).rows))
  return {
    items: await rows('select id,section,subgroup,name,data from public.official_items order by name'),
    abilities: await rows('select * from public.official_abilities order by name'),
    origins: await rows('select * from public.official_origins order by name'),
    rituals: await rows('select * from public.official_rituals order by name'),
  }
}
