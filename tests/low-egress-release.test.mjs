import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import test from 'node:test'
import {fixtureId as id} from '../scripts/lib/action-audit-fixture.mjs'
import {captureLocalSql} from '../scripts/lib/action-audit-sql.mjs'
import {createDiceHandler} from '../supabase/functions/dice-roll/handler.js'
import {createGameActionHandler} from '../supabase/functions/game-action/handler.js'

const commit = 'e7de81a'
const handlerPath = 'supabase/functions/game-action/handler.js'
const handlerUrl = new URL('../' + handlerPath, import.meta.url)
const root = new URL('../', import.meta.url)
const phase1 = '20261210121000_encounter_title_only_update.sql'
const phase4 = '20261210122000_low_egress_edge_context.sql'
const resourceContext = 'public.load_resource_action_context_v1(uuid,uuid,uuid)'
const saveEncounter = 'public.save_encounter_v2($1,$2,$3,$4,$5::jsonb)'
const origin = 'https://preview.example.test'

async function legacyHandler() {
  // Snapshot versionado do handler em e7de81a: funciona em clone raso e no CI.
  const source = await readFile(new URL(`./fixtures/legacy/game-action-handler-${commit}.js`, import.meta.url), 'utf8')
  const resolved = source.replace(/from '(\.\.?\/[^']+)'/g, (_match, path) => `from '${new URL(path, handlerUrl)}'`)
  return (await import('data:text/javascript;base64,' + Buffer.from(resolved).toString('base64')))
    .createGameActionHandler
}

function serviceAdapter(db, actor) {
  return {
    auth: {getUser: async token => (token === 'fixture' ? {data: {user: {id: id(actor)}}} : {error: true})},
    from(table) {
      return {
        select(fields) {
          const filters = []
          const fetch = async limit => {
            const conditions = filters.map(([column], index) => `${column}=$${index + 1}`)
            const values = filters.map(([, value]) => value)
            const result = await db.query(
              `select ${fields} from public.${table} where ${conditions.join(' and ')} limit $${values.length + 1}`,
              [...values, limit]
            )
            return {data: result.rows}
          }
          const query = {
            eq(column, value) {
              filters.push([column, value])
              return query
            },
            limit: fetch,
            async single() {
              return {data: (await fetch(1)).data[0]}
            },
          }
          query.maybeSingle = query.single
          return query
        },
      }
    },
    async rpc(name, args) {
      const parameters = Object.entries(args)
      try {
        const argsSql = parameters.map(([key], index) => `${key} => $${index + 1}`).join(',')
        const result = await db.query(
          `select to_jsonb(public.${name}(${argsSql})) as value`,
          parameters.map(([, value]) => value)
        )
        return {data: result.rows[0].value}
      } catch (error) {
        return {error}
      }
    },
  }
}

