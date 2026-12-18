import test from 'node:test'
import assert from 'node:assert/strict'
import {emptySheet, basicSkills} from '../src/domain/character-sheet.js'
import {defense, skillTotal, calculateResource} from '../src/domain/rules/character-calculations.js'
import {collectEffectSources} from '../src/domain/effects/sources.js'
import {resolveEffects} from '../src/domain/effects/engine.js'
import {officialItemEffects} from '../src/domain/rules/official-item-effects.js'
import {passiveCompatibilityIssues, setCompatibilityDecision} from '../src/domain/rules/passive-compatibility.js'
import {combatAttacks} from '../src/domain/rules/combat-attacks.js'
import {inventoryOverview} from '../src/domain/rules/inventory-overview.js'
import {RESOURCE_RULE} from '../src/domain/rules/registry.js'
import {validateDocument} from '../src/domain/contracts.js'
import {createDiceHandler} from '../supabase/functions/dice-roll/handler.js'
import {createGameActionHandler} from '../supabase/functions/game-action/handler.js'

function sheet() {
  const s = emptySheet()
  s.attributes = Object.fromEntries(
    ['agility', 'strength', 'intellect', 'presence', 'vigor'].map(key => [key, {base: 2, modifiers: []}])
  )
  s.skills = basicSkills()
  s.combat = {
    defense: 10,
    block: 0,
    dodge: 0,
    movement: 9,
    resistances: {},
    protections: [],
    proficiencies: [],
    attacks: [],
    conditions: [],
  }
  s.modules.combat_config = {automatic_defense: true}
  s.resources = {pv: {current: 12, max: 20}, pe: {current: 3, max: 6}, sanidade: {current: 10, max: 12}}
  return s
}
let serial = 0
function item(id, details = {}, options = {}) {
  serial++
  const catalog = {id, nome: id, ...details}
  return {
    id: `00000000-0000-4000-8000-${String(serial).padStart(12, '0')}`,
    data: {
      quantity: 1,
      equipped: options.equipped ?? true,
      state: options.state ?? {},
      modifications: options.modifications ?? [],
      snapshot: {
        name: id,
        type: options.type ?? 'equipment',
        origin: {id: `official-item:${id}`},
        mechanics: {properties: {catalog_id: id}, extensions: {catalog_json: JSON.stringify(catalog)}},
      },
    },
  }
}
function modification(id) {
  const catalog = {id}
  return {origin: {id: `official-modification:${id}`}, mechanics: {extensions: {catalog_json: JSON.stringify(catalog)}}}
}
const skill = (s, name) => s.skills.find(entry => entry.name === name)
const resistance = (s, rows, key) =>
  resolveEffects({base: 0, target: {kind: 'resistance', key}, rules: s.rules, sources: collectEffectSources(s, rows)})
    .value

test('proteção, escudo e modificação só concedem bônus quando usados, sem repetir', () => {
  const s = sheet(),
    armor = item('protecao_leve', {defesa_bonus: 5}, {modifications: [modification('reforcada')]}),
    shield = item('escudo', {defesa_bonus: 2}, {state: {in_hand: true}})
  const rows = [armor, shield]
  assert.equal(defense(s, rows).total, 21)
  assert.equal(defense(s, rows).total, 21)
  shield.data.state.in_hand = false
  assert.equal(defense(s, rows).total, 19)
  armor.data.equipped = false
  assert.equal(defense(s, rows).total, 12)
  armor.data.equipped = true
  rows.push(item('protecao_pesada', {defesa_bonus: 10}))
  assert.equal(defense(s, rows).total, 12)
  assert.equal(
    passiveCompatibilityIssues(s, rows).some(issue => issue.type === 'armor'),
    true
  )
})

test('valores numéricos forjados no snapshot não ampliam bônus oficiais', () => {
  const s = sheet(),
    armor = item('protecao_leve', {defesa_bonus: 9999})
  assert.equal(defense(s, [armor]).total, 17)
  const hazmat = item('traje_hazmat', {resistencia: {tipo: 'quimico', valor: 9999}})
  assert.equal(resistance(s, [hazmat], 'quimico'), 10)
})

