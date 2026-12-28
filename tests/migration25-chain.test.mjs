import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile, readdir} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {emptySheet} from '../src/domain/character-sheet.js'
import {creationDraft, finishCreation} from '../src/domain/character-creation.js'
import {prepareSurvivorTransition} from '../src/domain/rules/survivor-transition.js'
import {previewNexProgression} from '../src/domain/rules/progression.js'
import {blankCreature} from '../src/domain/rules/creature-sheet.js'
import {tokenTransform, tabletopTokenAppearance} from '../src/lib/tabletop-token-motion.js'

test('cadeia completa de migrações aplica no PostgreSQL local', async t => {
  const db = new PGlite()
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
    assert.deepEqual(names.slice(-35), [
      '20261210120000_equipment_customization.sql',
      '20261210121000_encounter_title_only_update.sql',
      '20261210122000_low_egress_edge_context.sql',
      '20261210123000_linked_token_down_state.sql',
      '20261210124000_tabletop_scene_fog.sql',
      '20261210125000_survivor_special_training.sql',
      '20261210126000_campaign_character_token_variants.sql',
      '20261210127000_tabletop_master_panel_v2.sql',
      '20261210130000_tabletop_visible_instances.sql',
      '20261210131000_tabletop_manual_appearances.sql',
      '20261210132000_encounter_visibility_hotfix.sql',
      '20261211120000_master_rolls_always_hidden.sql',
      '20261212120000_tabletop_scene_folders_notes.sql',
      '20261213120000_resource_action_master_link.sql',
      '20261214120000_free_sheet_editing.sql',
      '20261215120000_official_ritual_dice.sql',
      '20261216120000_tabletop_scene_cast_and_layers.sql',
      '20261217120000_tabletop_token_guard_permissions.sql',
      '20261218120000_narrative_npc_notes.sql',
      '20261219120000_campaign_npc_folders.sql',
      '20261220120000_npc_folder_kind.sql',
      '20261221120000_campaign_import_rpc.sql',
      '20261222120000_case_mural.sql',
      '20261223120000_case_mural_uploads.sql',
      '20261224120000_tabletop_vision.sql',
      '20261225120000_tabletop_vision_allies.sql',
      '20261226120000_tabletop_rooms.sql',
      '20261227120000_tabletop_room_areas.sql',
      '20261228120000_sheet_layout_preferences.sql',
      '20261229120000_campaign_clock.sql',
      '20261230120000_tabletop_room_groups.sql',
      '20261231120000_tabletop_scene_environment.sql',
      '20270101120000_tabletop_room_doors_free.sql',
      '20270102120000_campaign_presentation.sql',
      '20270103120000_creature_folders.sql',
    ])
    for (const name of names) await db.exec(await readFile(new URL(name, directory), 'utf8'))
    assert.equal(
      (await db.query("select count(*)::int n from pg_proc where proname='valid_creature_document'")).rows[0].n,
      1
    )
    assert.equal(
      (await db.query("select count(*)::int n from pg_proc where proname='copy_personal_character_as_npc'")).rows[0].n,
      1
    )
    assert.equal(
      (
        await db.query(
          "select has_column_privilege('authenticated','public.media_assets','thumbnail_data','UPDATE') allowed"
        )
      ).rows[0].allowed,
      true
    )
    assert.equal(
      (
        await db.query(
          "select count(*)::int n from pg_trigger where tgname='validate_survivor_campaign_sheet' and not tgisinternal"
        )
      ).rows[0].n,
      1
    )
    assert.equal((await db.query("select public from storage.buckets where id='mesa-images'")).rows[0].public, false)
    assert.deepEqual(
      (
        await db.query(`select tablename from pg_publication_tables where pubname='supabase_realtime'
   and tablename like 'encounter_%' order by tablename`)
      ).rows.map(row => row.tablename),
      ['encounter_live_cards', 'encounter_live_state', 'encounter_player_cards']
    )
    const id = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0')
    const one = async (sql, args = []) => (await db.query(sql, args)).rows[0]
    const as = n =>
      db.exec("reset role;set role authenticated;select set_config('request.jwt.claim.sub','" + id(n) + "',false)")
    for (const [n, role] of [
      [1, 'master'],
      [2, 'player'],
      [3, 'master'],
    ]) {
      const username = 'jogo.' + n
      await db.query('insert into auth.users(id,email,raw_app_meta_data) values($1,$2,$3)', [
        id(n),
        username + '@example.test',
        {mesa_username: username},
      ])
      await db.query(
        'insert into public.managed_accounts(user_id,username,display_name,role,active,must_change_password) values($1,$2,$2,$3,true,false)',
        [id(n), username, role]
      )
    }
    await db.query("insert into public.campaigns(id,owner_id,name) values($1,$2,'Mesa A')", [id(10), id(1)])
    await db.query('insert into public.campaign_members(campaign_id,user_id) values($1,$2)', [id(10), id(2)])
    await as(1)
    const scene = await one("insert into public.tabletop_scenes(campaign_id,name) values($1,'Ativa') returning *", [
      id(10),
    ])
    const other = await one("insert into public.tabletop_scenes(campaign_id,name) values($1,'Preparada') returning *", [
      id(10),
    ])
    await db.query('select public.activate_tabletop_scene($1,$2)', [scene.id, Number(scene.revision)])
    await db.exec('reset role')
    const npc = await one(
      "insert into public.campaign_characters(id,campaign_id,kind,name,sheet_data) values($1,$2,'npc','Mauro',$3) returning *",
      [id(20), id(10), emptySheet()]
    )
    const token = await one(
      "insert into public.tabletop_tokens(scene_id,campaign_character_id,display_name,x,y,size,rotation,flipped,visibility) values($1,$2,$3,.3,.4,1.7,37,true,'campaign') returning *",
      [scene.id, npc.id, 'Mauro']
    )
    await as(1)
    await t.test('queda do NPC é sincronizada no token, preserva transformações e não repete escritas', async () => {
      const add = async () =>
        (
          await one(
            "insert into public.media_assets(campaign_character_id,slot,visibility,mime_type,byte_size) values($1,'token','private','image/png',100) returning id",
            [npc.id]
          )
        ).id
      const base = await add(),
        armed = await add(),
        fallen = await add(),
        sheet = npc.sheet_data
      const readToken = () => one('select * from public.tabletop_tokens where id=$1', [token.id])
      const writeSheet = () =>
        db.query('update public.campaign_characters set sheet_data=$1 where id=$2', [sheet, npc.id])
      sheet.modules.token_state_v1 = {
        normal_asset_id: base,
        armed_asset_id: armed,
        down_asset_id: fallen,
        in_combat: false,
      }
      sheet.resources.pv = {current: 1, max: 10}
      await writeSheet()
      assert.equal((await readToken()).automatic_image_asset_id, base)
      sheet.modules.token_state_v1.in_combat = true
      await writeSheet()
      assert.equal((await readToken()).automatic_image_asset_id, armed)
      sheet.resources.pv.current = 0
      await writeSheet()
      const down = await readToken()
      assert.equal(down.automatic_down, true)
      assert.equal(down.automatic_image_asset_id, fallen)
      assert.deepEqual(tokenTransform(down), tokenTransform(token))
      await as(2)
      assert.deepEqual(await readToken(), down)
      await assert.rejects(
        db.query('update public.tabletop_tokens set automatic_down=false where id=$1', [token.id]),
        /permission denied/
      )
      await as(1)
      await writeSheet()
      assert.equal((await readToken()).revision, down.revision)
      delete sheet.modules.token_state_v1.down_asset_id
      await writeSheet()
      const fallback = await readToken()
      assert.deepEqual(tabletopTokenAppearance(fallback), {assetId: base, state: 'down'})
      sheet.resources.pv.current = 1
      await writeSheet()
      assert.deepEqual(tabletopTokenAppearance(await readToken()), {assetId: armed, state: token.visual_state})
      assert.equal(
        (await one(
          "select 1 from pg_publication_tables where pubname='supabase_realtime' and tablename='tabletop_tokens'"
        )) !== undefined,
        false
      )
      await db.exec('reset role')
      assert.equal(
        (
          await one('select private.character_token_is_down($1,false,true) as down', [
            {modules: {creature_v1: {hp: {current: 0}}}},
          ])
        ).down,
        true
      )
    })
    await t.test(
      'criatura com ficha própria e NPC atribuído usam os recursos da sua instância de campanha',
      async () => {
        await db.exec("reset role;select set_config('request.jwt.claim.sub','',false)")
        const creatureSheet = emptySheet()
        creatureSheet.modules.creature_v1 = {...blankCreature(), name: 'Criatura', hp: {current: 5, max: 5}}
        await db.query(
          "insert into public.campaign_characters(id,campaign_id,kind,name,sheet_data) values($1,$2,'creature','Criatura',$3)",
          [id(22), id(10), creatureSheet]
        )
        const original = emptySheet()
        original.identity.nex = 5
        original.resources.pv = {current: 5, max: 5}
        await db.query("insert into public.characters(id,owner_id,name,sheet_data) values($1,$2,'Original',$3)", [
          id(23),
          id(1),
          original,
        ])
        await as(1)
        const asset = await one(
          "insert into public.media_assets(character_id,slot,visibility,mime_type,byte_size) values($1,'token','private','image/png',100) returning id",
          [id(23)]
        )
        original.modules.token_state_v1 = {down_asset_id: asset.id}
        await db.query('update public.characters set sheet_data=$1 where id=$2', [original, id(23)])
        const copy = (
          await one('select public.copy_personal_character_as_npc($1,$2,$3) as id', [id(10), id(23), id(24)])
        ).id
        const add = entity =>
          one(
            "insert into public.tabletop_tokens(scene_id,campaign_character_id,display_name,visibility) values($1,$2,'Alvo','campaign') returning id",
            [scene.id, entity]
          )
        const creature = await add(id(22)),
          assigned = await add(copy)
        creatureSheet.modules.creature_v1.hp.current = 0
        await db.query('update public.campaign_characters set sheet_data=$1 where id=$2', [creatureSheet, id(22)])
        const assignedSheet = (await one('select sheet_data from public.campaign_characters where id=$1', [copy]))
          .sheet_data
        assignedSheet.resources.pv.current = 0
        await db.query('update public.campaign_characters set sheet_data=$1 where id=$2', [assignedSheet, copy])
        await as(2)
        const read = tokenId =>
          one('select automatic_down,automatic_image_asset_id from public.tabletop_tokens where id=$1', [tokenId])
        assert.deepEqual(await read(creature.id), {automatic_down: true, automatic_image_asset_id: null})
        assert.deepEqual(await read(assigned.id), {automatic_down: true, automatic_image_asset_id: asset.id})
        assert.equal((await one('select id from public.media_assets where id=$1', [asset.id])).id, asset.id)
        await as(1)
        assert.equal(
          (
            await one("select sheet_data #>> '{resources,pv,current}' as pv from public.characters where id=$1", [
              id(23),
            ])
          ).pv,
          '5'
        )
      }
    )
    await t.test('ocultação persiste por cena com revisão, autorização e exclusão em cascata', async () => {
      const save = (sceneId, areaId, area, revision) =>
        one('select * from public.save_tabletop_fog_area($1,$2,$3,$4)', [sceneId, areaId, area, revision])
      const rectangles = () => db.query('select * from public.tabletop_scene_fog order by scene_id')
      const a = {x: 0.1, y: 0.2, width: 0.25, height: 0.3, hidden: true},
        b = {...a, x: 0.3},
        revealed = {...a, hidden: false}
      await as(1)
      const first = await save(scene.id, id(30), a, 0)
      assert.equal(first.revision, 1)
      assert.equal((await save(scene.id, id(30), a, 1)).revision, 1)
      assert.equal((await save(scene.id, id(31), b, 1)).revision, 2)
      await assert.rejects(save(scene.id, id(30), revealed, 1), /Fog revision changed/)
      await assert.rejects(save(scene.id, id(30), {...a, width: 2}, 2), /outside the map/)
      assert.deepEqual((await save(scene.id, id(30), revealed, 2)).areas, {[id(30)]: revealed, [id(31)]: b})
      await save(other.id, id(32), b, 0)
      await as(2)
      const playerFog = (await rectangles()).rows
      assert.equal(playerFog.length, 1)
      assert.deepEqual(playerFog[0].areas, {[id(30)]: revealed, [id(31)]: b})
      assert.equal(await one('select id from public.tabletop_tokens where id=$1', [token.id]), undefined)
      await assert.rejects(save(scene.id, id(30), a, 3), /Scene unavailable/)
      await assert.rejects(
        db.query('delete from public.tabletop_scene_fog where scene_id=$1', [scene.id]),
        /permission denied/
      )
      await as(3)
      assert.equal((await rectangles()).rows.length, 0)
      await assert.rejects(save(scene.id, id(30), a, 3), /Scene unavailable/)
      await as(1)
      assert.equal((await save(scene.id, id(30), a, 3)).areas[id(30)].hidden, true)
      assert.deepEqual((await save(scene.id, id(31), null, 4)).areas, {[id(30)]: a})
      assert.equal(
        (await one('select revision from public.tabletop_scenes where id=$1', [scene.id])).revision,
        Number(scene.revision) + 1
      )
      await db.exec('reset role')
      await db.query('delete from public.tabletop_scenes where id=$1', [other.id])
      assert.equal((await rectangles()).rows.length, 1)
      assert.equal(
        (
          await one(
            "select count(*)::int n from pg_publication_tables where pubname='supabase_realtime' and tablename='tabletop_scene_fog'"
          )
        ).n,
        1
      )
    })
    await t.test('variantes privadas, visibilidade, armazenamento e transformações por papel', async () => {
      await db.exec("reset role;select set_config('request.jwt.claim.sub','',false)")
      const sheet = emptySheet()
      sheet.identity.nex = 5
      sheet.resources.pv = {current: 10, max: 10}
      const link = await one(
        "insert into public.campaign_characters(id,campaign_id,owner_id,kind,name,sheet_data) values($1,$2,$3,'player_character','Agente',$4) returning id",
        [id(41), id(10), id(2), sheet]
      )
      const another = await one(
        "insert into public.campaign_characters(id,campaign_id,kind,name,sheet_data) values($1,$2,'player_character','Outro',$3) returning id",
        [id(42), id(10), sheet]
      )
      const rendering = await one(
        "insert into public.tabletop_tokens(scene_id,campaign_character_id,display_name,x,y,size,rotation,flipped,visibility) values($1,$2,'Agente',.25,.55,1.6,27,true,'campaign') returning *",
        [scene.id, link.id]
      )
      const catalogue = async (l = link.id) =>
        (await db.query("select * from public.list_character_token_variants($1) where kind='variant'", [l])).rows
      const reserve = (name, variant = null) =>
        one('select public.reserve_character_token_variant($1,$2,$3) file', [link.id, variant, name])
      const upload = file =>
        db.query("insert into storage.objects(bucket_id,name) values('mesa-token-variants',$1)", [file])
      const confirm = file => one('select public.confirm_character_token_variant($1,$2) variant', [link.id, file])
      const manage = (variant, action, state = null, name = null) =>
        db.query('select public.manage_character_token_variant($1,$2,$3,$4,$5)', [
          link.id,
          variant,
          action,
          name,
          state,
        ])
      const render = async (file, s = null, v = null) =>
        (await one('select public.can_render_character_variant($1,$2,$3) allowed', [file, s, v])).allowed
      const tokenRow = () => one('select * from public.tabletop_tokens where id=$1', [rendering.id])
      const notices = async () =>
        (await db.query('select * from public.character_token_notices where link_id=$1', [link.id])).rows
      await as(1)
      assert.deepEqual((await db.query('select name from public.list_tabletop_master_characters($1)', [id(10)])).rows, [
        {name: 'Agente'},
        {name: 'Outro'},
      ])
      const {file} = await reserve('Possessão secreta')
      await upload(file)
      const {variant} = await confirm(file)
      assert.notEqual(file, variant)
      assert.equal((await confirm(file)).variant, variant)
      assert.equal((await catalogue()).find(row => row.id === variant).available, false)
      assert.equal((await notices()).length, 1)
      assert.equal(await render(file, null, variant), true)
      assert.equal((await tokenRow()).revision, rendering.revision)
      await as(2)
      assert.deepEqual(await catalogue(), [])
      assert.deepEqual(await catalogue(another.id), [])
      assert.deepEqual((await db.query('select * from public.list_tabletop_master_characters($1)', [id(10)])).rows, [])
      assert.deepEqual(await notices(), [])
      assert.equal(await render(file, null, variant), false)
      assert.equal(await render(file, scene.id), false)
      assert.equal((await one('select public.resolve_character_variant_preview($1) result', [variant])).result, null)
      assert.deepEqual((await db.query("select * from storage.objects where bucket_id='mesa-token-variants'")).rows, [])
      await assert.rejects(upload(id(90)), /row-level security/)
      await assert.rejects(db.query('select * from private.character_token_variants'), /permission denied/)
      await assert.rejects(manage(variant, 'availability', true), /Token unavailable/)
      await assert.rejects(manage(variant, 'delete'), /Token unavailable/)
      await assert.rejects(manage(variant, 'select'), /Token unavailable/)
      await as(1)
      await manage(variant, 'select')
      assert.equal((await tokenRow()).variant_image_key, file)
      assert.deepEqual(tokenTransform(await tokenRow()), tokenTransform(rendering))
      sheet.resources.pv.current = 0
      await db.query('update public.campaign_characters set sheet_data=$1 where id=$2', [sheet, link.id])
      assert.equal((await tokenRow()).variant_image_key, null)
      assert.equal((await tokenRow()).automatic_down, true)
      sheet.resources.pv.current = 10
      await db.query('update public.campaign_characters set sheet_data=$1 where id=$2', [sheet, link.id])
      assert.equal((await tokenRow()).variant_image_key, file)
      await as(2)
      assert.equal(await render(file, scene.id), true)
      assert.equal(await render(file, null, variant), false)
      assert.deepEqual(await catalogue(), [])
      assert.deepEqual(await notices(), [])
      await as(1)
      await one('select * from public.save_tabletop_fog_area($1,$2,$3,$4)', [
        scene.id,
        id(33),
        {x: 0.2, y: 0.5, width: 0.2, height: 0.2, hidden: true},
        5,
      ])
      assert.equal(await render(file, scene.id), true)
      await as(2)
      assert.equal(await render(file, scene.id), false)
      await as(1)
      await one('select * from public.save_tabletop_fog_area($1,$2,$3,$4)', [scene.id, id(33), null, 6])
      await as(3)
      assert.equal(await render(file, scene.id), false)
      assert.deepEqual(await catalogue(), [])
      await as(1)
      await manage(variant, 'availability', true)
      await as(2)
      assert.equal((await notices()).length, 1)
      assert.equal((await catalogue())[0].name, 'Possessão secreta')
      assert.equal((await catalogue())[0].editable, false)
      assert.equal(await render(file, null, variant), true)
      await assert.rejects(manage(variant, 'rename', null, 'Forja'), /Token unavailable/)
      await assert.rejects(reserve('Forja', variant), /Token unavailable/)
      await as(1)
      await manage(variant, 'availability', false)
      await as(2)
      assert.deepEqual(await catalogue(), [])
      assert.equal(await render(file, scene.id), false)
      assert.equal(await render(file, null, variant), false)
      assert.equal((await tokenRow()).variant_image_key, null)
      assert.deepEqual(tokenTransform(await tokenRow()), tokenTransform(rendering))
      const {file: playerFile} = await reserve('Traje alternativo')
      await upload(playerFile)
      const {variant: playerVariant} = await confirm(playerFile)
      await manage(playerVariant, 'select')
      await manage(playerVariant, 'rename', null, 'Casaco')
      assert.equal((await catalogue())[0].name, 'Casaco')
      const {file: replacement} = await reserve('Casaco', playerVariant)
      await upload(replacement)
      assert.equal((await confirm(replacement)).variant, playerVariant)
      assert.equal(await render(playerFile, null, playerVariant), false)
      assert.equal((await tokenRow()).variant_image_key, replacement)
      assert.deepEqual(tokenTransform(await tokenRow()), tokenTransform(rendering))
      await manage(playerVariant, 'delete')
      assert.equal((await tokenRow()).variant_image_key, null)
      const {file: unconfirmed} = await reserve('Não confirmado')
      await assert.rejects(confirm(unconfirmed), /Upload indisponível/)
      const pending = (await db.query('select public.claim_character_variant_cleanup($1) id', [unconfirmed])).rows.map(
        row => row.id
      )
      assert.ok(pending.includes(playerFile) && pending.includes(replacement))
      await assert.rejects(upload(unconfirmed), /row-level security/)
      assert.equal(
        (
          await db.query(
            "select tablename from pg_publication_tables where pubname='supabase_realtime' and tablename like 'character_token_%'"
          )
        ).rows[0].tablename,
        'character_token_notices'
      )
    })
    await t.test(
      'NEX 0–5 confirma na ficha original, persiste rituais, preserva vínculos e aceita NEX 10',
      async () => {
        const draft = creationDraft('Jogador'),
          initial = draft.sheet_data
        draft.name = 'Sobrevivente'
        initial.identity.class = {id: 'sobrevivente', label: 'Sobrevivente', version: 'manual-1'}
        initial.identity.origin = {id: 'origem_fixture', label: 'Origem', version: 'manual-1'}
        Object.assign(initial.modules.origin_v1, {
          description: 'Origem',
          ability: 'Habilidade',
          skill_1: 'acrobacia',
          skill_2: 'artes',
        })
        initial.modules.survivor_specialization_v1 = {id: 'esoterico'}
        initial.modules.initial_training_v1.free_skills = '["sobrevivencia","tatica"]'
        initial.attributes.vigor.base = 3
        initial.attributes.agility.base = 3
        const sheet = finishCreation(draft).sheet_data
        await as(2)
        const forged = structuredClone(sheet)
        forged.modules.initial_training_v1.free_skills = '["tatica","tatica"]'
        await assert.rejects(
          db.query("insert into public.characters(name,sheet_data) values('Treino inválido',$1)", [forged]),
          /Invalid free training/
        )
        await db.exec("reset role;select set_config('request.jwt.claim.sub','',false)")
        const original = await one(
          "insert into public.characters(id,owner_id,name,sheet_data) values($1,$2,'Sobrevivente',$3) returning id,revision",
          [id(51), id(2), sheet]
        )
        await db.query("insert into public.campaigns(id,owner_id,name) values($1,$2,'Mesa de evolução')", [
          id(50),
          id(1),
        ])
        await db.query('insert into public.campaign_members(campaign_id,user_id) values($1,$2)', [id(50), id(2)])
        const map = await one(
          "insert into public.tabletop_scenes(campaign_id,name) values($1,'Cena de evolução') returning id",
          [id(50)]
        )
        const link = await one(
          "insert into public.campaign_characters(id,campaign_id,owner_id,source_character_id,kind,name,sheet_data,link_state) values($1,$2,$3,$4,'player_character','Sobrevivente','{}','live') returning id",
          [id(52), id(50), id(2), original.id]
        )
        const before = await one(
          "insert into public.tabletop_tokens(scene_id,campaign_character_id,display_name,x,y,visibility) values($1,$2,'Sobrevivente',.2,.6,'campaign') returning *",
          [map.id, link.id]
        )
        const abilities = (
          await db.query("select * from public.official_abilities where family='ocultista' and group_name='classe'")
        ).rows
        const rituals = (
          await db.query(
            "select * from public.official_rituals where circle=1 and element not in ('Medo','Varia') order by id limit 4"
          )
        ).rows
        const choices = {
          class_id: 'ocultista',
          training: ['medicina', 'luta'],
          rituals: rituals.slice(0, 3).map(({id, element}) => ({id, element})),
        }
        const prepared = prepareSurvivorTransition({sheet, choices, abilities, rituals, instances: []})
        const selected = prepared.rituals.map(({id, element, kind}) => ({id, element, kind}))
        const confirm = (actor, command, revision, from, to, path, next, picks) =>
          one('select * from public.confirm_nex_progression_v2($1,$2,$3,$4,null,$5,$6,$7,$8,$9,$10,$11)', [
            actor,
            command,
            'a'.repeat(64),
            original.id,
            Number(revision),
            from,
            to,
            path,
            next,
            {rituals: picks},
            picks,
          ])
        await as(2)
        await assert.rejects(
          confirm(id(2), id(53), original.revision, 0, 5, [5], prepared.sheet, selected),
          /permission denied/
        )
        await assert.rejects(
          db.query('update public.characters set sheet_data=$1 where id=$2', [prepared.sheet, original.id]),
          /Use progression command/
        )
        await db.exec("reset role;set role service_role;select set_config('request.jwt.claim.sub','',false)")
        await assert.rejects(
          confirm(id(3), id(53), original.revision, 0, 5, [5], prepared.sheet, selected),
          /Sheet unavailable/
        )
        await assert.rejects(
          confirm(id(2), id(53), original.revision, 0, 5, [5], prepared.sheet, selected.slice(0, 1)),
          /three initial rituals/
        )
        const event = await confirm(id(2), id(53), original.revision, 0, 5, [5], prepared.sheet, selected)
        assert.equal(
          (await confirm(id(2), id(53), original.revision, 0, 5, [5], prepared.sheet, selected)).id,
          event.id
        )
        await assert.rejects(
          confirm(id(2), id(54), original.revision, 0, 5, [5], prepared.sheet, selected),
          /Sheet revision changed/
        )
        const current = await one('select id,owner_id,name,revision,sheet_data from public.characters where id=$1', [
          original.id,
        ])
        assert.equal(current.id, original.id)
        assert.equal(current.owner_id, id(2))
        assert.equal(current.name, draft.name)
        assert.equal(current.sheet_data.identity.class.id, 'ocultista')
        assert.equal(
          (await one('select count(*)::int n from public.content_instances where character_id=$1', [original.id])).n,
          3
        )
        assert.deepEqual(
          tokenTransform(await one('select * from public.tabletop_tokens where id=$1', [before.id])),
          tokenTransform(before)
        )
        const {sheet: advanced} = previewNexProgression(current.sheet_data, 10)
        const fourth = {id: rituals[3].id, element: rituals[3].element, kind: 'normal'}
        await confirm(id(2), id(54), current.revision, 5, 10, [10], advanced, [fourth])
        assert.equal(
          (await one('select count(*)::int n from public.content_instances where character_id=$1', [original.id])).n,
          4
        )
        assert.equal(
          (await one('select source_character_id from public.campaign_characters where id=$1', [link.id]))
            .source_character_id,
          original.id
        )
      }
    )
    await t.test('disponibilidade de Base, Combate, Caído e galeria é isolada por campanha', async () => {
      await db.exec("reset role;select set_config('request.jwt.claim.sub','',false)")
      await db.query(
        "insert into public.campaigns(id,owner_id,name) values($1,$2,'Mesa A de tokens'),($3,$4,'Mesa B de tokens')",
        [id(71), id(1), id(72), id(3)]
      )
      await db.query('insert into public.campaign_members(campaign_id,user_id) values($1,$3),($2,$3)', [
        id(71),
        id(72),
        id(2),
      ])
      const sheet = emptySheet()
      sheet.identity.nex = 5
      sheet.resources.pv = {current: 10, max: 10}
      const source = await one(
        "insert into public.characters(id,owner_id,name,sheet_data) values($1,$2,'Agente dos tokens',$3) returning id",
        [id(73), id(2), sheet]
      )
      const makeLink = async (campaign, linkId) =>
        one(
          "insert into public.campaign_characters(id,campaign_id,owner_id,source_character_id,kind,name,sheet_data,link_state) values($1,$2,$3,$4,'player_character','Agente','{}','live') returning id",
          [linkId, campaign, id(2), source.id]
        )
      const a = await makeLink(id(71), id(74)),
        b = await makeLink(id(72), id(75))
      await as(2)
      const asset = async () =>
        (
          await one(
            "insert into public.media_assets(character_id,slot,visibility,mime_type,byte_size) values($1,'token','private','image/png',100) returning id",
            [source.id]
          )
        ).id
      const [base, armed, down, gallery] = await Promise.all([asset(), asset(), asset(), asset()])
      sheet.modules.token_state_v1 = {
        normal_asset_id: base,
        armed_asset_id: armed,
        down_asset_id: down,
        in_combat: false,
        gallery: [
          {id: 'normal', name: 'Base da ficha', asset_id: base},
          {id: 'armed', name: 'Combate da ficha', asset_id: armed},
          {id: 'street', name: 'Traje da galeria', asset_id: gallery},
        ],
        active_id: 'normal',
      }
      const save = () => db.query('update public.characters set sheet_data=$1 where id=$2', [sheet, source.id])
      await save()
      const addToken = async (campaign, linkId, owner) => {
        await as(owner)
        const row = await one(
          "insert into public.tabletop_scenes(campaign_id,name) values($1,'Cena de tokens') returning id,revision",
          [campaign]
        )
        await db.query('select public.activate_tabletop_scene($1,$2)', [row.id, Number(row.revision)])
        const placed = await one(
          "insert into public.tabletop_tokens(scene_id,campaign_character_id,display_name,x,y,visibility) values($1,$2,'Agente',.2,.6,'campaign') returning *",
          [row.id, linkId]
        )
        const current = await one('select revision from public.tabletop_tokens where id=$1', [placed.id])
        return one('select * from public.transform_tabletop_token($1,$2,null,33,true)', [
          placed.id,
          Number(current.revision),
        ])
      }
      const tokenA = await addToken(id(71), a.id, 1),
        tokenB = await addToken(id(72), b.id, 3)
      const get = token => one('select * from public.tabletop_tokens where id=$1', [token.id])
      const available = (link, key, value) =>
        db.query('select public.set_character_legacy_token_availability($1,$2,$3)', [link, key, value])
      const catalogue = async link =>
        (await db.query('select * from public.list_character_token_variants($1)', [link])).rows
      await assert.rejects(available(a.id, 'base', false), /Token unavailable/)
      const choose = key => db.query('select public.choose_master_tabletop_legacy_token($1,$2)', [a.id, key])
      const masterCatalogue = async () =>
        (await db.query('select * from public.list_master_tabletop_token_catalogue($1)', [a.id])).rows
      await assert.rejects(choose('gallery:street'), /Token unavailable/)
      assert.deepEqual(await masterCatalogue(), [])
      await as(1)
      await choose('gallery:street')
      assert.equal((await get(tokenA)).automatic_image_asset_id, gallery)
      await as(3)
      assert.equal((await get(tokenB)).automatic_image_asset_id, base)
      await as(1)
      assert.equal((await masterCatalogue()).find(row => row.active)?.legacy_key, 'gallery:street')
      assert.deepEqual(tokenTransform(await get(tokenA)), tokenTransform(tokenA))
      await choose('down')
      assert.equal((await get(tokenA)).automatic_image_asset_id, down)
      assert.equal((await get(tokenA)).automatic_down, false)
      await choose(null)
      assert.equal((await get(tokenA)).automatic_image_asset_id, base)
      const revisionBeforeInactiveToggle = (await get(tokenA)).revision
      await available(a.id, 'gallery:street', false)
      assert.equal((await get(tokenA)).revision, revisionBeforeInactiveToggle)
      await assert.rejects(choose('gallery:street'), /Token unavailable/)
      assert.equal((await catalogue(a.id)).find(row => row.legacy_key === 'gallery:street').available, false)
      await as(2)
      await assert.rejects(available(a.id, 'base', false), /Token unavailable/)
      assert.equal(
        (await catalogue(a.id)).some(row => row.legacy_key === 'gallery:street'),
        false
      )
      assert.equal(
        (await catalogue(b.id)).some(row => row.legacy_key === 'gallery:street'),
        true
      )
      await assert.rejects(
        db.query('select public.choose_my_tabletop_token($1,$2,$3)', [
          tokenA.id,
          'street',
          Number(revisionBeforeInactiveToggle),
        ]),
        /Token unavailable/
      )
      sheet.modules.token_state_v1.in_combat = true
      await save()
      assert.equal((await get(tokenA)).automatic_image_asset_id, armed)
      await as(1)
      await available(a.id, 'combat', false)
      await as(2)
      assert.equal((await get(tokenA)).automatic_image_asset_id, base)
      assert.equal((await get(tokenB)).automatic_image_asset_id, armed)
      sheet.resources.pv.current = 0
      await save()
      assert.equal((await get(tokenA)).automatic_image_asset_id, down)
      await as(1)
      await available(a.id, 'down', false)
      await as(2)
      assert.equal((await get(tokenA)).automatic_image_asset_id, base)
      assert.equal((await get(tokenA)).automatic_down, true)
      assert.equal((await get(tokenB)).automatic_image_asset_id, down)
      await as(1)
      await available(a.id, 'base', false)
      assert.equal((await get(tokenA)).automatic_image_asset_id, null)
      assert.deepEqual(tokenTransform(await get(tokenA)), tokenTransform(tokenA))
      await available(a.id, 'gallery:street', true)
      assert.equal((await get(tokenA)).automatic_image_asset_id, gallery)
      await as(2)
      assert.deepEqual(
        (await one('select sheet_data from public.characters where id=$1', [source.id])).sheet_data.modules
          .token_state_v1,
        sheet.modules.token_state_v1
      )
    })
    await t.test('rodadas seguem a iniciativa, preservam o escopo e rejeitam revisão antiga', async () => {
      await db.exec('reset role')
      const encounter = id(151),
        first = id(152),
        second = id(153)
      const secondNpc = await one(
        "insert into public.campaign_characters(campaign_id,kind,name,sheet_data) values($1,'npc','Mauro',$2) returning id",
        [id(10), emptySheet()]
      )
      const teams = [
        {
          id: id(155),
          name: 'Equipe A',
          color: '#ac8364',
          participants: [{id: first, campaign_character_id: npc.id, visibility: 'campaign'}],
        },
        {
          id: id(156),
          name: 'Equipe B',
          color: '#8f8975',
          participants: [{id: second, campaign_character_id: secondNpc.id, visibility: 'master'}],
        },
      ]
      await as(1)
      await db.query('select public.save_encounter_v2($1,$2,null,$3,$4)', [id(10), encounter, 'Rodadas locais', teams])
      await db.exec('reset role')
      await db.query("update public.campaign_encounters set status='active' where id=$1", [encounter])
      await db.query('update public.encounter_participants set initiative_total=18,turn_order=1 where id=$1', [first])
      await db.query('update public.encounter_participants set initiative_total=10,turn_order=2 where id=$1', [second])
      const advance = revision =>
        one('select public.advance_tabletop_encounter_turn($1,$2,$3) turn', [id(10), encounter, revision])
      const read = () => one('select public.read_encounter_v2($1) document', [id(10)])
      await as(1)
      const current = (await read()).document.encounter
      assert.equal(current.round_number, 1)
      // Hotfix 20261210132000: participante visível no encontro é compartilhado.
      assert.equal(current.participants.find(row => row.id === first).identity_shared, true)
      const next = (await advance(current.revision)).turn
      assert.equal(next.round_number, 1)
      assert.equal(next.turn_index, 1)
      await assert.rejects(advance(current.revision), /outra sessão/)
      const nextRound = (await advance(next.revision)).turn
      assert.equal(nextRound.round_number, 2)
      assert.equal(nextRound.turn_index, 0)
      await as(2)
      const player = (await read()).document.encounter
      assert.equal(player.round_number, null)
      assert.equal(
        player.participants.some(row => row.id === first),
        false
      )
      await assert.rejects(advance(next.revision), error => error.code === '42501')
    })

    await t.test('três cenas preservam a mesma ficha, transformações e escolhas manuais separadas', async () => {
      await db.exec("reset role;select set_config('request.jwt.claim.sub','',false)")
      const {id: campaignId} = await one(
        "insert into public.campaigns(owner_id,name) values($1,'Três cenas') returning id",
        [id(1)]
      )
      await db.query('insert into public.campaign_members(campaign_id,user_id) values($1,$2)', [campaignId, id(2)])
      const sheet = emptySheet()
      sheet.identity.nex = 5
      sheet.resources.pv = {current: 8, max: 8}
      const original = await one(
        "insert into public.characters(owner_id,name,sheet_data) values($1,'Agente repetido',$2) returning id",
        [id(2), sheet]
      )
      const link = await one(
        "insert into public.campaign_characters(campaign_id,owner_id,source_character_id,kind,name,sheet_data,link_state) values($1,$2,$3,'player_character','Agente','{}','live') returning id",
        [campaignId, id(2), original.id]
      )
      await as(2)
      const asset = async () =>
        one(
          "insert into public.media_assets(character_id,slot,visibility,mime_type,byte_size) values($1,'token','private','image/png',100) returning id",
          [original.id]
        )
      const [base, down, civil] = await Promise.all([asset(), asset(), asset()])
      sheet.modules.token_state_v1 = {
        normal_asset_id: base.id,
        down_asset_id: down.id,
        gallery: [
          {id: 'normal', name: 'Identidade civil', asset_id: base.id},
          {id: 'traje', name: 'Traje cerimonial', asset_id: civil.id},
        ],
        active_id: 'normal',
      }
      const save = () => db.query('update public.characters set sheet_data=$1 where id=$2', [sheet, original.id])
      await save()
      await as(1)
      const scenes = []
      for (const title of ['Bar', 'Hospital', 'Mansão'])
        scenes.push(
          await one('insert into public.tabletop_scenes(campaign_id,name) values($1,$2) returning id,revision', [
            campaignId,
            title,
          ])
        )
      const place = (s, x) =>
        one(
          "insert into public.tabletop_tokens(scene_id,campaign_character_id,display_name,x) values($1,$2,'Agente repetido',$3) returning id",
          [s.id, link.id, x]
        )
      const first = await place(scenes[0], 0.17),
        second = await place(scenes[1], 0.73)
      await assert.rejects(place(scenes[0], 0.5), error => error.code === '23505')
      await db.query('select public.activate_tabletop_scene($1,$2)', [scenes[2].id, Number(scenes[2].revision)])
      await as(2)
      const {id: third} = await one("select public.manage_my_tabletop_token($1,$2,'add') id", [scenes[2].id, link.id])
      const use = (row, key, variant = null) =>
        one('select * from public.set_tabletop_instance_appearance($1,$2,$3)', [row, key, variant])
      const catalog = tokenId =>
        db.query('select * from public.list_tabletop_token_appearances($1,$2)', [link.id, tokenId])
      await assert.rejects(use(third, 'down'), error => error.code === '42501')
      assert.deepEqual((await catalog(third)).rows, [])
      await as(1)
      const read = row => one('select * from public.tabletop_tokens where id=$1', [row])
      const prior = await read(first.id)
      await db.query('select public.transform_tabletop_token($1,$2,1.7,33,true)', [first.id, Number(prior.revision)])
      const transformed = await read(first.id)
      assert.equal((await use(first.id, 'down')).manual_image_asset_id, down.id)
      assert.equal((await read(first.id)).automatic_down, false)
      assert.deepEqual(tokenTransform(await read(first.id)), tokenTransform(transformed))
      assert.equal((await read(second.id)).manual_image_asset_id, null)
      const list = (await catalog(first.id)).rows
      assert.deepEqual(
        list.map(row => row.name),
        ['Identidade civil', 'Token caído', 'Traje cerimonial']
      )
      assert.equal(list.find(row => row.active).legacy_key, 'down')
      await as(2)
      sheet.resources.pv.current = 0
      await save()
      await as(1)
      for (const row of [first.id, second.id, third]) assert.equal((await read(row)).automatic_image_asset_id, down.id)
      await as(2)
      sheet.resources.pv.current = 8
      await save()
      await as(1)
      assert.equal((await read(second.id)).automatic_image_asset_id, base.id)
      assert.equal((await read(first.id)).manual_image_asset_id, down.id)
      assert.equal((await use(first.id, null)).manual_image_asset_id, null)
      await db.query('delete from public.tabletop_tokens where id=$1', [second.id])
      assert.equal((await read(first.id)).campaign_character_id, link.id)
      assert.equal((await read(third)).campaign_character_id, link.id)
    })
    await t.test('tokens sob a máscara não aparecem em consultas, Storage ou sinais do jogador', async () => {
      await as(1)
      const fog = await one('select revision from public.tabletop_scene_fog where scene_id=$1', [scene.id])
      const area = {x: 0.62, y: 0.61, width: 0.25, height: 0.25, hidden: true}
      const key = id(430)
      const change = (hidden, rev) =>
        one('select * from public.save_tabletop_fog_area($1,$2,$3,$4)', [scene.id, key, {...area, hidden}, rev])
      const mask = await change(true, fog.revision)
      const projection = (revision = null, known = []) =>
        one('select public.read_tabletop_token_delta($1,$2,$3) data', [scene.id, revision, known])
      await as(2)
      const before = (await projection()).data
      await as(1)
      const media = await one(
        "insert into public.media_assets(campaign_id,slot,visibility,mime_type,byte_size) values($1,'token','private','image/png',100) returning id",
        [id(10)]
      )
      const ghost = await one(
        "insert into public.tabletop_tokens(scene_id,display_name,image_asset_id,visibility,x,y) values($1,'Entidade encoberta',$2,'campaign',.72,.72) returning id",
        [scene.id, media.id]
      )
      await as(2)
      assert.deepEqual((await projection()).data, before)
      assert.equal(await one('select id from public.tabletop_tokens where id=$1', [ghost.id]), undefined)
      assert.equal(await one('select id from public.media_assets where id=$1', [media.id]), undefined)
      assert.equal((await one("select has_table_privilege('public.tabletop_objects','select') allowed")).allowed, false)
      assert.equal(
        await one(
          "select tablename from pg_publication_tables where pubname='supabase_realtime' and tablename='tabletop_objects'"
        ),
        undefined
      )
      const channelRows = (
        await db.query('select master from public.tabletop_token_signals where scene_id=$1', [scene.id])
      ).rows
      assert.deepEqual(channelRows, [{master: false}])
      await as(1)
      const shown = await change(false, mask.revision)
      await as(2)
      const reveal = (await projection(before.revision)).data
      assert.equal(reveal.reset, true)
      assert.equal(reveal.rows.find(row => row.id === ghost.id).display_name, 'Entidade encoberta')
      assert.equal((await one('select id from public.media_assets where id=$1', [media.id])).id, media.id)
      await as(1)
      await change(true, shown.revision)
      await as(2)
      const again = (await projection(reveal.revision, [ghost.id])).data
      assert.equal(
        again.rows.some(row => row.id === ghost.id),
        false
      )
      await as(1)
      await db.query('delete from public.tabletop_tokens where id=$1', [ghost.id])
      await as(2)
      assert.equal((await projection()).data.revision, again.revision)
    })

    await t.test(
      'compensação histórica de queda preserva as áreas, depois de retirar o gatilho dependente',
      async () => {
        await db.exec('reset role;drop trigger tabletop_character_variant on public.tabletop_tokens')
        await db.exec(
          await readFile(
            new URL('../supabase/rollbacks/20261210123000_linked_token_down_state.sql', import.meta.url),
            'utf8'
          )
        )
        assert.equal(
          (await one('select * from public.tabletop_tokens where id=$1', [token.id])).automatic_down,
          undefined
        )
        assert.equal((await one('select count(*)::int n from public.tabletop_scene_fog')).n, 1)
      }
    )
  } finally {
    await db.close()
  }
})
