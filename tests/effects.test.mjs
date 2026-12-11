import test from 'node:test'
import assert from 'node:assert/strict'
import {emptySheet} from '../src/domain/character-sheet.js'
import {resolveEffects, resolveDiceEffects, transitionEffectState} from '../src/domain/effects/engine.js'
import {collectEffectSources, effectContext} from '../src/domain/effects/sources.js'
import {
  calculateResource,
  effectiveAttribute,
  materializeResources,
  skillTotal,
} from '../src/domain/rules/character-calculations.js'
import {rollSkill} from '../src/domain/rules/skill-roll.js'

const rules = {system: 'mesa-manual', version: '1', modules: [], options: {}}
function effect(id, kind = 'skill', key = 'pontaria', value = 2, patch = {}) {
  return {
    schema_version: 1,
    id,
    source: {id: 'sample', version: '1', label: 'Exemplo'},
    target: {kind, key},
    operation: 'add',
    value,
    bonus_type: 'manual',
    trigger: 'always',
    duration: {unit: 'until_removed'},
    conditions: [],
    priority: 0,
    stacking: 'stack',
    active: true,
    ...patch,
  }
}
const source = (e, patch = {}) => ({
  instanceId: `source:${e.id}`,
  type: 'test',
  name: e.source.label,
  rules,
  effect: e,
  ...patch,
})
function sheet() {
  const s = emptySheet()
  s.skills = [
    {
      id: 'pontaria',
      name: 'Pontaria',
      attribute: 'agility',
      training: 'untrained',
      bonus: 0,
      penalty: 0,
      modifiers: [],
    },
  ]
  s.attributes.agility = {base: 2, modifiers: []}
  s.resources.pv = {current: 10, max: 10}
  return s
}
const resolve = (base, sources, target = {kind: 'skill', key: 'pontaria'}, context = {}) =>
  resolveEffects({base, target, rules, sources, context})

test('alvo, sinal, contexto e condição são explícitos', () => {
  const plus = source(effect('plus')),
    minus = source(effect('minus', 'skill', 'pontaria', 2, {operation: 'subtract'}))
  assert.equal(resolve(5, [plus, minus]).value, 5)
  const agility = source(effect('agi', 'skill', 'test:agility', 3))
  assert.equal(resolve(2, [agility], {kind: 'attribute', key: 'agility'}).value, 2)
  assert.equal(resolve(2, [agility], {kind: 'skill', key: 'test:agility'}).value, 5)
  const melee = source(effect('melee', 'damage', 'melee', 2))
  assert.equal(resolve(4, [melee], {kind: 'damage', key: 'melee'}).value, 6)
  assert.equal(resolve(4, [melee], {kind: 'damage', key: 'ranged'}).value, 4)
  const conditional = source(
    effect('conditional', 'skill', 'pontaria', 4, {
      conditions: [{target: {kind: 'resource_max', key: 'pv'}, comparison: 'gte', value: 10}],
    })
  )
  assert.equal(resolve(0, [conditional]).value, 0)
  assert.equal(resolve(0, [conditional], undefined, {values: {'resource_max:pv': 10}}).value, 4)
  assert.equal(resolve(0, [source(effect('disabled'), {active: false})]).value, 0)
})

test('acumulação e precedência são determinísticas e explicadas', () => {
  const a = source(effect('a', 'skill', 'pontaria', 2, {bonus_type: 'item', stacking: 'highest'}))
  const b = source(effect('b', 'skill', 'pontaria', 4, {bonus_type: 'item', stacking: 'highest'}))
  const result = resolve(3, [a, b])
  assert.equal(result.value, 7)
  assert.equal(result.ignored.length, 1)
  assert.equal(result.explanation.result, 7)
  assert.equal(
    resolve(
      3,
      [a, b].map(s => ({...s, effect: {...s.effect, stacking: 'lowest'}}))
    ).value,
    5
  )
  assert.equal(
    resolve(
      3,
      [a, b].map(s => ({...s, effect: {...s.effect, stacking: 'stack'}}))
    ).value,
    9
  )
  assert.equal(resolve(3, [a, {...b, effect: {...b.effect, stacking: 'stack'}}]).value, 3)
  const operations = [
    source(effect('replace', 'skill', 'pontaria', 8, {operation: 'replace'})),
    source(effect('multiply', 'skill', 'pontaria', 2, {operation: 'multiply', bonus_type: 'factor'})),
    source(effect('add', 'skill', 'pontaria', 1, {bonus_type: 'flat'})),
  ]
  assert.equal(resolve(3, operations).value, 18)
  assert.deepEqual(
    resolve(3, operations).explanation.steps.map(x => x.result),
    [8, 9, 18]
  )
})

