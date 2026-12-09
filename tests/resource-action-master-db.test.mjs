import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile, readdir} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {PGlite} from '@electric-sql/pglite'
import {emptySheet} from '../src/domain/character-sheet.js'

const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

// O mestre muda PV/PE/SAN da ficha pessoal vinculada de um jogador pelo
// Painel do Mestre. Antes, o game-action aceitava e o banco recusava.
test('mestre altera PV da ficha vinculada do jogador; estranhos continuam bloqueados', async () => {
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
    for (const [n, role] of [
      [1, 'master'],
      [2, 'player'],
      [4, 'master'],
    ]) {
      await db.query('insert into auth.users(id,email,raw_app_meta_data) values($1,$2,$3)', [
        id(n),
        `res${n}@example.test`,
        {mesa_username: `res.${n}`},
      ])
      await db.query(
        'insert into public.managed_accounts(user_id,username,display_name,role,active,must_change_password) values($1,$2,$2,$3,true,false)',
        [id(n), `res.${n}`, role]
      )
    }
    const sheet = emptySheet()
    sheet.identity.nex = 5
    sheet.resources.pv = {current: 10, max: 10}
    await db.query('insert into public.characters(id,owner_id,name,sheet_data) values($1,$2,$3,$4)', [
      id(20),
      id(2),
      'Jogador',
      sheet,
    ])
    await db.query('insert into public.campaigns(id,owner_id,name) values($1,$2,$3)', [id(10), id(1), 'Mesa'])
    await db.query('insert into public.campaign_invites(id,campaign_id,created_by,invite_code) values($1,$2,$3,$4)', [
      id(30),
      id(10),
      id(1),
      id(40),
    ])
    await as(2)
    await one('select public.join_campaign_by_code($1,$2)', [id(40), id(20)])
    await db.exec('reset role')

    const context = await one('select public.load_resource_action_context_v1($1,$2) v', [id(1), id(20)])
    assert.equal(context.v.status, 'ready')
    const act = async (actor, command, delta, max) => {
      const {revision} = await one('select revision from public.characters where id=$1', [id(20)])
      return one('select (public.record_resource_action($1,$2,$3,$4,null,$5,$6,$7,$8,$9)).after_value::int as value', [
        actor,
        id(command),
        createHash('sha256').update(String(command)).digest('hex'),
        id(20),
        'pv',
        delta,
        max,
        'Painel do Mestre',
        revision,
      ])
    }
    assert.equal((await act(id(1), 101, -4, 10)).value, 6)
    // O game-action manda um teto acima do máximo: o PV passa de 10.
    assert.equal((await act(id(1), 102, 9, 15)).value, 15)
    assert.equal((await act(id(2), 103, -1, 10)).value, 14)
    await assert.rejects(act(id(4), 104, -1, 10), /Unauthorized resource target/)
    assert.equal(
      (await one("select sheet_data #>> '{resources,pv,current}' v from public.characters where id=$1", [id(20)])).v,
      '14'
    )
  } finally {
    await db.close()
  }
})
