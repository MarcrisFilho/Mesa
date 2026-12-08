import test from 'node:test'
import assert from 'node:assert/strict'
import {parseDiceExpression, evaluateDice, secureDie} from '../src/domain/dice/engine.js'
import {createDiceHandler} from '../supabase/functions/dice-roll/handler.js'
import {emptySheet} from '../src/domain/character-sheet.js'
import {officialItemSnapshot} from '../src/domain/rules/official-item.js'

test('dados comuns, personalizados e expressão composta', () => {
  for (const sides of [4, 6, 8, 10, 12, 20, 100, 37]) {
    const terms = parseDiceExpression(`1d${sides}`)
    assert.equal(evaluateDice(terms, {die: () => sides}).total, sides)
  }
  assert.equal(evaluateDice(parseDiceExpression('2d6+1d8-2'), {die: () => 3}).total, 7)
  assert.equal(evaluateDice(parseDiceExpression('4d6-2'), {die: () => 1}).total, 2)
})
test('maior, menor e todos preservam descartes', () => {
  const terms = parseDiceExpression('3d20+5'),
    values = [8, 17, 12]
  for (const [selection, total, chosen] of [
    ['highest', 22, 1],
    ['lowest', 13, 0],
    ['all', 42, -1],
  ]) {
    let i = 0
    const r = evaluateDice(terms, {selection, die: () => values[i++]})
    assert.equal(r.total, total)
    assert.equal(r.dice.filter(d => d.selected).length, selection === 'all' ? 3 : 1)
    if (chosen >= 0) assert.equal(r.dice[chosen].selected, true)
  }
})
test('parser e avaliação recusam abuso, sintaxe e resultados forjados', () => {
  for (const value of ['', '1d0', '0d6', '-1d6', '201d6', '1d1001', '1d6+', '1d6*2', '1e9', 'a', '1d6'.repeat(40)])
    assert.throws(() => parseDiceExpression(value))
  assert.throws(() => evaluateDice(parseDiceExpression('1d6'), {die: () => 7}), /inválido/)
  assert.throws(() => evaluateDice(parseDiceExpression('1d6'), {bonus: Infinity}), /inválido/)
})
test('rejection sampling descarta faixa enviesada', () => {
  const draws = [4294967295, 0]
  let i = 0
  assert.equal(
    secureDie(6, b => {
      b[0] = draws[i++]
    }),
    1
  )
  assert.equal(i, 2)
})
test('endpoint recusa números e totais enviados pelo cliente', async () => {
  const actor = '00000000-0000-4000-8000-000000000001'
  const admin = {
    auth: {getUser: async () => ({data: {user: {id: actor}}})},
    from: table => ({
      select: () => ({
        eq: () => ({single: async () => ({data: {active: true, must_change_password: false, role: 'player'}})}),
      }),
    }),
  }
  const handle = createDiceHandler({admin, allowedOrigins: ['https://mesa.test']})
  const req = new Request('https://mesa.test', {
    method: 'POST',
    headers: {authorization: 'Bearer token', origin: 'https://mesa.test'},
    body: JSON.stringify({
      command_id: crypto.randomUUID(),
      type: 'manual',
      visibility: 'personal',
      expression: '1d20',
      total: 999,
    }),
  })
  assert.equal((await handle(req)).status, 400)
})
test('servidor registra resultado e devolve apenas confirmação persistida', async () => {
  const actor = '00000000-0000-4000-8000-000000000001',
    command = crypto.randomUUID(),
    saved = new Map()
  let writes = 0
  const admin = {
    auth: {getUser: async () => ({data: {user: {id: actor}}})},
    from: table =>
      table === 'dice_rolls'
        ? {
            select() {
              return this
            },
            eq(field, value) {
              if (field === 'command_id') this.command = value
              return this
            },
            maybeSingle: async function () {
              return {data: saved.get(this.command) ?? null}
            },
          }
        : {
            select: () => ({
              eq: () => ({single: async () => ({data: {active: true, must_change_password: false, role: 'player'}})}),
            }),
          },
    rpc: async (name, p) => {
      writes++
      assert.equal(name, 'record_dice_roll_v2')
      assert.equal(p.p_actor, actor)
      assert.equal(p.p_result.dice.length, 2)
      const row = {
        id: crypto.randomUUID(),
        actor_id: actor,
        request_hash: p.p_hash,
        created_at: '2026-11-06T12:00:00Z',
        result: p.p_result,
      }
      saved.set(p.p_command, row)
      return {data: row}
    },
  }
  const handle = createDiceHandler({admin, allowedOrigins: ['https://mesa.test']})
  const payload = {command_id: command, type: 'manual', visibility: 'personal', expression: '2d6+3'}
  const request = () =>
    new Request('https://mesa.test', {
      method: 'POST',
      headers: {authorization: 'Bearer token', origin: 'https://mesa.test'},
      body: JSON.stringify(payload),
    })
  const first = await handle(request()),
    second = await handle(request())
  assert.equal(first.status, 200)
  assert.deepEqual(await first.json(), await second.json())
  assert.equal(saved.size, 1)
  assert.equal(writes, 1)
})
test('caminho consolidado lê contexto uma vez, confirma e expõe fases de latência', async () => {
  const actor = '00000000-0000-4000-8000-000000000001',
    command = crypto.randomUUID(),
    calls = []
  const admin = {
    auth: {getUser: async () => ({data: {user: {id: actor}}})},
    from: () => {
      throw Error('Leitura REST redundante')
    },
    rpc: async (name, params) => {
      calls.push(name)
      assert.equal(name, 'record_dice_roll_v2')
      return {data: {id: crypto.randomUUID(), command_id: command, result: params.p_result}}
    },
  }
  const loadContext = async params => {
    calls.push('load_dice_context_v1')
    assert.equal(params.p_actor, actor)
    return {
      data: {
        account: {active: true, must_change_password: false, role: 'player'},
        prior: null,
        expired: null,
        instances: [],
      },
    }
  }
  const handle = createDiceHandler({admin, loadContext, allowedOrigins: ['https://mesa.test']})
  const response = await handle(
    new Request('https://mesa.test', {
      method: 'POST',
      headers: {authorization: 'Bearer token', origin: 'https://mesa.test'},
      body: JSON.stringify({command_id: command, type: 'manual', visibility: 'personal', expression: '2d6+1'}),
    })
  )
  assert.equal(response.status, 200)
  assert.deepEqual(calls, ['load_dice_context_v1', 'record_dice_roll_v2'])
  assert.match(
    response.headers.get('server-timing'),
    /auth;dur=.*body;dur=.*read;dur=.*compute;dur=.*write;dur=.*total;dur=/
  )
  assert.equal(response.headers.get('access-control-expose-headers'), 'Server-Timing')
})
test('caminho consolidado mantém posse da ficha e acesso à campanha', async () => {
  const actor = '00000000-0000-4000-8000-000000000001',
    character = '00000000-0000-4000-8000-000000000002',
    campaign = '00000000-0000-4000-8000-000000000003'
  const sheet = emptySheet()
  sheet.attributes.strength = {base: 2, modifiers: []}
  sheet.skills = [
    {id: 'luta', name: 'Luta', attribute: 'strength', training: 'trained', bonus: 0, penalty: 0, modifiers: []},
  ]
  const context = {
    account: {active: true, must_change_password: false, role: 'player'},
    prior: null,
    expired: null,
    campaign: {owner_id: '00000000-0000-4000-8000-000000000099'},
    member: true,
    personal: {id: character, owner_id: actor, name: 'Jogador', revision: 1, sheet_data: sheet},
    link: true,
    instances: [],
  }
  let writes = 0
  const admin = {
    auth: {getUser: async () => ({data: {user: {id: actor}}})},
    from: () => {
      throw Error('Leitura REST redundante')
    },
    rpc: async (_name, params) => {
      writes++
      return {data: {id: crypto.randomUUID(), result: params.p_result}}
    },
  }
  const loadContext = async () => ({data: context})
  const handle = createDiceHandler({admin, loadContext, die: () => 12})
  const request = () =>
    new Request('https://mesa.test', {
      method: 'POST',
      headers: {authorization: 'Bearer token'},
      body: JSON.stringify({
        command_id: crypto.randomUUID(),
        type: 'skill',
        character_id: character,
        campaign_id: campaign,
        visibility: 'campaign',
        skill_id: 'luta',
      }),
    })
  assert.equal((await handle(request())).status, 200)
  assert.equal(writes, 1)
  context.member = null
  assert.equal((await handle(request())).status, 403)
  assert.equal(writes, 1)
  context.member = true
  context.personal.owner_id = '00000000-0000-4000-8000-000000000099'
  assert.equal((await handle(request())).status, 403)
  assert.equal(writes, 1)
})
test('endpoint de dados recusa inventário truncado antes de rolar', async () => {
  const actor = '00000000-0000-4000-8000-000000000001',
    sheet = emptySheet()
  const admin = {
    auth: {getUser: async () => ({data: {user: {id: actor}}})},
    from: table => {
      const query = {
        select() {
          return query
        },
        eq() {
          return query
        },
        single: async () => ({
          data:
            table === 'managed_accounts'
              ? {active: true, must_change_password: false, role: 'player'}
              : {id: actor, owner_id: actor, revision: 1, sheet_data: sheet},
        }),
        maybeSingle: async () => ({data: null}),
        limit: async n => {
          assert.equal(n, 501)
          return {data: Array.from({length: 501}, (_, i) => ({id: i}))}
        },
      }
      return query
    },
  }
  const handle = createDiceHandler({admin, allowedOrigins: ['https://mesa.test']})
  const req = new Request('https://mesa.test', {
    method: 'POST',
    headers: {authorization: 'Bearer token', origin: 'https://mesa.test'},
    body: JSON.stringify({
      command_id: crypto.randomUUID(),
      type: 'skill',
      character_id: actor,
      visibility: 'personal',
      skill_id: 'fight',
    }),
  })
  const response = await handle(req)
  assert.equal(response.status, 422)
  assert.match((await response.json()).error, /Inventário grande demais/)
})

