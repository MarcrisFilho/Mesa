import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {basicSkills, emptySheet} from '../src/domain/character-sheet.js'
import {officialItemSnapshot, officialModificationSnapshot} from '../src/domain/rules/official-item.js'
import {attackDamageTerms, findCombatAttack} from '../src/domain/rules/combat-attacks.js'
import {
  calculateResource,
  defense,
  effectiveAttribute,
  paranormalDifficulty,
  skillTotal,
} from '../src/domain/rules/character-calculations.js'
import {equipmentActionDefinitions, equipmentTestContexts} from '../src/domain/rules/equipment-effects.js'
import {sheetSkillProfile} from '../src/domain/rules/test-profile.js'
import {
  ADDITIONAL_FUNCTION,
  ammunitionChoices,
  EQUIPMENT_STATE,
  EQUIPMENT_UPGRADES,
  ENHANCED,
  equipmentProfile,
  validateEquipmentConfiguration,
} from '../src/domain/rules/equipment-customization.js'
import {resolveWeaponIcon} from '../src/components/character/weapon-icon.js'
import {collectEffectSources, effectContext} from '../src/domain/effects/sources.js'
import {resolveEffects} from '../src/domain/effects/engine.js'
import {seededCatalog} from './helpers/official-catalogs.mjs'

const items = await seededCatalog('20261117120000_official_items.sql', 'official_items')
const makeSheet = () => {
  const sheet = emptySheet()
  for (const attribute of ['agility', 'strength', 'intellect', 'presence', 'vigor'])
    sheet.attributes[attribute] = {base: 2, modifiers: []}
  sheet.skills = basicSkills()
  sheet.identity.nex = 25
  sheet.identity.rank = 'Agente de elite'
  sheet.resources.pv = {current: 10, max: 20}
  sheet.resources.pe = {current: 5, max: 10}
  sheet.resources.sanidade = {current: 8, max: 10}
  sheet.modules.combat_config = {automatic_defense: true}
  return sheet
}
const instance = (sheet, catalogId, id = catalogId, state = {}) => {
  const {data, literals} = items.find(item => item.id === catalogId)
  const snapshot = officialItemSnapshot({id: catalogId, section: literals[1], name: data.nome, data}, sheet.rules)
  return {
    id,
    revision: 1,
    data: {
      schema_version: 1,
      snapshot,
      state,
      quantity: 1,
      equipped: true,
      adjustments: [],
      modifications: [],
      curses: [],
      notes: '',
    },
  }
}
const mod = (type, name, options = {}) => ({id: 'modification-' + type + '-' + name, ...options})
const curse = (type, name, options = {}) => ({id: 'curse-' + type + '-' + name, ...options})
const withConfig = (instance, configuration) => ({
  ...instance,
  data: {...instance.data, state: {...instance.data.state, [EQUIPMENT_STATE]: JSON.stringify(configuration)}},
})
const changes = (row, sheet, upgrades, options = {}) =>
  validateEquipmentConfiguration(
    row,
    {upgrades},
    {
      sheet,
      rows: options.rows ?? [row],
      master: options.master ?? true,
      ritualIds: options.ritualIds ?? new Set(),
      warnings: options.warnings,
    }
  )
// Regras do livro agora só avisam: a configuração é aceita e o aviso aparece.
const warns = (row, sheet, upgrades, pattern, options = {}) => {
  const warnings = []
  assert.doesNotThrow(() => changes(row, sheet, upgrades, {...options, warnings}))
  assert.match(warnings.join(' | '), pattern)
}
const attack = (row, sheet, other = [], mode) => findCombatAttack(sheet, [row, ...other], 'weapon:' + row.id, mode)

