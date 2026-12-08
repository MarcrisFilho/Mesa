import test from 'node:test'
import assert from 'node:assert/strict'
import {createDiceHandler} from '../supabase/functions/dice-roll/handler.js'
import {blankCreature} from '../src/domain/rules/creature-sheet.js'

const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const actor = id(1),
  campaign = id(20),
  creatureId = id(30)

function fixture(role = 'master') {
  const doc = blankCreature()
  doc.name = 'Ameaça'
  doc.attributes.agi = 4
  doc.tests.Iniciativa = {dice: null, sides: 20, bonus: 5, modifier: -1, attribute: 'agi', extraDice: 1}
  doc.attacks = [
    {
      id: id(50),
      name: 'Garras',
      type: 'corpo a corpo',
      range: 'curto',
      dice: 3,
      sides: 20,
      bonus: 2,
      modifier: 1,
      attribute: '',
      extraDice: 0,
      damage: '2d6+3',
      critical: '20/x2',
    },
  ]
  const row = {
    id: creatureId,
    campaign_id: campaign,
    owner_id: null,
    kind: 'creature',
    name: 'Ameaça',
    revision: 4,
    sheet_data: {modules: {creature_v1: doc}},
  }
  const writes = []
  const admin = {
    auth: {getUser: async () => ({data: {user: {id: actor}}})},
    from: table => {
      const query = {
        select() {
          return this
        },
        eq() {
          return this
        },
        single: async () => ({
          data:
            table === 'managed_accounts'
              ? {active: true, must_change_password: false, role}
              : table === 'campaigns'
                ? {owner_id: role === 'master' ? actor : id(2)}
                : row,
        }),
        maybeSingle: async () => ({data: table === 'campaign_members' ? {user_id: actor} : null}),
      }
      return query
    },
    rpc: async (_, params) => {
      writes.push(params)
      return {data: {id: id(90 + writes.length), result: params.p_result}}
    },
  }
  let index = 0
  const values = [3, 17, 8, 9, 4, 20]
  const handle = createDiceHandler({
    admin,
    allowedOrigins: ['https://mesa.test'],
    die: () => values[index++ % values.length],
  })
  const request = body =>
    new Request('https://mesa.test', {
      method: 'POST',
      headers: {authorization: 'Bearer token', origin: 'https://mesa.test'},
      body: JSON.stringify({
        command_id: crypto.randomUUID(),
        type: 'skill',
        campaign_id: campaign,
        campaign_character_id: creatureId,
        visibility: 'master',
        expected_revision: 4,
        ...body,
      }),
    })
  return {doc, row, writes, handle, request}
}

test('servidor relê perícia da ameaça, seleciona o maior d20 e mantém bônus separados', async () => {
  const {doc, writes, handle, request} = fixture()
  let response = await handle(request({skill_id: 'Iniciativa'}))
  assert.equal(response.status, 200)
  let roll = (await response.json()).result
  assert.equal(roll.total, 21)
  assert.equal(roll.dice.length, 5)
  assert.equal(roll.dice.filter(die => die.selected).length, 1)
  assert.deepEqual([roll.details.skillBase, roll.details.manual, roll.details.extraDice], [5, -1, 1])
  assert.equal(writes[0].p_campaign_character, creatureId)
  assert.equal(writes[0].p_revision, 4)
  doc.attributes.agi = 5
  response = await handle(request({skill_id: 'Iniciativa'}))
  assert.equal(response.status, 200)
  roll = (await response.json()).result
  assert.equal(roll.dice.length, 6)
  assert.equal(roll.details.skillBase, 5)
  assert.equal(roll.details.manual, -1)
})

test('servidor rejeita perícia ausente, fórmula forjada e acesso de jogador à ameaça', async () => {
  const {handle, request, writes} = fixture()
  assert.equal((await handle(request({skill_id: 'Desconhecida'}))).status, 422)
  assert.equal((await handle(request({skill_id: 'Iniciativa', expression: '99d20'}))).status, 400)
  assert.equal((await handle(request({skill_id: 'Iniciativa', expected_revision: 3}))).status, 409)
  assert.equal(writes.length, 0)
  const player = fixture('player')
  assert.equal((await player.handle(player.request({skill_id: 'Iniciativa'}))).status, 403)
  assert.equal(player.writes.length, 0)
})

test('ataque da ameaça seleciona um d20 e usa a configuração salva', async () => {
  const {handle, request, writes} = fixture()
  const response = await handle(request({type: 'attack', attack_id: id(50)}))
  assert.equal(response.status, 200)
  const roll = (await response.json()).result
  assert.equal(roll.dice.length, 3)
  assert.equal(roll.dice.filter(die => die.selected).length, 1)
  assert.equal(roll.total, 20)
  assert.equal(writes[0].p_type, 'attack')
})