test('sequência de publicação e rollback preserva dados, contratos e grants sobre o mesmo banco', async () => {
  const old = await legacyHandler()
  await captureLocalSql({
    transition: async ({db, as, rpc, campaign, teams, second}) => {
      const apply = async (folder, file) => {
        await db.exec('reset role')
        await db.exec(await readFile(new URL(`supabase/${folder}/${file}`, root), 'utf8'))
      }
      const encounter = id(250)
      const edit = async (title, revision = null, encounterId = encounter) => {
        await as('authenticated', 1)
        return rpc(saveEncounter, [campaign, encounterId, revision, title, JSON.stringify(teams)])
      }
      const action = async (
        factory,
        command,
        {actor = 2, character = 90, delta = -1, expect = 200, requestOrigin = origin, token = 'fixture'} = {}
      ) => {
        await as('service_role', actor)
        const handle = factory({admin: serviceAdapter(db, actor), allowedOrigins: [origin]})
        const reply = await handle(
          new Request('https://edge.example.test/game-action', {
            method: 'POST',
            headers: {origin: requestOrigin, authorization: `Bearer ${token}`},
            body: JSON.stringify({
              command_id: id(command),
              character_id: id(character),
              resource: 'pv',
              delta,
              reason: 'Transição local',
            }),
          })
        )
        const result = await reply.json()
        assert.equal(reply.status, expect, JSON.stringify(result))
        assert.equal(reply.headers.get('access-control-allow-origin'), requestOrigin === origin ? origin : null)
        return result
      }
      const rollDice = async (body, actor) => {
        await as('service_role', actor)
        const admin = serviceAdapter(db, actor)
        const handle = createDiceHandler({
          admin,
          die: () => 5,
          loadContext: args => admin.rpc('load_dice_context_v1', args),
        })
        const reply = await handle(
          new Request('https://edge.example.test/dice-roll', {
            method: 'POST',
            headers: {authorization: 'Bearer fixture'},
            body: JSON.stringify(body),
          })
        )
        const result = await reply.json()
        assert.equal(reply.status, 200, JSON.stringify(result))
        return result
      }
      const dice = command =>
        rollDice({type: 'manual', command_id: id(command), visibility: 'personal', expression: '1d20'}, 2)
      const rows = async sql => {
        await db.exec('reset role')
        return (await db.query(sql)).rows
      }
      const participants = () => rows('select * from public.encounter_participants order by id')
      const title = async () =>
        (await rows(`select revision,title from public.campaign_encounters where id='${encounter}'`))[0]
      const snapshot = async () => [
        await rows('select * from public.campaign_encounters order by id'),
        await participants(),
        await rows('select * from public.game_actions order by id'),
        await rows('select * from public.dice_rolls order by id'),
        await rows('select * from public.encounter_live_cards order by participant_id'),
        await rows('select id,revision,sheet_data from public.characters order by id'),
        await rows('select id,name,visibility from public.tabletop_scenes order by id'),
      ]
      const contextExists = async () =>
        Boolean((await rows(`select to_regprocedure('${resourceContext}') as value`))[0].value)
      await edit('Encontro com dados anteriores à publicação')
      assert.equal((await participants()).length, 16)
      assert.equal(await contextExists(), false)
      const stable = await action(old, 601)
      assert.equal(Number(stable.before_value), 30)
      const roll = await dice(610)
      await apply('migrations', phase1)
      const originalParticipants = await participants()
      await edit('Título durante transição', (await title()).revision)
      assert.equal((await title()).title, 'Título durante transição')
      assert.deepEqual(await participants(), originalParticipants)
      await apply('migrations', phase4)
      assert.equal(await contextExists(), true)
      const [grants] =
        await rows(`select has_function_privilege('authenticated','${resourceContext}','execute') as player,
      has_function_privilege('anon','${resourceContext}','execute') as anon,
      has_function_privilege('service_role','${resourceContext}','execute') as service`)
      assert.deepEqual(grants, {player: false, anon: false, service: true})
      const during = await action(old, 602)
      const current = await action(createGameActionHandler, 603)
      assert.deepEqual(Object.keys(current).sort(), Object.keys(during).sort())
      assert.equal(Number(current.before_value), Number(during.after_value))
      assert.equal(Number(current.after_value), Number(current.before_value) - 1)
      assert.deepEqual(await action(createGameActionHandler, 603), current)
      assert.deepEqual(await dice(610), roll)
      await dice(611)
      const originalEncounter = structuredClone(teams)
      const nextEncounter = id(251)
      // Participant and team IDs remain unique across encounters.
      for (const [i, team] of teams.entries()) {
        team.id = id(630 + i)
        for (const [j, participant] of team.participants.entries()) participant.id = id(640 + i * 8 + j)
      }
      await edit('Encontro criado após migrações', null, nextEncounter)
      const start = {type: 'encounter_start', encounter_id: nextEncounter, expected_revision: 1}
      assert.equal((await rollDice(start, 1)).status, 'waiting')
      teams.splice(0, teams.length, ...originalEncounter)
      await action(createGameActionHandler, 604, {actor: 3, expect: 403})
      await action(createGameActionHandler, 604, {token: 'invalid', expect: 401})
      await action(createGameActionHandler, 604, {requestOrigin: 'https://unlisted.example.test', expect: 403})
      await as('authenticated', 2)
      assert.equal((await db.query('select id from public.tabletop_scenes where id=$1', [second])).rows.length, 0)
      await as('authenticated', 1)
      assert.equal((await db.query('select id from public.tabletop_scenes where id=$1', [second])).rows.length, 1)
      const zero = await action(createGameActionHandler, 606, {actor: 3, character: 91, delta: -100})
      const saturated = await action(createGameActionHandler, 607, {actor: 3, character: 91, delta: -1})
      assert.equal(Number(saturated.before_value), 0)
      assert.equal(Number(saturated.after_value), 0)
      assert.equal(Number(saturated.resulting_revision), Number(zero.resulting_revision) + 1)
      await action(old, 608)
      const beforeRollback = await snapshot()
      assert.equal((await rows('select id from public.game_actions')).length, 6)
      await apply('rollbacks', phase4)
      assert.equal(await contextExists(), false)
      await apply('rollbacks', phase1)
      assert.deepEqual(await snapshot(), beforeRollback)
      await action(old, 605)
      await dice(612)
      assert.equal((await rows('select id from public.game_actions')).length, 7)
      await edit('Título após reversão', (await title()).revision)
      assert.equal((await title()).title, 'Título após reversão')
      assert.equal((await participants()).length, 32)
    },
  })
})