test('os 58 registros têm IDs únicos, alvo, descrição e efeitos classificados', async () => {
  const source = JSON.parse(
    await readFile(new URL('../src/domain/rules/mesa_modificacoes_maldicoes.json', import.meta.url), 'utf8')
  )
  assert.deepEqual(EQUIPMENT_UPGRADES, source.items)
  assert.equal(EQUIPMENT_UPGRADES.filter(entry => entry.kind === 'modification').length, 23)
  assert.equal(EQUIPMENT_UPGRADES.filter(entry => entry.kind === 'curse').length, 35)
  assert.equal(new Set(EQUIPMENT_UPGRADES.map(entry => entry.id)).size, 58)
  const sheet = makeSheet()
  for (const entry of EQUIPMENT_UPGRADES) {
    assert.ok(
      ['weapon', 'armor', 'accessory', 'ammunition'].includes(entry.targetType) &&
        entry.name.length &&
        entry.description.length
    )
    assert.ok(
      entry.effects.length &&
        entry.effects.every(effect => ['automatic', 'conditional', 'activated', 'manual'].includes(effect.automation))
    )
    const catalogId =
      entry.targetType === 'ammunition'
        ? 'balas_curtas'
        : entry.targetType === 'accessory'
          ? 'vestimenta'
          : entry.targetType === 'armor'
            ? entry.requirements?.includes('heavy_armor')
              ? 'protecao_pesada'
              : 'protecao_leve'
            : entry.requirements?.includes('automatic_weapon')
              ? 'submetralhadora'
              : entry.requirements?.includes('melee_weapon')
                ? 'espada'
                : 'pistola'
    const row = instance(sheet, catalogId, catalogId, {choice_pericia: 'investigacao'})
    const application = {id: entry.id}
    if (entry.parameters?.targetElement) application.targetElement = 'morte'
    if (entry.parameters?.element) application.element = 'energia'
    if (entry.parameters?.ritual) application.ritual = 'luz'
    if (entry.parameters?.skill) application.skill = entry.id === ENHANCED ? 'investigacao' : 'medicina'
    const configured = withConfig(row, changes(row, sheet, [application], {ritualIds: new Set(['luz'])}))
    const profile = equipmentProfile(configured, sheet)
    assert.equal(profile.effects.length, entry.effects.length, entry.id)
    assert.equal(profile.categoryIncrease, entry.kind === 'curse' ? 2 : 1, entry.id)
  }
})

test('modificações e maldições por instância recalculam categoria, estatísticas e ícone; Predadora e Lancinante respeitam o crítico', () => {
  const sheet = makeSheet(),
    row = instance(sheet, 'katana', 'a'),
    other = instance(sheet, 'katana', 'b')
  row.data.snapshot.name = 'Lâmina Carmesim'
  row.data.state.choice_attack_form = 'duas_maos'
  const upgrades = [
    mod('weapon', 'cruel'),
    mod('weapon', 'perigosa'),
    curse('weapon', 'predadora'),
    curse('weapon', 'lancinante'),
  ]
  const improved = withConfig(row, changes(row, sheet, upgrades)),
    effective = attack(improved, sheet, [other]),
    before = attack(row, sheet, [other])
  assert.equal(equipmentProfile(improved, sheet, [improved, other]).category, 6)
  assert.equal(effective.critical.threshold, 15)
  assert.equal(effective.damage[0].modifier, before.damage[0].modifier + 2)
  assert.equal(effective.extraDamage[0].damageType, 'sangue')
  const critical = attackDamageTerms(effective, effective.damage, 3)
  assert.deepEqual(
    critical.filter(die => die.kind === 'dice').map(die => [die.count, die.sides]),
    [
      [3, before.damage[0].sides],
      [3, 8],
    ]
  )
  assert.equal(resolveWeaponIcon(effective, improved.data.snapshot), 'katana')
  assert.equal(attack(other, sheet, [improved]).critical.threshold, 19)
  assert.equal(attack(withConfig(improved, changes(improved, sheet, [])), sheet).critical.threshold, 19)
  assert.equal(equipmentProfile(row, sheet).category, 1)
  assert.equal(JSON.parse(JSON.stringify(improved)).data.state[EQUIPMENT_STATE], improved.data.state[EQUIPMENT_STATE])
})

