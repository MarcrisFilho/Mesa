import {performance} from 'node:perf_hooks'
import {createDiceHandler} from '../supabase/functions/dice-roll/handler.js'
import {emptySheet} from '../src/domain/character-sheet.js'

const actor = '00000000-0000-4000-8000-000000000001'
const character = '00000000-0000-4000-8000-000000000002'
const wait = ms => (ms ? new Promise(resolve => setTimeout(resolve, ms)) : Promise.resolve())
const sheet = emptySheet()
sheet.attributes.strength = {base: 2, modifiers: []}
sheet.skills = [
  {id: 'luta', name: 'Luta', attribute: 'strength', training: 'trained', bonus: 0, penalty: 0, modifiers: []},
]

function adapter(roundTripMs) {
  let calls = 0
  const account = {active: true, must_change_password: false, role: 'player'}
  const row = {id: character, owner_id: actor, name: 'Teste', revision: 1, sheet_data: sheet}
  const admin = {
    auth: {
      getUser: async () => {
        await wait(roundTripMs)
        return {data: {user: {id: actor}}}
      },
    },
    from(table) {
      const query = {
        select() {
          return query
        },
        eq() {
          return query
        },
        single: async () => {
          calls++
          await wait(roundTripMs)
          return {data: table === 'managed_accounts' ? account : row}
        },
        maybeSingle: async () => {
          calls++
          await wait(roundTripMs)
          return {data: null}
        },
        limit: async () => {
          calls++
          await wait(roundTripMs)
          return {data: []}
        },
      }
      return query
    },
    rpc: async (name, params) => {
      calls++
      await wait(roundTripMs)
      return {data: {id: crypto.randomUUID(), request_hash: params.p_hash, result: params.p_result}}
    },
  }
  return {
    admin,
    account,
    row,
    get calls() {
      return calls
    },
    expiredCommand: async () => {
      calls++
      await wait(roundTripMs)
      return {data: null}
    },
    loadContext: async () => {
      calls++
      await wait(roundTripMs)
      return {data: {account, prior: null, expired: null, personal: row, instances: []}}
    },
  }
}

async function sample({type, consolidated, roundTripMs, iterations}) {
  const measurements = []
  let calls = 0
  for (let i = 0; i < iterations; i++) {
    const db = adapter(roundTripMs)
    const handle = createDiceHandler({
      admin: db.admin,
      die: () => 1,
      ...(consolidated ? {loadContext: db.loadContext} : {expiredCommand: db.expiredCommand}),
    })
    const body = {
      command_id: crypto.randomUUID(),
      type,
      visibility: 'personal',
      ...(type === 'manual' ? {expression: '2d6+3'} : {character_id: character, skill_id: 'luta'}),
    }
    const started = performance.now()
    const response = await handle(
      new Request('https://mesa.test', {
        method: 'POST',
        headers: {authorization: 'Bearer test'},
        body: JSON.stringify(body),
      })
    )
    if (!response.ok)
      throw new Error(
        `${type} ${consolidated ? 'consolidado' : 'anterior'}: ${response.status} ${await response.text()}`
      )
    measurements.push(performance.now() - started)
    calls += db.calls
  }
  measurements.sort((a, b) => a - b)
  return {
    type,
    route: consolidated ? 'consolidado' : 'anterior',
    roundTripMs,
    iterations,
    dbCalls: calls / iterations,
    p50Ms: Number(measurements[Math.floor(iterations * 0.5)].toFixed(1)),
    p95Ms: Number(measurements[Math.min(iterations - 1, Math.floor(iterations * 0.95))].toFixed(1)),
  }
}

for (const roundTripMs of [0, 20]) {
  const iterations = roundTripMs ? 12 : 40
  for (const type of ['manual', 'skill']) {
    for (const consolidated of [false, true])
      console.log(JSON.stringify(await sample({type, consolidated, roundTripMs, iterations})))
  }
}
