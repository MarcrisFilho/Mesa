import test from 'node:test'
import assert from 'node:assert/strict'
import {CREATURE_TESTS, creatureTestExpression, validateCreature} from '../src/domain/rules/creature-sheet.js'
import {
  blankAttack,
  blankPower,
  blankWizardDraft,
  buildCreature,
  creatureCardSummary,
  creatureProfile,
  draftFromCreature,
  wizardErrors,
} from '../src/domain/rules/creature-profile.js'

// Chaves aceitas pelo contrato SQL de creature_v1 (migration 20261125120000).
const DOC_KEYS = new Set([
  'name',
  'type',
  'size',
  'vd',
  'elements',
  'hp',
  'attributes',
  'defense',
  'movement',
  'alternativeMovement',
  'senses',
  'tests',
  'extraSkills',
  'resistances',
  'immunities',
  'vulnerabilities',
  'attacks',
  'abilities',
  'appearance',
  'behavior',
  'history',
  'portraitId',
  'tokenId',
])
const TEST_KEYS = ['dice', 'sides', 'bonus', 'modifier', 'attribute', 'extraDice']
const ATTACK_KEYS = new Set(['id', 'name', 'type', 'range', 'damage', 'critical', ...TEST_KEYS])
const SKILL_KEYS = new Set(['name', ...TEST_KEYS])

function sampleDraft() {
  const draft = blankWizardDraft()
  draft.name = 'Zumbi de Sangue'
  draft.vd = 40
  draft.primaryElement = 'sangue'
  draft.secondaryElement = 'morte'
  draft.attributes = {agi: 2, for: 3, int: 0, pre: 1, vig: 3}
  draft.hp = 45
  draft.defense = 16
  draft.resistances = {balístico: 5, corte: 5}
  draft.immunities = ['sangue']
  draft.vulnerabilities = ['morte']
  draft.vulnerabilitiesNote = 'Luz do sol'
  draft.presence = {enabled: true, dt: 15, damage: '1d6', nexImmune: 25}
  draft.senses = ['Visão no escuro']
  draft.alternativeMovement = [{type: 'Escalada', meters: 6}]
  draft.extraSkills = [{key: 'k', name: 'Luta', attribute: 'for', bonus: 10, extraDice: 0}]
  draft.attacks = [
    {
      ...blankAttack(draft.attributes),
      name: 'Garras',
      damage: '2d8 + 5',
      damageType: 'corte',
      element: 'sangue',
      critMargin: 19,
      critMultiplier: 3,
    },
  ]
  draft.abilities = [{key: 'a', name: 'Regeneração', description: 'Recupera 5 PV por rodada.'}]
  draft.powers = [
    {...blankPower(), name: 'Jato de sangue', element: 'sangue', damage: '3d6', damageType: 'sangue', dt: 18},
  ]
  return draft
}

test('assistente gera creature_v1 válido e só com chaves do contrato do banco', () => {
  const {creature, profile} = buildCreature(sampleDraft())
  assert.equal(validateCreature(creature), true)
  for (const key of Object.keys(creature)) assert.ok(DOC_KEYS.has(key), `chave inesperada ${key}`)
  for (const attack of creature.attacks)
    for (const key of Object.keys(attack)) assert.ok(ATTACK_KEYS.has(key), `ataque com ${key}`)
  for (const skill of creature.extraSkills)
    for (const key of Object.keys(skill)) assert.ok(SKILL_KEYS.has(key), `perícia com ${key}`)
  for (const ability of creature.abilities) assert.deepEqual(Object.keys(ability).sort(), ['description', 'name'])
  assert.equal(creature.elements, 'Sangue / Morte')
  assert.deepEqual(creature.hp, {current: 45, max: 45})
  assert.equal(creature.attacks[0].damage, '2d8+5')
  assert.equal(creature.attacks[0].critical, '19/x3')
  assert.equal(creature.vulnerabilities, 'Morte. Luz do sol')
  assert.equal(creatureTestExpression(creature.attacks[0], creature.attributes), '3d20+0')
  assert.equal(creatureTestExpression(creature.extraSkills[0], creature.attributes), '3d20+10')
  assert.equal(profile.attacks[creature.attacks[0].id].element, 'sangue')
  assert.equal(profile.powers[0].dt, 18)
  assert.deepEqual(profile.presence, {dt: 15, damage: '1d6', nexImmune: 25})
})

