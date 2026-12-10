import test from 'node:test'
import assert from 'node:assert/strict'
import {emptySheet, basicSkills} from '../src/domain/character-sheet.js'
import {previewNexProgression} from '../src/domain/rules/progression.js'
import {
  applyNexAdvancement,
  advancementRequirements,
  advancementRitualSlots,
} from '../src/domain/rules/nex-advancement.js'

const classes = ['combatente', 'especialista', 'ocultista']
const skills = basicSkills().map(row => ({...row, training: 'trained'}))
const makeSheet = (classId, nex = 5, trail = null) => {
  const sheet = emptySheet()
  sheet.identity = {
    nex,
    class: {id: classId, label: classId, version: '1'},
    ...(trail ? {path: {id: `${classId}_trilha_${trail}`, label: trail, version: '1'}} : {}),
  }
  sheet.attributes = Object.fromEntries(
    ['agility', 'strength', 'intellect', 'presence', 'vigor'].map(key => [key, {base: 1, modifiers: []}])
  )
  sheet.skills = structuredClone(skills)
  sheet.resources = {pv: {current: 44, max: 60}, pe: {current: 7, max: 12}, sanidade: {current: 0, max: 20}}
  sheet.modules = {
    mesa_editor_v1: {progression_mode: 'nex'},
    resource_pv: {mode: 'custom', initial: 60, gain: 10},
    resource_pe: {mode: 'custom', initial: 12, gain: 3},
    resource_sanidade: {mode: 'custom', initial: 20, gain: 5},
  }
  return sheet
}
const abilityRows = classes.flatMap(family => [
  {
    id: `${family}_trilha_base`,
    family,
    group_name: 'trilha',
    track: 'Base',
    nex: 10,
    name: 'Primeira habilidade',
    data: {efeito: 'Benefício registrado.'},
  },
  {
    id: `${family}_trilha_outra`,
    family,
    group_name: 'trilha',
    track: 'Outra',
    nex: 10,
    name: 'Outra habilidade',
    data: {efeito: 'Benefício registrado.'},
  },
  ...[40, 65, 99].map(nex => ({
    id: `${family}_trilha_base_${nex}`,
    family,
    group_name: 'trilha',
    track: 'Base',
    nex,
    name: `Habilidade ${nex}`,
    data: {efeito: 'Benefício registrado.'},
  })),
  {id: `${family}_poder_teste`, family, group_name: 'poder', name: 'Poder Teste', data: {}},
  {id: `${family}_poder_treinamento`, family, group_name: 'poder', name: 'Treinamento em Perícia', data: {}},
  ...(family === 'especialista'
    ? [{id: 'especialista_poder_mochila', family, group_name: 'poder', name: 'Mochila de Utilidades', data: {}}]
    : []),
])
abilityRows.push({
  id: 'combatente_trilha_tropa',
  family: 'combatente',
  group_name: 'trilha',
  track: 'Tropa de Choque',
  nex: 10,
  name: 'Casca Grossa',
  data: {efeito: '+1 PV por 5% de NEX.'},
})
const ritualRows = [
  {id: 'ritual_a', name: 'Ritual A', circle: 1, element: 'Energia', data: {elementos: ['Energia']}},
  {id: 'ritual_b', name: 'Ritual B', circle: 2, element: 'Morte', data: {elementos: ['Morte']}},
  {id: 'ritual_c', name: 'Ritual C', circle: 1, element: 'Conhecimento', data: {elementos: ['Conhecimento']}},
  {
    id: 'amaldicoar_arma',
    name: 'Amaldiçoar Arma',
    circle: 1,
    element: 'Varia',
    data: {elementos: ['Energia', 'Morte']},
  },
  {id: 'conhecendo_o_medo', name: 'Conhecendo o Medo', circle: 4, element: 'Medo', data: {elementos: ['Medo']}},
]
const apply = (sheet, target, choices, extras = {}) =>
  applyNexAdvancement({
    sheet,
    preview: previewNexProgression(sheet, target),
    choices,
    abilities: abilityRows,
    rituals: ritualRows,
    events: [
      ...(sheet.identity.path
        ? [
            {
              snapshot: {
                ability_selection: {
                  kind: 'trail',
                  nex: 10,
                  trail: sheet.identity.path.label,
                  trail_id: sheet.identity.path.id,
                },
              },
            },
          ]
        : []),
      ...(extras.events ?? []),
    ],
    ...Object.fromEntries(Object.entries(extras).filter(([key]) => key !== 'events')),
  })