test('entradas inválidas, ciclos e overflow falham de modo seguro', () => {
  const circular = source(
    effect('cycle', 'skill', 'pontaria', 2, {
      conditions: [{target: {kind: 'skill', key: 'pontaria'}, comparison: 'gt', value: 1}],
    })
  )
  assert.equal(resolve(1, [circular]).value, 1)
  assert.match(resolve(1, [circular]).ignored[0].reason, /circular/)
  assert.equal(resolve(1, [source({...effect('bad'), operation: 'eval'})]).value, 1)
  assert.equal(resolve(1, [source(effect('badnum', 'skill', 'pontaria', Infinity))]).value, 1)
  assert.equal(
    resolve(1, [source(effect('duplicate')), source(effect('duplicate'), {instanceId: 'source:duplicate'})]).value,
    3
  )
  assert.throws(() => resolve(1e9, [source(effect('overflow'))]), /limites/)
})

test('ficha, rolagem e recursos usam fontes sem alterar a base', () => {
  const s = sheet()
  s.effects = [
    effect('skill', 'skill', 'pontaria', 2),
    effect('attr', 'attribute', 'agility', 1),
    effect('test', 'skill', 'test:agility', 3),
    effect('pv', 'resource_max', 'pv', 5),
  ]
  const before = structuredClone(s),
    calc = skillTotal(s, s.skills[0])
  assert.equal(calc.total, 5)
  assert.equal(effectiveAttribute(s, 'agility'), 3)
  assert.equal(calculateResource(s, 'pv').effective, 15)
  assert.equal(calculateResource(s, 'pv').current, 10)
  assert.equal(materializeResources(s).resources.pv.max, 10)
  const roll = rollSkill(s, s.skills[0], {d20: () => 10, now: () => '2026-11-06T00:00:00Z'})
  assert.equal(roll.total, 15)
  assert.equal(roll.resolution.value, 5)
  assert.deepEqual(s, before)
})

test('instância equipa, desequipa e conserva estado após serialização', () => {
  const s = sheet(),
    model = {
      schema_version: 1,
      name: 'Amuleto',
      type: 'equipment',
      description: '',
      secondary_elements: [],
      rules,
      mechanics: {},
      effects: [effect('weapon', 'skill', 'pontaria', 2)],
    }
  const row = {
    id: '00000000-0000-4000-8000-000000000001',
    data: {snapshot: model, quantity: 1, equipped: true, state: {}, modifications: [], curses: [], adjustments: []},
  }
  const value = () => skillTotal(s, s.skills[0], [], [row]).total
  assert.equal(value(), 2)
  assert.equal(value(), 2)
  row.data.equipped = false
  assert.equal(value(), 0)
  row.data.equipped = true
  assert.equal(value(), 2)
  const loaded = JSON.parse(JSON.stringify(row))
  assert.equal(skillTotal(s, s.skills[0], [], [loaded]).total, 2)
  // Armas contam sempre como empunhadas.
  const weapon = {...row, data: {...row.data, equipped: false, snapshot: {...model, type: 'weapon'}}}
  assert.equal(skillTotal(s, s.skills[0], [], [weapon]).total, 2)
})

