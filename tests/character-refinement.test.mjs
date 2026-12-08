import test from 'node:test'
import assert from 'node:assert/strict'
import {creationDraft, attributeBudget, finishCreation, creationErrors} from '../src/domain/character-creation.js'
import {adaptSheet, prepareSheetSave} from '../src/domain/character-sheet.js'
import {skillTotal, calculateResource, effectiveAttribute} from '../src/domain/rules/character-calculations.js'
import {rollSkill, randomD20} from '../src/domain/rules/skill-roll.js'
import {originEffects} from '../src/domain/rules/origin.js'
import {validateDocument} from '../src/domain/contracts.js'
import {persistCharacterCreation} from '../src/lib/character-repository.js'
function ready() {
  const d = creationDraft('Jogador de teste'),
    s = d.sheet_data
  d.name = 'Fixture conectada'
  s.attributes.agility.base = 3
  s.attributes.vigor.base = 3
  s.identity.class = {id: 'combatente', label: 'Combatente', version: 'manual-1'}
  s.identity.origin = {id: 'custom-origin', label: 'Origem de teste', version: 'mesa-origin-v1'}
  Object.assign(s.modules.origin_v1, {
    description: 'Descrição de teste',
    ability: 'Habilidade anotada',
    skill_1: 'acrobacia',
    skill_2: 'pontaria',
  })
  Object.assign(s.modules.initial_training_v1, {
    combat_style: 'luta',
    combat_resistance: 'fortitude',
    free_skills: JSON.stringify(['sobrevivencia', 'tatica']),
  })
  return d
}
const effect = (patch = {}) => ({
  id: 'fixture-effect',
  kind: 'skill',
  target: 'acrobacia',
  value: 2,
  context: '',
  ...patch,
})
test('Creation budget: starts at 1, four points, at most one zero and maximum 3', () => {
  const s = creationDraft().sheet_data
  assert.equal(attributeBudget(s).remaining, 4)
  assert.equal(attributeBudget(s).complete, false)
  s.attributes.agility.base = 0
  assert.equal(attributeBudget(s).remaining, 5)
  s.attributes.strength.base = 0
  assert.equal(attributeBudget(s).valid, false)
  s.attributes.strength.base = 1
  s.modules.creation_v1.allow_zero = false
  assert.equal(attributeBudget(s).valid, false)
  s.attributes.agility.base = 4
  assert.equal(attributeBudget(s).valid, false)
  assert.equal(attributeBudget(ready().sheet_data).complete, true)
})
test('Connected creation produces a valid v1 document, full initial resources and narrative', () => {
  const d = ready(),
    saved = finishCreation(d),
    s = saved.sheet_data
  assert.ok(validateDocument('sheet', s))
  assert.equal(s.resources.pv.max, 23)
  assert.equal(s.resources.pv.current, 23)
  assert.equal(s.resources.pe.current, 3)
  assert.equal(s.resources.sanidade.current, 12)
  assert.equal(s.modules.narrative_v1.player, 'Jogador de teste')
  assert.equal(
    skillTotal(
      s,
      s.skills.find(x => x.id === 'acrobacia')
    ).total,
    5
  )
  assert.deepEqual(adaptSheet(JSON.parse(JSON.stringify(s))).sheet, s)
  assert.equal(d.sheet_data.resources.pv.current, null)
})
test('Convite e biblioteca persistem a mesma ficha completa e conferem tentativas sem reinserir', async () => {
  const draft = finishCreation(ready())
  draft.sheet_data.modules.creation_v1.request_id = 'pedido-1'
  const inserted = [],
    lookups = []
  const client = {
    from: table => {
      assert.equal(table, 'characters')
      return {
        insert: payload => {
          inserted.push(payload)
          return {select: () => ({single: async () => ({data: {id: 'ficha-1'}})})}
        },
        select: () => ({
          eq: (column, value) => {
            assert.equal(column, 'owner_id')
            assert.equal(value, 'jogador-1')
            return {
              contains: (field, query) => {
                lookups.push({field, query})
                return {maybeSingle: async () => ({data: {id: 'ficha-1'}})}
              },
            }
          },
        }),
      }
    },
  }
  assert.equal(await persistCharacterCreation(client, 'jogador-1', draft), 'ficha-1')
  assert.equal(inserted.length, 1)
  assert.ok(validateDocument('sheet', inserted[0].sheet_data))
  assert.equal(inserted[0].sheet_data.resources.pv.current, 23)
  assert.equal(await persistCharacterCreation(client, 'jogador-1', draft, {verifyOnly: true}), 'ficha-1')
  assert.equal(inserted.length, 1)
  assert.deepEqual(lookups, [{field: 'sheet_data', query: {modules: {creation_v1: {request_id: 'pedido-1'}}}}])
})
test('Creation refuses incomplete allocations, duplicate origin skills and missing class/name', () => {
  assert.ok(creationErrors(creationDraft()).length >= 3)
  const d = ready()
  d.sheet_data.modules.origin_v1.skill_2 = 'acrobacia'
  assert.throws(() => finishCreation(d), /diferentes/)
})
test('Origin training moves without deleting personal training and does not stack with veteran', () => {
  const s = ready().sheet_data,
    skill = s.skills.find(x => x.id === 'acrobacia')
  skill.training = 'veteran'
  assert.equal(skillTotal(s, skill).training, 10)
  s.modules.origin_v1.skill_1 = 'artes'
  assert.equal(skillTotal(s, skill).training, 10)
  skill.training = 'untrained'
  assert.equal(skillTotal(s, skill).training, 0)
  assert.equal(
    skillTotal(
      s,
      s.skills.find(x => x.id === 'artes')
    ).training,
    5
  )
})
test('Permanent and conditional origin bonuses are separated and recalculated without mutation', () => {
  const s = ready().sheet_data,
    skill = s.skills.find(x => x.id === 'acrobacia')
  s.modules.origin_v1.effects = JSON.stringify([
    effect(),
    effect({id: 'agi', kind: 'attribute_test', target: 'agility', value: 3}),
    effect({id: 'condition', value: -2, context: 'No escuro'}),
    effect({id: 'damage', kind: 'melee_damage', target: 'melee', value: 2}),
  ])
  skill.bonus = 1
  skill.penalty = 2
  s.modules.skill_adjustments = {acrobacia: 4}
  assert.equal(skillTotal(s, skill).total, 13)
  assert.equal(skillTotal(s, skill, ['condition']).total, 11)
  assert.equal(effectiveAttribute(s, 'agility'), 3)
  skill.attribute = 'strength'
  assert.equal(skillTotal(s, skill).total, 10)
  s.modules.origin_v1.effects = '[]'
  assert.equal(skillTotal(s, skill).total, 8)
})
test('Changing class and attributes recalculates maxima; saved current values are never healed', () => {
  const saved = finishCreation(ready()),
    d = structuredClone(saved)
  d.sheet_data.resources.pv.current = 4
  d.sheet_data.identity.class.id = 'ocultista'
  d.sheet_data.attributes.vigor.base = 2
  assert.equal(calculateResource(d.sheet_data, 'pv').effective, 14)
  const next = prepareSheetSave(d, {sheet_data: saved.sheet_data})
  assert.equal(next.sheet_data.resources.pv.max, 14)
  assert.equal(next.sheet_data.resources.pv.current, 4)
  assert.equal(next.sheet_data.progression.length, 1)
})
test('Skill roll chooses greatest d20 and captures all components without adding attribute twice', () => {
  const s = ready().sheet_data,
    skill = s.skills.find(x => x.id === 'acrobacia'),
    dice = [3, 18, 9]
  skill.bonus = 2
  skill.penalty = 1
  s.modules.skill_adjustments = {acrobacia: 3}
  s.modules.origin_v1.effects = JSON.stringify([effect()])
  const result = rollSkill(s, skill, {d20: () => dice.shift(), now: () => '2026-11-05T12:00:00Z'})
  assert.deepEqual(result.dice, [3, 18, 9])
  assert.equal(result.selected, 18)
  assert.equal(result.attributeBonus, 0)
  assert.equal(result.total, 29)
  assert.equal(result.training, 5)
  assert.equal(result.origin, 2)
  assert.equal(result.penalty, 1)
  s.modules.origin_v1.effects = '[]'
  skill.name = 'Alterada'
  assert.equal(result.name, 'Acrobacia')
  assert.equal(result.sources[0].value, 2)
})
test('Zero attribute selects lowest of two dice; invalid pools and dice fail explicitly', () => {
  const s = ready().sheet_data,
    skill = s.skills[0]
  s.attributes.agility.base = 0
  let count = 0
  const result = rollSkill(s, skill, {d20: () => (++count === 1 ? 20 : 2)})
  assert.equal(result.selected, 2)
  assert.equal(result.selection, 'menor')
  assert.equal(result.dice.length, 2)
  for (const value of [-1, 1.5, 21, null]) {
    s.attributes.agility.base = value
    assert.throws(() => rollSkill(s, skill), /atributo/)
  }
  s.attributes.agility.base = 1
  assert.throws(() => rollSkill(s, skill, {d20: () => 21}), /dado inválido/)
})
test('Secure random d20 uses rejection sampling and real Web Crypto stays within bounds', () => {
  let calls = 0
  assert.equal(
    randomD20(buffer => {
      buffer[0] = calls++ === 0 ? 4294967295 : 39
    }),
    20
  )
  assert.equal(calls, 2)
  const samples = Array.from({length: 200}, () => randomD20())
  assert.ok(samples.every(x => Number.isInteger(x) && x >= 1 && x <= 20))
  assert.ok(new Set(samples).size > 1)
})
test('Legacy characters and opaque effects are preserved; malformed new origin config is refused safely', () => {
  const raw = {name: 'Legado', strange: {keep: true}, resources: {pv: {current: 2, max: 8}}},
    before = JSON.stringify(raw)
  const adapted = adaptSheet(raw)
  assert.equal(adapted.legacy, true)
  assert.equal(JSON.stringify(raw), before)
  const d = ready()
  d.sheet_data.modules.origin_v1.effects = 'not JSON'
  assert.throws(() => originEffects(d.sheet_data), /inválida/)
  assert.equal(adaptSheet(d.sheet_data).sheet, null)
  assert.throws(() => prepareSheetSave(d, {sheet_data: d.sheet_data}), /inválida/)
})
