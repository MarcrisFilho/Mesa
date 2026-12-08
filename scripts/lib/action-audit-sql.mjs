import {readFile, readdir} from 'node:fs/promises'
import assert from 'node:assert/strict'
import {performance} from 'node:perf_hooks'
import {PGlite} from '@electric-sql/pglite'
import {basicSkills, emptySheet} from '../../src/domain/character-sheet.js'
import {createDiceHandler} from '../../supabase/functions/dice-roll/handler.js'
import {managedAccountFields} from '../../src/lib/managed-account-check.js'
import {fixtureId as id} from './action-audit-fixture.mjs'

const setup = `
  create role anon;create role authenticated;create role service_role bypassrls;create role supabase_auth_admin;
  create schema auth;
  create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb default '{}',
    raw_app_meta_data jsonb default '{}',encrypted_password text default 'fixture');
  create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
  grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;
  create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
  create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text references storage.buckets(id),name text,unique(bucket_id,name));
  alter table storage.objects enable row level security;grant usage on schema storage to authenticated,anon;
  grant select,insert,update,delete on storage.objects to authenticated,anon;create publication supabase_realtime;
`
const counters = ['seq_scan', 'idx_scan', 'seq_tup_read', 'idx_tup_fetch', 'n_tup_ins', 'n_tup_upd', 'n_tup_del']
const migrations = new URL('../../supabase/migrations/', import.meta.url)
const phase1Migration = '20261210121000_encounter_title_only_update.sql'
const phase4Migration = '20261210122000_low_egress_edge_context.sql'

