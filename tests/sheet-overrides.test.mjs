import test from 'node:test'
import assert from 'node:assert/strict'
import {emptySheet} from '../src/domain/character-sheet.js'
import {combatAttacks, findCombatAttack, attackDamageTerms} from '../src/domain/rules/combat-attacks.js'
import {attackEffectSources} from '../src/domain/effects/sources.js'
import {paranormalDifficulty} from '../src/domain/rules/character-calculations.js'
import {combatIndicators} from '../src/components/character/combat-indicators.js'
import {validateDocument} from '../src/domain/contracts.js'
import {
  ATTACK_OVERRIDE_MODULE,
  SHEET_OVERRIDE_MODULE,
  attackOverrideKey,
  attackOverrideSummary,
  parseDamageOverride,
} from '../src/domain/rules/sheet-overrides.js'

const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const katana = {
  id: id(1),
  data: {
    quantity: 1,
    state: {},
    snapshot: {
      name: 'Katana',
      type: 'weapon',
      mechanics: {
        extensions: {
          catalog_json: JSON.stringify({nome: 'Katana', dano: '1d10', critico: '19', subgrupo: 'corpo_a_corpo'}),
        },
      },
    },
  },
}
const override = (sheet, attackId, values) => {
  sheet.modules[ATTACK_OVERRIDE_MODULE] = {
    ...sheet.modules[ATTACK_OVERRIDE_MODULE],
    ...Object.fromEntries(Object.entries(values).map(([field, value]) => [attackOverrideKey(attackId, field), value])),
  }
}

test('dano digitado aceita vários dados e soma números no primeiro dado', () => {
  assert.deepEqual(parseDamageOverride('2d10+1d8+1d6+5'), [
    {count: 2, sides: 10, modifier: 5},
    {count: 1, sides: 8, modifier: 0},
    {count: 1, sides: 6, modifier: 0},
  ])
  assert.deepEqual(parseDamageOverride(' 1d6 − 1 '), [{count: 1, sides: 6, modifier: -1}])
  for (const invalid of ['', '5', 'abc', '2d', '-1d6', '1d1', '101d6', '1d6++2'])
    assert.equal(parseDamageOverride(invalid), null)
})

test('valores editados passam por cima do cálculo da arma e guardam o original', () => {
  const sheet = emptySheet()
  sheet.attributes.strength = {base: 3, modifiers: []}
  const attackId = `weapon:${katana.id}`
  const automatic = combatAttacks(sheet, [katana])[1]
  assert.deepEqual(automatic.damage, [{count: 1, sides: 10, modifier: 3}])
  override(sheet, attackId, {
    damage: '2d10+1d8+1d6+5',
    critical_threshold: 15,
    critical_multiplier: '3',
    range: 'Curto',
    damage_type: 'Corte',
    attack_bonus: 2,
  })
  const attack = findCombatAttack(sheet, [katana], attackId)
  assert.deepEqual(attack.damage, [
    {count: 2, sides: 10, modifier: 5},
    {count: 1, sides: 8, modifier: 0},
    {count: 1, sides: 6, modifier: 0},
  ])
  assert.deepEqual(attack.critical, {threshold: 15, multiplier: 3})
  assert.equal(attack.range, 'Curto')
  assert.equal(attack.damage_type, 'Corte')
  assert.equal(attack.attackBonus, 2)
  assert.equal(attack.overrides.original.damage, '1d10+3')
  assert.equal(attack.overrides.original.critical_threshold, 19)
  assert.deepEqual(
    attackOverrideSummary(attack).map(({label}) => label),
    ['Dano', 'Margem de crítico', 'Multiplicador de crítico', 'Alcance', 'Tipo de dano', 'Bônus de ataque']
  )
  // Crítico multiplica todos os dados digitados, mas não o +5.
  const terms = attackDamageTerms(attack, attack.damage, 3)
  assert.deepEqual(
    terms.filter(term => term.kind === 'dice').map(term => term.count),
    [6, 3, 3]
  )
  assert.equal(
    terms.filter(term => term.kind === 'number').reduce((sum, term) => sum + term.value, 0),
    5
  )
})

test('valor inválido mantém o automático e campos vazios voltam ao cálculo', () => {
  const sheet = emptySheet()
  const attackId = `weapon:${katana.id}`
  override(sheet, attackId, {damage: '2d', critical_threshold: 30, range: '   '})
  const attack = findCombatAttack(sheet, [katana], attackId)
  assert.deepEqual(attack.damage, [{count: 1, sides: 10, modifier: 0}])
  assert.equal(attack.critical.threshold, 19)
  assert.deepEqual(attack.overrides.invalid, ['damage', 'critical_threshold'])
  assert.deepEqual(attackOverrideSummary(attack), [])
})

test('ataque desarmado também pode ser editado', () => {
  const sheet = emptySheet()
  override(sheet, 'unarmed', {damage: '1d6+2'})
  assert.deepEqual(combatAttacks(sheet, [])[0].damage, [{count: 1, sides: 6, modifier: 2}])
})

test('efeitos de dano e acerto não somam por cima de um valor editado', () => {
  const damageSource = {effect: {target: {kind: 'damage', key: 'melee'}}},
    hitSource = {effect: {target: {kind: 'attack', key: 'melee'}}},
    other = {effect: {target: {kind: 'skill', key: 'luta'}}}
  const sources = [damageSource, hitSource, other]
  assert.equal(attackEffectSources(sources, {kind: 'melee'}).length, 3)
  assert.deepEqual(attackEffectSources(sources, {kind: 'melee', overrides: {fields: ['damage']}}), [hitSource, other])
  assert.deepEqual(attackEffectSources(sources, {kind: 'melee', overrides: {fields: ['attack_bonus']}}), [
    damageSource,
    other,
  ])
})

test('defesa, esquiva, bloqueio e DT de ritual aceitam valor manual', () => {
  const sheet = emptySheet()
  sheet.modules.combat_config = {automatic_defense: true}
  const before = combatIndicators(sheet, [])
  sheet.modules[SHEET_OVERRIDE_MODULE] = {defense: 22, dodge: '25', block: 4, ritual_dc: 24}
  const after = combatIndicators(sheet, [])
  assert.equal(after.base, 22)
  assert.equal(after.dodge, 25)
  assert.equal(after.block, 4)
  assert.equal(after.automatic.base, before.base)
  assert.deepEqual(after.overridden, ['base', 'dodge', 'block'])
  const dc = paranormalDifficulty(sheet, [])
  assert.equal(dc.total, 24)
  assert.equal(dc.overridden, true)
})

test('módulos de edição manual cabem no contrato da ficha', () => {
  const sheet = emptySheet()
  override(sheet, `weapon:${katana.id}`, {damage: '2d10+5', critical_threshold: 15})
  sheet.modules[SHEET_OVERRIDE_MODULE] = {defense: 22}
  assert.equal(validateDocument('sheet', sheet), true)
})
