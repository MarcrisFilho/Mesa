import test from 'node:test'
import assert from 'node:assert/strict'
import {
  blankCreature,
  creatureDocument,
  creatureTestExpression,
  creatureTestProfile,
  validateCreature,
} from '../src/domain/rules/creature-sheet.js'

test('ficha antiga de criatura permanece pendente sem inventar atributos', () => {
  const row = {
    name: 'Ameaça antiga',
    sheet_data: {
      legacy: 'preservado',
      modules: {
        mesa_editor_v1: {portrait_asset_id: '00000000-0000-4000-8000-000000000099'},
        token_state_v1: {normal_asset_id: '00000000-0000-4000-8000-000000000098'},
      },
    },
  }
  const doc = creatureDocument(row)
  assert.equal(doc.name, 'Ameaça antiga')
  assert.equal(doc.attributes.agi, null)
  assert.equal(doc.hp.current, null)
  assert.equal(doc.tests.Percepção.dice, null)
  assert.equal(doc.portraitId, '00000000-0000-4000-8000-000000000099')
  assert.equal(doc.tokenId, '00000000-0000-4000-8000-000000000098')
  assert.throws(() => creatureTestExpression(doc.tests.Percepção, doc.attributes), /Configure dados/)
  assert.equal(validateCreature(doc), true)
  assert.equal(row.sheet_data.legacy, 'preservado')
})
test('testes de criatura preservam dados, bônus e modificador separados', () => {
  const doc = blankCreature()
  doc.name = 'Ameaça'
  doc.attributes.agi = 4
  const testConfig = {dice: 2, sides: 20, bonus: 3, modifier: -1, attribute: ''}
  assert.equal(creatureTestExpression(testConfig, doc.attributes), '2d20+2')
  testConfig.attribute = 'agi'
  assert.equal(creatureTestExpression(testConfig, doc.attributes), '4d20+2')
  testConfig.extraDice = 1
  assert.equal(creatureTestExpression(testConfig, doc.attributes), '5d20+2')
  doc.attributes.agi = 5
  assert.equal(creatureTestExpression(testConfig, doc.attributes), '6d20+2')
  assert.deepEqual(
    [creatureTestProfile(testConfig, doc.attributes).bonus, creatureTestProfile(testConfig, doc.attributes).modifier],
    [3, -1]
  )
  testConfig.attribute = ''
  assert.equal(creatureTestExpression(testConfig, doc.attributes), '2d20+2')
  testConfig.attribute = 'agi'
  doc.tests.Percepção = testConfig
  assert.equal(validateCreature(doc), true)
})
test('atributo não configurado mantém perícia pendente sem inventar dados', () => {
  const doc = blankCreature()
  doc.name = 'Ameaça'
  doc.tests.Fortitude.attribute = 'vig'
  assert.throws(() => creatureTestExpression(doc.tests.Fortitude, doc.attributes), /Configure dados/)
  assert.throws(() => validateCreature(doc), /Configure dados/)
  doc.attributes.vig = 3
  assert.equal(creatureTestExpression(doc.tests.Fortitude, doc.attributes), '3d20+0')
  assert.equal(validateCreature(doc), true)
  doc.tests.Fortitude.modifier = 7
  assert.equal(creatureTestExpression(doc.tests.Fortitude, doc.attributes), '3d20+7')
})
test('rolagem recusa dados inválidos e ataque mal configurado', () => {
  const doc = blankCreature()
  doc.name = 'Ameaça'
  assert.throws(
    () => creatureTestExpression({dice: 0, sides: 20, bonus: 0, modifier: 0}, doc.attributes),
    /Configure dados/
  )
  doc.attacks.push({
    name: 'Garras',
    type: 'corpo a corpo',
    range: 'curto',
    dice: 1,
    sides: 20,
    bonus: 0,
    modifier: 0,
    attribute: '',
    damage: '2d6+3',
    critical: '20/x2',
  })
  assert.equal(validateCreature(doc), true)
  doc.attacks[0].damage = '2d0'
  assert.throws(() => validateCreature(doc), /Dados fora dos limites/)
})
test('resistências inválidas não persistem e dados não configurados não rolam', () => {
  const doc = blankCreature()
  doc.name = 'Ameaça'
  doc.resistances.fogo = 10
  assert.equal(validateCreature(doc), true)
  doc.resistances.fogo = -1
  assert.throws(() => validateCreature(doc), /Resistência inválida/)
  doc.resistances.fogo = 10
  assert.throws(() => creatureTestExpression(doc.tests.Fortitude, doc.attributes), /Configure dados/)
})
test('perícias adicionais não podem duplicar testes básicos', () => {
  const doc = blankCreature()
  doc.name = 'Ameaça'
  doc.extraSkills = [{name: 'iniciativa', dice: 1, sides: 20, bonus: 0, modifier: 0, attribute: ''}]
  assert.throws(() => validateCreature(doc), /duplicada/)
})