test('poder ativável e passivo, modificação e maldição preservam fonte própria', () => {
  const s = sheet(),
    passive = effect('passive', 'skill', 'pontaria', 1),
    active = effect('active', 'skill', 'pontaria', 4)
  const power = {
    schema_version: 1,
    name: 'Poder',
    type: 'power',
    description: '',
    secondary_elements: [],
    rules,
    effects: [],
    mechanics: {passive_effects: [passive], active_effects: [active]},
  }
  const row = {
    id: '00000000-0000-4000-8000-000000000002',
    data: {snapshot: power, quantity: 1, equipped: false, state: {}, modifications: [], curses: [], adjustments: []},
  }
  assert.equal(skillTotal(s, s.skills[0], [], [row]).total, 1)
  row.data.state.effect_power_active = true
  assert.equal(skillTotal(s, s.skills[0], [], [row]).total, 5)
  row.data.state.effect_power_active = false
  assert.equal(skillTotal(s, s.skills[0], [], [row]).total, 1)
  const weapon = {
    schema_version: 1,
    name: 'Arma',
    type: 'weapon',
    description: '',
    secondary_elements: [],
    rules,
    effects: [effect('weapon', 'damage', 'melee', 2)],
    mechanics: {},
  }
  row.data.snapshot = weapon
  row.data.equipped = true
  row.data.modifications = [
    {
      schema_version: 1,
      name: 'Mod',
      type: 'modification',
      description: '',
      secondary_elements: [],
      rules,
      effects: [effect('mod', 'damage', 'melee', 1)],
      mechanics: {},
    },
  ]
  row.data.curses = [
    {
      schema_version: 1,
      name: 'Maldição',
      type: 'curse',
      description: '',
      secondary_elements: [],
      rules,
      effects: [effect('curse', 'damage', 'melee', 2, {operation: 'subtract'})],
      mechanics: {},
    },
  ]
  const result = resolve(0, collectEffectSources(s, [row]), {kind: 'damage', key: 'melee'})
  assert.equal(result.value, 1)
  assert.deepEqual(result.applied.map(x => x.sourceName).sort(), ['Arma', 'Maldição', 'Mod'])
  assert.equal(weapon.effects[0].value, 2)
})

test('ritual armazenado não conjura nem consome recurso automaticamente', () => {
  const s = sheet(),
    ritual = {
      schema_version: 1,
      name: 'Ritual',
      type: 'ritual',
      description: '',
      secondary_elements: [],
      rules,
      effects: [effect('ritual', 'skill', 'pontaria', 3)],
      mechanics: {costs: {pe: 2}},
    }
  const row = {
    id: '00000000-0000-4000-8000-000000000003',
    data: {snapshot: ritual, quantity: 1, equipped: false, state: {}, modifications: [], curses: [], adjustments: []},
  }
  assert.equal(skillTotal(s, s.skills[0], [], [row]).total, 0)
  assert.equal(s.resources.pv.current, 10)
  row.data.state.effect_creation_ritual = true
  assert.equal(skillTotal(s, s.skills[0], [], [row]).total, 3)
  assert.equal(s.resources.pv.current, 10)
})

test('efeito repetido no snapshot não aplica duas vezes', () => {
  const s = sheet(),
    same = effect('same', 'skill', 'pontaria', 2),
    model = {
      schema_version: 1,
      name: 'Poder',
      type: 'power',
      description: '',
      secondary_elements: [],
      rules,
      effects: [same],
      mechanics: {effects: [structuredClone(same)]},
    }
  const row = {
    id: '00000000-0000-4000-8000-000000000004',
    data: {snapshot: model, quantity: 1, equipped: false, state: {}, modifications: [], curses: [], adjustments: []},
  }
  const result = resolve(0, collectEffectSources(s, [row]))
  assert.equal(result.value, 2)
  assert.match(result.ignored.find(e => /duplicados/.test(e.reason)).reason, /duplicados/)
})

test('regras incompatíveis e gatilhos sem contexto são ignorados', () => {
  const different = {system: 'outro', version: '1', modules: [], options: {}}
  const mismatch = source(effect('foreign'), {rules: different})
  const triggered = source(effect('triggered', 'skill', 'pontaria', 3, {trigger: 'melee'}))
  assert.equal(resolve(1, [mismatch, triggered]).value, 1)
  assert.equal(resolve(1, [mismatch, triggered], undefined, {triggers: ['melee']}).value, 4)
})

