import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile, readdir} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {basicSkills, emptySheet} from '../src/domain/character-sheet.js'
import {blankCreature} from '../src/domain/rules/creature-sheet.js'
import {createDiceHandler} from '../supabase/functions/dice-roll/handler.js'

const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

test('encontros V2 preservam fichas, persistem iniciativas e expõem somente cartões autorizados', async () => {
  const db = new PGlite()
  const one = async (sql, args = []) => (await db.query(sql, args)).rows[0]
  const rpc = async (sql, args = []) => (await one(`select ${sql} as data`, args)).data
  const reset = () => db.exec('reset role')
  const as = n =>
    db.exec(`reset role;set role authenticated;select set_config('request.jwt.claim.sub','${id(n)}',false)`)
  const read = (encounter = null) => rpc('public.read_encounter_v2($1,$2)', [id(10), encounter])
  const create = (encounter, teams, revision = null) =>
    rpc('public.save_encounter_v2($1,$2,$3,$4,$5::jsonb)', [
      id(10),
      encounter,
      revision,
      'Confronto de teste',
      JSON.stringify(teams),
    ])
  const card = (encounter, participant) => encounter.participants.find(item => item.id === participant).card
  const setVisibility = (participant, value) =>
    rpc('public.set_encounter_status_visibility_v21($1,$2,$3)', [id(10), participant, value])
  const setIdentity = (participant, value) =>
    rpc('public.set_encounter_identity_visibility_v21($1,$2,$3)', [id(10), participant, value])
  const readCards = (...participants) =>
    rpc('public.read_encounter_cards_v21($1,$2,$3::uuid[])', [id(10), id(100), participants])
  const team = (n, participants) => ({id: id(n), name: `Equipe ${n}`, color: '#cba177', participants})
  const member = (n, sheet, visibility = 'campaign', instance_number = null) => ({
    id: id(n),
    campaign_character_id: sheet,
    visibility,
    instance_number,
  })
  const saveInitiatives = (encounter, revision, values, order = null, finish = false) =>
    rpc('public.save_encounter_initiatives_v2($1,$2,$3,$4::jsonb,$5::uuid[],$6)', [
      id(10),
      encounter,
      revision,
      JSON.stringify(values),
      order,
      finish,
    ])
  const end = (encounter, revision) => rpc('public.end_encounter_v2($1,$2,$3)', [id(10), encounter, revision])
  const remove = (encounter, revision) => rpc('public.delete_encounter_v2($1,$2,$3)', [id(10), encounter, revision])
  try {
    await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;create role supabase_auth_admin;
   create schema auth;create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb default '{}',
    raw_app_meta_data jsonb default '{}',encrypted_password text default 'fixture');
   create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
   grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;
   create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
   create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text references storage.buckets(id),name text,unique(bucket_id,name));
   alter table storage.objects enable row level security;grant usage on schema storage to authenticated,anon;
   grant select,insert,update,delete on storage.objects to authenticated,anon;create publication supabase_realtime;`)
    const directory = new URL('../supabase/migrations/', import.meta.url)
    const migrations = (await readdir(directory)).filter(name => name.endsWith('.sql')).sort()
    const apply = async migration => db.exec(await readFile(new URL(migration, directory), 'utf8'))
    for (const migration of migrations.filter(name => name < '20261208120000')) await apply(migration)
    for (const [n, role] of [
      [1, 'master'],
      [2, 'player'],
      [3, 'player'],
      [4, 'player'],
    ]) {
      await db.query('insert into auth.users(id,email,raw_app_meta_data) values($1,$2,$3)', [
        id(n),
        `combat${n}@example.test`,
        {mesa_username: `combat.${n}`},
      ])
      await db.query(
        'insert into public.managed_accounts(user_id,username,display_name,role,active,must_change_password) values($1,$2,$2,$3,true,false)',
        [id(n), `combat.${n}`, role]
      )
    }
    await db.query("insert into public.campaigns(id,owner_id,name) values($1,$3,'A'),($2,$3,'B')", [
      id(10),
      id(11),
      id(1),
    ])
    await db.query('insert into public.campaign_members(campaign_id,user_id) values($1,$2),($1,$3),($4,$5)', [
      id(10),
      id(2),
      id(4),
      id(11),
      id(3),
    ])
    const sheet = emptySheet()
    sheet.identity.nex = 5
    sheet.attributes.agility = {base: 2, modifiers: []}
    sheet.skills = basicSkills()
    sheet.skills.find(skill => skill.id === 'iniciativa').bonus = 6
    sheet.resources = {pv: {current: 12, max: 12}, pe: {current: 5, max: 5}, sanidade: {current: 10, max: 10}}
    sheet.conditions = [{id: 'machucado', version: 'manual-1', label: 'Machucado', source: 'anotação secreta'}]
    await db.query("insert into public.characters(id,owner_id,name,sheet_data) values($1,$2,'Agente',$3)", [
      id(20),
      id(2),
      sheet,
    ])
    await db.query(
      "insert into public.campaign_characters(id,campaign_id,owner_id,source_character_id,link_state,kind,name,sheet_data) values($1,$2,$3,$4,'live','player_character','Agente','{}')",
      [id(21), id(10), id(2), id(20)]
    )
    const creature = blankCreature()
    creature.name = 'Ameaça'
    creature.hp = {current: 14, max: 14}
    creature.attributes.agi = 4
    creature.tests.Iniciativa = {dice: null, sides: 20, bonus: 5, modifier: -1, attribute: 'agi', extraDice: 1}
    const creatureSheet = {modules: {creature_v1: creature}}
    await db.query(
      "insert into public.campaign_characters(id,campaign_id,kind,name,sheet_data) values($1,$3,'npc','Aliado',$5),($2,$3,'creature','Ameaça',$6),($4,$7,'creature','Outra campanha',$6),($8,$3,'npc','Sem ficha','{}')",
      [id(22), id(23), id(10), id(24), sheet, creatureSheet, id(11), id(25)]
    )
    const originalSheet = structuredClone(sheet)
    const sourceCharacter = id(27)
    await db.query("insert into public.characters(id,owner_id,name,sheet_data) values($1,$2,'NPC atribuído',$3)", [
      sourceCharacter,
      id(1),
      originalSheet,
    ])
    await as(1)
    await reset()
    await db.query(
      "insert into public.narrative_npcs(id,campaign_id,name,created_by) values($1,$2,'NPC narrativo',$3)",
      [id(26), id(10), id(1)]
    )
    const portrait = await one(
      "insert into public.media_assets(uploaded_by,campaign_character_id,slot,visibility,mime_type,byte_size) values($1,$2,'portrait','private','image/png',100) returning id,object_path",
      [id(1), id(23)]
    )
    const personalAsset = slot =>
      one(
        "insert into public.media_assets(uploaded_by,character_id,slot,visibility,mime_type,byte_size) values($1,$2,$3,'private','image/png',100) returning id,object_path",
        [id(1), sourceCharacter, slot]
      )
    const [personalPortrait, baseToken, combatToken, downToken, unusedPortrait] = await Promise.all(
      ['portrait', 'token', 'token', 'token', 'portrait'].map(personalAsset)
    )
    for (const asset of [personalPortrait, baseToken, combatToken, downToken, unusedPortrait])
      await db.query("insert into storage.objects(bucket_id,name) values('mesa-images',$1)", [asset.object_path])
    originalSheet.modules.mesa_editor_v1 = {portrait_asset_id: personalPortrait.id}
    originalSheet.modules.token_state_v1 = {
      normal_asset_id: baseToken.id,
      armed_asset_id: combatToken.id,
      down_asset_id: downToken.id,
      gallery: [
        {id: 'normal', name: 'Base', asset_id: baseToken.id},
        {id: 'armed', name: 'Combate', asset_id: combatToken.id},
      ],
      default_id: 'normal',
      active_id: 'armed',
    }
    await db.query('update public.characters set sheet_data=$1 where id=$2', [originalSheet, sourceCharacter])
    const assign = command =>
      rpc('public.copy_personal_character_as_npc($1,$2,$3)', [id(10), sourceCharacter, id(command)])
    await as(1)
    const oldNpc = await assign(71),
      customNpc = await assign(72),
      legacyNpc = await assign(74),
      emptyNpc = await assign(75)
    const emptyGallery = npc =>
      db.query(
        "update public.campaign_characters set sheet_data=jsonb_set(sheet_data,'{modules,token_state_v1}',$2) where id=$1",
        [npc, {gallery: [], default_id: null, active_id: null}]
      )
    await db.exec('begin')
    await db.query('update public.characters set sheet_data=sheet_data where id=$1', [sourceCharacter])
    await emptyGallery(legacyNpc)
    await db.exec('commit')
    await emptyGallery(emptyNpc)
    const localPortrait = await one(
      "insert into public.media_assets(campaign_character_id,slot,visibility,mime_type,byte_size) values($1,'portrait','private','image/png',100) returning id",
      [customNpc]
    )
    await db.query(
      "update public.campaign_characters set sheet_data=jsonb_set(jsonb_set(jsonb_set(sheet_data,'{modules,mesa_editor_v1,portrait_asset_id}',to_jsonb($2::text)),'{modules,token_state_v1,active_id}','\"normal\"'),'{modules,token_state_v1,down_asset_id}','null') where id=$1",
      [customNpc, localPortrait.id]
    )
    creature.portraitId = portrait.id
    await db.query('update public.campaign_characters set sheet_data=$1 where id=$2', [creatureSheet, id(23)])
    await reset()
    await db.query("insert into storage.objects(bucket_id,name) values('mesa-images',$1)", [portrait.object_path])
    await db.query(
      "insert into public.tabletop_scenes(id,campaign_id,name,status,visibility) values($1,$3,'Cena 1','active','campaign'),($2,$3,'Cena 2','prepared','master')",
      [id(30), id(32), id(10)]
    )
    await db.query(
      "insert into public.tabletop_tokens(id,scene_id,campaign_character_id,display_name,x,y,visibility) values($1,$2,$3,'Ameaça',.3,.4,'master')",
      [id(31), id(30), id(23)]
    )

    await as(1)
    const catalog = await rpc('public.encounter_catalog_v2($1)', [id(10)])
    assert.deepEqual(
      new Set(catalog.map(item => item.id)),
      new Set([id(21), id(22), id(23), oldNpc, customNpc, legacyNpc, emptyNpc])
    )
    const first = [
      team(101, [member(201, id(21))]),
      team(102, [
        member(202, id(22), 'master'),
        member(203, id(23), 'campaign', 1),
        member(204, id(23), 'master', 2),
        member(205, oldNpc),
      ]),
    ]
    assert.equal(await create(id(100), first), id(100))
    const original = await read(id(100))
    assert.equal(original.encounter.status, 'prepared')
    const relocated = [
      {...first[0], participants: [...first[0].participants, first[1].participants[0]]},
      {...first[1], participants: first[1].participants.slice(1)},
    ]
    await create(id(100), relocated, original.encounter.revision)
    let {encounter} = await read(id(100))
    assert.equal(encounter.participants.find(item => item.id === id(202)).team_id, id(101))
    assert.equal(encounter.participants.find(item => item.id === id(203)).token_id, id(31))
    await assert.rejects(create(id(100), first, original.encounter.revision), /alterado/)
    await assert.rejects(
      create(id(110), [team(111, [member(211, id(21))]), team(112, [member(212, id(21))])]),
      /encounter_unique_link/
    )
    for (const unavailable of [id(24), id(25), id(26)]) {
      await assert.rejects(
        create(id(110), [team(111, [member(211, unavailable)]), team(112, [])]),
        /Ficha indisponível/
      )
    }
    await assert.rejects(
      create(
        id(110),
        [111, 112, 113, 114, 115].map(n => team(n, []))
      ),
      /duas a quatro/
    )
    await create(id(110), [
      team(111, [member(211, id(21))]),
      team(112, [member(212, id(22), 'master')]),
      team(113, [member(213, id(23), 'master', 1)]),
    ])
    await create(
      id(120),
      [121, 122, 123, 124].map(n => team(n, []))
    )
    assert.equal(
      (await rpc('public.list_encounters_v2($1)', [id(10)])).find(item => item.id === id(120)).teams.length,
      4
    )

    await as(2)
    assert.equal((await read()).encounter, null)
    assert.equal((await one('select count(*)::int n from public.campaign_encounters')).n, 0)
    await assert.rejects(read(id(100)), /Acesso/)
    await assert.rejects(rpc('public.list_encounters_v2($1)', [id(10)]), /Acesso/)
    await assert.rejects(create(id(130), []), /Acesso/)
    await assert.rejects(
      rpc('public.start_encounter_v2($1,$2,$3,$4,$5)', [id(1), id(100), encounter.revision, id(80), '[]']),
      /permission denied/
    )

    let actor = id(1),
      dice = 0
    const handler = createDiceHandler({
      admin: {
        auth: {getUser: async () => ({data: {user: {id: actor}}})},
        rpc: async (name, args) => {
          const params = [args.p_actor, args.p_encounter]
          if (name !== 'release_encounter_start_v2') params.push(args.p_revision)
          if (name === 'start_encounter_v2') params.push(args.p_claim, JSON.stringify(args.p_rolls))
          if (name === 'release_encounter_start_v2') params.push(args.p_claim)
          const placeholders = params.map((_, index) => `$${index + 1}`).join(',')
          try {
            return {data: await rpc(`public.${name}(${placeholders})`, params)}
          } catch (error) {
            return {error}
          }
        },
      },
      die: () => ++dice,
    })
    const start = (id, revision) =>
      handler(
        new Request('https://mesa.test', {
          method: 'POST',
          headers: {authorization: 'Bearer fixture'},
          body: JSON.stringify({type: 'encounter_start', encounter_id: id, expected_revision: revision}),
        })
      )
    await reset()
    actor = id(2)
    assert.equal((await start(id(100), encounter.revision)).status, 403)
    actor = id(1)
    assert.equal((await start(id(120), 1)).status, 409)
    const unconfigured = structuredClone(creatureSheet)
    unconfigured.modules.creature_v1.tests.Iniciativa = blankCreature().tests.Iniciativa
    await db.query('update public.campaign_characters set sheet_data=$1 where id=$2', [unconfigured, id(23)])
    assert.equal((await start(id(100), encounter.revision)).status, 422)
    await as(1)
    assert.equal((await read(id(100))).encounter.status, 'prepared')
    await reset()
    assert.equal((await one('select count(*)::int n from private.encounter_start_reservations')).n, 0)
    await db.query('update public.campaign_characters set sheet_data=$1 where id=$2', [creatureSheet, id(23)])
    dice = 0
    const attempts = await Promise.all([start(id(100), encounter.revision), start(id(100), encounter.revision)])
    const started = attempts.find(response => response.status === 200)
    assert.ok(started)
    assert.ok(attempts.every(response => [200, 409].includes(response.status)))
    assert.equal((await started.json()).status, 'waiting')
    assert.equal(dice, 14)
    assert.equal((await start(id(100), encounter.revision)).status, 200)
    assert.equal((await start(id(110), 1)).status, 409)
    assert.equal(dice, 14)
    assert.equal((await one('select count(*)::int n from public.dice_rolls')).n, 0)
    await db.query(
      "insert into public.tabletop_tokens(id,scene_id,campaign_character_id,display_name,x,y) values($1,$2,$3,'NPC atribuído',.2,.6)",
      [id(33), id(30), oldNpc]
    )
    assert.equal(
      (await one('select automatic_image_asset_id from public.tabletop_tokens where id=$1', [id(33)]))
        .automatic_image_asset_id,
      null
    )
    for (const migration of migrations.filter(name => name >= '20261208120000')) await apply(migration)

    await as(1)
    const assigned = await assign(73)
    assert.equal(await assign(73), assigned)
    const links = async npc =>
      await one('select source_character_id,sheet_data from public.campaign_characters where id=$1', [npc])
    for (const npc of [oldNpc, legacyNpc, assigned]) {
      const row = await links(npc)
      assert.equal(row.source_character_id, sourceCharacter)
      assert.equal(row.sheet_data.modules.mesa_editor_v1.portrait_asset_id, personalPortrait.id)
      assert.deepEqual(row.sheet_data.modules.token_state_v1, originalSheet.modules.token_state_v1)
    }
    const overrides = (await links(customNpc)).sheet_data.modules
    assert.equal(overrides.mesa_editor_v1.portrait_asset_id, localPortrait.id)
    assert.equal(overrides.token_state_v1.active_id, 'normal')
    assert.equal(overrides.token_state_v1.down_asset_id, null)
    assert.deepEqual((await links(emptyNpc)).sheet_data.modules.token_state_v1.gallery, [])
    assert.equal(
      (await one('select automatic_image_asset_id from public.tabletop_tokens where id=$1', [id(33)]))
        .automatic_image_asset_id,
      combatToken.id
    )
    await db.query(
      "update public.campaign_characters set sheet_data=jsonb_set(sheet_data,'{conditions}', $2) where id=$1",
      [oldNpc, [{id: 'morrendo', version: 'manual-1', label: 'Morrendo', source: 'teste'}]]
    )
    assert.equal(
      (await one('select automatic_image_asset_id from public.tabletop_tokens where id=$1', [id(33)]))
        .automatic_image_asset_id,
      downToken.id
    )
    await db.query(
      "update public.campaign_characters set sheet_data=jsonb_set(sheet_data,'{conditions}',$2) where id=$1",
      [oldNpc, originalSheet.conditions]
    )
    assert.equal(
      (await one('select automatic_image_asset_id from public.tabletop_tokens where id=$1', [id(33)]))
        .automatic_image_asset_id,
      combatToken.id
    )
    await db.query('delete from public.campaign_characters where id=$1', [assigned])
    assert.equal(
      (await one('select count(*)::int n from public.media_assets where character_id=$1', [sourceCharacter])).n,
      5
    )
    ;({encounter} = await read())
    assert.equal(encounter.participants.find(item => item.id === id(201)).initiative_total, null)
    assert.equal(encounter.participants.find(item => item.id === id(202)).initiative_total, 8)
    assert.notEqual(
      encounter.participants.find(item => item.id === id(203)).initiative_total,
      encounter.participants.find(item => item.id === id(204)).initiative_total
    )
    assert.equal(encounter.participants.find(item => item.id === id(203)).automatic_initiative.dice.length, 5)
    assert.equal(encounter.participants.find(item => item.id === id(203)).automatic_initiative.bonus, 4)
    await assert.rejects(saveInitiatives(id(100), encounter.revision, {}, null, true), /Preencha/)
    await assert.rejects(saveInitiatives(id(100), encounter.revision, {[id(202)]: 44}), /Participante indisponível/)
    await assert.rejects(remove(id(100), encounter.revision), /andamento/)
    const pendingRevision = await saveInitiatives(id(100), encounter.revision, {[id(201)]: 28})
    ;({encounter} = await read())
    assert.equal(encounter.participants.find(item => item.id === id(201)).initiative_total, 28)
    assert.equal(encounter.status, 'waiting')
    await assert.rejects(
      saveInitiatives(id(100), encounter.revision, {}, [id(202), id(201), id(203), id(204), id(205)], true),
      /decrescente/
    )
    const activeRevision = await saveInitiatives(id(100), pendingRevision, {}, null, true)
    await as(2)
    let player = (await read()).encounter
    assert.equal(player.status, 'active')
    // Hotfix 20261210132000: o cartão segue a visibilidade do participante no
    // encontro, não a do token no mapa.
    assert.deepEqual(
      player.participants.map(item => item.id),
      [id(201), id(205), id(203)]
    )
    assert.deepEqual(
      player.teams.map(row => row.id),
      [id(101), id(102)]
    )
    assert.equal(player.participants.find(item => item.id === id(201)).team_id, id(101))
    assert.equal(player.participants.find(item => item.id === id(205)).team_id, id(102))
    assert.equal(player.participants[0].initiative_total, undefined)
    assert.equal(card(player, id(201)).pv_current, 12)
    assert.match(JSON.stringify(player), /Machucado/)
    assert.doesNotMatch(JSON.stringify(player), /anotação secreta|Aliado/)
    assert.deepEqual(card(player, id(203)), {
      name: 'Ameaça #1',
      portrait_asset_id: card(player, id(203)).portrait_asset_id,
      portrait_kind: 'portrait',
      statuses_visible: false,
    })
    assert.equal((await one('select count(*)::int n from public.encounter_live_cards')).n, 0)
    assert.equal(card(player, id(205)).portrait_asset_id, personalPortrait.id)
    assert.equal(card(player, id(205)).pv_current, undefined)
    assert.equal((await one('select count(*)::int n from public.characters where id=$1', [sourceCharacter])).n, 0)
    assert.equal((await one('select count(*)::int n from public.campaign_characters where id=$1', [oldNpc])).n, 0)
    assert.deepEqual(
      new Set(
        (await db.query('select id from public.media_assets where character_id=$1', [sourceCharacter])).rows.map(
          row => row.id
        )
      ),
      new Set([personalPortrait.id, combatToken.id])
    )
    assert.equal(
      (
        await one("select count(*)::int n from storage.objects where bucket_id='mesa-images' and name=$1", [
          personalPortrait.object_path,
        ])
      ).n,
      1
    )
    assert.equal(
      (
        await one("select count(*)::int n from storage.objects where bucket_id='mesa-images' and name=$1", [
          unusedPortrait.object_path,
        ])
      ).n,
      0
    )
    await assert.rejects(setIdentity(id(204), 'campaign'), /Acesso/)
    await as(4)
    assert.deepEqual(
      (await read()).encounter.teams.map(row => row.id),
      [id(101), id(102)]
    )
    await as(1)
    const beforeShare = (await read()).signal_revision
    await setIdentity(id(204), 'campaign')
    await as(2)
    const sharedEnemy = await read()
    assert.ok(sharedEnemy.signal_revision > beforeShare)
    assert.equal(sharedEnemy.encounter.participants.find(item => item.id === id(204)).team_id, id(102))
    assert.equal(card(sharedEnemy.encounter, id(204)).statuses_visible, false)
    assert.equal(card(sharedEnemy.encounter, id(204)).pv_current, undefined)
    await as(1)
    await setVisibility(id(204), true)
    await setIdentity(id(204), 'master')
    await setIdentity(id(203), 'master')
    await setIdentity(id(203), 'campaign')
    await as(2)
    assert.deepEqual(
      (await read()).encounter.participants.map(item => item.id),
      [id(201), id(205), id(203)]
    )
    assert.deepEqual(
      (await readCards(id(203), id(204))).map(row => row.participant_id ?? row.id),
      [id(203)]
    )
    await as(1)
    assert.equal(card((await read()).encounter, id(204)).statuses_visible, true)
    await setVisibility(id(204), false)
    await assert.rejects(setVisibility(id(201), true), /Participante indisponível/)
    await setVisibility(id(205), true)
    await as(2)
    const npcVitals = card((await read()).encounter, id(205))
    assert.deepEqual([npcVitals.pv_current, npcVitals.pe_current, npcVitals.san_current], [12, 5, 10])
    assert.equal(npcVitals.conditions[0].label, 'Machucado')
    await as(1)
    await setVisibility(id(205), false)
    await as(2)
    assert.equal(card((await read()).encounter, id(205)).conditions, undefined)
    const portraitCount = () => rpc('(select count(*)::int from public.media_assets where id=$1)', [portrait.id])
    const storedCount = () =>
      rpc("(select count(*)::int from storage.objects where bucket_id='mesa-images' and name=$1)", [
        portrait.object_path,
      ])
    // O retrato da ameaça já é legível porque o cartão segue o encontro.
    assert.equal(await portraitCount(), 1)
    assert.equal(await storedCount(), 1)
    await assert.rejects(end(id(100), activeRevision), /Acesso/)
    await assert.rejects(saveInitiatives(id(100), activeRevision, {[id(201)]: 9}, null, true), /Acesso/)
    await db.query(
      "update public.characters set sheet_data=jsonb_set(jsonb_set(jsonb_set(sheet_data,'{resources,pv,current}','8'),'{resources,pe,current}','3'),'{resources,sanidade,current}','9') where id=$1",
      [id(20)]
    )
    const vitals = card((await read()).encounter, id(201))
    assert.deepEqual([vitals.pv_current, vitals.pe_current, vitals.san_current], [8, 3, 9])
    await as(3)
    await assert.rejects(read(), /Acesso/)
    await as(1)
    const oldSignal = (await read()).signal_revision
    await rpc('public.set_tabletop_token_visibility($1,$2,(select revision from public.tabletop_tokens where id=$1))', [
      id(31),
      'campaign',
    ])
    await as(2)
    const revealed = await read()
    // Mostrar o token no mapa não muda mais o encontro, então não há novo sinal.
    assert.equal(revealed.signal_revision, oldSignal)
    assert.deepEqual(
      new Set(revealed.encounter.participants.map(item => item.id)),
      new Set([id(201), id(203), id(205)])
    )
    assert.equal(await portraitCount(), 1)
    assert.equal(await storedCount(), 1)
    const hiddenCard = card(revealed.encounter, id(203))
    assert.deepEqual(hiddenCard, {
      name: 'Ameaça #1',
      portrait_asset_id: portrait.id,
      portrait_kind: 'portrait',
      statuses_visible: false,
    })
    assert.deepEqual((await readCards(id(203), id(204)))[0].card, hiddenCard)
    assert.equal((await readCards(id(204))).length, 0)
    await assert.rejects(setVisibility(id(203), true), /Acesso/)
    assert.equal((await one('select count(*)::int n from public.campaign_characters where id=$1', [id(23)])).n, 0)
    const saveCreature = revision =>
      rpc('public.update_encounter_creature_v2($1,$2,$3,$4,$5,$6::text[])', [
        id(10),
        id(203),
        revision,
        3,
        14,
        ['Sangrando'],
      ])
    await assert.rejects(saveCreature(1), /Acesso/)
    await as(1)
    const change = await saveCreature(1)
    assert.equal(change.card.pv_current, 3)
    assert.equal(change.card.conditions[0].label, 'Sangrando')
    await assert.rejects(saveCreature(1), /alterada/)
    const shown = await setVisibility(id(203), true)
    assert.equal(shown.card.pv_current, 3)
    await as(2)
    const authorized = (await readCards(id(203), id(204)))[0]
    assert.equal(authorized.card.statuses_visible, true)
    assert.equal(authorized.card.pv_current, 3)
    assert.equal(authorized.card.pv_max, 14)
    assert.equal(authorized.card.pe_max, null)
    assert.equal(authorized.card.san_max, null)
    assert.equal(authorized.card.instance_revision, undefined)
    assert.equal(authorized.card.conditions[0].label, 'Sangrando')
    assert.deepEqual(card((await read()).encounter, id(203)), authorized.card)
    const projected = () =>
      one('select revision,card from public.encounter_player_cards where participant_id=$1', [id(203)])
    assert.deepEqual((await projected()).card, {...hiddenCard, statuses_visible: true})
    assert.equal((await one('select count(*)::int n from public.encounter_live_cards')).n, 0)
    assert.equal(await portraitCount(), 1)
    await as(1)
    assert.equal(card((await read()).encounter, id(204)).statuses_visible, false)
    await setVisibility(id(203), false)
    await as(2)
    const revoked = (await readCards(id(203)))[0]
    assert.deepEqual(revoked.card, hiddenCard)
    assert.ok(Number(revoked.revision) > Number(authorized.revision))
    assert.deepEqual(card((await read()).encounter, id(203)), hiddenCard)
    assert.equal(await portraitCount(), 1)
    await as(1)
    await saveCreature(2)
    await as(2)
    assert.ok(Number((await projected()).revision) === Number(revoked.revision))
    assert.deepEqual((await projected()).card, hiddenCard)
    await as(1)
    await db.query(
      "update public.campaign_characters set sheet_data=jsonb_set(sheet_data,'{resources,sanidade,current}','6') where id=$1",
      [id(22)]
    )
    ;({encounter} = await read())
    assert.equal(card(encounter, id(204)).pv_current, 14)
    assert.equal(card(encounter, id(202)).san_current, 6)
    const initiative = encounter.participants.find(item => item.id === id(203)).initiative_total
    const tieOrder = [id(201), id(205), id(203), id(204), id(202)]
    const tie = await saveInitiatives(id(100), activeRevision, {[id(204)]: initiative}, tieOrder, true)
    ;({encounter} = await read())
    assert.deepEqual(
      encounter.participants.map(item => item.id),
      tieOrder
    )
    assert.equal(encounter.participants.find(item => item.id === id(204)).automatic_initiative.dice.length, 5)
    await setVisibility(id(205), true)
    await rpc('public.activate_tabletop_scene($1,(select revision from public.tabletop_scenes where id=$1))', [id(32)])
    await as(2)
    assert.equal(card((await read()).encounter, id(205)).statuses_visible, true)
    await as(1)
    assert.equal((await read()).encounter.id, id(100))
    assert.equal(await end(id(100), tie), true)
    const history = (await read(id(100))).encounter
    assert.equal(history.status, 'completed')
    assert.ok(history.started_at && history.ended_at)
    assert.equal(history.participants[0].initiative_total, 28)
    assert.deepEqual(
      await one('select scene_id,x::float8,y::float8 from public.tabletop_tokens where id=$1', [id(31)]),
      {scene_id: id(30), x: 0.3, y: 0.4}
    )
    assert.equal(
      (await one("select id from public.tabletop_scenes where campaign_id=$1 and status='active'", [id(10)])).id,
      id(32)
    )
    await as(2)
    assert.equal((await read()).encounter, null)
    assert.equal(await portraitCount(), 0)
    assert.equal(await storedCount(), 0)
    assert.equal(
      (await one("select sheet_data #>> '{resources,pv,current}' pv from public.characters where id=$1", [id(20)])).pv,
      '8'
    )
    await as(1)
    assert.equal(await remove(id(100), history.revision), true)
    assert.equal(
      (
        await one(
          "select sheet_data #>> '{modules,creature_v1,hp,current}' pv from public.campaign_characters where id=$1",
          [id(23)]
        )
      ).pv,
      '14'
    )
    await db.query('delete from public.media_assets where id=$1', [combatToken.id])
    assert.equal(
      (await one('select automatic_image_asset_id from public.tabletop_tokens where id=$1', [id(33)]))
        .automatic_image_asset_id,
      baseToken.id
    )
    await db.query('delete from public.characters where id=$1', [sourceCharacter])
    const detached = await links(oldNpc)
    assert.equal(detached.source_character_id, null)
    assert.deepEqual(detached.sheet_data.modules.token_state_v1.gallery, [])
    assert.equal(detached.sheet_data.modules.mesa_editor_v1.portrait_asset_id, undefined)
    assert.equal((await links(customNpc)).sheet_data.modules.mesa_editor_v1.portrait_asset_id, localPortrait.id)
    await reset()
    assert.equal(
      (await one('select count(*)::int n from public.encounter_teams where encounter_id=$1', [id(100)])).n,
      0
    )
    for (const [command, visibility] of [
      [500, 'campaign'],
      [501, 'master'],
    ]) {
      const recorded = await rpc(
        "to_jsonb(public.record_dice_roll_v2($1,$2,$3,null,$4,$5,$6,'attribute','Teste puro de Agilidade',$7,(select revision from public.campaign_characters where id=$4),null))",
        [
          id(1),
          id(command),
          'a'.repeat(64),
          id(23),
          id(10),
          visibility,
          {total: 14, type: 'attribute', name: 'Teste puro de Agilidade'},
        ]
      )
      assert.equal(recorded.action_type, 'attribute')
    }
    dice = 0
    assert.equal((await start(id(110), 1)).status, 200)
    await as(4)
    // Rolagens do mestre ficam sempre ocultas, mesmo quando enviadas como públicas.
    assert.deepEqual(
      (await db.query("select visibility from public.dice_rolls where action_type='attribute'")).rows,
      []
    )
    await as(1)
    await rpc('public.remove_campaign_member($1,$2,$3)', [id(10), id(2), id(300)])
    assert.equal((await read()).encounter.participants.find(item => item.id === id(211)).campaign_character_id, null)
    await as(2)
    await assert.rejects(read(), /Acesso/)
    assert.equal((await one('select count(*)::int n from public.characters where id=$1', [id(20)])).n, 1)
    assert.equal((await one('select count(*)::int n from public.encounter_live_state')).n, 0)
  } finally {
    await db.close()
  }
})