// Regras do livro viram aviso: a evolução é aceita e o aviso fica em result.warnings.
const warned = (result, pattern) => {
  assert.match(result.warnings.join(' | '), pattern)
  return result
}

test('três classes exigem trilha no 10%, concedem habilidade e preservam pontos perdidos', () => {
  for (const classId of classes) {
    const sheet = makeSheet(classId)
    const rituals = classId === 'ocultista' ? [{id: 'ritual_a', element: 'Energia'}] : []
    assert.throws(() => apply(sheet, 10, {rituals}), /trilha/)
    const result = apply(sheet, 10, {ability: {kind: 'trail', id: `${classId}_trilha_base`}, rituals})
    assert.equal(result.sheet.identity.path.label, 'Base')
    assert.deepEqual([result.sheet.resources.pv.current, result.sheet.resources.pv.max], [54, 70])
    assert.deepEqual([result.sheet.resources.pe.current, result.sheet.resources.pe.max], [10, 15])
    assert.deepEqual([result.sheet.resources.sanidade.current, result.sheet.resources.sanidade.max], [5, 25])
    assert.equal(sheet.identity.nex, 5)
  }
})

test('poderes de classe exigidos e habilidades fixas de trilha são registrados', () => {
  for (const classId of ['combatente', 'especialista']) {
    const sheet = makeSheet(classId, 10, 'Base')
    const chosen = apply(sheet, 15, {ability: {kind: 'power', id: `${classId}_poder_teste`}, rituals: []})
    assert.equal(chosen.abilitySelection.class_power_id, `${classId}_poder_teste`)
    const fixed = apply(makeSheet(classId, 40, 'Base'), 45, {
      ability: {kind: 'power', id: `${classId}_poder_teste`},
      rituals: [],
    })
    assert.equal(fixed.sheet.identity.nex, 45)
    const at65 = apply(makeSheet(classId, 60, 'Base'), 65, {rituals: []})
    assert.ok(at65.references.some(row => row.id === `${classId}_trilha_base_65`))
  }
})

test('atributo e versatilidade no 50% preservam trilha principal; acima de 5 só avisa', () => {
  for (const classId of ['combatente', 'especialista']) {
    const sheet = makeSheet(classId, 45, 'Base')
    const result = apply(sheet, 50, {
      attribute: 'intellect',
      versatility: {kind: 'trail', id: `${classId}_trilha_outra`},
      rituals: [],
    })
    assert.equal(result.sheet.attributes.intellect.base, 2)
    assert.equal(result.sheet.identity.path.label, 'Base')
    assert.equal(result.versatilitySelection.trail, 'Outra')
    warned(
      apply(sheet, 50, {
        attribute: 'intellect',
        versatility: {kind: 'trail', id: `${classId}_trilha_base`},
        rituals: [],
      }),
      /já escolhida/
    )
    sheet.attributes.intellect.base = 5
    const above = warned(
      apply(sheet, 50, {
        attribute: 'intellect',
        versatility: {kind: 'trail', id: `${classId}_trilha_outra`},
        rituals: [],
      }),
      /acima de 5/
    )
    assert.equal(above.sheet.attributes.intellect.base, 6)
  }
  const specialist = makeSheet('especialista', 45, 'Base')
  const power = apply(specialist, 50, {
    attribute: 'agility',
    versatility: {kind: 'power', id: 'especialista_poder_teste'},
    rituals: [],
  })
  assert.equal(power.versatilitySelection.class_power_id, 'especialista_poder_teste')
  warned(
    apply(
      specialist,
      50,
      {attribute: 'agility', versatility: {kind: 'power', id: 'especialista_poder_teste'}, rituals: []},
      {events: [{snapshot: {ability_selection: {class_power_id: 'especialista_poder_teste'}}}]}
    ),
    /já escolhido/
  )
})

