import test from 'node:test'
import assert from 'node:assert/strict'
import {createDiceHandler} from '../supabase/functions/dice-roll/handler.js'
import {blankCreature} from '../src/domain/rules/creature-sheet.js'
import {
  creatureAttackPlan,
  creatureAttributePlan,
  creatureCritical,
  creatureDamagePlan,
  creatureSkillPlan,
} from '../src/domain/rules/creature-rolls.js'
import {rollSignature} from '../src/domain/dice/tray.js'
import {createDiceTray} from '../src/lib/dice-tray.js'
import {rollHighlight} from '../src/domain/dice/highlight.js'

const uid = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0')
const actor = uid(1),
  campaign = uid(20),
  threat = uid(30),
  claws = uid(50)

function lab(faces, attack = {}) {
  const doc = {...blankCreature(), name: 'Ameaça'}
  doc.attributes.agi = 2
  doc.tests.Iniciativa = {dice: null, sides: 20, bonus: 5, modifier: -1, attribute: 'agi', extraDice: 1}
  doc.attacks = [
    {
      ...{id: claws, name: 'Garras Estalantes', type: 'Corte', range: 'Curto', dice: 4, sides: 20, bonus: 5},
      ...{modifier: 0, attribute: '', extraDice: 0, damage: '5d4+3', critical: '19/x2'},
      ...attack,
    },
  ]
  const row = {
    ...{id: threat, campaign_id: campaign, owner_id: null, kind: 'creature', name: 'Ameaça', revision: 4},
    sheet_data: {modules: {creature_v1: doc}},
  }
  const saved = [],
    queue = [...faces]
  const handle = createDiceHandler({
    die: sides => Math.min(sides, queue.shift() ?? 1),
    loadContext: async params => ({
      data: {
        account: {active: true, must_change_password: false, role: 'master'},
        campaign: {owner_id: actor},
        campaignCharacter: row,
        prior: null,
        critical: saved.find(item => item.id === params.p_critical_source) ?? null,
      },
    }),
    admin: {
      auth: {getUser: async () => ({data: {user: {id: actor}}})},
      rpc: async (_, p) => {
        saved.push({
          ...{id: uid(90 + saved.length), command_id: p.p_command, actor_id: p.p_actor, character_id: p.p_personal},
          ...{campaign_character_id: p.p_campaign_character, campaign_id: p.p_campaign, action_type: p.p_type},
          result: p.p_result,
        })
        return {data: saved.at(-1)}
      },
    },
  })
  const target = {campaign_id: campaign, campaign_character_id: threat, visibility: 'master'}
  const send = async body => {
    const response = await handle(
      new Request('https://mesa.test', {
        method: 'POST',
        headers: {authorization: 'Bearer x'},
        body: JSON.stringify({command_id: crypto.randomUUID(), ...target, ...body}),
      })
    )
    return {status: response.status, data: await response.json()}
  }
  return {doc, row, saved, send, target}
}
const attack = {type: 'attack', attack_id: claws, expected_revision: 4}
const damage = {type: 'damage', attack_id: claws, expected_revision: 4}

test('margem de crítico escrita à mão', () => {
  const read = text => Object.values(creatureCritical(text)).join('/x')
  for (const [text, want] of [
    ['19/x2', '19/x2'],
    ['17/x2', '17/x2'],
    ['19-20/x3', '19/x3'],
    ['20/3', '20/x3'],
    ['18 / ×4', '18/x4'],
    ['19x3', '19/x3'],
    ['9/x2', '9/x2'],
    ['x3', '20/x3'],
    ['3x', '20/x3'],
    ['18', '18/x2'],
    ['', '20/x2'],
    ['—', '20/x2'],
    ['19/x2 + 2d6', '19/x2'],
    ['2d6 extra', '20/x2'],
  ])
    assert.equal(read(text), want, text)
  assert.equal(creatureCritical('Não tem'), null)
})

test('19 na margem 19/x2 é crítico, como no caso das Garras Estalantes', async () => {
  const {send} = lab([19, 19, 16, 5])
  const {data} = await send(attack)
  assert.equal(data.result.total, 24)
  assert.deepEqual(data.result.details.critical, {natural: 19, threshold: 19, multiplier: 2, isCritical: true})
  assert.equal(rollHighlight(data.result), 'critical')
})