test('acessórios exigem perícia válida, empunhadura e reconciliação manual', () => {
  const s = sheet(),
    tool = item('utensilio', {bonus_pericia: 2}, {state: {choice_pericia: 'Investigação', in_hand: true}})
  assert.equal(skillTotal(s, skill(s, 'Investigação'), [], [tool]).total, 2)
  s.modules.skill_adjustments = {investigacao: 2}
  assert.equal(skillTotal(s, skill(s, 'Investigação'), [], [tool]).total, 2)
  assert.equal(
    passiveCompatibilityIssues(s, [tool]).some(issue => issue.type === 'reconcile'),
    true
  )
  setCompatibilityDecision(s, 'skill:investigacao', 'separate')
  assert.equal(skillTotal(s, skill(s, 'Investigação'), [], [tool]).total, 4)
  setCompatibilityDecision(s, 'skill:investigacao', 'manual')
  assert.equal(skillTotal(s, skill(s, 'Investigação'), [], [tool]).total, 2)
  tool.data.state.in_hand = false
  assert.equal(officialItemEffects(s, [tool]).length, 0)
})

test('Defesa manual antiga não recebe proteção até optar pelo cálculo automático', () => {
  const s = sheet(),
    armor = item('protecao_leve')
  s.modules.combat_config.automatic_defense = false
  s.combat.defense = 17
  assert.equal(defense(s, [armor]).total, 17)
  assert.equal(
    passiveCompatibilityIssues(s, [armor]).some(issue => issue.type === 'defense_mode'),
    true
  )
  setCompatibilityDecision(s, 'defense_mode', 'manual')
  assert.equal(
    passiveCompatibilityIssues(s, [armor]).some(issue => issue.type === 'defense_mode'),
    false
  )
  s.modules.combat_config.automatic_defense = true
  assert.equal(defense(s, [armor]).total, 17)
  s.modules.combat_config.defense_adjustment = 5
  assert.equal(defense(s, [armor]).total, 17)
  setCompatibilityDecision(s, 'defense:base', 'manual')
  assert.equal(defense(s, [armor]).total, 17)
  setCompatibilityDecision(s, 'defense:base', 'separate')
  assert.equal(defense(s, [armor]).total, 22)
})

test('duas vestimentas de perícias diferentes aplicam; a terceira e repetidas não', () => {
  const s = sheet(),
    a = item('vestimenta', {}, {state: {choice_pericia: 'Crime'}}),
    b = item('vestimenta', {}, {state: {choice_pericia: 'Medicina'}}),
    c = item('vestimenta', {}, {state: {choice_pericia: 'Tecnologia'}})
  const rows = [a, b, c]
  assert.equal(officialItemEffects(s, rows).filter(source => source.effect.target.kind === 'skill').length, 2)
  b.data.state.choice_pericia = 'Crime'
  assert.equal(officialItemEffects(s, rows).filter(source => source.effect.target.kind === 'skill').length, 2)
  c.data.equipped = false
  assert.equal(officialItemEffects(s, rows).filter(source => source.effect.target.kind === 'skill').length, 1)
})

test('vestimenta aprimorada prevalece sobre bônus repetido da mesma perícia', () => {
  const s = sheet(),
    plain = item('vestimenta', {}, {state: {choice_pericia: 'Crime'}})
  const improved = item(
    'vestimenta',
    {},
    {state: {choice_pericia: 'Crime'}, modifications: [modification('aprimorado')]}
  )
  assert.equal(skillTotal(s, skill(s, 'Crime'), [], [plain, improved]).total, 5)
})

