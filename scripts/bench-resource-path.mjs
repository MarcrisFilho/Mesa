import {execFileSync} from 'node:child_process'
import {pathToFileURL} from 'node:url'
import {resolve, dirname} from 'node:path'
import {performance} from 'node:perf_hooks'
import {emptySheet} from '../src/domain/character-sheet.js'
import {SheetWriteCoordinator as Current} from '../src/lib/sheet-write-coordinator.js'
import {createGameActionHandler as CurrentAction} from '../supabase/functions/game-action/handler.js'
import {createDiceHandler as CurrentDice} from '../supabase/functions/dice-roll/handler.js'

// Commit anterior à otimização; as viagens de rede abaixo são simuladas.
const baseline = '74cc9463d6b287151ffb244d6f7806c73a9ac359'
const old = async file => {
  const source = execFileSync('git', ['show', `${baseline}:${file}`], {encoding: 'utf8'}).replace(
    /from '([^']+)'/g,
    (match, specifier) =>
      specifier.startsWith('.')
        ? `from ${JSON.stringify(pathToFileURL(resolve(dirname(file), specifier)).href)}`
        : match
  )
  return import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`)
}
const {SheetWriteCoordinator: Before} = await old('src/lib/sheet-write-coordinator.js')
const {createGameActionHandler: BeforeAction} = await old('supabase/functions/game-action/handler.js')
const {createDiceHandler: BeforeDice} = await old('supabase/functions/dice-roll/handler.js')
const delay = ms => new Promise(resolve => setTimeout(resolve, ms))
const trials = 20,
  roundTripMs = 20
const samples = async Coordinator => {
  const values = [],
    visual = []
  let reads = 0
  for (let i = 0; i < trials; i++) {
    const sheet = emptySheet()
    sheet.resources.pv = {current: 20, max: 30}
    const row = {id: 'fixture', revision: 1, name: 'Agente', concept: '', sheet_data: sheet}
    const writer = new Coordinator({
      row,
      draft: {name: row.name, concept: '', sheet_data: structuredClone(sheet)},
      prepare: () => {},
      save: async () => {},
      load: async () => {
        reads++
        await delay(roundTripMs)
        return {
          ...row,
          revision: 2,
          sheet_data: {...sheet, resources: {...sheet.resources, pv: {current: 15, max: 30}}},
        }
      },
      act: async op => {
        await delay(roundTripMs)
        return {id: op.command_id, before_value: 20, after_value: 15, resulting_revision: 2}
      },
      adapt: saved => ({name: saved.name, concept: '', sheet_data: structuredClone(saved.sheet_data)}),
      onChange: () => {},
    })
    const start = performance.now()
    writer.enqueueResource('pv', -5, 'Dano')
    visual.push(performance.now() - start)
    await writer.pump()
    values.push(performance.now() - start)
    writer.dispose()
  }
  const median = arr => [...arr].sort((a, b) => a - b)[Math.floor(arr.length / 2)]
  return {
    trials,
    roundTripMs,
    reads,
    visualMedianMs: +median(visual).toFixed(2),
    confirmedMedianMs: +median(values).toFixed(2),
  }
}
const id = '00000000-0000-4000-8000-000000000001'
const fakeAdmin = () => {
  const sheet = emptySheet()
  sheet.resources.pv = {current: 20, max: 30}
  const rows = {
    managed_accounts: {active: true, must_change_password: false, role: 'player'},
    characters: {id, owner_id: id, revision: 1, sheet_data: sheet},
    dice_rolls: null,
    content_instances: [],
  }
  return {
    auth: {
      getUser: async () => {
        await delay(roundTripMs)
        return {data: {user: {id}}}
      },
    },
    from: table => {
      const query = {
        select: () => query,
        eq: () => query,
        limit: async () => {
          await delay(roundTripMs)
          return {data: rows[table]}
        },
        single: async () => {
          await delay(roundTripMs)
          return {data: rows[table]}
        },
        maybeSingle: async () => {
          await delay(roundTripMs)
          return {data: rows[table]}
        },
      }
      return query
    },
    rpc: async name => {
      await delay(roundTripMs)
      if (name === 'load_resource_action_context_v1')
        return {data: {status: 'ready', row: rows.characters, instances: []}}
      return {data: {id, after_value: 15, result: {total: 10}}}
    },
  }
}
const handlerSamples = async (create, body, options = {}) => {
  const times = []
  for (let i = 0; i < 10; i++) {
    const handle = create({admin: fakeAdmin(), allowedOrigins: ['https://mesa.test'], ...options})
    const request = new Request('https://mesa.test', {
      method: 'POST',
      headers: {authorization: 'Bearer token', origin: 'https://mesa.test'},
      body: JSON.stringify(body),
    })
    const start = performance.now(),
      response = await handle(request)
    if (response.status !== 200)
      throw new Error(`Benchmark handler returned ${response.status}: ${await response.text()}`)
    times.push(performance.now() - start)
  }
  return {trials: times.length, medianMs: +[...times].sort((a, b) => a - b)[Math.floor(times.length / 2)].toFixed(2)}
}
const resourceBody = {command_id: id, character_id: id, resource: 'pv', delta: -5, reason: 'Dano'}
const diceBody = {command_id: id, type: 'manual', expression: '1d20', visibility: 'personal'}
console.log(
  JSON.stringify(
    {
      resourceClient: {before: await samples(Before), after: await samples(Current)},
      gameAction: {
        before: await handlerSamples(BeforeAction, resourceBody),
        after: await handlerSamples(CurrentAction, resourceBody),
      },
      manualRoll: {
        before: await handlerSamples(BeforeDice, diceBody, {die: () => 10}),
        after: await handlerSamples(CurrentDice, diceBody, {die: () => 10}),
      },
    },
    null,
    2
  )
)