test('grau de treinamento 35/70 exige quantidade da classe e sobe exatamente um grau', () => {
  for (const classId of classes) {
    const at35 = makeSheet(classId, 30, 'Base')
    const count35 = advancementRequirements(at35, 35).trainingCount
    const selected35 = at35.skills.slice(0, count35).map(row => row.id)
    assert.throws(
      () =>
        apply(at35, 35, {
          training: selected35.slice(1),
          rituals: classId === 'ocultista' ? [{id: 'ritual_a', element: 'Energia'}] : [],
        }),
      /perícias diferentes/
    )
    const choices35 = {
      training: selected35,
      rituals: classId === 'ocultista' ? [{id: 'ritual_a', element: 'Energia'}] : [],
    }
    const result35 = apply(at35, 35, choices35)
    assert.equal(result35.sheet.skills[0].training, 'veteran')
    const at70 = makeSheet(classId, 65, 'Base')
    const count70 = advancementRequirements(at70, 70).trainingCount
    at70.skills[0].training = 'veteran'
    const choices70 = {
      training: at70.skills.slice(0, count70).map(row => row.id),
      rituals: classId === 'ocultista' ? [{id: 'ritual_a', element: 'Energia'}] : [],
    }
    const result70 = apply(at70, 70, choices70)
    assert.equal(result70.sheet.skills[0].training, 'expert')
    assert.equal(result70.sheet.skills[1].training, 'veteran')
  }
})

test('Ocultista precisa de ritual novo, respeita círculo, Graduado e ritual fixo do 99%', () => {
  const sheet = makeSheet('ocultista', 20, 'Base')
  assert.throws(() => apply(sheet, 25, {rituals: []}), /ritual/)
  const above = warned(apply(sheet, 25, {rituals: [{id: 'conhecendo_o_medo', element: 'Medo'}]}), /círculo/)
  assert.match(above.warnings.join(' | '), /Medo/)
  assert.equal(above.rituals[0].id, 'conhecendo_o_medo')
  const result = apply(sheet, 25, {rituals: [{id: 'ritual_b', element: 'Morte'}]})
  assert.equal(result.rituals[0].id, 'ritual_b')
  assert.equal(advancementRitualSlots(makeSheet('ocultista', 5), 10, 'Graduado').length, 2)
  const secondary = makeSheet('ocultista', 45, 'Base')
  assert.deepEqual(
    advancementRitualSlots(secondary, 50, 'Base', 'ritual_a', [], 'Graduado').map(slot => slot.circle),
    [2, 1]
  )
  assert.deepEqual(
    advancementRitualSlots(secondary, 55, 'Base', null, [], 'Graduado').map(slot => slot.circle),
    [3, 3]
  )
  const at99 = makeSheet('ocultista', 95, 'Graduado')
  const rows = [
    ...abilityRows,
    {
      id: 'ocultista_graduado_99',
      family: 'ocultista',
      group_name: 'trilha',
      track: 'Graduado',
      nex: 99,
      name: 'Conhecendo o Medo',
      data: {},
    },
  ]
  const final = applyNexAdvancement({
    sheet: at99,
    preview: previewNexProgression(at99, 99),
    choices: {
      rituals: [
        {id: 'ritual_a', element: 'Energia'},
        {id: 'conhecendo_o_medo', element: 'Medo'},
      ],
    },
    abilities: rows,
    rituals: ritualRows,
    events: [
      {snapshot: {ability_selection: {kind: 'trail', nex: 10, trail: 'Graduado', trail_id: at99.identity.path.id}}},
    ],
  })
  assert.equal(final.rituals[1].kind, 'fixed')
  assert.equal(final.sheet.identity.nex, 99)
})

test('Casca Grossa soma PV atual e máximo uma vez por marco; fichas legadas não duplicam ajuste', () => {
  const initial = makeSheet('combatente')
  const first = apply(initial, 10, {ability: {kind: 'trail', id: 'combatente_trilha_tropa'}, rituals: []}).sheet
  assert.deepEqual([first.resources.pv.current, first.resources.pv.max], [56, 72])
  assert.equal(first.modules.official_trail_resource_v1.tropa_pv_applied, 2)
  const second = apply(first, 15, {ability: {kind: 'power', id: 'combatente_poder_teste'}, rituals: []}).sheet
  assert.deepEqual([second.resources.pv.current, second.resources.pv.max], [67, 83])
  const legacy = makeSheet('combatente', 40, 'Tropa de Choque')
  const result = apply(legacy, 45, {ability: {kind: 'power', id: 'combatente_poder_teste'}, rituals: []}).sheet
  assert.equal(result.modules.official_trail_resource_v1, undefined)
})