export async function captureLocalSql({phase1, phase2, phase3, phase4, transition} = {}) {
  const db = new PGlite()
  const samples = []
  const row = async (sql, args) => (await db.query(sql, args)).rows[0]
  const rpc = async (sql, args) => (await row('select ' + sql + ' as value', args)).value
  const inspect = async () =>
    Object.fromEntries(
      (
        await db.query(
          'select schemaname,relname,' +
            counters.join(',') +
            " from pg_stat_xact_user_tables where schemaname in ('public','private','auth')"
        )
      ).rows.map(item => [item.schemaname + '.' + item.relname, item])
    )
  async function as(role, actor) {
    await db.exec('reset role;set role ' + role)
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id(actor)])
  }
  async function measure(
    {id: action, scenario, role, actor = 1, dbRole = 'authenticated', rpcName = null, rollback = false},
    sql,
    args = []
  ) {
    await db.exec('reset role;begin')
    try {
      const before = await inspect()
      await as(dbRole, actor)
      const start = performance.now()
      const result = await db.query(sql, args)
      const elapsedMs = +(performance.now() - start).toFixed(3)
      await db.exec('reset role')
      const after = await inspect()
      const tableDeltas = {}
      for (const [table, stats] of Object.entries(after)) {
        const delta = Object.fromEntries(
          counters
            .map(key => [key, Number(stats[key] ?? 0) - Number(before[table]?.[key] ?? 0)])
            .filter(([, n]) => n > 0)
        )
        if (Object.keys(delta).length) tableDeltas[table] = delta
      }
      const sample = {
        id: action,
        scenario,
        role,
        rpcName,
        elapsedMs,
        tableDeltas,
        topLevelSql: 1,
        rowsReturned: result.rows.length,
        rowsAffected: result.affectedRows ?? null,
        rowJsonBytes: Buffer.byteLength(JSON.stringify(result.rows)),
      }
      await db.exec(rollback ? 'rollback' : 'commit')
      samples.push(sample)
      return result
    } catch (error) {
      await db.exec('rollback')
      throw new Error('SQL local falhou em ' + action, {cause: error})
    }
  }
  try {
    await db.exec(setup)
    for (const file of (await readdir(migrations))
      .filter(
        file =>
          file.endsWith('.sql') &&
          ((!transition && phase1 !== 'before') || file !== phase1Migration) &&
          ((!transition && !phase4?.before) || file !== phase4Migration)
      )
      .sort()) {
      await db.exec(await readFile(new URL(file, migrations), 'utf8'))
    }
    const campaign = id(10)
    for (let i = 1; i <= 6; i++) {
      const username = 'audit.' + i
      await db.query('insert into auth.users(id,email,raw_app_meta_data) values($1,$2,$3)', [
        id(i),
        username + '@example.test',
        {mesa_username: username},
      ])
      await db.query(
        'insert into public.managed_accounts(user_id,username,display_name,role,active,must_change_password) values($1,$2,$2,$3,true,false)',
        [id(i), username, i === 1 ? 'master' : 'player']
      )
    }
    await db.query("insert into public.campaigns(id,owner_id,name) values($1,$2,'Fixture')", [campaign, id(1)])
    for (let i = 2; i <= 6; i++)
      await db.query('insert into public.campaign_members(campaign_id,user_id) values($1,$2)', [campaign, id(i)])
    const sheet = emptySheet()
    sheet.identity.nex = 5
    sheet.attributes.agility = {base: 2, modifiers: []}
    sheet.skills = basicSkills()
    sheet.resources = {pv: {current: 30, max: 40}, pe: {current: 10, max: 20}, sanidade: {current: 20, max: 30}}
    const participants = []
    for (let i = 0; i < 16; i++) {
      const link = id(20 + i)
      if (i < 5) {
        const actor = i + 2
        const original = id(90 + i)
        await db.query("insert into public.characters(id,owner_id,name,sheet_data) values($1,$2,'Agente',$3)", [
          original,
          id(actor),
          sheet,
        ])
        await db.query(
          "insert into public.campaign_characters(id,campaign_id,owner_id,kind,name,link_state,source_character_id,sheet_data) values($1,$2,$3,'player_character','Agente','live',$4,'{}')",
          [link, campaign, id(actor), original]
        )
      } else {
        await db.query(
          "insert into public.campaign_characters(id,campaign_id,kind,name,sheet_data) values($1,$2,'npc','NPC',$3)",
          [link, campaign, sheet]
        )
      }
      participants.push({id: id(300 + i), campaign_character_id: link, visibility: 'campaign'})
    }
    const teams = [0, 1].map(i => ({
      id: id(260 + i),
      name: 'Equipe ' + i,
      color: '#cba177',
      participants: participants.slice(i * 8, (i + 1) * 8),
    }))
    const first = id(100),
      second = id(101),
      token = id(110)
    await db.query(
      "insert into public.tabletop_scenes(id,campaign_id,name,status,visibility) values($1,$3,'Atual','active','campaign'),($2,$3,'Preparada','prepared','master')",
      [first, second, campaign]
    )
    await db.query(
      "insert into public.tabletop_tokens(id,scene_id,campaign_character_id,display_name,x,y) values($1,$2,$3,'Token',.2,.3)",
      [token, first, id(20)]
    )

    if (transition) return await transition({db, as, rpc, campaign, teams, first, second})
    if (phase2) return await phase2({db, as, rpc, measure, samples, campaign, sheet, teams})
    if (phase3) return await phase3({db, as, rpc, measure, samples, campaign, teams, first, second, token})
    if (phase4) return await phase4.run({db, as, rpc, measure, samples, campaign, teams, sheet})
    if (phase1) {
      const original = phase1 === 'before'
      const authProjection = original ? '*' : managedAccountFields
      const savedProjection = original ? '*' : 'id,revision,updated_at,name,concept,sheet_data'
      await measure(
        {id: 'auth-validate', scenario: 'projeção equivalente da conta', role: 'jogador', actor: 2},
        'select ' + authProjection + ' from public.managed_accounts where user_id=$1',
        [id(2)]
      )
      if (original)
        await measure(
          {id: 'sheet-autosave', scenario: 'rascunho retornou ao confirmado', role: 'jogador', actor: 2},
          'update public.characters set name=name,sheet_data=sheet_data where id=$1 returning *',
          [id(90)]
        )
      await measure(
        {id: 'sheet-autosave-legitimate', scenario: 'edição efetiva de nome', role: 'jogador', actor: 2},
        'update public.characters set name=$2 where id=$1 returning ' + savedProjection,
        [id(90), 'Agente editado']
      )

      const encounter = id(250)
      const command = 'public.save_encounter_v2($1,$2,$3,$4,$5::jsonb)'
      await as('authenticated', 1)
      await rpc(command, [campaign, encounter, null, 'Fixture', JSON.stringify(teams)])
      await db.exec('reset role')
      // Seed dependent state to check that the title path preserves it exactly.
      await db.query(
        'update public.encounter_participants set initiative_total=21,turn_order=1,statuses_visible=true where id=$1',
        [id(305)]
      )
      const snapshot = async () => ({
        teams: (
          await db.query('select * from public.encounter_teams where encounter_id=$1 order by position', [encounter])
        ).rows,
        participants: (
          await db.query('select * from public.encounter_participants where encounter_id=$1 order by id', [encounter])
        ).rows,
      })
      const beforeTitle = await snapshot()
      const previous = (await row('select revision from public.campaign_encounters where id=$1', [encounter])).revision
      const reordered = teams.map(team => ({...team, participants: [...team.participants].reverse()}))
      const args = [campaign, encounter, previous, ' Novo título ', JSON.stringify(reordered)]
      const encounterEdit = {role: 'mestre', rpcName: 'save_encounter_v2'}
      await measure(
        {id: 'combat-edit', scenario: 'só o título, 16 participantes', ...encounterEdit},
        'select ' + command,
        args
      )
      const renamed = await row('select title,revision from public.campaign_encounters where id=$1', [encounter])
      assert.equal(renamed.title, 'Novo título')
      assert.equal(Number(renamed.revision), Number(previous) + 1)
      const afterTitle = await snapshot()
      if (!original) {
        assert.deepEqual(afterTitle, beforeTitle)
        await measure(
          {id: 'combat-edit-noop', scenario: 'título e composição equivalentes', ...encounterEdit},
          'select ' + command,
          [campaign, encounter, renamed.revision, renamed.title, JSON.stringify(teams)]
        )
        assert.deepEqual(
          await row('select title,revision from public.campaign_encounters where id=$1', [encounter]),
          renamed
        )
      }
      await as('authenticated', 2)
      await assert.rejects(
        rpc(command, [campaign, encounter, renamed.revision, 'Sem autorização', JSON.stringify(teams)]),
        /Acesso não autorizado/
      )
      await as('authenticated', 1)
      await assert.rejects(rpc(command, args), /alterado ou não está preparado/)
      await assert.rejects(
        rpc(command, [
          campaign,
          encounter,
          renamed.revision,
          renamed.title,
          JSON.stringify([{...teams[0], participants: null}, teams[1]]),
        ]),
        /Composição inválida/
      )
      await db.exec('reset role')
      assert.deepEqual(await snapshot(), afterTitle)
      const moved = structuredClone(teams)
      const participant = moved[0].participants.pop()
      moved[1].participants.push(participant)
      await measure(
        {id: 'combat-edit-composition', scenario: 'mudança legítima de equipe', ...encounterEdit},
        'select ' + command,
        [campaign, encounter, renamed.revision, renamed.title, JSON.stringify(moved)]
      )
      const final = await snapshot()
      assert.equal(final.participants.length, 16)
      assert.equal(final.participants.find(item => item.id === participant.id).team_id, moved[1].id)
      assert.deepEqual(
        final.participants.map(item => item.id),
        beforeTitle.participants.map(item => item.id)
      )
      assert.equal(final.participants.find(item => item.campaign_character_id === id(20)).token_id, token)
      const publication = new Set(
        (
          await db.query("select schemaname,tablename from pg_publication_tables where pubname='supabase_realtime'")
        ).rows.map(({schemaname, tablename}) => schemaname + '.' + tablename)
      )
      for (const sample of samples) {
        sample.publishedRowChanges = Object.entries(sample.tableDeltas)
          .filter(([table]) => publication.has(table))
          .reduce(
            (total, [, delta]) => total + (delta.n_tup_ins ?? 0) + (delta.n_tup_upd ?? 0) + (delta.n_tup_del ?? 0),
            0
          )
      }
      return {samples}
    }

    const cat = `from public.official_items order by name`
    await measure(
      {id: 'inventory-catalog', scenario: 'SQL catálogo integral', role: 'jogador', actor: 2},
      'select * ' + cat
    )
    await measure(
      {id: 'inventory-catalog-projection', scenario: 'SQL projeção de lista comparativa', role: 'jogador', actor: 2},
      'select id,name ' + cat
    )
    await as('authenticated', 2)
    const plan = (await db.query('explain (format json) select * from public.characters where id=$1', [id(90)]))
      .rows[0]['QUERY PLAN'][0].Plan
    await measure(
      {id: 'auth-validate', scenario: 'SQL projeção atual', role: 'jogador', actor: 2},
      'select * from public.managed_accounts where user_id=$1',
      [id(2)]
    )
    await measure(
      {id: 'auth-validate-projection', scenario: 'SQL projeção comparativa', role: 'jogador', actor: 2},
      'select user_id,role,active,must_change_password from public.managed_accounts where user_id=$1',
      [id(2)]
    )
    await measure(
      {
        id: 'auth-validate-projection-ui',
        scenario: 'SQL projeção incluindo nome exibido na UI',
        role: 'jogador',
        actor: 2,
      },
      'select user_id,role,active,must_change_password,display_name from public.managed_accounts where user_id=$1',
      [id(2)]
    )
    await measure(
      {id: 'sheet-autosave', scenario: 'SQL mesmo estado semântico', role: 'jogador', actor: 2},
      'update public.characters set name=name,sheet_data=sheet_data where id=$1 returning *',
      [id(90)]
    )

    const move = 'select * from public.move_tabletop_token($1,$2,$3,$4,$5)'
    const mover = {role: 'jogador', actor: 2, rpcName: 'move_tabletop_token'}
    const movement = [token, 0.4, 0.6, 1, id(500)]
    await measure({id: 'tabletop-drop', scenario: 'SQL primeira gravação', ...mover}, move, movement)
    await measure({id: 'tabletop-drop', scenario: 'SQL reenvio idempotente', ...mover}, move, movement)
    const revision = (await row('select revision from public.tabletop_scenes where id=$1', [second])).revision
    await measure(
      {
        id: 'tabletop-scene-change',
        scenario: 'SQL ativação da cena',
        role: 'mestre',
        rpcName: 'activate_tabletop_scene',
      },
      'select * from public.activate_tabletop_scene($1,$2)',
      [second, revision]
    )
    for (const [action, key, max] of [
      ['sheet-pv', 'pv', 40],
      ['sheet-pe', 'pe', 20],
      ['sheet-san', 'sanidade', 30],
    ]) {
      const prior = (await row('select revision from public.characters where id=$1', [id(90)])).revision
      await measure(
        {
          id: action,
          scenario: 'SQL ficha pessoal com vínculo vivo',
          role: 'jogador',
          actor: 2,
          dbRole: 'service_role',
          rpcName: 'record_resource_action',
        },
        'select * from public.record_resource_action($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
        [id(2), id(520 + max), 'a'.repeat(64), id(90), null, key, -1, max, 'Fixture', prior]
      )
    }
    const encounter = id(250)
    const save = 'select public.save_encounter_v2($1,$2,$3,$4,$5::jsonb)'
    await measure(
      {id: 'combat-create', scenario: 'SQL 16 participantes', role: 'mestre', rpcName: 'save_encounter_v2'},
      save,
      [campaign, encounter, null, 'Fixture', JSON.stringify(teams)]
    )
    await measure(
      {
        id: 'combat-open',
        scenario: 'SQL encontro preparado com 16 participantes',
        role: 'mestre',
        rpcName: 'read_encounter_v2',
      },
      'select public.read_encounter_v2($1,$2) as value',
      [campaign, encounter]
    )
    const prepared = await rpc('public.read_encounter_v2($1,$2)', [campaign, encounter])
    await measure(
      {id: 'combat-edit', scenario: 'SQL alteração apenas do título', role: 'mestre', rpcName: 'save_encounter_v2'},
      save,
      [campaign, encounter, prepared.encounter.revision, 'Outro título', JSON.stringify(teams)]
    )
    const updated = await rpc('public.read_encounter_v2($1,$2)', [campaign, encounter])
    const start = createDiceHandler({
      die: () => 3,
      admin: {
        auth: {getUser: async () => ({data: {user: {id: id(1)}}})},
        rpc: async (name, args) => {
          const params = [args.p_actor, args.p_encounter]
          if (name !== 'release_encounter_start_v2') params.push(args.p_revision)
          if (name === 'start_encounter_v2') params.push(args.p_claim, JSON.stringify(args.p_rolls))
          if (name === 'release_encounter_start_v2') params.push(args.p_claim)
          const placeholders = params.map((_, i) => '$' + (i + 1)).join(',')
          const result = await measure(
            {
              id: 'combat-iniciar-combate',
              scenario: 'SQL ' + name,
              role: 'mestre',
              dbRole: 'service_role',
              rpcName: name,
            },
            'select public.' + name + '(' + placeholders + ') as value',
            params
          )
          return {data: result.rows[0].value}
        },
      },
    })
    const started = await start(
      new Request('https://fixture.test', {
        method: 'POST',
        headers: {authorization: 'Bearer synthetic'},
        body: JSON.stringify({
          type: 'encounter_start',
          encounter_id: encounter,
          expected_revision: updated.encounter.revision,
        }),
      })
    )
    if (!started.ok) throw Error('Handler de início local retornou ' + started.status)
    for (const actor of [1, 2])
      await measure(
        {
          id: 'combat-open',
          scenario: 'SQL encontro iniciado com 16 participantes',
          role: actor === 1 ? 'mestre' : 'jogador',
          actor,
          rpcName: 'read_encounter_v2',
        },
        'select public.read_encounter_v2($1,$2) as value',
        [campaign, actor === 1 ? encounter : null]
      )
    await measure(
      {
        id: 'combat-ocultar-status',
        scenario: 'SQL ocultar status de NPC',
        role: 'mestre',
        rpcName: 'set_encounter_status_visibility_v21',
      },
      'select public.set_encounter_status_visibility_v21($1,$2,false) as value',
      [campaign, id(305)]
    )
    await measure(
      {
        id: 'combat-revelar-status',
        scenario: 'SQL revelar status antes oculto',
        role: 'mestre',
        rpcName: 'set_encounter_status_visibility_v21',
      },
      'select public.set_encounter_status_visibility_v21($1,$2,true) as value',
      [campaign, id(305)]
    )
    await measure(
      {
        id: 'combat-ocultar-status',
        scenario: 'SQL ocultar status antes visível',
        role: 'mestre',
        rpcName: 'set_encounter_status_visibility_v21',
      },
      'select public.set_encounter_status_visibility_v21($1,$2,false) as value',
      [campaign, id(305)]
    )
    await measure(
      {
        id: 'combat-initiative-list',
        scenario: 'SQL consulta do mestre 16 participantes',
        role: 'mestre',
        rpcName: 'read_encounter_v2',
      },
      'select public.read_encounter_v2($1,$2) as value',
      [campaign, encounter]
    )
    const initiativeValues = Object.fromEntries(participants.slice(0, 5).map(({id}, i) => [id, 8 + i]))
    const waiting = await rpc('public.read_encounter_v2($1,$2)', [campaign, encounter])
    const initiatives = 'select public.save_encounter_initiatives_v2($1,$2,$3,$4,$5,$6) as value'
    const saved = await measure(
      {
        id: 'combat-registrar-iniciativa-de-jogador',
        scenario: 'SQL lote de cinco iniciativas',
        role: 'mestre',
        rpcName: 'save_encounter_initiatives_v2',
      },
      initiatives,
      [campaign, encounter, waiting.encounter.revision, JSON.stringify(initiativeValues), null, false]
    )
    const sorted = await measure(
      {
        id: 'combat-alterar-ordem',
        scenario: 'SQL publicar ordem de 16 posições',
        role: 'mestre',
        rpcName: 'save_encounter_initiatives_v2',
      },
      initiatives,
      [campaign, encounter, saved.rows[0].value, '{}', null, true]
    )
    await measure(
      {
        id: 'combat-encerrar-combate',
        scenario: 'SQL encerrar encontro ativo',
        role: 'mestre',
        rpcName: 'end_encounter_v2',
      },
      'select public.end_encounter_v2($1,$2,$3) as value',
      [campaign, encounter, sorted.rows[0].value]
    )

    for (const actor of [1, 2])
      await measure(
        {
          id: 'campaign-roster',
          scenario: 'SQL participantes, seis contas',
          role: actor === 1 ? 'mestre' : 'jogador',
          actor,
          rpcName: 'list_campaign_participants',
        },
        'select * from public.list_campaign_participants($1)',
        [campaign]
      )
    await measure(
      {id: 'campaign-editar-campanha', scenario: 'SQL alteração de título de campanha', role: 'mestre'},
      'update public.campaigns set name=$2 where id=$1 returning id',
      [campaign, 'Fixture revisada']
    )
    const session = (
      await measure(
        {
          id: 'campaign-planejar-sessao',
          scenario: 'SQL sessão planejada com nota privada',
          role: 'mestre',
          rpcName: 'create_campaign_session',
        },
        'select * from public.create_campaign_session($1,$2,$3,$4,$5,$6,$7)',
        [campaign, 'Investigação', null, 'Resumo fixture', true, 'Nota fixture', id(601)]
      )
    ).rows[0]
    await measure(
      {
        id: 'campaign-iniciar-sessao',
        scenario: 'SQL transição planejada → ativa',
        role: 'mestre',
        rpcName: 'set_campaign_session_status',
      },
      'select * from public.set_campaign_session_status($1,$2,$3,$4)',
      [session.id, 'active', session.revision, id(602)]
    )
    const active = (await row('select revision from public.campaign_sessions where id=$1', [session.id])).revision
    await measure(
      {
        id: 'campaign-concluir-sessao',
        scenario: 'SQL transição ativa → concluída',
        role: 'mestre',
        rpcName: 'set_campaign_session_status',
      },
      'select * from public.set_campaign_session_status($1,$2,$3,$4)',
      [session.id, 'completed', active, id(603)]
    )

    const clue = (
      await measure(
        {id: 'creation-criar-pista', scenario: 'SQL pista privada sem imagem', role: 'mestre'},
        'insert into public.campaign_clues(campaign_id,title,description,session_id) values($1,$2,$3,$4) returning id,revision',
        [campaign, 'Pista fixture', 'Descrição fixture', session.id]
      )
    ).rows[0]
    await measure(
      {id: 'creation-editar-pista', scenario: 'SQL editar descrição de pista privada', role: 'mestre'},
      'update public.campaign_clues set description=$2 where id=$1 and revision=$3 returning id',
      [clue.id, 'Descrição revisada', clue.revision]
    )
    for (const scenario of ['SQL revelar pista para um jogador', 'SQL reenvio idempotente de revelação']) {
      await measure(
        {id: 'creation-revelar-pista', scenario, role: 'mestre', rpcName: 'reveal_campaign_clue'},
        'select * from public.reveal_campaign_clue($1,$2,$3)',
        [clue.id, id(2), id(604)]
      )
    }
    for (const [actor, scenario] of [
      [2, 'SQL pista autorizada ao destinatário'],
      [3, 'SQL outro jogador sem revelação'],
    ]) {
      const visible = await measure(
        {id: 'creation-abrir-pista', scenario, role: 'jogador', actor},
        'select id,title,description,media_asset_id from public.clue_revelations where campaign_id=$1 and clue_id=$2',
        [campaign, clue.id]
      )
      if (visible.rows.length !== (actor === 2 ? 1 : 0)) throw Error('Fixture de visibilidade da pista divergente')
    }
    const npc = (
      await measure(
        {id: 'npc-criar-npc', scenario: 'SQL NPC narrativo sem mídia', role: 'mestre'},
        'insert into public.narrative_npcs(campaign_id,name) values($1,$2) returning *',
        [campaign, 'NPC fixture']
      )
    ).rows[0]
    await measure(
      {id: 'npc-abrir-editor-de-npc-narrativo', scenario: 'SQL busca da lista da campanha', role: 'mestre'},
      'select * from public.narrative_npcs where campaign_id=$1 order by created_at desc',
      [campaign]
    )
    await measure(
      {id: 'npc-editar-npc', scenario: 'SQL editar nome do NPC narrativo', role: 'mestre'},
      'update public.narrative_npcs set name=$2 where id=$1 and revision=$3 returning *',
      [npc.id, 'NPC revisado', npc.revision]
    )
    await measure(
      {id: 'npc-excluir-npc', scenario: 'SQL excluir NPC narrativo sem referência, fixture', role: 'mestre'},
      'delete from public.narrative_npcs where id=$1 returning id',
      [npc.id]
    )

    const rollCommand = id(607)
    const rollMetadata = {id: 'roll-manual', role: 'jogador', actor: 2, dbRole: 'service_role'}
    await measure(
      {...rollMetadata, scenario: 'SQL contexto da rolagem pessoal manual', rpcName: 'load_dice_context_v1'},
      'select public.load_dice_context_v1($1,$2,null,null,null,$3,null) as value',
      [id(2), rollCommand, 'manual']
    )
    const rollArgs = [
      id(2),
      rollCommand,
      'a'.repeat(64),
      JSON.stringify({total: 6, name: 'Fixture', dice: [3, 3], expression: '2d6'}),
    ]
    for (const scenario of ['SQL persistir rolagem pessoal', 'SQL reenviar rolagem idempotente']) {
      await measure(
        {...rollMetadata, scenario, rpcName: 'record_dice_roll_v2'},
        "select * from public.record_dice_roll_v2($1,$2,$3,null,null,null,'personal','manual','Fixture',$4,null,null)",
        rollArgs
      )
    }
    const indexInventory = (
      await db.query(
        "select schemaname,tablename,count(*)::int as indexes from pg_indexes where schemaname='public' and tablename=any($1) group by 1,2 order by 2",
        [
          [
            'characters',
            'campaign_characters',
            'tabletop_scenes',
            'tabletop_tokens',
            'campaign_encounters',
            'dice_rolls',
            'media_assets',
          ],
        ]
      )
    ).rows
    const triggers = (
      await db.query(
        "select c.relname as table,t.tgname as trigger,p.proname as function from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_proc p on p.oid=t.tgfoid join pg_namespace n on n.oid=c.relnamespace where not t.tgisinternal and n.nspname='public' and c.relname=any($1) order by 1,2",
        [
          [
            'characters',
            'campaign_characters',
            'tabletop_scenes',
            'tabletop_tokens',
            'campaign_encounters',
            'encounter_participants',
            'encounter_live_cards',
            'content_instances',
          ],
        ]
      )
    ).rows
    return {
      samples,
      indexInventory,
      triggers,
      plan: {nodeType: plan['Node Type'], indexName: plan['Index Name'] ?? null, estimatedRows: plan['Plan Rows']},
      encounterRevision: updated.encounter.revision,
    }
  } finally {
    await db.close()
  }
}