test('abaixo da margem não é crítico; dado que não é d20 nunca é', async () => {
  assert.equal((await lab([18, 2, 2, 2]).send(attack)).data.result.details.critical.isCritical, false)
  const other = await lab([30, 2, 2, 2], {sides: 100}).send(attack)
  assert.equal(other.data.result.details.critical, undefined)
})

test('o crítico dobra os dados de dano, não o bônus, e só vale com o acerto crítico', async () => {
  const {send, row} = lab([19, 1, 1, 1])
  const hit = (await send(attack)).data
  const plain = (await send(damage)).data.result
  assert.deepEqual([plain.dice.length, plain.bonus, plain.numbers, plain.details.critical], [5, 0, [3], null])
  const strong = (await send({...damage, critical_attack_roll_id: hit.id})).data.result
  assert.deepEqual([strong.dice.length, strong.numbers, strong.details.critical.multiplier], [10, [3], 2])
  assert.equal((await send({...damage, critical_attack_roll_id: uid(999)})).status, 422)
  row.revision = 5
  const stale = await send({...damage, expected_revision: 5, critical_attack_roll_id: hit.id})
  assert.equal(stale.status, 422)
})

test('acerto comum não libera dano crítico', async () => {
  const {send} = lab([5, 5, 5, 5])
  const hit = (await send(attack)).data
  assert.equal((await send({...damage, critical_attack_roll_id: hit.id})).status, 422)
})

test('prévia e servidor concordam em cada botão; prévia velha volta 409 com os dados novos', async () => {
  const {doc, row, saved, send} = lab([])
  const check = async (plan, body) => {
    const {status, data} = await send({...body, expected_dice: rollSignature(plan.groups)})
    assert.equal(status, 200, JSON.stringify(data))
  }
  await check(creatureAttributePlan(doc, 'agi'), {type: 'attribute', attribute_id: 'agi'})
  await check(creatureSkillPlan(doc, 'Iniciativa'), {type: 'skill', skill_id: 'Iniciativa'})
  await check(creatureAttackPlan(doc, claws), {type: 'attack', attack_id: claws})
  await check(creatureDamagePlan(doc, claws), {type: 'damage', attack_id: claws})
  const before = creatureDamagePlan(doc, claws),
    count = saved.length
  row.sheet_data.modules.creature_v1.attacks[0].damage = '6d4+3'
  const {status, data} = await send({
    ...{type: 'damage', attack_id: claws},
    expected_dice: rollSignature(before.groups),
  })
  assert.deepEqual([status, data.code, data.groups[0].terms[0].count, saved.length], [409, 'dice_changed', 6, count])
  assert.equal((await send({type: 'attack', attack_id: claws})).status, 409, 'sem prévia nem revisão')
})

test('na bandeja do mestre: atacar, crítico, e os dados do dano crítico já vêm prontos', async () => {
  const {doc, send, saved, target} = lab([19, 19, 16, 5])
  const tray = createDiceTray({
    transport: async body => {
      const {status, data} = await send(body)
      if (status !== 200) throw Object.assign(Error(data.error), {status})
      return data
    },
    later: () => 0,
    cancelLater: () => {},
  })
  const wait = async phase => {
    for (let n = 0; n < 50 && tray.state.phase !== phase; n++) await new Promise(done => setTimeout(done, 2))
    assert.equal(tray.state.phase, phase, tray.state.notice)
  }
  tray.prepare({
    key: 'garras',
    title: 'Atacar com Garras',
    checked: true,
    plan: creatureAttackPlan(doc, claws),
    body: () => ({type: 'attack', attack_id: claws, ...target}),
    follow: {name: 'Garras', body: {type: 'damage', attack_id: claws, ...target}},
  })
  assert.equal(saved.length, 0)
  tray.throw()
  await wait('moving')
  tray.landed()
  assert.equal(tray.damage().critical, true)
  tray.prepareDamage()
  assert.equal(tray.state.dice.length, 10)
  tray.throw()
  await wait('moving')
  tray.landed()
  assert.equal(saved[1].result.details.critical.sourceRollId, saved[0].id)
})
