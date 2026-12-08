import test from 'node:test'
import assert from 'node:assert/strict'
import {basicSkills, emptySheet} from '../src/domain/character-sheet.js'
import {blankCreature} from '../src/domain/rules/creature-sheet.js'
import {orderInitiatives, patchEncounterCard, participantCards} from '../src/lib/encounters.js'
import {createDiceHandler} from '../supabase/functions/dice-roll/handler.js'

const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const actor = id(1),
  character = id(2),
  campaign = id(3),
  creatureId = id(4)

test('testes puros usam o pool autorizado sem bônus de perícias ou expressão do cliente', async () => {
  const sheet = emptySheet()
  sheet.skills = basicSkills()
  const initiative = sheet.skills.find(skill => skill.id === 'iniciativa')
  initiative.training = 'expert'
  initiative.bonus = 15
  const row = {id: character, name: 'Agente', owner_id: actor, revision: 1, sheet_data: sheet}
  const creature = blankCreature()
  creature.name = 'Ameaça'
  creature.attributes.agi = 100
  const threat = {
    id: creatureId,
    campaign_id: campaign,
    kind: 'creature',
    name: creature.name,
    revision: 3,
    sheet_data: {modules: {creature_v1: creature}},
  }
  let saved,
    dice = [],
    index = 0
  const receipts = new Map()
  const admin = {
    auth: {getUser: async () => ({data: {user: {id: actor}}})},
    rpc: async (name, params) => {
      assert.equal(name, 'record_dice_roll_v2')
      saved = params
      const receipt = {
        id: crypto.randomUUID(),
        request_hash: params.p_hash,
        action_type: params.p_type,
        result: params.p_result,
      }
      receipts.set(params.p_command, receipt)
      return {data: receipt}
    },
  }
  const handler = createDiceHandler({
    admin,
    die: () => dice[index++ % dice.length],
    loadContext: async params => ({
      data: {
        account: {active: true, role: 'master'},
        prior: receipts.get(params.p_command),
        campaign: {owner_id: actor},
        link: true,
        personal: row,
        campaignCharacter: threat,
        instances: [],
      },
    }),
  })
  const request = body =>
    handler(
      new Request('https://mesa.test', {
        method: 'POST',
        headers: {authorization: 'Bearer fixture'},
        body: JSON.stringify({
          command_id: crypto.randomUUID(),
          type: 'attribute',
          character_id: character,
          attribute_id: 'agility',
          visibility: 'personal',
          ...body,
        }),
      })
    )
  for (let value = 0; value <= 5; value++) {
    index = 0
    dice = [6, 15, 3, 13, 20]
    sheet.attributes.agility = {base: value, modifiers: []}
    const response = await request({})
    assert.equal(response.status, 200)
    const roll = await response.json(),
      count = value || 2
    assert.equal(roll.action_type, 'attribute')
    assert.equal(roll.result.name, 'Agente · Teste puro de Agilidade')
    assert.equal(roll.result.expression[0].count, count)
    assert.equal(roll.result.bonus, 0)
    assert.equal(roll.result.total, value === 0 ? 6 : Math.max(...dice.slice(0, count)))
    assert.equal(roll.result.dice.filter(die => die.selected).length, 1)
  }
  index = 0
  dice = [9, 20]
  const attempt = {
    command_id: id(50),
    character_id: undefined,
    campaign_character_id: creatureId,
    campaign_id: campaign,
    expected_revision: 3,
    attribute_id: 'agi',
    visibility: 'master',
  }
  const response = await request(attempt)
  assert.equal(response.status, 200)
  const first = await response.json()
  assert.equal(first.result.dice.length, 100)
  assert.equal(first.result.total, 20)
  assert.equal(saved.p_visibility, 'master')
  assert.equal((await (await request(attempt)).json()).id, first.id)
  assert.equal(index, 100)
  assert.equal((await request({...attempt, command_id: id(51), visibility: 'campaign'})).status, 200)
  assert.equal(saved.p_visibility, 'campaign')
  assert.equal((await request({expression: '1d20'})).status, 400)
  assert.equal((await request({skill_id: 'iniciativa'})).status, 400)
  assert.equal((await request({attribute_id: 'desconhecido'})).status, 422)
})

test('ordem mantém a preferência nos empates e patches só mudam o cartão da revisão recebida', () => {
  const a = {
    id: id(11),
    player_link_id: id(20),
    initiative_total: 28,
    turn_order: 1,
    card_revision: 1,
    card: {name: 'A', pv_current: 5},
  }
  const b = {id: id(12), initiative_total: 28, turn_order: 2, card_revision: 2, card: {name: 'B', pv_current: 9}}
  const c = {id: id(13), initiative_total: null, card_revision: 0, card: {name: 'C'}}
  const encounter = {id: id(5), participants: [c, b, a]}
  assert.deepEqual(
    orderInitiatives(encounter.participants).map(item => item.id),
    [a.id, b.id, c.id]
  )
  assert.deepEqual(
    orderInitiatives(encounter.participants, {}, [b.id, a.id]).map(item => item.id),
    [b.id, a.id, c.id]
  )
  assert.deepEqual(
    orderInitiatives(encounter.participants, {[a.id]: -2, [c.id]: 40}).map(item => item.id),
    [c.id, b.id, a.id]
  )
  const event = {encounter_id: encounter.id, participant_id: b.id, revision: 3, card: {name: 'B', pv_current: 2}}
  const updated = patchEncounterCard(encounter, event)
  assert.equal(updated.participants[1].card.pv_current, 2)
  assert.equal(updated.participants[2], a)
  assert.equal(patchEncounterCard(updated, {...event, revision: 2}), updated)
  assert.equal(patchEncounterCard(updated, {...event, encounter_id: id(9)}), updated)
  assert.equal(participantCards(updated, [{link_id: id(20), pv_current: 3}])[2].card.pv_current, 3)
  const hidden = {name: 'B', portrait_asset_id: id(30), statuses_visible: false}
  const revoked = patchEncounterCard(updated, {...event, revision: 4, card: hidden})
  assert.deepEqual(revoked.participants[1].card, hidden)
  assert.equal(patchEncounterCard(revoked, event), revoked)
})