test('restrições, elementos opressores e limites de patente usam o estado resultante', () => {
  const sheet = makeSheet(),
    pistol = instance(sheet, 'pistola'),
    sword = instance(sheet, 'espada'),
    armor = instance(sheet, 'protecao_leve')
  warns(pistol, sheet, [mod('weapon', 'compensador')], /automática/)
  const automatic = withConfig(
    pistol,
    changes(pistol, sheet, [mod('weapon', 'compensador'), mod('weapon', 'ferrolho-automatico')])
  )
  assert.equal(attack(automatic, sheet, [], 'burst').attackBonus, 0)
  assert.equal(attack(automatic, sheet, [], 'burst').damage[0].count, 2)
  assert.equal(attack(automatic, sheet, [], 'burst').attackDicePenalty, 0)
  const noCompensation = withConfig(pistol, changes(pistol, sheet, [mod('weapon', 'ferrolho-automatico')]))
  assert.equal(attack(noCompensation, sheet, [], 'burst').attackDicePenalty, 1)
  warns(sword, sheet, [mod('weapon', 'ferrolho-automatico')], /fogo/)
  warns(pistol, sheet, [curse('weapon', 'empuxo')], /corpo a corpo/)
  const throwable = withConfig(instance(sheet, 'lanca'), {upgrades: [curse('weapon', 'empuxo')]})
  assert.deepEqual(
    [attack(throwable, sheet, [], 'throw').kind, attack(throwable, sheet, [], 'throw').range],
    ['ranged', 'Médio']
  )
  warns(armor, sheet, [mod('armor', 'reforcada'), mod('armor', 'discreta')], /incompatível/)
  warns(armor, sheet, [mod('armor', 'blindada')], /pesada/)
  warns(sword, sheet, [curse('weapon', 'predadora'), curse('weapon', 'erosiva')], /opressores/)
  assert.throws(() => changes(sword, sheet, [mod('weapon', 'cruel'), mod('weapon', 'cruel')]), /repetida/)
  sheet.identity.rank = 'Recruta'
  warns(sword, sheet, [mod('weapon', 'cruel')], /limite/, {master: false})
  warns(sword, sheet, [curse('weapon', 'lancinante')], /patente/, {master: false})
  sheet.identity.rank = 'Operador'
  assert.doesNotThrow(() => changes(sword, sheet, [mod('weapon', 'cruel')], {master: false}))
  const another = withConfig(instance(sheet, 'katana'), {upgrades: [mod('weapon', 'perigosa')]})
  warns(sword, sheet, [mod('weapon', 'cruel')], /limite/, {master: false, rows: [sword, another]})
})

test('munição é estritamente vinculada, Calibre Grosso exige o pacote correto e Explosiva fica fora do multiplicador', () => {
  const sheet = makeSheet(),
    pistol = instance(sheet, 'pistola'),
    normal = instance(sheet, 'balas_curtas', 'normal'),
    large = instance(sheet, 'balas_curtas', 'large')
  const configured = withConfig(large, {
    upgrades: changes(large, sheet, [mod('ammunition', 'dum-dum'), mod('ammunition', 'explosiva')]).upgrades,
    large: true,
  })
  const upgrades = [mod('weapon', 'calibre-grosso'), mod('weapon', 'alongada')]
  const rows = [pistol, normal, configured]
  assert.throws(
    () => validateEquipmentConfiguration(pistol, {upgrades, ammo: 'normal'}, {sheet, rows, master: true}),
    /munição/
  )
  const weapon = withConfig(
    pistol,
    validateEquipmentConfiguration(pistol, {upgrades, ammo: 'large'}, {sheet, rows, master: true})
  )
  const effective = attack(weapon, sheet, [normal, configured])
  assert.deepEqual(
    ammunitionChoices(weapon, sheet, [normal, configured]).map(row => row.id),
    ['large']
  )
  assert.deepEqual(
    ammunitionChoices(pistol, sheet, [normal, configured]).map(row => row.id),
    ['normal']
  )
  assert.equal(effective.attackBonus, 2)
  assert.equal(effective.critical.multiplier, 3)
  assert.equal(attackDamageTerms(effective, effective.damage, 3).filter(die => die.kind === 'dice')[1].count, 2)
  assert.ok(attack(weapon, sheet, [normal]).ammunitionError)
  assert.equal(attack(pistol, sheet, [configured]).extraDamage.length, 0)
  assert.equal(configured.data.quantity, large.data.quantity)
  assert.equal(equipmentProfile(configured, sheet).category, equipmentProfile(large, sheet).category + 2)
})

