import test from 'node:test'
import {EQUIPMENT_STATE} from '../src/domain/rules/equipment-customization.js'
import assert from 'node:assert/strict'
import {createDiceHandler} from '../supabase/functions/dice-roll/handler.js'
import {basicSkills, emptySheet} from '../src/domain/character-sheet.js'
import {officialItemSnapshot} from '../src/domain/rules/official-item.js'
import {attackSkillId, combatAttacks} from '../src/domain/rules/combat-attacks.js'
import {attackPlan, attributePlan, damagePlan, expressionPlan, skillPlan} from '../src/domain/rules/roll-plan.js'
import {
  checkFree,
  diceOf,
  freeExpression,
  groupRange,
  matchDice,
  readExpression,
  rollSignature,
  termsText,
} from '../src/domain/dice/tray.js'

const uid = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0')
const actor = uid(1),
  character = uid(2),
  weaponId = uid(4)
const range = plan => plan.groups.map(group => Object.values(groupRange(group)))

function agent({
  attribute = 3,
  advantage,
  state = {},
  damage = '1d10',
  critical = '19/x2',
  group = 'corpo_a_corpo_duas_maos',
} = {}) {
  const sheet = emptySheet()
  sheet.skills = basicSkills()
  for (const key of ['strength', 'agility', 'presence', 'intellect', 'vigor'])
    sheet.attributes[key] = {base: attribute, modifiers: []}
  sheet.skills.find(skill => skill.id === 'percepcao').bonus = 5
  sheet.skills.find(skill => skill.id === 'luta').bonus = 5
  if (advantage) sheet.modules.roll_advantage_v1 = {value: advantage}
  const data = {id: 'katana', nome: 'Katana', subgrupo: group, dano: damage, critico: critical, tipo_dano: 'C'}
  const instances = [
    {
      id: weaponId,
      data: {
        schema_version: 1,
        snapshot: officialItemSnapshot({id: 'katana', name: 'Katana', section: 'Armas', data}, sheet.rules),
        quantity: 1,
        equipped: true,
        state,
        modifications: [],
        curses: [],
        adjustments: [],
        notes: '',
      },
    },
  ]
  return {sheet, instances}
}

// O servidor de verdade, com o banco trocado por dados em memória.
function server({sheet, instances, faces = []}) {
  const saved = new Map(),
    writes = []
  const queue = [...faces]
  const handle = createDiceHandler({
    die: sides => Math.min(sides, queue.shift() ?? 1),
    loadContext: async ({p_command}) => ({
      data: {
        account: {active: true, must_change_password: false, role: 'player'},
        prior: saved.get(p_command) ?? null,
        personal: {id: character, owner_id: actor, name: 'Agente', revision: 1, sheet_data: sheet},
        instances,
      },
    }),
    admin: {
      auth: {getUser: async () => ({data: {user: {id: actor}}})},
      rpc: async (name, args) => {
        writes.push(name)
        const row = {
          id: uid(90 + writes.length),
          command_id: args.p_command,
          request_hash: args.p_hash,
          result: args.p_result,
        }
        saved.set(args.p_command, row)
        return {data: row}
      },
    },
  })
  const roll = async (body, command = crypto.randomUUID()) => {
    const response = await handle(
      new Request('https://mesa.test', {
        method: 'POST',
        headers: {authorization: 'Bearer x'},
        body: JSON.stringify({command_id: command, visibility: 'personal', character_id: character, ...body}),
      })
    )
    return {status: response.status, data: await response.json()}
  }
  return {roll, writes}
}
const executed = ({result}) => [
  {terms: result.expression, selection: result.selection, bonus: result.bonus},
  ...(result.details.damageRoll
    ? [
        {
          terms: result.details.damageRoll.expression,
          selection: result.details.damageRoll.selection,
          bonus: result.details.damageRoll.bonus,
        },
      ]
    : []),
]

