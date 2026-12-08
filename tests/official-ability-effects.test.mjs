import test from 'node:test'
import assert from 'node:assert/strict'
import {emptySheet, basicSkills} from '../src/domain/character-sheet.js'
import {combatAttacks, criticalDamageTerms} from '../src/domain/rules/combat-attacks.js'
import {inventoryItemSummary, inventoryOverview} from '../src/domain/rules/inventory-overview.js'
import {ownedAbilityIds} from '../src/domain/rules/official-ability-effects.js'
import {defense, skillTotal} from '../src/domain/rules/character-calculations.js'
import {manualCatalogInstance} from '../src/domain/rules/manual-catalog-content.js'

const weapon = (id, subgrupo = 'corpo_a_corpo') => ({
  id,
  data: {
    quantity: 1,
    snapshot: {
      type: 'weapon',
      name: id,
      mechanics: {extensions: {catalog_json: JSON.stringify({dano: '1d10', categoria: 'III', subgrupo})}},
    },
  },
})
const sheet = () => {
  const s = emptySheet()
  s.skills = basicSkills()
  s.attributes = {strength: {base: 3, modifiers: []}, agility: {base: 2, modifiers: []}}
  s.combat.defense = 10
  return s
}
const grant = (s, id) => {
  s.modules.official_ability_choices_v1 = {...s.modules.official_ability_choices_v1, [id]: id}
}

test('Golpe Pesado afeta só arma corpo a corpo, inclusive rolagem crítica, e desaparece ao remover poder', () => {
  const s = sheet(),
    melee = weapon('melee'),
    ranged = weapon('ranged', 'fogo_leve'),
    rows = [melee, ranged]
  grant(s, 'combatente_poder_golpe_pesado')
  const attacks = combatAttacks(s, rows)
  assert.deepEqual(attacks[1].damage, [{count: 2, sides: 10, modifier: 3}])
  assert.deepEqual(attacks[2].damage, [{count: 1, sides: 10, modifier: 0}])
  assert.equal(criticalDamageTerms(attacks[1].damage, 2)[0].count, 4)
  assert.equal(combatAttacks(s, rows)[1].damage[0].count, 2)
  delete s.modules.official_ability_choices_v1.combatente_poder_golpe_pesado
  assert.equal(combatAttacks(s, rows)[1].damage[0].count, 1)
  assert.equal(melee.data.snapshot.mechanics.extensions.catalog_json.includes('1d10'), true)
})

test('A Favorita reduz categoria efetiva, troca escolha e não acumula reduções', () => {
  const s = sheet(),
    a = weapon('a'),
    b = weapon('b'),
    rows = [a, b]
  grant(s, 'combatente_trilha_a_favorita')
  s.modules.ability_settings_v1 = {favorite_weapon: 'a'}
  assert.equal(inventoryItemSummary(a, s, rows).category, 'II')
  assert.equal(inventoryItemSummary(b, s, rows).category, 'III')
  grant(s, 'combatente_trilha_tecnica_secreta')
  assert.equal(inventoryItemSummary(a, s, rows).category, 'I')
  grant(s, 'combatente_trilha_maquina_de_matar')
  assert.equal(inventoryItemSummary(a, s, rows).category, '0')
  assert.equal(combatAttacks(s, rows)[1].critical.threshold, 18)
  assert.equal(combatAttacks(s, rows)[1].damage[0].count, 2)
  assert.equal(inventoryOverview(s, rows).counts['0'], 1)
  s.modules.ability_settings_v1.favorite_weapon = 'b'
  assert.equal(inventoryItemSummary(a, s, rows).category, 'III')
  assert.equal(inventoryItemSummary(b, s, rows).category, '0')
  assert.equal(inventoryItemSummary(a, s, [a]).category, 'III')
  delete s.modules.official_ability_choices_v1.combatente_trilha_a_favorita
  delete s.modules.official_ability_choices_v1.combatente_trilha_tecnica_secreta
  delete s.modules.official_ability_choices_v1.combatente_trilha_maquina_de_matar
  assert.equal(inventoryItemSummary(b, s, rows).category, 'III')
})

test('habilidade manual oficial e poder de progressão são identificados por ID, sem duplicar', () => {
  const s = sheet(),
    row = {
      id: 'power',
      data: {quantity: 1, snapshot: {origin: {id: 'manual-catalog-ability:combatente_poder_golpe_pesado'}}},
    }
  s.progression.push({snapshot: {ability_selection: {class_power_id: 'combatente_poder_golpe_pesado'}}})
  assert.deepEqual([...ownedAbilityIds(s, [row])], ['combatente_poder_golpe_pesado'])
  row.data.quantity = 0
  s.progression = []
  assert.equal(ownedAbilityIds(s, [row]).size, 0)
})

test('passivos confirmados de defesa, resistência e iniciativa seguem posse', () => {
  const s = sheet()
  s.identity = {class: {id: 'combatente'}, nex: 10}
  grant(s, 'combatente_poder_reflexos_defensivos')
  grant(s, 'combatente_trilha_iniciativa_aprimorada')
  assert.equal(defense(s).total, 12)
  assert.equal(
    skillTotal(
      s,
      s.skills.find(x => x.name === 'Fortitude')
    ).total,
    2
  )
  assert.equal(
    skillTotal(
      s,
      s.skills.find(x => x.name === 'Iniciativa')
    ).total,
    5
  )
  s.modules.official_ability_choices_v1 = {}
  assert.equal(defense(s).total, 10)
})

test('poderes paranormais passivos e margem de ameaça somam uma vez e desaparecem', () => {
  const s = sheet()
  grant(s, 'paranormal_conhecimento_precognicao')
  grant(s, 'paranormal_conhecimento_sensitivo')
  grant(s, 'paranormal_conhecimento_visao_oculto')
  grant(s, 'especialista_trilha_gatuno')
  grant(s, 'paranormal_energia_golpe_sorte')
  grant(s, 'combatente_trilha_tecnica_letal')
  assert.equal(defense(s).total, 12)
  for (const name of ['Fortitude', 'Diplomacia', 'Percepção', 'Crime'])
    assert.ok(
      skillTotal(
        s,
        s.skills.find(x => x.name === name)
      ).total >= 2
    )
  const attacks = combatAttacks(s, [weapon('melee'), weapon('ranged', 'fogo_leve')])
  assert.equal(attacks[0].critical.threshold, 17)
  assert.equal(attacks[1].critical.threshold, 17)
  assert.equal(attacks[2].critical.threshold, 19)
  s.modules.official_ability_choices_v1 = {}
  assert.equal(combatAttacks(s, [weapon('melee')])[1].critical.threshold, 20)
})

test('ritual incluído manualmente conserva as três versões do catálogo', () => {
  const rules = sheet().rules,
    data = {
      descricao: 'Efeito padrão',
      custo_pe_base: 1,
      discente: {custo_pe_extra: 2, requer_circulo: 2, efeito: 'Efeito discente'},
      verdadeiro: {custo_pe_extra: 5, requer_circulo: 3, requer_afinidade: true, efeito: 'Efeito verdadeiro'},
    }
  const instance = manualCatalogInstance(
    {id: 'ritual_exemplo', name: 'Ritual', circle: 1, data},
    'rituals',
    'Sangue',
    rules
  )
  assert.deepEqual(JSON.parse(instance.snapshot.mechanics.extensions.catalog_json), data)
  assert.equal(instance.snapshot.mechanics.costs.pe, 1)
})
