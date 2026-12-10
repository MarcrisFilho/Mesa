import test from 'node:test'
import assert from 'node:assert/strict'
import {
  homebrewInstancePlan,
  homebrewSummary,
  SHEET_HOMEBREW_TYPES,
  starterCreation,
  suggestedRitualCost,
  TYPE_GROUPS,
  TYPES,
  checkCreation,
} from '../src/domain/creations.js'
import {validateDocument} from '../src/domain/contracts.js'

const instance = snapshot => ({
  schema_version: 1,
  snapshot,
  quantity: 1,
  equipped: false,
  state: {homebrew_id: 'x'},
  modifications: [],
  curses: [],
  adjustments: [],
  notes: '',
})

test('Todos os tipos aparecem nos cartões de Nova criação', () => {
  const listed = TYPE_GROUPS.flatMap(group => group.types.map(([type]) => type)).sort()
  assert.deepEqual(listed, Object.keys(TYPES).sort())
})

for (const type of Object.keys(TYPES))
  test(`${type}: modelo inicial do Homebrew valida`, () => {
    const document = starterCreation(type)
    document.name = 'Teste'
    assert.equal(checkCreation(document), document)
  })

test('Custo sugerido por círculo de ritual', () => {
  assert.deepEqual([1, 2, 3, 4].map(suggestedRitualCost), [1, 3, 6, 10])
  assert.equal(suggestedRitualCost(9), null)
})

test('Resumo curto por tipo', () => {
  const ritual = starterCreation('ritual')
  ritual.mechanics.circle = 2
  ritual.mechanics.costs = {pe: 3}
  ritual.mechanics.execution = 'Padrão'
  assert.equal(homebrewSummary(ritual), '2º círculo · 3 PE · Padrão')
  const weapon = starterCreation('weapon')
  weapon.mechanics.damage = [{count: 1, sides: 8, modifier: 0}]
  weapon.mechanics.category = 'I'
  assert.equal(homebrewSummary(weapon), '1d8 · 20/x2 · Cat. I')
  const mod = starterCreation('modification')
  assert.equal(homebrewSummary(mod), 'Qualquer item')
  mod.mechanics.compatible_equipment = ['weapon']
  assert.equal(homebrewSummary(mod), 'Arma')
})

test('Criação entra em qualquer ficha: vínculo só quando o banco aceita, senão cópia', () => {
  const document = starterCreation('ritual')
  document.name = 'Ritual pessoal'
  const personal = {id: 'p1', campaign_id: null, document}
  const fromCampaign = {id: 'c1', campaign_id: 'camp-a', document}
  // Ficha pessoal: modelo pessoal vincula; modelo de campanha vira cópia.
  assert.equal(homebrewInstancePlan(personal, {character_id: 'x'}).sourceCreationId, 'p1')
  assert.equal(homebrewInstancePlan(fromCampaign, {character_id: 'x'}).sourceCreationId, null)
  // Ficha de campanha: mesma campanha vincula; pessoal ou outra campanha vira cópia.
  assert.equal(homebrewInstancePlan(fromCampaign, {campaign_character_id: 'y'}, 'camp-a').sourceCreationId, 'c1')
  assert.equal(homebrewInstancePlan(fromCampaign, {campaign_character_id: 'y'}, 'camp-b').sourceCreationId, null)
  assert.equal(homebrewInstancePlan(personal, {campaign_character_id: 'y'}, 'camp-a').sourceCreationId, null)
  // A cópia é independente do modelo e válida como instância da ficha.
  const plan = homebrewInstancePlan(personal, {campaign_character_id: 'y'}, 'camp-a')
  plan.snapshot.name = 'mudou'
  assert.equal(document.name, 'Ritual pessoal')
  assert.ok(validateDocument('instance', instance(plan.snapshot)))
})

test('Abas da ficha cobrem os tipos que a ficha aceita', () => {
  assert.deepEqual(SHEET_HOMEBREW_TYPES.rituals, ['ritual'])
  assert.deepEqual(SHEET_HOMEBREW_TYPES.abilities, ['ability', 'power'])
  assert.deepEqual(SHEET_HOMEBREW_TYPES.inventory, ['weapon', 'equipment', 'item'])
})
