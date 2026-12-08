import test from 'node:test'
import assert from 'node:assert/strict'
import {createDiceHandler} from '../supabase/functions/dice-roll/handler.js'
import {emptySheet, basicSkills} from '../src/domain/character-sheet.js'
import {officialItemSnapshot} from '../src/domain/rules/official-item.js'

const actor = '00000000-0000-4000-8000-000000000001'
const character = '00000000-0000-4000-8000-000000000002'
const campaign = '00000000-0000-4000-8000-000000000003'
const instanceId = '00000000-0000-4000-8000-000000000004'
function fixture({
  id = 'katana',
  critical = '19/x3',
  damage = '1d10+3',
  group = 'corpo_a_corpo_duas_maos',
  power = false,
  origin = null,
} = {}) {
  const sheet = emptySheet()
  sheet.attributes.strength = {base: 1, modifiers: []}
  sheet.attributes.agility = {base: 1, modifiers: []}
  sheet.skills = basicSkills()
  if (power) sheet.modules.official_ability_choices_v1 = {power: 'combatente_poder_golpe_pesado'}
  if (origin) sheet.identity.origin = {id: `official_${origin}`, version: 'ordem-origins-v1', label: origin}
  const data = {id, nome: id, subgrupo: group, dano: damage, critico: critical, tipo_dano: 'C'}
  const snapshot = officialItemSnapshot({id, name: id, section: 'Armas', data}, sheet.rules)
  const item = {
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
  return {sheet, items: [item]}
}
function backend({
  sheet,
  items,
  scope = 'personal',
  user = actor,
  owner = actor,
  sequence = [20, 4, 5, 6, 7, 8, 9],
  failOnce = false,
}) {
  const saved = new Map(),
    calls = []
  let index = 0,
    networkFailure = failOnce
  const die = sides => Math.min(sides, sequence[index++] ?? 1)
  const admin = {
    auth: {getUser: async () => ({data: {user: {id: user}}})},
    from: table => {
      const query = {
        select() {
          return this
        },
        eq(field, value) {
          if (field === 'command_id') this.command = value
          if (field === 'id') this.id = value
          return this
        },
        single: async () => ({
          data:
            table === 'managed_accounts'
              ? {
                  active: true,
                  must_change_password: false,
                  role: scope === 'campaign' && user === actor ? 'master' : 'player',
                }
              : table === 'campaigns'
                ? {owner_id: actor}
                : {
                    id: character,
                    owner_id: owner,
                    campaign_id: campaign,
                    revision: 1,
                    name: 'Agente',
                    sheet_data: sheet,
                  },
        }),
        maybeSingle: async function () {
          return {data: table === 'dice_rolls' ? (saved.get(this.command) ?? null) : {user_id: user}}
        },
        limit: async () => ({data: items}),
      }
      return query
    },
    rpc: async (name, args) => {
      assert.equal(name, 'record_dice_roll_v2')
      calls.push(args)
      const row = {
        id: crypto.randomUUID(),
        actor_id: user,
        command_id: args.p_command,
        request_hash: args.p_hash,
        action_type: args.p_type,
        created_at: '2026-11-11T12:00:00Z',
        result: args.p_result,
      }
      saved.set(args.p_command, row)
      if (networkFailure) {
        networkFailure = false
        return {data: null, error: {message: 'rede'}}
      }
      return {data: row}
    },
  }
  return {handle: createDiceHandler({admin, allowedOrigins: ['https://mesa.test'], die}), saved, calls}
}
const request = (command, scope = 'personal', extra = {}) =>
  new Request('https://mesa.test', {
    method: 'POST',
    headers: {authorization: 'Bearer token', origin: 'https://mesa.test'},
    body: JSON.stringify({
      command_id: command,
      type: 'attack',
      include_damage: true,
      [scope === 'campaign' ? 'campaign_character_id' : 'character_id']: character,
      campaign_id: scope === 'campaign' ? campaign : undefined,
      visibility: scope,
      attack_id: `weapon:${instanceId}`,
      skill_id: 'luta',
      ...extra,
    }),
  })

test('ataque e dano críticos são um único registro; bônus fixo não multiplica', async () => {
  const {sheet, items} = fixture(),
    server = backend({sheet, items})
  const command = crypto.randomUUID(),
    response = await server.handle(request(command))
  assert.equal(response.status, 200, await response.clone().text())
  const result = (await response.json()).result
  assert.equal(result.type, 'attack_action')
  assert.equal(result.details.critical.natural, 20)
  assert.equal(result.details.critical.automaticCritical, true)
  assert.equal(result.details.critical.isCritical, undefined) // não pode ser consumido de novo pelo fluxo antigo
  assert.equal(result.details.damageRoll.expression[0].count, 3)
  assert.equal(result.details.damageRoll.numbers[0], 4) // 3 fixos da arma + 1 de Força, uma vez
  assert.equal(result.details.damageRoll.total, 19)
  assert.equal(server.calls.length, 1)
  assert.equal(server.saved.size, 1)
  assert.equal(server.calls[0].p_critical_source, null)
  assert.equal((await server.handle(request(command))).status, 200)
  assert.equal(server.calls.length, 1)
})

test('crítico usa o dado natural, margem da arma e Golpe Pesado', async () => {
  const {sheet, items} = fixture({critical: '18/x2', power: true}),
    server = backend({sheet, items, sequence: [18, 3, 4, 5, 6]})
  const result = (await (await server.handle(request(crypto.randomUUID()))).json()).result
  assert.equal(result.details.critical.natural, 18)
  assert.equal(result.details.critical.threshold, 18)
  assert.equal(result.details.damageRoll.expression[0].count, 4)
  assert.equal(result.details.damageRoll.numbers[0], 4)
  assert.equal(result.details.damageRoll.total, 22)
  const normal = backend({sheet, items, sequence: [17, 3, 4]})
  const normalResult = (await (await normal.handle(request(crypto.randomUUID()))).json()).result
  assert.equal(normalResult.details.critical.automaticCritical, false)
  assert.equal(normalResult.details.damageRoll.expression[0].count, 2)
})

test('origem e arma equipada entram no dano confirmado pelo servidor', async () => {
  const melee = fixture({origin: 'lutador'}),
    server = backend(melee)
  const result = (await (await server.handle(request(crypto.randomUUID()))).json()).result
  assert.equal(result.details.damageRoll.bonus, 2)
  assert.equal(result.details.damageRoll.numbers[0], 4)
  const ranged = fixture({id: 'pistola', group: 'fogo_leve', damage: '1d12', origin: 'militar'})
  const gun = backend(ranged)
  const shot = (await (await gun.handle(request(crypto.randomUUID(), 'personal', {skill_id: 'pontaria'}))).json())
    .result
  assert.equal(shot.details.damageRoll.numbers[0], 2)
  assert.equal(shot.details.damageRoll.expression[0].sides, 12)
})

test('perícia recebe bônus de acessório equipado no resultado confirmado', async () => {
  const {sheet, items} = fixture()
  sheet.attributes.intellect = {base: 1, modifiers: []}
  const data = {id: 'utensilio', nome: 'Utensílio', bonus_pericia: 2}
  const snapshot = officialItemSnapshot({id: 'utensilio', name: 'Utensílio', section: 'Geral', data}, sheet.rules)
  items.push({
    id: crypto.randomUUID(),
    data: {
      schema_version: 1,
      snapshot,
      quantity: 1,
      equipped: true,
      state: {choice_pericia: 'Investigação', in_hand: true},
      modifications: [],
      curses: [],
      adjustments: [],
      notes: '',
    },
  })
  const server = backend({sheet, items, sequence: [12]})
  const response = await server.handle(
    request(crypto.randomUUID(), 'personal', {
      type: 'skill',
      include_damage: undefined,
      attack_id: undefined,
      skill_id: 'investigacao',
    })
  )
  assert.equal(response.status, 200, await response.clone().text())
  const result = (await response.json()).result
  assert.equal(result.dice[0].value, 12)
  assert.equal(result.total, 14)
  assert.equal(server.calls.length, 1)
})

test('desarmado e dano avulso continuam disponíveis', async () => {
  const {sheet, items} = fixture(),
    server = backend({sheet, items, sequence: [20, 2, 3]})
  const unarmed = await server.handle(request(crypto.randomUUID(), 'personal', {attack_id: 'unarmed'}))
  assert.equal(unarmed.status, 200)
  assert.equal((await unarmed.json()).result.details.damageRoll.expression[0].count, 2)
  const standalone = await server.handle(
    request(crypto.randomUUID(), 'personal', {type: 'damage', include_damage: undefined})
  )
  assert.equal(standalone.status, 200)
  assert.equal((await standalone.json()).result.type, 'damage')
})

test('falha de rede depois da gravação permite recuperar o mesmo comando', async () => {
  const {sheet, items} = fixture(),
    server = backend({sheet, items, failOnce: true})
  const command = crypto.randomUUID()
  assert.equal((await server.handle(request(command))).status, 503)
  const recovered = await server.handle(request(command))
  assert.equal(recovered.status, 200)
  assert.equal(server.calls.length, 1)
  assert.equal(server.saved.size, 1)
  assert.equal((await server.handle(request(command, 'personal', {attack_id: 'unarmed'}))).status, 409)
})

test('campanha usa a instância autorizada e jogador alheio é recusado', async () => {
  const {sheet, items} = fixture(),
    master = backend({sheet, items, scope: 'campaign'})
  const result = await master.handle(request(crypto.randomUUID(), 'campaign'))
  assert.equal(result.status, 200)
  assert.equal(master.calls[0].p_campaign_character, character)
  assert.equal(master.calls[0].p_campaign, campaign)
  const player = '00000000-0000-4000-8000-000000000005'
  const member = backend({sheet, items, scope: 'campaign', user: player, owner: player})
  assert.equal((await member.handle(request(crypto.randomUUID(), 'campaign'))).status, 200)
  const outsider = backend({sheet, items, scope: 'campaign', user: player})
  assert.equal((await outsider.handle(request(crypto.randomUUID(), 'campaign'))).status, 403)
  const foreign = backend({sheet, items, user: '00000000-0000-4000-8000-000000000099'})
  assert.equal((await foreign.handle(request(crypto.randomUUID()))).status, 403)
})

test('campos extras e tentativa de dano combinado fora do ataque são recusados', async () => {
  const {sheet, items} = fixture(),
    server = backend({sheet, items})
  assert.equal((await server.handle(request(crypto.randomUUID(), 'personal', {type: 'damage'}))).status, 400)
  assert.equal((await server.handle(request(crypto.randomUUID(), 'personal', {total: 999}))).status, 400)
  assert.equal(server.calls.length, 0)
})
