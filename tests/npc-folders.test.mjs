import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile, readdir} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {npcFolderTree} from '../src/lib/npc-folders.js'

const id = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0')

test('árvore junta NPCs com e sem ficha e manda vínculo quebrado para "Soltos"', () => {
  const entries = ['full', 'narrative', 'narrative', 'full'].map((kind, n) => ({kind, id: 'n' + n}))
  const {roots, loose} = npcFolderTree(
    [
      {id: 'a', parent_id: null, name: 'Vila'},
      {id: 'b', parent_id: 'a', name: 'Taverna'},
    ],
    [
      {folder_id: 'a', campaign_character_id: 'n0', narrative_npc_id: null},
      {folder_id: 'b', campaign_character_id: null, narrative_npc_id: 'n1'},
      {folder_id: 'sumida', campaign_character_id: null, narrative_npc_id: 'n2'},
    ],
    entries
  )
  assert.deepEqual(
    roots[0].scenes.map(entry => entry.id),
    ['n0']
  )
  assert.deepEqual(
    roots[0].children[0].scenes.map(entry => entry.id),
    ['n1']
  )
  assert.deepEqual(
    loose.map(entry => entry.id),
    ['n2', 'n3']
  )
})

test('pastas de NPCs no banco: só o mestre, mesma campanha, três níveis e NPC preservado ao excluir', async () => {
  const db = new PGlite()
  const one = async (sql, args = []) => (await db.query(sql, args)).rows[0]
  const all = async (sql, args = []) => (await db.query(sql, args)).rows
  const as = n =>
    db.exec("reset role;set role authenticated;select set_config('request.jwt.claim.sub','" + id(n) + "',false)")
  const folder = (campaign, name, parent = null, kind = null) =>
    kind
      ? one(
          'insert into public.campaign_npc_folders(campaign_id,parent_id,name,kind) values($1,$2,$3,$4) returning *',
          [campaign, parent, name, kind]
        )
      : one('insert into public.campaign_npc_folders(campaign_id,parent_id,name) values($1,$2,$3) returning *', [
          campaign,
          parent,
          name,
        ])
  const creatureMigration = '20270103120000_creature_folders.sql'
  const kindMigration = '20261220120000_npc_folder_kind.sql'
  const put = (campaign, folderId, column, npc) =>
    one(
      `insert into public.campaign_npc_folder_items(campaign_id,folder_id,${column}) values($1,$2,$3) returning id,folder_id`,
      [campaign, folderId, npc]
    )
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
    for (const name of names.filter(name => name < kindMigration))
      await db.exec(await readFile(new URL(name, directory), 'utf8'))
    for (const [n, role] of [
      [1, 'master'],
      [2, 'player'],
      [3, 'master'],
    ]) {
      await db.query('insert into auth.users(id,email,raw_app_meta_data) values($1,$2,$3)', [
        id(n),
        'npc.' + n + '@example.test',
        {mesa_username: 'npc.' + n},
      ])
      await db.query(
        'insert into public.managed_accounts(user_id,username,display_name,role,active,must_change_password) values($1,$2,$2,$3,true,false)',
        [id(n), 'npc.' + n, role]
      )
    }
    await db.query("insert into public.campaigns(id,owner_id,name) values($1,$2,'Mesa A'),($3,$4,'Mesa B')", [
      id(10),
      id(1),
      id(11),
      id(3),
    ])
    await db.query('insert into public.campaign_members(campaign_id,user_id) values($1,$2)', [id(10), id(2)])

    await as(3)
    const alheia = await folder(id(11), 'Outra mesa')

    await db.exec('reset role')
    const full = await one(
      "insert into public.campaign_characters(campaign_id,kind,name) values($1,'npc','Delegada') returning id,revision",
      [id(10)]
    )
    await as(1)
    const narrative = await one(
      "insert into public.narrative_npcs(campaign_id,name) values($1,'Dona Cida') returning id,revision",
      [id(10)]
    )
    const vila = await folder(id(10), 'Vila')
    const taverna = await folder(id(10), 'Taverna', vila.id)
    const porao = await folder(id(10), 'Porão', taverna.id)
    await assert.rejects(folder(id(10), 'Fundo', porao.id), /depth limit/)
    await assert.rejects(
      db.query('update public.campaign_npc_folders set parent_id=$1 where id=$2', [porao.id, vila.id]),
      /cycle|depth limit/
    )

    const item = await put(id(10), vila.id, 'campaign_character_id', full.id)
    await put(id(10), taverna.id, 'narrative_npc_id', narrative.id)
    await assert.rejects(put(id(10), taverna.id, 'campaign_character_id', full.id), /duplicate key/)
    await assert.rejects(put(id(10), alheia.id, 'narrative_npc_id', narrative.id), /another campaign/)
    const moved = await one(
      'update public.campaign_npc_folder_items set folder_id=$1 where id=$2 returning folder_id',
      [taverna.id, item.id]
    )
    assert.equal(moved.folder_id, taverna.id)
    // Mover não mexe na revisão da ficha.
    assert.equal(
      (await one('select revision from public.campaign_characters where id=$1', [full.id])).revision,
      full.revision
    )

    // Separação por tipo: a pasta mista vira duas e a hierarquia é mantida.
    await db.query('update public.campaign_npc_folder_items set folder_id=$1 where id=$2', [vila.id, item.id])
    await db.exec('reset role')
    for (const name of names.filter(name => name >= kindMigration))
      await db.exec(await readFile(new URL(name, directory), 'utf8'))
    await as(1)
    const after = await all(
      `select f.kind,f.name,p.name as parent,count(i.id)::int as npcs from public.campaign_npc_folders f
       left join public.campaign_npc_folders p on p.id=f.parent_id
       left join public.campaign_npc_folder_items i on i.folder_id=f.id
       where f.campaign_id=$1 group by f.id,p.name order by f.kind,f.name`,
      [id(10)]
    )
    assert.deepEqual(after, [
      {kind: 'full', name: 'Porão', parent: null, npcs: 0},
      {kind: 'full', name: 'Vila', parent: null, npcs: 1},
      {kind: 'narrative', name: 'Taverna', parent: 'Vila', npcs: 1},
      {kind: 'narrative', name: 'Vila', parent: null, npcs: 0},
    ])
    const semFicha = await one("select id from public.campaign_npc_folders where name='Taverna'")
    await assert.rejects(folder(id(10), 'Mista', semFicha.id, 'full'), /another kind/)
    await assert.rejects(
      db.query('update public.campaign_npc_folder_items set folder_id=$1 where id=$2', [semFicha.id, item.id]),
      /different kinds/
    )

    for (const outsider of [2, 3]) {
      await as(outsider)
      assert.deepEqual(await all('select * from public.campaign_npc_folders where campaign_id=$1', [id(10)]), [])
      assert.deepEqual(await all('select * from public.campaign_npc_folder_items'), [])
      await assert.rejects(folder(id(10), 'Invasão'), /row-level security/)
    }

    // Criaturas: pasta própria, mesmas regras, e a ficha não muda.
    await db.exec('reset role')
    const entity = (kind, name) =>
      one('insert into public.campaign_characters(campaign_id,kind,name) values($1,$2,$3) returning id,revision', [
        id(10),
        kind,
        name,
      ])
    const zumbi = await entity('creature', 'Zumbi de Sangue')
    const altar = await entity('other', 'Altar')
    await as(1)
    const sangue = await folder(id(10), 'Sangue', null, 'creature')
    const elite = await folder(id(10), 'Elite', sangue.id, 'creature')
    await put(id(10), elite.id, 'campaign_character_id', zumbi.id)
    await put(id(10), sangue.id, 'campaign_character_id', altar.id)
    await assert.rejects(folder(id(10), 'Mista', vila.id, 'creature'), /another kind/)
    await assert.rejects(put(id(10), sangue.id, 'narrative_npc_id', narrative.id), /different kinds|duplicate key/)
    await assert.rejects(
      db.query('update public.campaign_npc_folder_items set folder_id=$1 where campaign_character_id=$2', [
        vila.id,
        zumbi.id,
      ]),
      /different kinds/
    )
    await assert.rejects(
      db.query('update public.campaign_npc_folder_items set folder_id=$1 where id=$2', [sangue.id, item.id]),
      /different kinds/
    )
    assert.equal(
      (await one('select revision from public.campaign_characters where id=$1', [zumbi.id])).revision,
      zumbi.revision
    )
    for (const outsider of [2, 3]) {
      await as(outsider)
      assert.deepEqual(await all("select * from public.campaign_npc_folders where kind='creature'"), [])
      await assert.rejects(put(id(10), sangue.id, 'campaign_character_id', zumbi.id))
      await assert.rejects(folder(id(10), 'Invasão', null, 'creature'), /row-level security/)
    }
    await db.exec('reset role;set role anon')
    await assert.rejects(all('select * from public.campaign_npc_folders'), /permission denied/)

    // O rollback tira só as pastas de criaturas.
    await db.exec('reset role')
    await db.exec(await readFile(new URL('../supabase/rollbacks/' + creatureMigration, import.meta.url), 'utf8'))
    assert.equal((await all("select id from public.campaign_characters where kind in ('creature','other')")).length, 2)
    assert.equal((await all('select id from public.campaign_npc_folder_items')).length, 2)
    await as(1)
    await assert.rejects(folder(id(10), 'Sangue', null, 'creature'), /check constraint/)
    await db.exec('reset role')
    await db.exec(await readFile(new URL(creatureMigration, directory), 'utf8'))

    // Excluir a pasta solta os NPCs e mantém a subpasta.
    await as(1)
    const andar = await folder(id(10), 'Andar', vila.id, 'full')
    await db.query('delete from public.campaign_npc_folders where id=any($1)', [[vila.id, semFicha.id]])
    assert.deepEqual(await all('select * from public.campaign_npc_folder_items'), [])
    assert.equal((await all('select id from public.campaign_characters where id=$1', [full.id])).length, 1)
    assert.equal((await all('select id from public.narrative_npcs where id=$1', [narrative.id])).length, 1)
    assert.equal(
      (await one('select parent_id from public.campaign_npc_folders where id=$1', [andar.id])).parent_id,
      null
    )
  } finally {
    await db.close()
  }
})
