import test from 'node:test'
import assert from 'node:assert/strict'
import {creationDraft, finishCreation} from '../src/domain/character-creation.js'
import {materializeResources} from '../src/domain/rules/character-calculations.js'
import {previewNexProgression} from '../src/domain/rules/progression.js'
import {applyOfficialAbilitySelection} from '../src/domain/rules/official-ability.js'

const names = {
  guiado_pelo_paranormal: 'Guiado pelo Paranormal',
  identificacao_paranormal: 'Identificação Paranormal',
  improvisar_componentes: 'Improvisar Componentes',
  intuicao_paranormal: 'Intuição Paranormal',
  mestre_em_elemento: 'Mestre em Elemento',
  ritual_potente: 'Ritual Potente',
  ritual_predileto: 'Ritual Predileto',
  tatuagem_ritualistica: 'Tatuagem Ritualística',
  especialista_em_elemento: 'Especialista em Elemento',
}
const rows = Object.entries(names).map(([slug, name]) => ({
  id: `ocultista_poder_${slug}`,
  name,
  family: 'ocultista',
  group_name: 'poder',
  data: {requisitos: slug === 'mestre_em_elemento' ? 'Especialista em Elemento; NEX 45%' : null},
}))
function state(nex = 10) {
  const draft = creationDraft('Jogador'),
    s = draft.sheet_data
  draft.name = 'Ocultista'
  s.attributes.agility.base = 3
  s.attributes.vigor.base = 3
  s.identity.class = {id: 'ocultista', label: 'Ocultista', version: 'manual-1'}
  s.identity.origin = {id: 'custom-origin', label: 'Origem', version: 'mesa-origin-v1'}
  Object.assign(s.modules.origin_v1, {
    description: 'Origem.',
    ability: 'Poder.',
    skill_1: 'acrobacia',
    skill_2: 'artes',
  })
  s.modules.initial_training_v1.free_skills = JSON.stringify(['adestramento', 'atletismo', 'atualidades', 'ciencias'])
  const sheet = finishCreation(draft).sheet_data
  sheet.identity.nex = nex
  return materializeResources(sheet)
}
const select = (sheet, target, id, extras = {}, events = [], knownRituals = []) =>
  applyOfficialAbilitySelection({
    sheet,
    preview: previewNexProgression(sheet, target),
    selection: {kind: 'power', id: `ocultista_poder_${id}`, ...extras},
    rows,
    events,
    knownRituals,
  })

test('seis poderes situacionais são selecionáveis sem cálculos automáticos inventados', () => {
  for (const id of [
    'guiado_pelo_paranormal',
    'identificacao_paranormal',
    'improvisar_componentes',
    'intuicao_paranormal',
    'ritual_potente',
    'tatuagem_ritualistica',
  ]) {
    const sheet = state()
    const result = select(sheet, 15, id)
    assert.equal(result.selection.class_power_id, `ocultista_poder_${id}`)
    assert.equal(result.sheet.resources.pv.max, previewNexProgression(sheet, 15).sheet.resources.pv.max)
  }
})

test('Mestre em Elemento exige Especialista em Elemento e NEX 45%; escolhas de elemento persistem', () => {
  const sheet = state(40),
    prior = [
      {
        snapshot: {
          ability_selection: {class_power_id: 'ocultista_poder_especialista_em_elemento', class_power_element: 'Morte'},
        },
      },
    ]
  assert.match(select(sheet, 45, 'mestre_em_elemento', {element: 'Morte'}).warnings.join(' | '), /Pré-requisitos/)
  assert.throws(() => select(sheet, 45, 'mestre_em_elemento', {}, prior), /elemento válido/)
  const result = select(sheet, 45, 'mestre_em_elemento', {element: 'Morte'}, prior)
  assert.equal(result.selection.class_power_element, 'Morte')
  assert.equal(result.sheet.modules.official_ability_choices_v1.class_element_nex_45, 'Morte')
  assert.throws(() => select(state(10), 15, 'especialista_em_elemento'), /elemento válido/)
  assert.equal(
    select(state(10), 15, 'especialista_em_elemento', {element: 'Energia'}).selection.class_power_element,
    'Energia'
  )
})

test('Ritual Predileto exige ritual da própria ficha com quantidade positiva e guarda a escolha', () => {
  const sheet = state(),
    id = '00000000-0000-4000-8000-000000000077'
  const owned = [{id, data: {quantity: 1, snapshot: {type: 'ritual', name: 'Ritual conhecido'}}}]
  assert.throws(() => select(sheet, 15, 'ritual_predileto', {ritual_id: id}), /ritual conhecido/)
  assert.throws(
    () =>
      select(
        sheet,
        15,
        'ritual_predileto',
        {ritual_id: id},
        [],
        [{...owned[0], data: {...owned[0].data, quantity: 0}}]
      ),
    /ritual conhecido/
  )
  const result = select(sheet, 15, 'ritual_predileto', {ritual_id: id}, [], owned)
  assert.equal(result.selection.class_power_ritual_id, id)
  assert.equal(result.sheet.modules.official_ability_choices_v1.class_ritual_nex_15, id)
  assert.equal(result.references.at(-1).label, 'Ritual conhecido')
})