test('poderes passivos de máximos não alteram o atual nem duplicam ajustes manuais', () => {
  const s = sheet()
  s.identity = {class: {id: 'combatente'}, nex: 50}
  s.modules.mesa_editor_v1 = {resource_rules: RESOURCE_RULE.id, progression_mode: 'nex'}
  s.modules.resource_pv = {mode: 'automatic', adjustment: 0}
  s.modules.resource_pe = {mode: 'automatic', adjustment: 0}
  s.modules.official_ability_choices_v1 = {
    a: 'paranormal_sangue_sangue_ferro',
    b: 'paranormal_morte_potencial_aprimorado',
  }
  const rawPv = calculateResource(s, 'pv', [], false).effective,
    rawPe = calculateResource(s, 'pe', [], false).effective
  assert.equal(calculateResource(s, 'pv').effective, rawPv + 20)
  assert.equal(calculateResource(s, 'pe').effective, rawPe + 10)
  assert.deepEqual([s.resources.pv.current, s.resources.pe.current], [12, 3])
  s.modules.resource_pv.adjustment = 20
  assert.equal(calculateResource(s, 'pv').effective, rawPv + 20)
  assert.equal(
    passiveCompatibilityIssues(s).some(issue => issue.key === 'resource_max:pv'),
    true
  )
  setCompatibilityDecision(s, 'resource_max:pv', 'separate')
  assert.equal(calculateResource(s, 'pv').effective, rawPv + 40)
})

test('ficha antiga recebe somente pendências reais e correções persistidas deixam de aparecer', () => {
  const s = sheet(),
    tool = item('utensilio', {}, {state: {}})
  s.modules.official_ability_choices_v1 = {favorite: 'combatente_trilha_a_favorita'}
  const weapon = item('espada', {dano: '1d8', subgrupo: 'corpo_a_corpo'}, {type: 'weapon'})
  let issues = passiveCompatibilityIssues(s, [tool, weapon])
  assert.deepEqual(new Set(issues.map(issue => issue.type)), new Set(['favorite', 'item_skill', 'hand']))
  s.modules.ability_settings_v1 = {favorite_weapon: weapon.id}
  tool.data.state = {choice_pericia: 'investigacao', in_hand: true}
  issues = passiveCompatibilityIssues(s, [tool, weapon])
  assert.equal(issues.length, 0)
  assert.equal(passiveCompatibilityIssues(s, [tool, weapon]).length, 0)
})

test('origem Militar e Tiro Certeiro só alteram dano de arma elegível', () => {
  const s = sheet()
  s.identity.origin = {id: 'official_militar', version: 'ordem-origins-v1', label: 'Militar'}
  s.modules.official_ability_choices_v1 = {power: 'combatente_poder_tiro_certeiro'}
  const gun = item('pistola', {dano: '1d12', subgrupo: 'fogo_leve'}, {type: 'weapon'})
  const bow = item('arco', {dano: '1d6', subgrupo: 'disparo_simples'}, {type: 'weapon'})
  const attacks = combatAttacks(s, [gun, bow])
  assert.equal(attacks.find(attack => attack.name === 'pistola').damage[0].modifier, 2)
  assert.equal(attacks.find(attack => attack.name === 'arco').damage[0].modifier, 2)
  // Armas contam sempre como empunhadas, mesmo sem marcar Equipado.
  gun.data.equipped = false
  bow.data.equipped = false
  assert.equal(combatAttacks(s, [gun, bow]).find(attack => attack.name === 'pistola').damage[0].modifier, 2)
})

test('mochila aumenta capacidade enquanto estiver no inventário, equipada ou não', () => {
  const s = sheet(),
    bag = item('mochila_militar', {categoria: 'I', espacos: '*'}, {equipped: false})
  assert.equal(inventoryOverview(s, []).maximum, 10)
  assert.equal(inventoryOverview(s, [bag]).maximum, 12)
  bag.data.equipped = true
  assert.equal(inventoryOverview(s, [bag]).maximum, 12)
})

