import test from 'node:test'
import assert from 'node:assert/strict'
import {creationDraft, creationErrors, finishCreation} from '../src/domain/character-creation.js'
import {prepareSheetSave} from '../src/domain/character-sheet.js'
import {calculateResource, materializeResources, skillTotal} from '../src/domain/rules/character-calculations.js'
import {initialTrainingPlan} from '../src/domain/rules/initial-training.js'
import {previewNexProgression} from '../src/domain/rules/progression.js'

export function survivorDraft(specialization = 'durao', intellect = 1) {
  const draft = creationDraft('Jogador'),
    sheet = draft.sheet_data
  draft.name = 'Sobrevivente'
  sheet.identity.class = {id: 'sobrevivente', label: 'Sobrevivente', version: 'manual-1'}
  sheet.identity.origin = {id: 'origem_local', label: 'Origem local', version: 'manual-1'}
  Object.assign(sheet.modules.origin_v1, {
    description: 'Origem.',
    ability: 'Habilidade.',
    skill_1: 'acrobacia',
    skill_2: 'artes',
  })
  sheet.attributes.agility.base = 3
  sheet.attributes.vigor.base = 3
  if (intellect === 0) {
    sheet.attributes.intellect.base = 0
    sheet.attributes.strength.base = 2
  }
  sheet.modules.initial_training_v1.free_skills = JSON.stringify(
    intellect ? ['sobrevivencia', 'tatica'] : ['sobrevivencia']
  )
  if (specialization) sheet.modules.survivor_specialization_v1 = {id: specialization}
  return draft
}

test('Sobrevivente exige especialização e 1 + INT perícias livres válidas', () => {
  const draft = survivorDraft('', 1)
  assert.match(creationErrors(draft, 2).join(' '), /especialização inicial/)
  assert.equal(initialTrainingPlan(draft.sheet_data).requiredFree, 2)
  assert.throws(() => finishCreation(draft), /especialização inicial/)
  draft.sheet_data.modules.survivor_specialization_v1 = {id: 'forjado'}
  assert.throws(() => finishCreation(draft), /especialização inicial/)
  draft.sheet_data.modules.survivor_specialization_v1 = {id: 'esperto'}
  draft.sheet_data.modules.initial_training_v1.free_skills = '["sobrevivencia","sobrevivencia"]'
  assert.throws(() => finishCreation(draft), /repetidas/)
})

test('PV, PE, SAN, proficiência e treino inicial seguem a especialização', () => {
  for (const [id, pv] of [
    ['durao', 15],
    ['esperto', 11],
    ['esoterico', 11],
  ]) {
    const saved = finishCreation(survivorDraft(id)).sheet_data
    assert.deepEqual(
      ['pv', 'pe', 'sanidade'].map(key => saved.resources[key].max),
      [pv, 3, 8]
    )
    assert.deepEqual(
      ['pv', 'pe', 'sanidade'].map(key => saved.resources[key].current),
      [pv, 3, 8]
    )
    assert.equal(saved.modules.survivor_specialization_v1.id, id)
    assert.deepEqual(saved.combat.proficiencies, ['Armas simples'])
    assert.equal(
      skillTotal(
        saved,
        saved.skills.find(skill => skill.id === 'sobrevivencia')
      ).training,
      5
    )
    assert.equal(
      skillTotal(
        saved,
        saved.skills.find(skill => skill.id === 'acrobacia')
      ).training,
      5
    )
  }
  const zero = finishCreation(survivorDraft('durao', 0)).sheet_data
  assert.equal(initialTrainingPlan(zero).requiredFree, 1)
  assert.equal(zero.resources.pv.max, 15)
})

test('Durão soma uma vez em recálculos e a progressão por estágios fica indisponível', () => {
  let sheet = finishCreation(survivorDraft()).sheet_data
  assert.equal(calculateResource(sheet, 'pv').specializationBonus, 4)
  sheet = materializeResources(materializeResources(sheet))
  assert.equal(sheet.resources.pv.max, 15)
  sheet.identity.nex = 15
  assert.equal(calculateResource(sheet, 'pv').effective, 15)
  assert.equal(calculateResource(sheet, 'pe').effective, 3)
  assert.throws(() => previewNexProgression(sheet, 20), /Sobrevivente indisponível/)
  sheet.modules.survivor_specialization_v1.id = 'esperto'
  sheet = materializeResources(sheet)
  assert.equal(sheet.resources.pv.max, 11)
  assert.equal(sheet.resources.pv.current, 15)
  const saved = prepareSheetSave({name: 'Sobrevivente', concept: '', sheet_data: sheet}, {sheet_data: sheet})
  assert.deepEqual(saved.sheet_data.combat.proficiencies, ['Armas simples'])
})
