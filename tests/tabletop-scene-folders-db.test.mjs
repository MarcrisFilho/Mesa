import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile, readdir} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'

const id = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0')

test('pastas de cenas e anotações do mestre: só o mestre vê, limite de níveis e "Soltos" ao apagar', async () => {
  const db = new PGlite()
  const one = async (sql, args = []) => (await db.query(sql, args)).rows[0]
  const all = async (sql, args = []) => (await db.query(sql, args)).rows
  const as = n =>
    db.exec("reset role;set role authenticated;select set_config('request.jwt.claim.sub','" + id(n) + "',false)")
  const refused = (promise, pattern) => assert.rejects(promise, pattern)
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
    for (const name of names) await db.exec(await readFile(new URL(name, directory), 'utf8'))
    for (const [n, role] of [
      [1, 'master'],
      [2, 'player'],
      [3, 'master'],
    ]) {
      await db.query('insert into auth.users(id,email,raw_app_meta_data) values($1,$2,$3)', [
        id(n),
        'pasta.' + n + '@example.test',
        {mesa_username: 'pasta.' + n},
      ])
      await db.query(
        'insert into public.managed_accounts(user_id,username,display_name,role,active,must_change_password) values($1,$2,$2,$3,true,false)',
        [id(n), 'pasta.' + n, role]
      )
    }
    await db.query("insert into public.campaigns(id,owner_id,name) values($1,$2,'Mesa A'),($3,$4,'Mesa B')", [
      id(10),
      id(1),
      id(11),
      id(3),
    ])
    await db.query('insert into public.campaign_members(campaign_id,user_id) values($1,$2)', [id(10), id(2)])

    await as(1)
    const scene = await one(
      "insert into public.tabletop_scenes(campaign_id,name) values($1,'Enfermaria') returning *",
      [id(10)]
    )
    await db.query('select public.activate_tabletop_scene($1,$2)', [scene.id, Number(scene.revision)])
    const ordem = await one(
      "insert into public.tabletop_scene_folders(campaign_id,name) values($1,'Mapas da Ordem') returning *",
      [id(10)]
    )
    const andar = await one(
      "insert into public.tabletop_scene_folders(campaign_id,parent_id,name) values($1,$2,'Andar 2') returning *",
      [id(10), ordem.id]
    )
    const sala = await one(
      "insert into public.tabletop_scene_folders(campaign_id,parent_id,name) values($1,$2,'Alas') returning *",
      [id(10), andar.id]
    )
    await refused(
      db.query("insert into public.tabletop_scene_folders(campaign_id,parent_id,name) values($1,$2,'Fundo')", [
        id(10),
        sala.id,
      ]),
      /depth limit/
    )
    await refused(
      db.query('update public.tabletop_scene_folders set parent_id=$1 where id=$2', [sala.id, ordem.id]),
      /cycle|depth limit/
    )
    const cidade = await one(
      "insert into public.tabletop_scene_folders(campaign_id,name) values($1,'Mapas da cidade') returning *",
      [id(10)]
    )
    await refused(
      db.query('update public.tabletop_scene_folders set parent_id=$1 where id=$2', [sala.id, cidade.id]),
      /depth limit/
    )
    await refused(
      db.query("update public.tabletop_scene_folders set name='  ' where id=$1", [cidade.id]),
      /check constraint/
    )

    const moved = await one('update public.tabletop_scenes set folder_id=$1 where id=$2 returning *', [
      andar.id,
      scene.id,
    ])
    assert.equal(moved.folder_id, andar.id)
    assert.ok(Number(moved.revision) > Number(scene.revision))

    const note = await one(
      "insert into public.tabletop_scene_notes(scene_id,body) values($1,'O Veríssimo esconde a chave') on conflict(scene_id) do update set body=excluded.body returning *",
      [scene.id]
    )
    assert.equal(note.body, 'O Veríssimo esconde a chave')
    await db.query(
      "insert into public.tabletop_scene_notes(scene_id,body) values($1,'Chave no armário') on conflict(scene_id) do update set body=excluded.body",
      [scene.id]
    )
    assert.equal(
      (await one('select body from public.tabletop_scene_notes where scene_id=$1', [scene.id])).body,
      'Chave no armário'
    )
    await refused(
      db.query('insert into public.tabletop_scene_notes(scene_id,body) values($1,$2)', [scene.id, 'x'.repeat(20001)]),
      /check constraint|duplicate key/
    )

    // Jogador vê a cena ativa e o id da pasta, mas nunca os nomes nem as anotações.
    await as(2)
    assert.equal((await all('select id,folder_id from public.tabletop_scenes')).length, 1)
    assert.deepEqual(await all('select * from public.tabletop_scene_folders'), [])
    assert.deepEqual(await all('select * from public.tabletop_scene_notes'), [])
    await refused(
      db.query("insert into public.tabletop_scene_folders(campaign_id,name) values($1,'Invasão')", [id(10)]),
      /row-level security/
    )
    await refused(
      db.query("insert into public.tabletop_scene_notes(scene_id,body) values($1,'Invasão')", [scene.id]),
      /row-level security|duplicate key/
    )
    const playerUpdate = await db.query("update public.tabletop_scene_notes set body='Apagado' where scene_id=$1", [
      scene.id,
    ])
    assert.equal(playerUpdate.affectedRows ?? 0, 0)

    // Outro mestre não usa nem enxerga as pastas desta campanha.
    await as(3)
    assert.deepEqual(await all('select * from public.tabletop_scene_folders'), [])
    const foreign = await one("insert into public.tabletop_scenes(campaign_id,name) values($1,'Outra') returning *", [
      id(11),
    ])
    await refused(
      db.query('update public.tabletop_scenes set folder_id=$1 where id=$2', [ordem.id, foreign.id]),
      /another campaign/
    )

    // Apagar a pasta devolve a cena para "Soltos" e sobe as subpastas.
    await as(1)
    await db.query('delete from public.tabletop_scene_folders where id=$1', [andar.id])
    assert.equal((await one('select folder_id from public.tabletop_scenes where id=$1', [scene.id])).folder_id, null)
    assert.equal(
      (await one('select parent_id from public.tabletop_scene_folders where id=$1', [sala.id])).parent_id,
      null
    )
    assert.equal((await one('select count(*)::int n from public.tabletop_scene_notes')).n, 1)

    // Apagar a campanha leva pastas e anotações junto.
    await db.exec('reset role')
    await db.query('delete from public.campaigns where id=$1', [id(10)])
    assert.equal((await one('select count(*)::int n from public.tabletop_scene_folders')).n, 0)
    assert.equal((await one('select count(*)::int n from public.tabletop_scene_notes')).n, 0)
  } finally {
    await db.close()
  }
})
