import test from 'node:test'
import assert from 'node:assert/strict'
import {basicSkills, emptySheet} from '../src/domain/character-sheet.js'
import {officialItemSnapshot} from '../src/domain/rules/official-item.js'
import {attackDamageTerms, findCombatAttack} from '../src/domain/rules/combat-attacks.js'
import {EQUIPMENT_STATE, EQUIPMENT_UPGRADES, equipmentProfile} from '../src/domain/rules/equipment-customization.js'
import {attackEffectSources, collectEffectSources, effectContext} from '../src/domain/effects/sources.js'
import {resolveDiceEffects, resolveEffects} from '../src/domain/effects/engine.js'
import {createDiceHandler} from '../supabase/functions/dice-roll/handler.js'
import {seededCatalog} from './helpers/official-catalogs.mjs'

const items = await seededCatalog('20261117120000_official_items.sql', 'official_items')
const makeSheet = () => {
  const sheet = emptySheet()
  for (const attribute of ['agility', 'strength', 'intellect', 'presence', 'vigor'])
    sheet.attributes[attribute] = {base: 2, modifiers: []}
  sheet.skills = basicSkills()
  sheet.identity.nex = 25
  return sheet
}
const instance = (sheet, catalogId, id = catalogId, data = {}) => {
  const {data: catalog, literals} = items.find(item => item.id === catalogId)
  const snapshot = officialItemSnapshot(
    {id: catalogId, section: literals[1], name: catalog.nome, data: catalog},
    sheet.rules
  )
  return {
    id,
    revision: 1,
    data: {
      schema_version: 1,
      snapshot,
      state: {},
      quantity: 1,
      equipped: true,
      adjustments: [],
      modifications: [],
      curses: [],
      notes: '',
      ...data,
    },
  }
}
const configured = (row, upgrades) => ({
  ...row,
  data: {...row.data, state: {...row.data.state, [EQUIPMENT_STATE]: JSON.stringify({upgrades})}},
})
const attackOf = (sheet, rows, id, mode) => findCombatAttack(sheet, rows, 'weapon:' + id, mode)
const homebrew = (type, name, properties = {}, extra = {}) => ({
  schema_version: 1,
  name,
  type,
  description: '',
  secondary_elements: [],
  rules: {system: 'mesa-manual', version: '1', modules: [], options: {}},
  mechanics: {properties, ...(type === 'modification' ? {compatible_equipment: ['weapon']} : {})},
  effects: [],
  ...extra,
})
const effect = (id, target, patch = {}) => ({
  schema_version: 1,
  id,
  source: {id: 'manual', version: '1', label: id},
  target,
  operation: 'add',
  value: 2,
  bonus_type: 'manual',
  trigger: 'equipped',
  duration: {unit: 'until_removed'},
  conditions: [],
  priority: 0,
  stacking: 'stack',
  active: true,
  ...patch,
})

// Varredura do catálogo: cada efeito automático de arma muda o ataque.
const expected = {
  'modification-weapon-alongada': ['pistola', a => a.attackBonus === 2],
  'modification-weapon-certeira': ['machete', a => a.attackBonus === 2],
  'modification-weapon-calibre-grosso': ['pistola', a => a.damage[0].count === 2],
  'modification-weapon-cruel': ['machete', a => a.damage[0].modifier === 2 + 2],
  'modification-weapon-discreta': ['machete', a => a.slots === 0],
  'modification-weapon-ferrolho-automatico': ['pistola', a => a.automatic === true],
  'modification-weapon-mira-laser': ['pistola', a => a.critical.threshold === 16],
  'modification-weapon-perigosa': ['machete', a => a.critical.threshold === 17],
  'modification-weapon-mira-telescopica': ['pistola', a => a.range === 'Médio'],
  'curse-weapon-erosiva': ['machete', a => a.extraDamage[0].sides === 8 && a.extraDamage[0].damageType === 'morte'],
  'curse-weapon-lancinante': ['machete', a => a.extraDamage[0].critical === true],
  'curse-weapon-predadora': ['pistola', a => a.critical.threshold === 15 && a.range === 'Médio'],
  'curse-weapon-empuxo': ['machete', a => a.throwing === true],
  'curse-weapon-energetica': ['machete', a => a.actions.some(x => x.type === 'energy_attack' && x.attackBonus === 5)],
  'curse-weapon-antielemento': ['machete', a => a.actions.some(x => x.type === 'conditional_damage')],
}

