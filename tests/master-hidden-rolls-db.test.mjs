import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile, readdir} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'

const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

// O banco (RLS) é quem esconde as rolagens ocultas do mestre: um jogador não
// recebe a linha nem consultando a tabela diretamente.
test('nenhuma rolagem do mestre chega aos jogadores pelo banco', async () => {
  const db = new PGlite()
  const as = async (actor, sql, args = []) => {
    await db.exec(`set role authenticated;select set_config('request.jwt.claim.sub','${id(actor)}',false)`)
    try {
      return (await db.query(sql, args)).rows
    } finally {
      await db.exec('reset role')
    }
  }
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
    for (const [actor, role] of [
      [1, 'master'],
      [2, 'player'],
    ]) {
      await db.query('insert into auth.users(id,email,raw_app_meta_data) values($1,$2,$3)', [
        id(actor),
        `hidden${actor}@example.test`,
        {mesa_username: `hidden.${actor}`},
      ])
      await db.query(
        'insert into public.managed_accounts(user_id,username,display_name,role,active,must_change_password) values($1,$2,$2,$3,true,false)',
        [id(actor), `hidden.${actor}`, role]
      )
    }
    await db.query('insert into public.campaigns(id,owner_id,name) values($1,$2,$3)', [id(10), id(1), 'Rolagens'])
    await db.query('insert into public.campaign_members(campaign_id,user_id) values($1,$2)', [id(10), id(2)])
    await db.query(
      "insert into public.campaign_characters(id,campaign_id,owner_id,kind,name,sheet_data) values($1,$2,$3,'player_character','Jogador','{}')",
      [id(20), id(10), id(2)]
    )
    // O mestre rola como oculta, como pública e na ficha do jogador; o jogador rola na própria ficha.
    for (const [n, actor, visibility, sheet, name] of [
      [1, 1, 'master', null, 'Oculta do mestre'],
      [2, 1, 'campaign', null, 'Pública do mestre'],
      [3, 1, 'campaign', id(20), 'Mestre na ficha do jogador'],
      [4, 2, 'campaign', id(20), 'Jogador na própria ficha'],
    ])
      await db.query(
        "insert into public.dice_rolls(actor_id,command_id,request_hash,campaign_character_id,campaign_id,visibility,action_type,name,result) values($1,$2,$3,$4,$5,$6,'manual',$7,$8)",
        [id(actor), id(100 + n), 'c'.repeat(64), sheet, id(10), visibility, name, {name, total: 10, dice: [10]}]
      )
    const player = await as(2, 'select name from public.dice_rolls where campaign_id=$1 order by name', [id(10)])
    assert.deepEqual(
      player.map(row => row.name),
      ['Jogador na própria ficha']
    )
    const master = await as(1, 'select name from public.dice_rolls where campaign_id=$1 order by name', [id(10)])
    assert.deepEqual(
      master.map(row => row.name),
      ['Jogador na própria ficha', 'Mestre na ficha do jogador', 'Oculta do mestre', 'Pública do mestre']
    )
  } finally {
    await db.close()
  }
})