test('a prévia de toda perícia e todo atributo é a mesma conta do servidor', async () => {
  for (const attribute of [0, 1, 2, 3, 5])
    for (const advantage of [0, 2, -1, -4]) {
      const fixture = agent({attribute, advantage}),
        {roll} = server(fixture)
      for (const key of ['strength', 'agility', 'presence', 'intellect', 'vigor']) {
        const plan = attributePlan(fixture.sheet, fixture.instances, key)
        const {status, data} = await roll({
          type: 'attribute',
          attribute_id: key,
          expected_dice: rollSignature(plan.groups),
        })
        assert.equal(status, 200, data.error)
        assert.equal(rollSignature(executed(data)), rollSignature(plan.groups))
      }
      for (const skill of fixture.sheet.skills) {
        const plan = skillPlan(fixture.sheet, fixture.instances, skill.id)
        const {status, data} = await roll({
          type: 'skill',
          skill_id: skill.id,
          expected_dice: rollSignature(plan.groups),
        })
        assert.equal(status, 200, `${skill.id}: ${data.error}`)
        assert.equal(rollSignature(executed(data)), rollSignature(plan.groups))
      }
    }
})

test('a prévia de ataque e dano é a mesma conta do servidor, sem crítico', async () => {
  const upgrades = (...ids) => ({
    [EQUIPMENT_STATE]: JSON.stringify({upgrades: ids.map(id => ({id: `modification-weapon-${id}`}))}),
  })
  const [improved] = attackPlan(...Object.values(agent({state: upgrades('certeira', 'cruel')})), `weapon:${weaponId}`, {
    skillId: 'luta',
  }).groups
  assert.equal(improved.bonus, 7, 'a modificação entra na prévia')
  const cases = [{}, {damage: '2d6+1'}, {attribute: 0}, {advantage: 3}, {state: upgrades('certeira', 'cruel')}]
  for (const options of cases) {
    const fixture = agent(options),
      {roll} = server(fixture)
    for (const attack of combatAttacks(fixture.sheet, fixture.instances)) {
      const skill = attackSkillId(fixture.sheet, attack)
      const plan = attackPlan(fixture.sheet, fixture.instances, attack.id, {skillId: skill})
      const hit = await roll({
        type: 'attack',
        include_damage: true,
        attack_id: attack.id,
        skill_id: skill,
        expected_dice: rollSignature(plan.groups),
      })
      assert.equal(hit.status, 200, hit.data.error)
      assert.equal(rollSignature(executed(hit.data)), rollSignature(plan.groups))
      const loose = damagePlan(fixture.sheet, fixture.instances, attack.id)
      const damage = await roll({type: 'damage', attack_id: attack.id, expected_dice: rollSignature(loose.groups)})
      assert.equal(damage.status, 200, damage.data.error)
      assert.equal(rollSignature(executed(damage.data)), rollSignature(loose.groups))
    }
  }
})

test('Percepção com 3, 9 e 18 dá 23; a soma livre das mesmas faces dá 30', async () => {
  const fixture = agent(),
    plan = skillPlan(fixture.sheet, fixture.instances, 'percepcao')
  assert.equal(termsText(plan.groups[0].terms), '3d20')
  assert.equal(plan.groups[0].selection, 'highest')
  assert.deepEqual(range(plan), [[6, 25]])
  const skill = await server({...fixture, faces: [3, 9, 18]}).roll({type: 'skill', skill_id: 'percepcao'})
  assert.equal(skill.data.result.total, 23)
  assert.deepEqual(
    skill.data.result.dice.map(die => die.selected),
    [false, false, true]
  )
  const free = await server({...fixture, faces: [3, 9, 18]}).roll({
    type: 'manual',
    expression: '3d20',
    character_id: undefined,
  })
  assert.equal(free.data.result.total, 30)
})

test('atributo zero prepara 2d20 e mantém o menor', async () => {
  const fixture = agent({attribute: 0}),
    plan = attributePlan(fixture.sheet, fixture.instances, 'presence')
  assert.equal(termsText(plan.groups[0].terms), '2d20')
  assert.equal(plan.groups[0].selection, 'lowest')
  const {data} = await server({...fixture, faces: [17, 4]}).roll({type: 'attribute', attribute_id: 'presence'})
  assert.equal(data.result.total, 4)
})

