import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile, readdir} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {emptySheet} from '../src/domain/character-sheet.js'
import {randomD20} from '../src/domain/rules/skill-roll.js'

const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

test('mestre e quatro jogadores: movimento, cena, rolagem e PV/PE/SAN em sessões simultâneas', async () => {
  const db = new PGlite(),
    one = async (sql, args = []) => (await db.query(sql, args)).rows[0]
  let queue = Promise.resolve()
  const session = (role, actor, action) => {
    const next = queue.then(async () => {
      await db.exec(`reset role;set role ${role};select set_config('request.jwt.claim.sub','${id(actor)}',false)`)
      try {
        return await action()
      } finally {
        await db.exec('reset role')
      }
    })
    queue = next.catch(() => {})
    return next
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
    for (let actor = 1; actor <= 5; actor++) {
      const role = actor === 1 ? 'master' : 'player'
      await db.query('insert into auth.users(id,email,raw_app_meta_data) values($1,$2,$3)', [
        id(actor),
        `five${actor}@example.test`,
        {mesa_username: `five.${actor}`},
      ])
      await db.query(
        'insert into public.managed_accounts(user_id,username,display_name,role,active,must_change_password) values($1,$2,$2,$3,true,false)',
        [id(actor), `five.${actor}`, role]
      )
    }
    await db.query('insert into public.campaigns(id,owner_id,name) values($1,$2,$3)', [
      id(10),
      id(1),
      'Teste de cinco sessões',
    ])
    for (let actor = 2; actor <= 5; actor++) {
      await db.query('insert into public.campaign_members(campaign_id,user_id) values($1,$2)', [id(10), id(actor)])
      const sheet = emptySheet()
      sheet.resources.pv = {current: 30, max: 40}
      sheet.resources.pe = {current: 10, max: 20}
      sheet.resources.sanidade = {current: 50, max: 60}
      await db.query(
        "insert into public.campaign_characters(id,campaign_id,owner_id,kind,name,sheet_data) values($1,$2,$3,'player_character',$4,$5)",
        [id(20 + actor), id(10), id(actor), `Jogador ${actor}`, sheet]
      )
    }
    const {first, second, tokens} = await session('authenticated', 1, async () => {
      const first = await one("insert into public.tabletop_scenes(campaign_id,name) values($1,'Cena A') returning *", [
        id(10),
      ])
      const second = await one("insert into public.tabletop_scenes(campaign_id,name) values($1,'Cena B') returning *", [
        id(10),
      ])
      const current = await one('select revision from public.tabletop_scenes where id=$1', [first.id])
      await db.query('select public.activate_tabletop_scene($1,$2)', [first.id, current.revision])
      const tokens = []
      for (let actor = 2; actor <= 5; actor++)
        tokens.push(
          await one(
            'insert into public.tabletop_tokens(scene_id,campaign_character_id,display_name,x,y) values($1,$2,$3,.2,.3) returning *',
            [first.id, id(20 + actor), `Jogador ${actor}`]
          )
        )
      return {first, second, tokens}
    })
    const movements = Promise.all(
      tokens.map((token, index) =>
        session('authenticated', index + 2, async () => {
          const command = id(100 + index)
          const moved = await one('select (public.move_tabletop_token($1,$2,$3,$4,$5)).*', [
            token.id,
            0.3 + index * 0.1,
            0.4,
            token.revision,
            command,
          ])
          const repeated = await one('select (public.move_tabletop_token($1,$2,$3,$4,$5)).*', [
            token.id,
            0.3 + index * 0.1,
            0.4,
            token.revision,
            command,
          ])
          assert.equal(repeated.id, moved.id)
          return moved
        })
      )
    )
    const resources = Promise.all(
      [2, 3, 4, 5].map(actor =>
        session('service_role', actor, async () => {
          for (const [step, key, max] of [
            ['a', 'pv', 40],
            ['b', 'pe', 20],
            ['c', 'sanidade', 60],
          ]) {
            const revision = (
              await one('select revision from public.campaign_characters where id=$1', [id(20 + actor)])
            ).revision
            const command = id(200 + actor * 10 + step.charCodeAt(0))
            const saved = await one('select (public.record_resource_action($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)).*', [
              id(actor),
              command,
              'a'.repeat(64),
              null,
              id(20 + actor),
              key,
              -1,
              max,
              'Teste simultâneo',
              revision,
            ])
            assert.equal(saved.resource_key, key)
          }
        })
      )
    )
    const rolls = Promise.all(
      [2, 3, 4, 5].map(actor =>
        session('service_role', actor, async () => {
          const die = randomD20()
          await db.query(
            "insert into public.dice_rolls(actor_id,command_id,request_hash,campaign_character_id,campaign_id,visibility,action_type,name,result) values($1,$2,$3,$4,$5,'campaign','skill','Teste',$6)",
            [id(actor), id(300 + actor), 'b'.repeat(64), id(20 + actor), id(10), {total: die, dice: [die]}]
          )
        })
      )
    )
    const moved = await movements
    const switchScene = session('authenticated', 1, async () => {
      const current = await one('select revision from public.tabletop_scenes where id=$1', [second.id])
      return one('select public.activate_tabletop_scene($1,$2)', [second.id, current.revision])
    })
    await Promise.all([resources, rolls, switchScene])
    await session('authenticated', 2, async () =>
      assert.rejects(
        db.query('select public.move_tabletop_token($1,$2,$3,$4,$5)', [
          tokens[1].id,
          0.8,
          0.8,
          moved[1].revision,
          id(400),
        ]),
        /Move not authorized/
      )
    )
    await session('service_role', 1, async () => {
      assert.equal(
        (
          await one("select count(*)::int n from public.tabletop_scenes where campaign_id=$1 and status='active'", [
            id(10),
          ])
        ).n,
        1
      )
      assert.equal((await one('select status from public.tabletop_scenes where id=$1', [second.id])).status, 'active')
      assert.equal(
        (await one('select count(*)::int n from public.tabletop_events where event_type=$1', ['token_moved'])).n,
        4
      )
      assert.equal((await one('select count(*)::int n from public.game_actions')).n, 12)
      assert.equal((await one('select count(*)::int n from public.dice_rolls')).n, 4)
      for (let actor = 2; actor <= 5; actor++) {
        const row = await one('select sheet_data from public.campaign_characters where id=$1', [id(20 + actor)])
        assert.equal(row.sheet_data.resources.pv.current, 29)
        assert.equal(row.sheet_data.resources.pe.current, 9)
        assert.equal(row.sheet_data.resources.sanidade.current, 49)
      }
    })
  } finally {
    await db.close()
  }
})