test('Treinamento em Perícia exige duas escolhas e respeita os graus por NEX', () => {
  const low = makeSheet('combatente', 10, 'Base')
  low.skills[0].training = 'untrained'
  low.skills[1].training = 'untrained'
  assert.throws(
    () => apply(low, 15, {ability: {kind: 'power', id: 'combatente_poder_treinamento'}, rituals: []}),
    /duas perícias/
  )
  const first = apply(low, 15, {
    ability: {kind: 'power', id: 'combatente_poder_treinamento', skill_ids: [low.skills[0].id, low.skills[1].id]},
    rituals: [],
  })
  assert.equal(first.sheet.skills[0].training, 'trained')
  const high = makeSheet('combatente', 70, 'Base')
  high.skills[0].training = 'veteran'
  const latter = apply(high, 75, {
    ability: {kind: 'power', id: 'combatente_poder_treinamento', skill_ids: [high.skills[0].id, high.skills[1].id]},
    rituals: [],
  })
  assert.equal(latter.sheet.skills[0].training, 'expert')
  assert.equal(latter.sheet.skills[1].training, 'veteran')
})

test('campos editáveis da ficha não comprovam trilha, versatilidade ou bônus de PV', () => {
  const forged = makeSheet('ocultista', 35, 'Graduado')
  assert.throws(
    () =>
      applyNexAdvancement({
        sheet: forged,
        preview: previewNexProgression(forged, 40),
        choices: {rituals: [{id: 'ritual_a', element: 'Energia'}]},
        abilities: abilityRows,
        rituals: ritualRows,
        events: [],
      }),
    /não comprovada/
  )
  const altered = makeSheet('ocultista', 50, 'Graduado')
  const trusted = [
    {snapshot: {ability_selection: {kind: 'trail', nex: 10, trail: 'Base', trail_id: 'ocultista_trilha_Base'}}},
  ]
  assert.throws(
    () =>
      applyNexAdvancement({
        sheet: altered,
        preview: previewNexProgression(altered, 55),
        choices: {rituals: [{id: 'ritual_a', element: 'Energia'}]},
        abilities: abilityRows,
        rituals: ritualRows,
        events: trusted,
      }),
    /diverge/
  )
  const falseExtra = makeSheet('ocultista', 50, 'Base')
  falseExtra.modules.official_ability_choices_v1 = {versatility_50: 'ocultista_trilha_saber_ampliado'}
  const clean = applyNexAdvancement({
    sheet: falseExtra,
    preview: previewNexProgression(falseExtra, 55),
    choices: {rituals: [{id: 'ritual_a', element: 'Energia'}]},
    abilities: abilityRows,
    rituals: ritualRows,
    events: trusted,
  })
  assert.equal(clean.rituals.length, 1)
  const shock = makeSheet('combatente', 10, 'Tropa de Choque')
  shock.modules.official_trail_resource_v1 = {tropa_pv_applied: -100}
  assert.throws(
    () => apply(shock, 15, {ability: {kind: 'power', id: 'combatente_poder_teste'}, rituals: []}),
    /inconsistente/
  )
})

test('Mochila de Utilidades exige item da ficha e recusa arma', () => {
  const sheet = makeSheet('especialista', 10, 'Base')
  const item = {id: 'item-1', data: {quantity: 1, snapshot: {type: 'equipment', name: 'Kit'}}}
  const weapon = {id: 'arma-1', data: {quantity: 1, snapshot: {type: 'weapon', name: 'Pistola'}}}
  const choice = id => ({ability: {kind: 'power', id: 'especialista_poder_mochila', item_id: id}, rituals: []})
  assert.throws(() => apply(sheet, 15, choice(item.id)), /item existente/)
  assert.throws(() => apply(sheet, 15, choice(weapon.id), {instances: [item, weapon]}), /item existente/)
  assert.equal(
    apply(sheet, 15, choice(item.id), {instances: [item, weapon]}).abilitySelection.class_power_item_id,
    item.id
  )
})