test('varredura: todo efeito automático das modificações e maldições de arma aparece no ataque', () => {
  const sheet = makeSheet()
  const automatic = EQUIPMENT_UPGRADES.filter(
    entry => entry.targetType === 'weapon' && entry.effects.some(effect => effect.automation === 'automatic')
  )
  for (const entry of automatic) {
    if (['modification-weapon-compensador', 'modification-weapon-tatica'].includes(entry.id)) continue
    assert.ok(expected[entry.id] || entry.id === 'curse-weapon-repulsora', 'sem verificação para ' + entry.id)
  }
  for (const [id, [weapon, check]] of Object.entries(expected)) {
    const application = {id}
    if (id === 'curse-weapon-antielemento') application.targetElement = 'sangue'
    const row = configured(instance(sheet, weapon), [application])
    const attack = attackOf(sheet, [row], weapon)
    assert.ok(check(attack), id + ' não alterou o ataque: ' + JSON.stringify(attack))
  }
  // Compensador: Rajada sem penalidade no teste.
  const auto = configured(instance(sheet, 'submetralhadora'), [{id: 'modification-weapon-compensador'}])
  assert.equal(attackOf(sheet, [auto], 'submetralhadora', 'burst').attackDicePenalty, 0)
  assert.equal(attackOf(sheet, [instance(sheet, 'submetralhadora')], 'submetralhadora', 'burst').attackDicePenalty, 1)
})

test('arma conta sempre como empunhada: maldição e modificação valem mesmo sem marcar Equipado', () => {
  const sheet = makeSheet()
  const row = configured(instance(sheet, 'machete'), [{id: 'curse-weapon-erosiva'}, {id: 'modification-weapon-cruel'}])
  const stored = {...row, data: {...row.data, equipped: false}}
  const attack = attackOf(sheet, [stored], 'machete')
  assert.equal(attack.extraDamage.length, 1)
  assert.equal(attack.damage[0].modifier, 2 + 2)
  assert.equal(attack.cursesInactive, false)
  const empty = {...row, data: {...row.data, quantity: 0}}
  assert.equal(attackOf(sheet, [empty], 'machete'), null)
})

test('homebrew: campos de efeito na arma viram dano, crítico, alcance, ataque e tipo de dano', () => {
  const sheet = makeSheet()
  const mod = homebrew('modification', 'Cano serrado', {
    weapon_attack_bonus: 1,
    weapon_base_dice: 1,
    weapon_damage_flat: 3,
    weapon_critical_threat: 2,
    weapon_critical_multiplier: 1,
    weapon_range_steps: 1,
    weapon_automatic: true,
  })
  const curse = homebrew(
    'curse',
    'Fome',
    {weapon_damage_dice: '2d6', weapon_damage_dice_type: 'Sangue', weapon_damage_dice_critical: true},
    {element: 'sangue'}
  )
  const row = instance(sheet, 'pistola', 'pistola', {modifications: [mod], curses: [curse]})
  const attack = attackOf(sheet, [row], 'pistola')
  assert.equal(attack.attackBonus, 1)
  assert.deepEqual(attack.damage[0], {count: 2, sides: 12, modifier: 3})
  assert.deepEqual(attack.critical, {threshold: 16, multiplier: 3})
  assert.equal(attack.range, 'Médio')
  assert.equal(attack.automatic, true)
  assert.deepEqual(attack.extraDamage, [{count: 2, sides: 6, modifier: 0, damageType: 'Sangue', critical: true}])
  assert.deepEqual(attack.curses, [{name: 'Fome', element: 'sangue'}])
  assert.deepEqual(attack.modifications, ['Cano serrado'])
  // Categoria: pistola I + 1 modificação + 1ª maldição (+2) = IV.
  assert.equal(attack.category, 'IV')
  const typed = instance(sheet, 'machete', 'machete', {
    curses: [homebrew('curse', 'Brasa', {weapon_damage_type: 'Fogo'})],
  })
  assert.equal(attackOf(sheet, [typed], 'machete').damage_type, 'Fogo')
  // Crítico multiplica só o que deve multiplicar.
  const terms = attackDamageTerms(attack, attack.damage, 3)
  assert.equal(
    terms.filter(term => term.kind === 'dice').reduce((sum, term) => sum + term.count, 0),
    6 + 6
  )
})

test('homebrew: maldição vale com a arma guardada e modificação incompatível é ignorada', () => {
  const sheet = makeSheet()
  const curse = homebrew('curse', 'Fome', {weapon_damage_dice: '1d6'})
  const onlyArmor = homebrew('modification', 'Placa', {weapon_attack_bonus: 5})
  onlyArmor.mechanics.compatible_equipment = ['equipment']
  const row = instance(sheet, 'machete', 'machete', {equipped: false, curses: [curse], modifications: [onlyArmor]})
  const attack = attackOf(sheet, [row], 'machete')
  assert.equal(attack.extraDamage.length, 1)
  assert.equal(attack.attackBonus, 0)
  assert.equal(equipmentProfile(row, sheet).homebrew.length, 1)
})

