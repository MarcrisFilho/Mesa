import test from 'node:test'
import assert from 'node:assert/strict'
import {emptySheet} from '../src/domain/character-sheet.js'
import {
  combatAttacks,
  findCombatAttack,
  criticalProfile,
  isCriticalRoll,
  criticalDamageTerms,
  nextCriticalState,
} from '../src/domain/rules/combat-attacks.js'
import {evaluateDice} from '../src/domain/dice/engine.js'

const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const weapon = (n, catalog, quantity = 1) => ({
  id: id(n),
  data: {
    quantity,
    state: {},
    snapshot: {name: catalog.nome, type: 'weapon', mechanics: {extensions: {catalog_json: JSON.stringify(catalog)}}},
  },
})

test('armas seguem instâncias do inventário e não são copiadas para a ficha', () => {
  const sheet = emptySheet(),
    row = weapon(1, {nome: 'Pistola', dano: '1d12', critico: '18', subgrupo: 'fogo_leve', alcance: 'Curto'})
  const attack = combatAttacks(sheet, [row])[1]
  assert.equal(attack.id, `weapon:${row.id}`)
  assert.equal(attack.kind, 'ranged')
  assert.deepEqual(attack.damage, [{count: 1, sides: 12, modifier: 0}])
  assert.deepEqual(attack.critical, {threshold: 18, multiplier: 2})
  assert.equal(findCombatAttack(sheet, [row], attack.id)?.name, 'Pistola')
  assert.equal(findCombatAttack(sheet, [], attack.id), null)
  assert.equal(combatAttacks(sheet, [{...row, data: {...row.data, quantity: 0}}]).length, 1)
  assert.equal(sheet.combat.attacks?.length ?? 0, 0)
})

test('ataque desarmado é permanente e não depende do inventário', () => {
  const sheet = emptySheet()
  sheet.attributes.strength = {base: 2, modifiers: []}
  assert.equal(combatAttacks(sheet, [])[0].id, 'unarmed')
  assert.deepEqual(combatAttacks(sheet, [])[0].damage, [{count: 1, sides: 3, modifier: 2}])
  sheet.identity.nex = 70
  sheet.progression.push({choices: [{id: 'combatente_poder_artista_marcial'}]})
  assert.equal(combatAttacks(sheet, [])[0].damage[0].sides, 10)
})

test('crítico usa d20 escolhido e multiplica somente dados de dano', () => {
  const profile = criticalProfile('19/x3'),
    attack = {critical: profile}
  assert.equal(isCriticalRoll({dice: [{value: 19, selected: true}]}, attack), true)
  assert.equal(
    isCriticalRoll(
      {
        dice: [
          {value: 20, selected: false},
          {value: 18, selected: true},
        ],
      },
      attack
    ),
    false
  )
  const terms = criticalDamageTerms([{count: 2, sides: 6, modifier: 4}], 3)
  assert.deepEqual(terms, [
    {kind: 'dice', sign: 1, count: 6, sides: 6},
    {kind: 'number', value: 4},
  ])
  assert.equal(evaluateDice(terms, {die: () => 2, bonus: 1}).total, 17)
})

test('arma de dano variável exige forma escolhida', () => {
  const row = weapon(2, {
    nome: 'Bastão',
    dano: '1d6/1d8',
    critico: 'x2',
    subgrupo: 'corpo_a_corpo_uma_mao',
    formas_dano: {uma_mao: '1d6', duas_maos: '1d8'},
  })
  const sheet = emptySheet()
  sheet.attributes.strength = {base: 2, modifiers: []}
  assert.deepEqual(combatAttacks(sheet, [row])[1].damage, [])
  row.data.state.choice_attack_form = 'duas_maos'
  assert.deepEqual(combatAttacks(sheet, [row])[1].damage, [{count: 1, sides: 8, modifier: 2}])
})

test('crítico pendente é isolado por arma e consumido no dano seguinte', () => {
  const critical = {id: id(10), result: {details: {critical: {isCritical: true}}}}
  const normal = {id: id(11), result: {details: {critical: {isCritical: false}}}}
  let state = nextCriticalState({}, 'attack', 'weapon:one', critical)
  state = nextCriticalState(state, 'attack', 'weapon:two', critical)
  assert.equal(state['weapon:one'].id, critical.id)
  state = nextCriticalState(state, 'attack', 'weapon:one', normal)
  assert.equal(state['weapon:one'], null)
  assert.equal(state['weapon:two'].id, critical.id)
  state = nextCriticalState(state, 'damage', 'weapon:two')
  assert.equal(state['weapon:two'], null)
})
