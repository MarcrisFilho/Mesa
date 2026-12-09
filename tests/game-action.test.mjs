import test from 'node:test'
import assert from 'node:assert/strict'
import {resourcePercent} from '../src/domain/rules/resource-bar.js'
import {createGameActionHandler} from '../supabase/functions/game-action/handler.js'

test('barras mostram proporção segura de PV, PE e SAN', () => {
  for (const [current, max, expected] of [
    [32, 40, 80],
    [14, 20, 70],
    [48, 60, 80],
    [0, 0, 0],
    [-2, 10, 0],
    [15, 10, 100],
    [NaN, 10, 0],
  ])
    assert.equal(resourcePercent(current, max), expected)
})
test('ação rejeita resultado, conta inválida e delta abusivo antes da escrita', async () => {
  const actor = '00000000-0000-4000-8000-000000000001',
    character = '00000000-0000-4000-8000-000000000002'
  let writes = 0
  const admin = {
    auth: {getUser: async () => ({data: {user: {id: actor}}})},
    rpc: async name => {
      if (name === 'load_resource_action_context_v1') return {data: {status: 'account'}}
      writes++
      return {data: {id: 'saved'}}
    },
  }
  const handle = createGameActionHandler({admin, allowedOrigins: ['https://mesa.test']})
  const call = body =>
    handle(
      new Request('https://mesa.test', {
        method: 'POST',
        headers: {authorization: 'Bearer token', origin: 'https://mesa.test'},
        body: JSON.stringify({
          command_id: crypto.randomUUID(),
          character_id: character,
          resource: 'pv',
          delta: -5,
          reason: 'Teste',
          ...body,
        }),
      })
    )
  assert.equal((await call({result: 999})).status, 400)
  assert.equal((await call({delta: 1000001})).status, 400)
  assert.equal((await call({})).status, 403)
  assert.equal(writes, 0)
})
test('servidor usa máximo da ficha e ignora valor calculado pelo cliente', async () => {
  const actor = '00000000-0000-4000-8000-000000000001',
    character = '00000000-0000-4000-8000-000000000002'
  const sheet = {
    schema_version: 1,
    rules: {system: 'mesa-manual', version: '1', modules: [], options: {}},
    identity: {},
    attributes: {},
    skills: [],
    resources: {pv: {current: 30, max: 40}},
    combat: {},
    progression: [],
    effects: [],
    conditions: [],
    annotations: [],
    modules: {resource_pv: {mode: 'manual', manual_base: 40}},
    extensions: {},
  }
  let call
  const admin = {
    auth: {getUser: async () => ({data: {user: {id: actor}}})},
    rpc: async (name, args) => {
      if (name === 'load_resource_action_context_v1') {
        assert.deepEqual(args, {p_actor: actor, p_personal: character})
        return {data: {status: 'ready', row: {revision: 1, sheet_data: sheet}, instances: []}}
      }
      assert.equal(name, 'record_resource_action')
      call = args
      return {data: {id: crypto.randomUUID(), before_value: 30, after_value: 25}}
    },
  }
  const handle = createGameActionHandler({admin, allowedOrigins: ['https://mesa.test']})
  const response = await handle(
    new Request('https://mesa.test', {
      method: 'POST',
      headers: {authorization: 'Bearer token', origin: 'https://mesa.test'},
      body: JSON.stringify({
        command_id: crypto.randomUUID(),
        character_id: character,
        resource: 'pv',
        delta: -5,
        reason: 'Teste',
      }),
    })
  )
  assert.equal(response.status, 200, await response.text())
  assert.equal(call.p_max, 40)
  assert.equal(call.p_delta, -5)
  assert.equal(call.p_actor, actor)
})
test('recuperação pode passar do máximo, a não ser que a ficha limite ao máximo', async () => {
  const actor = '00000000-0000-4000-8000-000000000001',
    character = '00000000-0000-4000-8000-000000000002'
  const sheetWith = config => ({
    schema_version: 1,
    rules: {system: 'mesa-manual', version: '1', modules: [], options: {}},
    identity: {},
    attributes: {},
    skills: [],
    resources: {pv: {current: 38, max: 40}},
    combat: {},
    progression: [],
    effects: [],
    conditions: [],
    annotations: [],
    modules: {resource_pv: {mode: 'manual', manual_base: 40, ...config}},
    extensions: {},
  })
  const send = async sheet => {
    let call
    const admin = {
      auth: {getUser: async () => ({data: {user: {id: actor}}})},
      rpc: async (name, args) => {
        if (name === 'load_resource_action_context_v1')
          return {data: {status: 'ready', row: {revision: 1, sheet_data: sheet}, instances: []}}
        call = args
        return {data: {id: crypto.randomUUID()}}
      },
    }
    const response = await createGameActionHandler({admin, allowedOrigins: []})(
      new Request('https://mesa.test', {
        method: 'POST',
        headers: {authorization: 'Bearer token'},
        body: JSON.stringify({
          command_id: crypto.randomUUID(),
          character_id: character,
          resource: 'pv',
          delta: 10,
          reason: 'Teste',
        }),
      })
    )
    assert.equal(response.status, 200, await response.text())
    return call.p_max
  }
  assert.equal(await send(sheetWith({})), 48)
  assert.equal(await send(sheetWith({limit_current: true})), 40)
})