test('ficha alterada depois da prévia: recusa sem sortear, gravar ou gastar, e devolve os dados atuais', async () => {
  const seen = agent({attribute: 3}),
    now = agent({attribute: 2}),
    {roll, writes} = server(now)
  const plan = skillPlan(seen.sheet, seen.instances, 'percepcao')
  const refused = await roll({type: 'skill', skill_id: 'percepcao', expected_dice: rollSignature(plan.groups)})
  assert.equal(refused.status, 409)
  assert.equal(refused.data.code, 'dice_changed')
  assert.equal(termsText(refused.data.groups[0].terms), '2d20')
  assert.deepEqual(writes, [])
  const accepted = await roll({type: 'skill', skill_id: 'percepcao', expected_dice: rollSignature(refused.data.groups)})
  assert.equal(accepted.status, 200)
  assert.equal(writes.length, 1)
})

test('o cliente não escolhe faces nem manda prévia em rolagem que não a usa', async () => {
  const {roll, writes} = server(agent())
  assert.equal((await roll({type: 'skill', skill_id: 'percepcao', dice: [20, 20, 20]})).status, 400)
  assert.equal(
    (await roll({type: 'manual', expression: '1d20', character_id: undefined, expected_dice: 'x'})).status,
    400
  )
  assert.equal((await roll({type: 'skill', skill_id: 'percepcao', expected_dice: 7})).status, 400)
  assert.deepEqual(writes, [])
})

test('mesmo identificador repetido devolve o mesmo resultado, com um só registro', async () => {
  const fixture = agent(),
    {roll, writes} = server({...fixture, faces: [3, 9, 18, 1, 1, 1]}),
    command = crypto.randomUUID()
  const plan = skillPlan(fixture.sheet, fixture.instances, 'percepcao')
  const body = {type: 'skill', skill_id: 'percepcao', expected_dice: rollSignature(plan.groups)}
  const [first, second] = [await roll(body, command), await roll(body, command)]
  assert.deepEqual(second.data, first.data)
  assert.equal(writes.length, 1)
})

test('crítico: os dados extras do dano são separados dos que estavam na bandeja', async () => {
  const fixture = agent(),
    plan = attackPlan(fixture.sheet, fixture.instances, `weapon:${weaponId}`, {skillId: 'luta'})
  const {data} = await server({...fixture, faces: [2, 20, 7, 4, 9]}).roll({
    type: 'attack',
    include_damage: true,
    attack_id: `weapon:${weaponId}`,
    skill_id: 'luta',
    expected_dice: rollSignature(plan.groups),
  })
  assert.equal(data.result.details.critical.automaticCritical, true)
  const physical = diceOf(plan.groups)
  assert.deepEqual(
    physical.map(die => `${die.group}:d${die.sides}`),
    ['test:d20', 'test:d20', 'test:d20', 'damage:d10']
  )
  const {assigned, extras, missing} = matchDice(physical, data.result)
  assert.deepEqual(
    physical.map(die => assigned[die.id].value),
    [2, 20, 7, 4]
  )
  assert.deepEqual(
    extras.map(die => [die.group, die.sides, die.value]),
    [['damage', 10, 9]]
  )
  assert.deepEqual(missing, [])
})

test('rolagem livre: fórmula, faixa, leitura e limites do servidor', () => {
  assert.equal(freeExpression({20: 3}), '3d20')
  assert.equal(freeExpression({8: 1, 6: 2}, 3), '2d6+1d8+3')
  assert.equal(freeExpression({8: 1, 6: 0}, -2), '1d8-2')
  assert.deepEqual(range(expressionPlan('3d20')), [[3, 60]])
  assert.deepEqual(range(expressionPlan('2d6+1d8+3')), [[6, 23]])
  assert.deepEqual(readExpression('1d6 + 1d100 + 1d6 - 2'), {counts: {6: 2, 100: 1}, modifier: -2})
  assert.throws(() => readExpression('2d'))
  assert.throws(() => checkFree({6: 101}, 0))
  assert.throws(() => checkFree({6: 100, 8: 100, 10: 1}, 0))
  assert.throws(() => checkFree({6: 1}, 1_000_001))
  assert.doesNotThrow(() => checkFree({}, 0))
})