test('ataque de arma do inventário e dano crítico usam a instância autorizada', async () => {
  const actor = '00000000-0000-4000-8000-000000000001',
    character = '00000000-0000-4000-8000-000000000002',
    instanceId = '00000000-0000-4000-8000-000000000003',
    sourceId = '00000000-0000-4000-8000-000000000004'
  const sheet = emptySheet()
  sheet.attributes.strength = {base: 1, modifiers: []}
  sheet.skills = [
    {id: 'luta', name: 'Luta', attribute: 'strength', training: 'trained', bonus: 0, penalty: 0, modifiers: []},
  ]
  const item = {id: 'faca', nome: 'Faca', subgrupo: 'corpo_a_corpo_leve', dano: '1d4', critico: '19/x3', tipo_dano: 'C'}
  const snapshot = officialItemSnapshot({id: 'faca', name: 'Faca', section: 'Armas', data: item}, sheet.rules)
  const instance = {
    id: instanceId,
    data: {
      schema_version: 1,
      snapshot,
      quantity: 1,
      equipped: true,
      state: {},
      modifications: [],
      curses: [],
      adjustments: [],
      notes: '',
    },
  }
  const prior = {
    actor_id: actor,
    character_id: character,
    campaign_character_id: null,
    campaign_id: null,
    action_type: 'attack',
    result: {details: {attack: `weapon:${instanceId}`, revision: 1, critical: {isCritical: true}}},
  }
  const writes = []
  const admin = {
    auth: {getUser: async () => ({data: {user: {id: actor}}})},
    from: table => {
      const query = {
        select() {
          return this
        },
        eq(field, value) {
          if (field === 'id') this.id = value
          return this
        },
        single: async () => ({
          data:
            table === 'managed_accounts'
              ? {active: true, must_change_password: false, role: 'player'}
              : {id: character, owner_id: actor, revision: 1, sheet_data: sheet},
        }),
        maybeSingle: async () => ({data: table === 'dice_rolls' && query.id === sourceId ? prior : null}),
        limit: async () => ({data: [instance]}),
      }
      return query
    },
    rpc: async (name, params) => {
      writes.push(params)
      return {data: {id: crypto.randomUUID(), result: params.p_result}}
    },
  }
  const handle = createDiceHandler({admin, allowedOrigins: ['https://mesa.test']})
  const request = body =>
    new Request('https://mesa.test', {
      method: 'POST',
      headers: {authorization: 'Bearer token', origin: 'https://mesa.test'},
      body: JSON.stringify({command_id: crypto.randomUUID(), character_id: character, visibility: 'personal', ...body}),
    })
  const attack = await handle(request({type: 'attack', attack_id: `weapon:${instanceId}`, skill_id: 'luta'}))
  assert.equal(attack.status, 200)
  assert.deepEqual((await attack.json()).result.details.critical.threshold, 19)
  const damage = await handle(
    request({type: 'damage', attack_id: `weapon:${instanceId}`, critical_attack_roll_id: sourceId})
  )
  assert.equal(damage.status, 200)
  assert.equal((await damage.json()).result.expression[0].count, 3)
  assert.equal(writes[1].p_critical_source, sourceId)
  const foreign = await handle(request({type: 'damage', attack_id: 'weapon:00000000-0000-4000-8000-000000000099'}))
  assert.equal(foreign.status, 422)
})