test('proteções alteram Defesa, espaços e RD ao vestir; Crime continua circunstancial', () => {
  const sheet = makeSheet(),
    armor = instance(sheet, 'protecao_pesada')
  const customized = withConfig(
    armor,
    changes(armor, sheet, [mod('armor', 'reforcada'), mod('armor', 'blindada'), curse('armor', 'cinetica')])
  )
  sheet.combat.resistances = {balistico: 2}
  assert.equal(defense(sheet, [customized]).total, 26)
  assert.equal(equipmentProfile(customized, sheet).slots, 7)
  const effects = collectEffectSources(sheet, [customized])
  assert.equal(
    resolveEffects({
      base: 2,
      target: {kind: 'resistance', key: 'balistico'},
      rules: sheet.rules,
      sources: effects,
      context: effectContext(sheet),
    }).value,
    5
  )
  customized.data.equipped = false
  assert.equal(defense(sheet, [customized]).total, 12)
  const weapon = withConfig(instance(sheet, 'espada'), {upgrades: [mod('weapon', 'discreta')]})
  weapon.data.equipped = false
  const skill = sheet.skills.find(skill => skill.id === 'crime'),
    context = equipmentTestContexts(sheet, weapon, skill)[0].id
  assert.equal(skillTotal(sheet, skill, [], [weapon]).total, 0)
  assert.equal(skillTotal(sheet, skill, [context], [weapon]).total, 5)
  const pistol = instance(sheet, 'pistola'),
    stealth = sheet.skills.find(skill => skill.id === 'furtividade')
  const hide = equipmentTestContexts(sheet, pistol, stealth).find(choice => choice.id.includes('hide_shot')).id
  assert.equal(sheetSkillProfile(sheet, stealth, [hide], [pistol]).selection, 'lowest')
  assert.equal(sheetSkillProfile(sheet, stealth, [hide], [pistol]).expression[0].count, 4)
  const silenced = withConfig(pistol, {upgrades: [mod('weapon', 'silenciador')]})
  assert.equal(sheetSkillProfile(sheet, stealth, [hide], [silenced]).selection, 'highest')
})

