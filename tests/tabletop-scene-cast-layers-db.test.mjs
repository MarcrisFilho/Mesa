import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile, readdir} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'

const id = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0')

test('elenco da cena e camadas dos tokens: só o mestre organiza, trazer elenco cria tokens em grade', async () => {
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
        'elenco.' + n + '@example.test',
        {mesa_username: 'elenco.' + n},
      ])
      await db.query(
        'insert into public.managed_accounts(user_id,username,display_name,role,active,must_change_password) values($1,$2,$2,$3,true,false)',
        [id(n), 'elenco.' + n, role]
      )
    }
    await db.query("insert into public.campaigns(id,owner_id,name) values($1,$2,'Mesa A'),($3,$4,'Mesa B')", [
      id(10),
      id(1),
      id(11),
      id(3),
    ])
    await db.query('insert into public.campaign_members(campaign_id,user_id) values($1,$2)', [id(10), id(2)])

    await db.exec('reset role')
    await db.query(
      "insert into public.campaign_characters(id,campaign_id,kind,name,sheet_data) values($1,$2,'creature','Zumbi','{}'),($3,$2,'npc','Aliado','{}'),($4,$5,'creature','Outra mesa','{}')",
      [id(20), id(10), id(21), id(22), id(11)]
    )

    await db.exec("select set_config('request.jwt.claim.sub','" + id(1) + "',false)")
    await db.query("insert into public.narrative_npcs(id,campaign_id,name,created_by) values($1,$2,'Veríssimo',$3)", [
      id(23),
      id(10),
      id(1),
    ])
    await as(1)
    const scene = await one(
      "insert into public.tabletop_scenes(campaign_id,name) values($1,'Enfermaria') returning *",
      [id(10)]
    )
    await db.query('select public.activate_tabletop_scene($1,$2)', [scene.id, Number(scene.revision)])
    await db.query(
      'insert into public.tabletop_scene_cast(scene_id,campaign_character_id,sort_order) values($1,$2,1),($1,$3,2)',
      [scene.id, id(20), id(21)]
    )
    await db.query('insert into public.tabletop_scene_cast(scene_id,narrative_npc_id,sort_order) values($1,$2,3)', [
      scene.id,
      id(23),
    ])
    await refused(
      db.query('insert into public.tabletop_scene_cast(scene_id,campaign_character_id) values($1,$2)', [
        scene.id,
        id(22),
      ]),
      /another campaign/
    )
    await refused(
      db.query('insert into public.tabletop_scene_cast(scene_id,campaign_character_id) values($1,$2)', [
        scene.id,
        id(20),
      ]),
      /duplicate key/
    )
    await refused(
      db.query('insert into public.tabletop_scene_cast(scene_id) values($1)', [scene.id]),
      /check constraint/
    )

    // Um token já está no mapa: trazer o elenco cria só os que faltam.
    const manual = await one(
      "insert into public.tabletop_tokens(scene_id,campaign_character_id,display_name) values($1,$2,'Zumbi') returning *",
      [scene.id, id(20)]
    )
    assert.equal(manual.layer, 1)
    const brought = await all('select * from public.bring_tabletop_scene_cast($1)', [scene.id])
    assert.equal(brought.length, 2)
    assert.deepEqual(brought.map(row => row.display_name).sort(), ['Aliado', 'Veríssimo'])
    for (const row of brought) {
      assert.ok(Number(row.x) >= 0.05 && Number(row.x) <= 0.95)
      assert.ok(Number(row.layer) > 1)
    }
    assert.notEqual(brought[0].x, brought[1].x)
    assert.equal((await all('select * from public.bring_tabletop_scene_cast($1)', [scene.id])).length, 0)

    // Ordem das camadas: do fundo para a frente, numa chamada só.
    const tokens = await all('select id,layer from public.tabletop_tokens where scene_id=$1 order by layer', [scene.id])
    const reversed = tokens.map(row => row.id).reverse()
    const changed = await all('select * from public.order_tabletop_tokens($1,$2)', [scene.id, reversed])
    assert.ok(changed.length >= 2)
    const after = await all('select id from public.tabletop_tokens where scene_id=$1 order by layer', [scene.id])
    assert.deepEqual(
      after.map(row => row.id),
      reversed
    )

    // Reordenar cenas numa chamada: as posições existentes são redistribuídas.
    const second = await one("insert into public.tabletop_scenes(campaign_id,name) values($1,'Porão') returning *", [
      id(10),
    ])
    const third = await one("insert into public.tabletop_scenes(campaign_id,name) values($1,'Telhado') returning *", [
      id(10),
    ])
    const sceneOrder = async () =>
      (await all('select id from public.tabletop_scenes where campaign_id=$1 order by sort_order', [id(10)])).map(
        row => row.id
      )
    assert.deepEqual(await sceneOrder(), [third.id, second.id, scene.id])
    await db.query('select public.order_tabletop_scenes($1,$2)', [id(10), [scene.id, third.id, second.id]])
    assert.deepEqual(await sceneOrder(), [scene.id, third.id, second.id])
    await refused(db.query('select public.order_tabletop_scenes($1,$2)', [id(11), [scene.id]]), /unavailable/)

    // Jogador não vê o elenco nem reordena camadas.
    await as(2)
    assert.deepEqual(await all('select * from public.tabletop_scene_cast'), [])
    await refused(db.query('select * from public.order_tabletop_tokens($1,$2)', [scene.id, reversed]), /mestre/)
    await refused(db.query('select * from public.bring_tabletop_scene_cast($1)', [scene.id]), /mestre/)
    await refused(db.query('select public.order_tabletop_scenes($1,$2)', [id(10), [scene.id]]), /unavailable/)
    await refused(
      db.query('insert into public.tabletop_scene_cast(scene_id,campaign_character_id) values($1,$2)', [
        scene.id,
        id(21),
      ]),
      /row-level security|duplicate key|another campaign/
    )

    // Outro mestre também não.
    await as(3)
    assert.deepEqual(await all('select * from public.tabletop_scene_cast'), [])
    await refused(db.query('select * from public.order_tabletop_tokens($1,$2)', [scene.id, reversed]), /mestre/)

    // Apagar a cena leva o elenco junto.
    await db.exec('reset role')
    await db.query('delete from public.tabletop_scenes where campaign_id=$1', [id(10)])
    assert.equal((await one('select count(*)::int n from public.tabletop_scene_cast')).n, 0)
  } finally {
    await db.close()
  }
})
