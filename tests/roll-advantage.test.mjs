import test from 'node:test'
import assert from 'node:assert/strict'
import {emptySheet} from '../src/domain/character-sheet.js'
import {validateDocument} from '../src/domain/contracts.js'
import {advantagedAttribute, rollAdvantage, sheetSkillProfile} from '../src/domain/rules/test-profile.js'
import {effectiveAttribute} from '../src/domain/rules/character-calculations.js'
import {createDiceHandler} from '../supabase/functions/dice-roll/handler.js'

const luta = {id: 'luta', name: 'Luta', attribute: 'strength', training: 'trained', bonus: 0, penalty: 0, modifiers: []}
function sheetWith(strength, advantage) {
  const sheet = emptySheet()
  sheet.attributes.strength = {base: strength, modifiers: []}
  sheet.skills = [structuredClone(luta)]
  if (advantage !== undefined) sheet.modules.roll_advantage_v1 = {value: advantage}
  return sheet
}

test('vantagens: leitura tolerante e limites', () => {
  assert.equal(rollAdvantage(emptySheet()), 0)
  assert.equal(rollAdvantage(sheetWith(2, -1)), -1)
  assert.equal(rollAdvantage(sheetWith(2, 99)), 20)
  assert.equal(rollAdvantage(sheetWith(2, 1.5)), 0)
  assert.equal(rollAdvantage(sheetWith(2, '3')), 0)
  assert.equal(advantagedAttribute(3, -1), 2)
  assert.equal(advantagedAttribute(1, -3), 0)
  assert.equal(advantagedAttribute(0, 2), 2)
  assert.equal(advantagedAttribute(19, 5), 20)
  assert.equal(advantagedAttribute(null, 2), null)
  assert.equal(validateDocument('sheet', sheetWith(2, -3)), true)
})

test('vantagens mudam só a quantidade de d20 da rolagem, não o atributo', () => {
  const sheet = sheetWith(3, -1)
  const profile = sheetSkillProfile(sheet, sheet.skills[0], [], [])
  assert.equal(profile.expression[0].count, 2)
  assert.equal(profile.selection, 'highest')
  assert.equal(profile.attribute, 2)
  assert.equal(profile.baseAttribute, 3)
  assert.equal(profile.advantage, -1)
  assert.equal(effectiveAttribute(sheet, 'strength', []), 3)

  const plus = sheetWith(2, 2)
  assert.equal(sheetSkillProfile(plus, plus.skills[0], [], []).expression[0].count, 4)

  const normal = sheetWith(2)
  const base = sheetSkillProfile(normal, normal.skills[0], [], [])
  assert.equal(base.expression[0].count, 2)
  assert.equal(base.advantage, 0)
})

test('atributo + vantagens em 0 ou menos rola 2d20 e fica com o menor', () => {
  for (const [strength, advantage] of [
    [1, -1],
    [1, -4],
    [0, -1],
  ]) {
    const sheet = sheetWith(strength, advantage)
    const profile = sheetSkillProfile(sheet, sheet.skills[0], [], [])
    assert.equal(profile.expression[0].count, 2)
    assert.equal(profile.selection, 'lowest')
    assert.equal(profile.attribute, 0)
  }
})

test('servidor aplica vantagens em perícias e testes puros e registra no resultado', async () => {
  const actor = '00000000-0000-4000-8000-000000000001',
    character = '00000000-0000-4000-8000-000000000002',
    campaign = '00000000-0000-4000-8000-000000000003'
  const sheet = sheetWith(3, -1)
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
  const saved = []
  const admin = {
    auth: {getUser: async () => ({data: {user: {id: actor}}})},
    from: () => {
      throw Error('Leitura REST redundante')
    },
    rpc: async (_name, params) => {
      saved.push(params.p_result)
      return {data: {id: crypto.randomUUID(), result: params.p_result}}
    },
  }
  const handle = createDiceHandler({admin, loadContext: async () => ({data: context}), die: () => 12})
  const request = extra =>
    new Request('https://mesa.test', {
      method: 'POST',
      headers: {authorization: 'Bearer token'},
      body: JSON.stringify({
        command_id: crypto.randomUUID(),
        character_id: character,
        campaign_id: campaign,
        visibility: 'campaign',
        ...extra,
      }),
    })
  assert.equal((await handle(request({type: 'skill', skill_id: 'luta'}))).status, 200)
  assert.equal(saved[0].dice.length, 2)
  assert.equal(saved[0].details.advantage, -1)
  assert.equal(saved[0].details.baseAttribute, 3)
  assert.equal(saved[0].details.attribute, 2)

  assert.equal((await handle(request({type: 'attribute', attribute_id: 'strength'}))).status, 200)
  assert.equal(saved[1].dice.length, 2)
  assert.equal(saved[1].selection, 'highest')
  assert.equal(saved[1].details.advantage, -1)

  sheet.modules.roll_advantage_v1 = {value: -5}
  assert.equal((await handle(request({type: 'attribute', attribute_id: 'strength'}))).status, 200)
  assert.equal(saved[2].dice.length, 2)
  assert.equal(saved[2].selection, 'lowest')

  delete sheet.modules.roll_advantage_v1
  assert.equal((await handle(request({type: 'skill', skill_id: 'luta'}))).status, 200)
  assert.equal(saved[3].dice.length, 3)
  assert.equal(saved[3].details.advantage, undefined)
})