test('condição ativa é gatilho rastreável; condição inativa não aplica', () => {
  const s = sheet()
  s.conditions = [{id: 'medo', version: '1', label: 'Medo'}]
  s.effects = [effect('fear', 'skill', 'pontaria', 2, {operation: 'subtract', trigger: 'condition:medo'})]
  assert.equal(skillTotal(s, s.skills[0]).total, -2)
  s.modules.condition_0 = {active: false}
  assert.equal(skillTotal(s, s.skills[0]).total, 0)
  assert.deepEqual(effectContext(s).triggers, [])
})

test('mínimo, máximo, substituição, arredondamento e empate explícitos', () => {
  const sources = [
    source(effect('floor', 'skill', 'pontaria', 4, {operation: 'minimum', bonus_type: 'floor'})),
    source(effect('cap', 'skill', 'pontaria', 7, {operation: 'maximum', bonus_type: 'cap'})),
    source(effect('factor', 'skill', 'pontaria', 1.5, {operation: 'multiply', bonus_type: 'factor'})),
  ]
  assert.equal(
    resolveEffects({base: 2, target: {kind: 'skill', key: 'pontaria'}, rules, sources, rounding: 'floor'}).value,
    6
  )
  const a = source(effect('a', 'skill', 'pontaria', 3, {stacking: 'replace', priority: 1}))
  const b = source(effect('b', 'skill', 'pontaria', 4, {stacking: 'replace', priority: 0}))
  assert.equal(resolve(0, [b, a]).value, 3)
  assert.equal(resolve(0, [a, {...b, effect: {...b.effect, value: 3, priority: 1}}]).value, 3)
})

test('dados estruturados exigem política explícita e não são rolados', () => {
  const dice = source(
    effect('extra', 'damage', 'melee', 2, {operation: 'modify_dice', dice: {count: 1, sides: 6, modifier: 0}})
  )
  delete dice.effect.value
  assert.throws(
    () =>
      resolveDiceEffects({
        expression: [{count: 2, sides: 8, modifier: 0}],
        target: {kind: 'damage', key: 'melee'},
        rules,
        sources: [dice],
      }),
    /política/
  )
  const result = resolveDiceEffects({
    expression: [{count: 2, sides: 8, modifier: 0}],
    target: {kind: 'damage', key: 'melee'},
    rules,
    sources: [dice],
    policy: 'append',
  })
  assert.deepEqual(result.expression, [
    {count: 2, sides: 8, modifier: 0},
    {count: 1, sides: 6, modifier: 0},
  ])
  assert.equal(result.applied.length, 1)
})

test('ativação e duração avançam só por comando explícito', () => {
  const state = {active_power: false, ended_power: false, remaining_power: 3}
  const active = transitionEffectState(state, {type: 'activate', id: 'power'})
  assert.equal(active.active_power, true)
  assert.deepEqual(transitionEffectState(active, {type: 'activate', id: 'power'}), active)
  const advanced = transitionEffectState(active, {type: 'advance', id: 'power', amount: 1})
  assert.equal(advanced.remaining_power, 2)
  assert.equal(JSON.parse(JSON.stringify(advanced)).remaining_power, 2)
  const ended = transitionEffectState(advanced, {type: 'end', id: 'power'})
  assert.equal(ended.active_power, false)
  assert.throws(() => transitionEffectState(ended, {type: 'activate', id: 'power'}), /encerrado/)
  assert.equal(state.remaining_power, 3)
})

test('origem cria fonte rastreável sem duplicar treinamento', () => {
  const s = sheet()
  s.modules.origin_v1 = {
    skill_1: 'pontaria',
    skill_2: 'fortitude',
    effects: JSON.stringify([{id: 'legacy', kind: 'skill', target: 'pontaria', value: 2, context: ''}]),
  }
  assert.equal(skillTotal(s, s.skills[0]).total, 7)
  assert.equal(collectEffectSources(s).filter(x => x.type === 'origin').length, 1)
})