test('Resistir a Elemento exige escolha persistida e não acumula no recálculo', () => {
  const s = sheet()
  s.modules.official_ability_choices_v1 = {power: 'paranormal_geral_resistir_elemento'}
  assert.equal(resistance(s, [], 'sangue'), 0)
  assert.equal(
    passiveCompatibilityIssues(s).some(issue => issue.type === 'resist_element'),
    true
  )
  s.modules.passive_compatibility_v1 = {version: 1, resist_element: 'sangue', manual_decisions: '{}'}
  assert.equal(resistance(s, [], 'sangue'), 10)
  assert.equal(resistance(s, [], 'sangue'), 10)
  assert.equal(
    passiveCompatibilityIssues(s).some(issue => issue.type === 'resist_element'),
    false
  )
  assert.equal(validateDocument('sheet', s), true)
})

test('troca de equipamento atualiza Defesa, perícia e capacidade sem acumular efeitos antigos', () => {
  const s = sheet(),
    armor = item('protecao_leve'),
    tool = item('utensilio', {}, {state: {choice_pericia: 'Investigação', in_hand: true}}),
    bag = item('mochila_militar')
  const rows = [armor, tool, bag]
  assert.deepEqual(
    [
      defense(s, rows).total,
      skillTotal(s, skill(s, 'Investigação'), [], rows).total,
      inventoryOverview(s, rows).maximum,
    ],
    [17, 2, 12]
  )
  armor.data.equipped = false
  tool.data.equipped = false
  bag.data.equipped = false
  assert.deepEqual(
    [
      defense(s, rows).total,
      skillTotal(s, skill(s, 'Investigação'), [], rows).total,
      inventoryOverview(s, rows).maximum,
    ],
    [12, 0, 12]
  )
  rows.splice(0, 1, item('protecao_pesada'))
  assert.equal(defense(s, rows).total, 22)
  rows.splice(0, 1)
  assert.equal(defense(s, rows).total, 12)
})

test('Edge Functions usam as mesmas fontes passivas da ficha para perícia e máximo', async () => {
  const s = sheet(),
    tool = item('utensilio', {}, {state: {choice_pericia: 'Investigação', in_hand: true}})
  s.identity = {class: {id: 'combatente', version: '1', label: 'Combatente'}, nex: 50}
  s.modules.resource_pv = {mode: 'manual', manual_base: 20}
  s.modules.official_ability_choices_v1 = {power: 'paranormal_sangue_sangue_ferro'}
  setCompatibilityDecision(s, 'resource_max:pv', 'separate')
  const rows = [tool],
    actor = '00000000-0000-4000-8000-000000000001',
    character = '00000000-0000-4000-8000-000000000002'
  const calls = []
  const admin = {
    auth: {getUser: async () => ({data: {user: {id: actor}}})},
    from: table => {
      const query = {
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
              : {id: character, owner_id: actor, revision: 1, sheet_data: s},
        }),
        maybeSingle: async () => ({data: null}),
        limit: async () => ({data: rows}),
      }
      return query
    },
    rpc: async (name, args) => {
      if (name === 'load_resource_action_context_v1')
        return {data: {status: 'ready', row: {revision: 1, sheet_data: s}, instances: rows}}
      calls.push({name, args})
      return {data: {id: crypto.randomUUID(), result: args.p_result}}
    },
  }
  const request = body =>
    new Request('https://mesa.test', {
      method: 'POST',
      headers: {authorization: 'Bearer token', origin: 'https://mesa.test'},
      body: JSON.stringify({command_id: crypto.randomUUID(), character_id: character, ...body}),
    })
  const dice = createDiceHandler({admin, allowedOrigins: ['https://mesa.test']})
  const roll = await dice(request({type: 'skill', visibility: 'personal', skill_id: skill(s, 'Investigação').id}))
  assert.equal(roll.status, 200, await roll.text())
  assert.equal(calls[0].args.p_result.details.resolution.value, skillTotal(s, skill(s, 'Investigação'), [], rows).total)
  const game = createGameActionHandler({admin, allowedOrigins: ['https://mesa.test']})
  const action = await game(request({resource: 'pv', delta: -1, reason: 'Teste'}))
  assert.equal(action.status, 200, await action.text())
  assert.equal(calls[1].args.p_max, calculateResource(s, 'pv', rows).effective)
})
