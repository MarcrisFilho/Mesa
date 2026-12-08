import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFile} from 'node:fs/promises'
import {captureLocalSql} from './action-audit-sql.mjs'
import {fixtureId as id} from './action-audit-fixture.mjs'
import {createDiceHandler} from '../../supabase/functions/dice-roll/handler.js'
import {blankCreature} from '../../src/domain/rules/creature-sheet.js'
import {officialItemSnapshot} from '../../src/domain/rules/official-item.js'

const bytes = value => Buffer.byteLength(JSON.stringify(value))
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex')

export async function capturePhase4Sql({before = false, verify = false} = {}) {
  return captureLocalSql({
    phase4: {
      before,
      run: async ({db, as, rpc, measure, samples, campaign, teams, sheet}) => {
        const one = async (sql, args = []) => (await db.query(sql, args)).rows[0]
        const sqlSample = (action, actor, statement, args = [], extra = {}) =>
          measure(
            {
              id: action,
              scenario: 'SQL local',
              role: actor === 1 ? 'mestre' : 'jogador',
              actor,
              dbRole: 'service_role',
              ...extra,
            },
            statement,
            args
          )
        const call = async (name, args, actor = 1) => {
          const parameters = Object.keys(args).map(
            (key, i) => (Array.isArray(args) ? '' : key + ' => ') + '$' + (i + 1)
          )
          return (
            await sqlSample(
              name,
              actor,
              'select to_jsonb(public.' + name + '(' + parameters.join(',') + ')) as value',
              Object.values(args),
              {rpcName: name}
            )
          ).rows[0].value
        }
        const personal = id(90)
        const masterNpc = id(25)
        const catalog = await one("select id,section,subgroup,name,data from public.official_items where id='pistola'")
        const item = {
          schema_version: 1,
          snapshot: officialItemSnapshot(catalog, sheet.rules),
          state: {},
          equipped: true,
          quantity: 1,
          modifications: [],
          curses: [],
          adjustments: [],
          notes: '',
        }
        const weapon = id(885)
        await db.query('insert into public.content_instances(id,character_id,data) values($1,$2,$3)', [
          weapon,
          personal,
          item,
        ])
        await db.query('insert into public.content_instances(id,campaign_character_id,data) values($1,$2,$3)', [
          id(886),
          masterNpc,
          item,
        ])

        const firstRolls = []
        const actions = []
        async function edge(action, actor, body) {
          const requests = []
          const admin = {
            auth: {
              async getUser() {
                const data = {user: {id: id(actor), role: 'authenticated'}}
                requests.push({kind: 'auth', endpoint: 'getUser', out: bytes(data), in: null})
                return {data}
              },
            },
            async rpc(name, params) {
              try {
                const data = await call(name, params, actor)
                requests.push({kind: 'rpc', endpoint: name, out: bytes(data), in: bytes(params)})
                return {data}
              } catch (cause) {
                const error = cause.cause ?? cause
                requests.push({
                  kind: 'rpc',
                  endpoint: name,
                  out: bytes({code: error.code, message: error.message}),
                  in: bytes(params),
                })
                return {error}
              }
            },
          }
          const handle = createDiceHandler({
            admin,
            die: sides => sides,
            loadContext: params => admin.rpc('load_dice_context_v1', params),
          })
          const start = performance.now()
          const encoded = JSON.stringify(body)
          const response = await handle(
            new Request('https://fixture.test', {
              method: 'POST',
              headers: {authorization: 'Bearer local-fixture'},
              body: encoded,
            })
          )
          const result = await response.json()
          actions.push({
            action,
            role: actor === 1 ? 'mestre' : 'jogador',
            status: response.status,
            client: 1,
            edge: 1,
            requests,
            browserIn: Buffer.byteLength(encoded),
            browserOut: bytes(result),
            elapsedMs: +(performance.now() - start).toFixed(3),
          })
          return {result, status: response.status}
        }

        for (const action of ['pv', 'pe', 'sanidade']) {
          for (const actor of [1, 2]) {
            const target = actor === 1 ? masterNpc : personal
            const table = actor === 1 ? 'campaign_characters' : 'characters'
            const column = actor === 1 ? 'campaign_character_id' : 'character_id'
            const command = id(860 + ['pv', 'pe', 'sanidade'].indexOf(action) * 2 + actor)
            const body = actor === 1 ? {campaign_character_id: target} : {character_id: target}
            const input = {command_id: command, ...body, resource: action, delta: -1, reason: 'Fixture Fase 4'}
            let context
            if (before) {
              await sqlSample(
                'resource-account',
                actor,
                'select active,must_change_password,role from public.managed_accounts where user_id=$1',
                [id(actor)]
              )
              const fields =
                actor === 1 ? 'id,owner_id,campaign_id,revision,sheet_data' : 'id,owner_id,revision,sheet_data'
              const [row] = (
                await sqlSample(
                  'resource-sheet',
                  actor,
                  'select ' + fields + ' from public.' + table + ' where id=$1',
                  [target]
                )
              ).rows
              const instances = (
                await sqlSample(
                  'resource-inventory',
                  actor,
                  'select id,data from public.content_instances where ' + column + '=$1 limit 501',
                  [target]
                )
              ).rows
              if (actor === 1)
                await sqlSample('resource-campaign', actor, 'select owner_id from public.campaigns where id=$1', [
                  campaign,
                ])
              context = {row, instances}
            } else
              context = await call(
                'load_resource_action_context_v1',
                [id(actor), body.character_id ?? null, body.campaign_character_id ?? null],
                actor
              )
            assert.equal(context.instances.length, 1)
            assert.ok(context.row.sheet_data.resources[action])
            const revision = context.row.revision
            const args = [
              id(actor),
              command,
              digest(input),
              body.character_id ?? null,
              body.campaign_character_id ?? null,
              action,
              -1,
              100,
              input.reason,
              revision,
            ]
            const actionRow = await call('record_resource_action', args, actor)
            assert.equal(Number(actionRow.after_value), Number(actionRow.before_value) - 1)
            if (action === 'pv') {
              assert.deepEqual(await call('record_resource_action', args, actor), actionRow)
              await sqlSample(
                'equipment-replay-projection',
                actor,
                'select ' +
                  (before ? '*' : 'request_hash') +
                  ' from public.game_actions where actor_id=$1 and command_id=$2',
                [id(actor), command]
              )
            }
          }
        }

        const skill = {
          type: 'skill',
          command_id: id(891),
          visibility: 'personal',
          character_id: personal,
          skill_id: 'iniciativa',
        }
        const roll = await edge('dice-skill', 2, skill)
        assert.equal(roll.status, 200, JSON.stringify(roll))
        const retry = await edge('dice-retry', 2, skill)
        assert.equal(retry.status, 200)
        assert.deepEqual(retry.result, roll.result)
        const persisted = await one('select id from public.dice_rolls where actor_id=$1 and command_id=$2', [
          id(2),
          skill.command_id,
        ])
        assert.equal(persisted.id, roll.result.id)
        assert.equal(
          (
            await edge('dice-manual', 2, {
              type: 'manual',
              command_id: id(892),
              visibility: 'personal',
              expression: '1d20',
            })
          ).status,
          200
        )
        const attack = await edge('dice-attack', 2, {
          type: 'attack',
          command_id: id(893),
          character_id: personal,
          visibility: 'personal',
          attack_id: 'weapon:' + weapon,
          skill_id: 'pontaria',
        })
        assert.equal(attack.status, 200, JSON.stringify(attack))
        const damage = await edge('dice-critical', 2, {
          type: 'damage',
          command_id: id(894),
          character_id: personal,
          visibility: 'personal',
          attack_id: 'weapon:' + weapon,
          critical_attack_roll_id: attack.result.id,
        })
        assert.equal(damage.status, 200, JSON.stringify(damage))
        assert.ok(damage.result.result.details.critical.multiplier > 1)

        // Use the V3 composition plus three creature entries, two referencing the same sheet.
        const mixed = structuredClone(teams)
        for (const [index, number, instance] of [
          [5, 905, 1],
          [6, 905, 2],
          [7, 906, 1],
        ]) {
          const creature = blankCreature()
          creature.name = 'Ameaça ' + number
          creature.hp = {current: 12, max: 18}
          creature.attributes.agi = 3
          creature.tests.Iniciativa = {dice: null, sides: 20, bonus: 4, modifier: -1, attribute: 'agi', extraDice: 1}
          if (instance === 1)
            await db.query(
              "insert into public.campaign_characters(id,campaign_id,kind,name,sheet_data) values($1,$2,'creature',$3,$4)",
              [
                id(number),
                campaign,
                creature.name,
                {
                  modules: {creature_v1: creature},
                  annotations: ['Nota sintética '.repeat(120)],
                  extensions: {log: 'Texto sintético '.repeat(130)},
                },
              ]
            )
          Object.assign(mixed[1].participants[index], {campaign_character_id: id(number), instance_number: instance})
        }
        const encounter = id(250)
        await as('authenticated', 1)
        await rpc('public.save_encounter_v2($1,$2,null,$3,$4::jsonb)', [
          campaign,
          encounter,
          'Combate Fase 4',
          JSON.stringify(mixed),
        ])
        await db.exec('reset role')
        const startBody = {type: 'encounter_start', encounter_id: encounter, expected_revision: 1}
        if (verify) {
          const context = await call('load_encounter_start_v2', [id(1), encounter, 1])
          await assert.rejects(call('load_encounter_start_v2', [id(1), encounter, 1]), error =>
            /em processamento/.test(error.cause?.message)
          )
          const creatureEntry = context.sheets[id(905)]
          assert.deepEqual(Object.keys(creatureEntry.sheet_data), ['modules'])
          assert.equal(creatureEntry.sheet_data.modules.creature_v1.hp.current, 12)
          const submissions = context.automatic.map(entry => {
            const row = context.sheets[entry.campaign_character_id]
            return {id: entry.id, revision: row.revision, inventory: row.inventory, result: {total: 20}}
          })
          const npcIndex = context.automatic.findIndex(
            entry => context.sheets[entry.campaign_character_id].kind === 'npc'
          )
          submissions[npcIndex].inventory = '0'.repeat(32)
          await assert.rejects(
            call('start_encounter_v2', [id(1), encounter, 1, context.claim, JSON.stringify(submissions)]),
            error => /ficha ou rolagem mudou/.test(error.cause?.message)
          )
          assert.equal(
            (
              await one(
                'select count(*)::int n from public.encounter_participants where encounter_id=$1 and initiative_total is not null',
                [encounter]
              )
            ).n,
            0
          )
          await call('release_encounter_start_v2', [id(1), encounter, context.claim])
        }
        assert.equal((await edge('combat-start-denied', 2, startBody)).status, 403)
        const started = await edge('combat-start', 1, startBody)
        assert.equal(started.status, 200, JSON.stringify(started))
        assert.equal(started.result.status, 'waiting')
        const same = await edge('combat-start-retry', 1, startBody)
        assert.deepEqual(same.result, started.result)
        firstRolls.push(
          ...(
            await db.query(
              'select id,initiative_total,automatic_initiative,instance_pv_current,instance_pv_max from public.encounter_participants where encounter_id=$1 order by id',
              [encounter]
            )
          ).rows
        )
        assert.equal(firstRolls.length, 16)
        assert.equal(firstRolls.filter(row => row.automatic_initiative).length, 11)
        assert.equal(firstRolls.filter(row => row.instance_pv_current === 12).length, 3)
        const plans = {}
        for (const [name, column, target] of [
          ['personal', 'character_id', personal],
          ['campanha', 'campaign_character_id', masterNpc],
        ]) {
          const explain = await one(
            'explain (analyze,buffers,format json) select id,data from public.content_instances where ' +
              column +
              '=$1 limit 501',
            [target]
          )
          plans[name] = explain['QUERY PLAN'][0]
        }

        if (verify) {
          assert.equal(before, false)
          assert.deepEqual(await call('load_resource_action_context_v1', [id(3), personal, null], 3), {
            status: 'forbidden',
          })
          assert.deepEqual(await call('load_resource_action_context_v1', [id(2), null, masterNpc], 2), {
            status: 'forbidden',
          })
          assert.equal((await call('load_resource_action_context_v1', [id(1), personal, null], 1)).status, 'ready')
          await as('authenticated', 2)
          await assert.rejects(
            rpc('public.load_resource_action_context_v1($1,$2,null)', [id(2), personal]),
            /permission denied/i
          )
          await db.exec('reset role')
          const pending = await call('load_resource_action_context_v1', [id(2), personal, null], 2)
          await db.query('update public.managed_accounts set active=false where user_id=$1', [id(2)])
          assert.deepEqual(await call('load_resource_action_context_v1', [id(2), personal, null], 2), {
            status: 'account',
          })
          await assert.rejects(
            call(
              'record_resource_action',
              [id(2), id(899), 'a'.repeat(64), personal, null, 'pv', -1, 100, 'Revogada', pending.row.revision],
              2
            ),
            error => /not ready|unavailable|Unauthorized/i.test(error.cause?.message)
          )
          assert.equal((await edge('dice-revoked', 2, skill)).status, 403)
          await db.query('update public.managed_accounts set active=true where user_id=$1', [id(2)])
          await db.query(
            "update public.content_instances set data=jsonb_set(data,'{notes}',to_jsonb('Revisão concorrente'::text)) where id=$1",
            [weapon]
          )
          await assert.rejects(
            call(
              'record_resource_action',
              [id(2), id(899), 'a'.repeat(64), personal, null, 'pv', -1, 100, 'Revisão antiga', pending.row.revision],
              2
            ),
            error => /revision changed/i.test(error.cause?.message)
          )
          assert.equal((await edge('dice-id-conflict', 2, {...skill, skill_id: 'pontaria'})).status, 409)
          await db.query(
            'insert into private.expired_dice_commands(actor_id,command_id,request_hash) values($1,$2,$3)',
            [id(2), id(895), digest({...skill, command_id: id(895)})]
          )
          assert.equal((await edge('dice-expired', 2, {...skill, command_id: id(895)})).status, 410)
          const rollback = new URL(
            '../../supabase/rollbacks/20261210122000_low_egress_edge_context.sql',
            import.meta.url
          )
          await db.exec(await readFile(rollback, 'utf8'))
          assert.equal(
            (await one("select to_regprocedure('public.load_resource_action_context_v1(uuid,uuid,uuid)') name")).name,
            null
          )
          const restored = await rpc('public.load_dice_context_v1($1,$2,$3,null,null,$4,null)', [
            id(2),
            skill.command_id,
            personal,
            'skill',
          ])
          assert.equal(restored.personal.id, personal)
          assert.equal(restored.prior.id, roll.result.id)
          assert.equal((await rpc('public.load_encounter_start_v2($1,$2,$3)', [id(1), encounter, 1])).status, 'waiting')
        }
        const published = new Set(
          (
            await db.query(
              "select schemaname||'.'||tablename name from pg_publication_tables where pubname='supabase_realtime'"
            )
          ).rows.map(row => row.name)
        )
        for (const row of samples) {
          const counts = Object.values(row.tableDeltas)
          const subtotal = (deltas, key) => deltas.reduce((sum, delta) => sum + (delta[key] ?? 0), 0)
          row.scans = subtotal(counts, 'seq_scan') + subtotal(counts, 'idx_scan')
          row.inserted = subtotal(counts, 'n_tup_ins')
          row.updated = subtotal(counts, 'n_tup_upd')
          row.deleted = subtotal(counts, 'n_tup_del')
          const exposed = Object.entries(row.tableDeltas)
            .filter(([name]) => published.has(name))
            .map(([, delta]) => delta)
          row.publishedRowChanges =
            subtotal(exposed, 'n_tup_ins') + subtotal(exposed, 'n_tup_upd') + subtotal(exposed, 'n_tup_del')
        }
        return {actions, samples, firstRolls, plans}
      },
    },
  })
}
