import test from 'node:test'
import assert from 'node:assert/strict'
import {emptySheet} from '../src/domain/character-sheet.js'
import {combatIndicators} from '../src/components/character/combat-indicators.js'

const skill = (id, name, training) => ({
  id,
  name,
  attribute: id === 'reflexos' ? 'agility' : 'vigor',
  training,
  bonus: 0,
  penalty: 0,
  modifiers: [],
})

test('Defesa, Esquiva e Bloqueio usam o motor existente sem somar atributo às perícias', () => {
  const sheet = emptySheet()
  sheet.attributes.agility = {base: 2, modifiers: []}
  sheet.attributes.vigor = {base: 3, modifiers: []}
  sheet.combat.defense = 10
  sheet.modules.combat_config = {automatic_defense: true, defense_adjustment: 1}
  sheet.modules.mesa_editor_v1 = {skill_rules: 'community-training-2026-11'}
  sheet.skills = [skill('reflexos', 'Reflexos', 'trained'), skill('fortitude', 'Fortitude', 'veteran')]
  const {base, dodge, block, reflexes, fortitude} = combatIndicators(sheet)
  assert.deepEqual(
    {base, dodge, block, reflexes, fortitude},
    {base: 13, dodge: 18, block: 10, reflexes: 5, fortitude: 10}
  )
  sheet.skills[0].training = 'untrained'
  sheet.skills[1].training = 'untrained'
  assert.equal(combatIndicators(sheet).dodge, 13)
  assert.equal(combatIndicators(sheet).block, 0)
  sheet.modules.combat_config.automatic_defense = false
  sheet.combat.defense = 15
  assert.equal(combatIndicators(sheet).base, 16)
})