test('efeitos genéricos de uma arma (e das suas maldições) só valem para o ataque dela', () => {
  const sheet = makeSheet()
  const curse = homebrew(
    'curse',
    'Sede',
    {},
    {
      effects: [
        effect('sede_ataque', {kind: 'attack', key: 'qualquer'}),
        effect(
          'sede_dados',
          {kind: 'damage', key: 'melee'},
          {operation: 'modify_dice', value: undefined, dice: {count: 1, sides: 4, modifier: 0}}
        ),
      ],
    }
  )
  delete curse.effects[1].value
  const blessed = instance(sheet, 'machete', 'a', {curses: [curse]})
  const plain = instance(sheet, 'faca', 'b')
  const rows = [blessed, plain]
  const sources = collectEffectSources(sheet, rows)
  const resolve = attack => {
    const scoped = attackEffectSources(sources, attack)
    const context = effectContext(sheet, {tags: [attack.kind], triggers: [attack.kind]})
    return {
      hit: resolveEffects({
        base: 0,
        target: {kind: 'attack', key: attack.kind},
        rules: sheet.rules,
        sources: scoped,
        context,
      }).value,
      dice: resolveDiceEffects({
        expression: attack.damage,
        target: {kind: 'damage', key: attack.kind},
        rules: sheet.rules,
        sources: scoped,
        context,
        policy: 'append',
      }).expression.slice(attack.damage.length),
    }
  }
  assert.deepEqual(resolve(attackOf(sheet, rows, 'a')), {hit: 2, dice: [{count: 1, sides: 4, modifier: 0}]})
  assert.deepEqual(resolve(attackOf(sheet, rows, 'b')), {hit: 0, dice: []})
})

test('servidor: rolagem de ataque aplica a maldição homebrew só na arma ligada', async () => {
  const sheet = makeSheet()
  const actor = '00000000-0000-4000-8000-000000000001',
    character = '00000000-0000-4000-8000-000000000002',
    weaponId = '00000000-0000-4000-8000-000000000004'
  const curse = homebrew('curse', 'Fome', {
    weapon_damage_dice: '1d6',
    weapon_damage_dice_type: 'Sangue',
    weapon_attack_bonus: 3,
  })
  const rows = [instance(sheet, 'machete', weaponId, {curses: [curse]})]
  const saved = []
  let index = 0
  const sequence = [10, 4, 5, 6, 7, 8, 9]
  const admin = {
    auth: {getUser: async () => ({data: {user: {id: actor}}})},
    from: table => ({
      select() {
        return this
      },
      eq() {
        return this
      },
      single: async () => ({
        data:
          table === 'managed_accounts'
            ? {active: true, must_change_password: false, role: 'player'}
            : {id: character, owner_id: actor, revision: 1, name: 'Agente', sheet_data: sheet},
      }),
      maybeSingle: async () => ({data: table === 'dice_rolls' ? null : {user_id: actor}}),
      limit: async () => ({data: rows}),
    }),
    rpc: async (_name, args) => {
      saved.push(args)
      return {data: {id: crypto.randomUUID(), actor_id: actor, command_id: args.p_command, result: args.p_result}}
    },
  }
  const handle = createDiceHandler({
    admin,
    allowedOrigins: ['https://mesa.test'],
    die: sides => Math.min(sides, sequence[index++] ?? 1),
  })
  const response = await handle(
    new Request('https://mesa.test', {
      method: 'POST',
      headers: {authorization: 'Bearer token', origin: 'https://mesa.test'},
      body: JSON.stringify({
        command_id: crypto.randomUUID(),
        type: 'attack',
        include_damage: true,
        character_id: character,
        visibility: 'personal',
        attack_id: 'weapon:' + weaponId,
        skill_id: 'luta',
      }),
    })
  )
  assert.equal(response.status, 200, await response.clone().text())
  const result = (await response.json()).result
  assert.equal(result.bonus, 3)
  const dice = result.details.damageRoll.expression.filter(term => term.kind === 'dice')
  assert.deepEqual(
    dice.map(term => term.count + 'd' + term.sides),
    ['1d6', '1d6']
  )
  assert.deepEqual(result.details.damageRoll.details.additionalDamageTypes, ['Sangue'])
})

test('katana com Sanguinária, Lancinante e Predadora: efeitos valem equipada ou não', () => {
  const sheet = makeSheet()
  const curses = [{id: 'curse-weapon-sanguinaria'}, {id: 'curse-weapon-lancinante'}, {id: 'curse-weapon-predadora'}]
  const equipped = configured(instance(sheet, 'katana'), curses)
  const stored = {...equipped, data: {...equipped.data, equipped: false}}
  const on = attackOf(sheet, [equipped], 'katana')
  const off = attackOf(sheet, [stored], 'katana')
  const plain = attackOf(sheet, [instance(sheet, 'katana')], 'katana')
  assert.equal(on.critical.threshold, 21 - (21 - plain.critical.threshold) * 2)
  assert.deepEqual(on.extraDamage, [
    {count: 1, sides: 8, modifier: 0, damageType: 'sangue', critical: true},
    {count: 1, sides: 6, modifier: 0, damageType: 'sangue', critical: false},
  ])
  assert.deepEqual(off, on)
})