test('acessórios validam função, segundo Aprimorado, ritual e elemento; recursos respeitam dia de uso e exceções', () => {
  const sheet = makeSheet(),
    row = instance(sheet, 'vestimenta', 'camisa', {choice_pericia: 'ocultismo'})
  const additions = [
    {id: ADDITIONAL_FUNCTION, skill: 'vontade'},
    {id: ENHANCED, skill: 'ocultismo'},
    {id: ENHANCED, skill: 'vontade'},
  ]
  warns(row, sheet, additions, /mestre/, {master: false})
  warns(row, sheet, [{id: ENHANCED, skill: 'vontade'}], /perícias/)
  assert.throws(() => changes(row, sheet, [{id: ADDITIONAL_FUNCTION, skill: 'pontaria'}]), /válida/)
  assert.throws(() => changes(row, sheet, [additions[0], additions[1], additions[1]]), /repetida/)
  const optimized = withConfig(row, changes(row, sheet, additions))
  assert.deepEqual(equipmentProfile(optimized, sheet).skills, [
    {skill: 'ocultismo', value: 5},
    {skill: 'vontade', value: 5},
  ])
  assert.equal(
    skillTotal(
      sheet,
      sheet.skills.find(skill => skill.id === 'vontade'),
      [],
      [optimized]
    ).total,
    5
  )
  assert.doesNotThrow(() => changes(optimized, sheet, additions, {master: false}))
  assert.throws(
    () => changes(row, sheet, [curse('accessory', 'protecao-elemental', {element: 'realidade'})]),
    /elemento/
  )
  assert.doesNotThrow(() => changes(row, sheet, [curse('accessory', 'protecao-elemental', {element: 'medo'})]))
  const elemental = withConfig(
    row,
    changes(row, sheet, [curse('accessory', 'protecao-elemental', {element: 'energia'})])
  )
  assert.ok(
    collectEffectSources(sheet, [elemental]).some(
      source => source.effect.target.key === 'energia' && source.effect.value === 10
    )
  )
  assert.throws(() => changes(row, sheet, [curse('accessory', 'conjuracao', {ritual: 'invalido'})]), /ritual oficial/)
  assert.doesNotThrow(() =>
    changes(row, sheet, [curse('accessory', 'conjuracao', {ritual: 'luz'})], {ritualIds: new Set(['luz'])})
  )
  const carisma = withConfig(
    row,
    changes(row, sheet, [curse('accessory', 'carisma'), curse('accessory', 'sagacidade')])
  )
  const doubled = [carisma, {...carisma, id: 'outra'}]
  sheet.modules.resource_pe = {mode: 'custom', attribute: 'presence', initial: 8, gain: 0}
  assert.equal(effectiveAttribute(sheet, 'presence', doubled), 3)
  assert.equal(effectiveAttribute(sheet, 'intellect', doubled), 3)
  assert.equal(calculateResource(sheet, 'pe', doubled).effective, 10)
  assert.equal(sheet.skills.length, basicSkills().length)
  const tired = withConfig(row, changes(row, sheet, [curse('accessory', 'esforco-adicional')]))
  const vitality = withConfig(instance(sheet, 'vestimenta', 'vital', {choice_pericia: 'atletismo'}), {
    upgrades: [curse('accessory', 'vitalidade', {day: true})],
  })
  assert.equal(calculateResource(sheet, 'pv', [tired, vitality]).effective, 35)
  assert.equal(calculateResource(sheet, 'pe', [tired, vitality]).effective, 10)
  const after = withConfig(row, changes(row, sheet, [curse('accessory', 'esforco-adicional', {day: true})]))
  assert.equal(calculateResource(sheet, 'pe', [after]).effective, 15)
  const potency = withConfig(row, changes(row, sheet, [curse('accessory', 'potencia')]))
  assert.deepEqual(paranormalDifficulty(sheet, [potency]), {adjustment: 1, total: 18, automatic: 18, overridden: false})
  assert.equal(calculateResource(sheet, 'sanidade', [after]).effective, 10)
  assert.equal(sheet.resources.sanidade.current, 8)
})

test('legado tem efeito uma vez e remoção não restaura o bônus da cópia antiga', () => {
  const sheet = makeSheet(),
    armor = instance(sheet, 'protecao_leve')
  armor.data.modifications = [
    officialModificationSnapshot({section: 'Proteções', data: {id: 'reforcada', nome: 'Reforçada'}}, sheet.rules),
  ]
  assert.equal(defense(sheet, [armor]).total, 19)
  assert.equal(defense(sheet, [withConfig(armor, {upgrades: []})]).total, 17)
  const healing = withConfig(armor, {upgrades: [curse('armor', 'regenerativa')]})
  assert.equal(
    equipmentActionDefinitions(equipmentProfile(healing, sheet), sheet).find(action => action.type === 'heal').pe,
    1
  )
})
