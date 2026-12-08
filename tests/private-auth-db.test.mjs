import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'

test('PostgreSQL local: migração incremental, RLS, primeiro acesso e isolamento', async () => {
  const db = new PGlite()
  const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
  const user = async n => {
    await db.exec(`reset role; set role authenticated; select set_config('request.jwt.claim.sub','${id(n)}',false);`)
  }
  const root = async () => db.exec('reset role')
  const one = async sql => (await db.query(sql)).rows[0]
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role bypassrls; create role supabase_auth_admin;
 create schema auth;
 create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb default '{}',raw_app_meta_data jsonb default '{}',encrypted_password text default 'local-fixture-hash');
 create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
 grant usage on schema auth to authenticated; grant execute on function auth.uid() to authenticated;`)
    await db.exec(await readFile(new URL('../supabase/migrations/001_initial.sql', import.meta.url), 'utf8'))
    for (let n = 1; n <= 4; n++)
      await db.query('insert into auth.users(id,email) values($1,$2)', [id(n), `local-fixture-${n}@example.test`])
    // Dados preexistentes antes da migração: não podem desaparecer.
    await db.query('insert into public.characters(id,owner_id,name) values($1,$2,$3)', [
      id(10),
      id(2),
      'Original local de teste',
    ])
    const migration = await readFile(new URL('../supabase/migrations/002_private_auth.sql', import.meta.url), 'utf8')
    await db.exec(migration)
    await db.exec(migration)
    assert.equal((await one('select count(*)::int n from public.characters')).n, 1)
    for (const [n, role, temp] of [
      [1, 'master', false],
      [2, 'player', false],
      [3, 'admin', false],
      [4, 'player', true],
    ]) {
      await db.query(
        'insert into public.managed_accounts(user_id,username,display_name,role,must_change_password) values($1,$2,$3,$4,$5)',
        [id(n), `local.${n}`, `Local ${n}`, role, temp]
      )
    }
    await assert.rejects(
      db.exec(`insert into auth.users(id,email) values('${id(5)}','signup@example.test')`),
      /Cadastro público/
    )
    await user(2)
    assert.equal((await one('select count(*)::int n from public.managed_accounts')).n, 1)
    await assert.rejects(db.exec(`update public.managed_accounts set role='admin'`), /permission denied/)
    await assert.rejects(db.exec(`select public.resolve_mesa_login('local.1')`), /permission denied/)
    await assert.rejects(db.exec(`select public.mesa_access_token_hook('{}')`), /permission denied/)
    await assert.rejects(
      db.exec(`select public.admin_set_mesa_account('${id(1)}','player',false,false)`),
      /Acesso não autorizado/
    )
    await assert.rejects(
      db.exec(`insert into public.campaigns(owner_id,name) values('${id(2)}','Forjada')`),
      /row-level security/
    )
    await user(1)
    await db.exec(`insert into public.campaigns(owner_id,name) values('${id(1)}','Mesa local')`)
    const campaign = (await one('select id from public.campaigns')).id
    assert.equal((await one('select count(*)::int n from public.characters')).n, 0)
    const invite = (
      await db.query(
        `insert into public.campaign_invites(campaign_id,created_by) values($1,$2) returning invite_code`,
        [campaign, id(1)]
      )
    ).rows[0].invite_code
    await user(2)
    await db.query('select public.join_campaign_by_code($1,$2)', [invite, id(10)])
    await user(1)
    await db.exec(`update public.campaign_characters set name='Cópia editada'`)
    await assert.rejects(db.exec(`update public.campaign_characters set owner_id='${id(1)}'`), /permission denied/)
    await user(2)
    assert.equal((await one('select name from public.characters')).name, 'Original local de teste')
    assert.equal((await one('select name from public.campaign_characters')).name, 'Cópia editada')
    assert.equal((await db.exec("update public.campaign_characters set name='Ataque'"))[0].affectedRows, 0)
    await user(4)
    assert.equal((await one('select count(*)::int n from public.characters')).n, 0)
    await assert.rejects(
      db.exec(`insert into public.characters(owner_id,name) values('${id(4)}','Temporário')`),
      /row-level security/
    )
    await root()
    await db.exec(`update auth.users set raw_user_meta_data='{"must_change_password":false}' where id='${id(4)}'`)
    assert.equal(
      (await one(`select must_change_password from public.managed_accounts where user_id='${id(4)}'`))
        .must_change_password,
      true
    )
    await db.exec(`update auth.users set encrypted_password='changed-local-fixture-hash' where id='${id(4)}'`)
    await user(4)
    await db.exec(`insert into public.characters(owner_id,name) values('${id(4)}','Após troca')`)
    await user(3)
    await db.exec(`select public.admin_set_mesa_account('${id(2)}','player',false,false)`)
    await user(2)
    assert.equal((await one('select count(*)::int n from public.characters')).n, 0)
    await assert.rejects(
      db.query('select public.join_campaign_by_code($1,$2)', [invite, id(10)]),
      /Acesso não autorizado/
    )
    await root()
    await db.exec('set role supabase_auth_admin')
    const denied = (
      await db.query('select public.mesa_access_token_hook($1::jsonb) result', [
        JSON.stringify({user_id: id(2), claims: {role: 'authenticated'}}),
      ])
    ).rows[0].result
    assert.equal(denied.error.http_code, 403)
    await root()
    await db.exec('set role service_role')
    for (let n = 0; n < 3; n++) assert.equal((await one("select public.consume_mesa_login('fixture',2) ok")).ok, n < 2)
    await root()
    await db.exec(migration)
    assert.equal((await one('select count(*)::int n from public.managed_accounts')).n, 4)
    assert.equal((await one(`select active from public.managed_accounts where user_id='${id(2)}'`)).active, false)
    assert.equal((await one(`select name from public.characters where id='${id(10)}'`)).name, 'Original local de teste')
    await assert.rejects(
      db.exec(
        `insert into public.managed_accounts(user_id,username,display_name,role) values('${id(1)}','LOCAL.1','Outro','player')`
      ),
      /check constraint|duplicate key/
    )
  } finally {
    await db.close()
  }
})