test('perícias básicas vêm ligadas ao atributo usual e atributo 0 vira 1d20 fixo', () => {
  const draft = sampleDraft()
  draft.tests.Percepção = {attribute: 'int', bonus: 2, extraDice: 0}
  const {creature} = buildCreature(draft)
  for (const name of CREATURE_TESTS) assert.ok(creatureTestExpression(creature.tests[name], creature.attributes))
  assert.deepEqual(creature.tests.Percepção, {dice: 1, sides: 20, bonus: 2, modifier: 0, attribute: '', extraDice: 0})
  assert.equal(creature.tests.Fortitude.attribute, 'vig')
})

test('ida e volta: ficha salva reabre no assistente com os mesmos dados', () => {
  const draft = sampleDraft()
  const {creature, profile} = buildCreature(draft)
  const row = {name: creature.name, sheet_data: {modules: {creature_v1: creature, creature_profile_v1: profile}}}
  const loaded = creatureProfile(row)
  const again = draftFromCreature({...creature}, loaded)
  const rebuilt = buildCreature(again, creature)
  assert.deepEqual(rebuilt.creature, creature)
  assert.deepEqual(rebuilt.profile, profile)
})

test('ficha antiga sem perfil reaproveita textos e não perde dados', () => {
  const draft = sampleDraft()
  const {creature} = buildCreature(draft)
  const profile = creatureProfile({sheet_data: {modules: {creature_v1: creature}}})
  assert.equal(profile.present, false)
  const reopened = draftFromCreature(creature, profile)
  assert.equal(reopened.primaryElement, 'sangue')
  assert.equal(reopened.secondaryElement, 'morte')
  assert.equal(reopened.vulnerabilitiesNote, 'Morte. Luz do sol')
  assert.equal(validateCreature(buildCreature(reopened, creature).creature), true)
})

test('vida atual é preservada e limitada ao novo máximo ao editar', () => {
  const draft = sampleDraft()
  draft.hp = 30
  const {creature} = buildCreature(draft, {hp: {current: 40, max: 45}, portraitId: null, tokenId: null})
  assert.deepEqual(creature.hp, {current: 30, max: 30})
  const kept = buildCreature({...draft, hp: 60}, {hp: {current: 12, max: 45}})
  assert.deepEqual(kept.creature.hp, {current: 12, max: 60})
})

test('erros por etapa bloqueiam nome vazio, perícia repetida e dano inválido', () => {
  const draft = sampleDraft()
  draft.name = ' '
  assert.ok(wizardErrors(draft, 'identity').length)
  draft.name = 'Ok'
  draft.extraSkills.push({name: 'Vontade', attribute: 'pre', bonus: 0})
  assert.ok(wizardErrors(draft, 'skills').some(error => error.includes('repetida')))
  draft.extraSkills.pop()
  draft.attacks[0].damage = '2x8'
  assert.ok(wizardErrors(draft, 'attacks').length)
  draft.attacks[0].damage = '2d8'
  assert.deepEqual(wizardErrors(draft, 'all'), [])
})

test('resumo do cartão lê a projeção curta', () => {
  assert.deepEqual(
    creatureCardSummary({
      creature_type: 'Criatura paranormal',
      creature_vd: '40',
      creature_hp: '45',
      creature_defense: '16',
      creature_elements: 'Sangue',
      creature_primary_element: 'sangue',
      creature_portrait_id: 'retrato',
      editor_portrait_id: 'antigo',
    }),
    {
      type: 'Criatura paranormal',
      vd: 40,
      hp: 45,
      defense: 16,
      elements: 'Sangue',
      primary: 'sangue',
      portraitId: 'retrato',
      configured: true,
    }
  )
  assert.equal(creatureCardSummary({}).configured, false)
  assert.equal(creatureCardSummary({}).portraitId, null)
  assert.equal(creatureCardSummary({editor_portrait_id: 'antigo'}).portraitId, 'antigo')
})
