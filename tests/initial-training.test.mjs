import test from 'node:test'
import assert from 'node:assert/strict'
import {creationDraft, creationErrors, finishCreation} from '../src/domain/character-creation.js'
import {initialTrainingPlan} from '../src/domain/rules/initial-training.js'
import {skillTotal} from '../src/domain/rules/character-calculations.js'
import {adaptSheet} from '../src/domain/character-sheet.js'

function draft(classId, intellect = 1, origin = ['acrobacia', 'artes']) {
  const result = creationDraft('Jogador'),
    sheet = result.sheet_data
  result.name = 'Agente'
  sheet.identity.class = {id: classId, label: classId, version: 'manual-1'}
  sheet.identity.origin = {id: 'custom-origin', label: 'Homebrew', version: 'mesa-origin-v1'}
  Object.assign(sheet.modules.origin_v1, {
    description: 'Origem pessoal.',
    ability: 'Poder pessoal.',
    skill_1: origin[0],
    skill_2: origin[1],
  })
  sheet.attributes.agility.base = 3
  sheet.attributes.vigor.base = 3
  if (intellect === 0) {
    sheet.attributes.intellect.base = 0
    sheet.attributes.strength.base = 2
  }
  return result
}
const choose = (draft, style, resistance, free) =>
  Object.assign(draft.sheet_data.modules.initial_training_v1, {
    combat_style: style,
    combat_resistance: resistance,
    free_skills: JSON.stringify(free),
  })
const training = (sheet, id) =>
  skillTotal(
    sheet,
    sheet.skills.find(skill => skill.id === id)
  ).training

test('Combatente valida duas escolhas obrigatórias e 1 + INT livres, inclusive INT 0', () => {
  for (const intellect of [0, 1]) {
    const value = draft('combatente', intellect)
    choose(value, 'luta', 'fortitude', intellect ? ['sobrevivencia', 'tatica'] : ['sobrevivencia'])
    const saved = finishCreation(value).sheet_data
    assert.equal(training(saved, 'luta'), 5)
    assert.equal(training(saved, 'fortitude'), 5)
    assert.equal(training(saved, 'sobrevivencia'), 5)
    assert.equal(
      saved.modules.initial_training_v1.free_skills,
      value.sheet_data.modules.initial_training_v1.free_skills
    )
  }
})

test('Especialista recebe 7 + INT escolhas livres sem repetir a origem', () => {
  for (const intellect of [0, 1]) {
    const value = draft('especialista', intellect)
    const free = [
      'adestramento',
      'atletismo',
      'atualidades',
      'ciencias',
      'crime',
      'diplomacia',
      'enganacao',
      'furtividade',
    ].slice(0, 7 + intellect)
    choose(value, '', '', free)
    const saved = finishCreation(value).sheet_data
    assert.equal(free.filter(id => training(saved, id) === 5).length, free.length)
    assert.equal(training(saved, 'acrobacia'), 5)
  }
})

test('Ocultista recebe Ocultismo/Vontade e 3 + INT livres; sobreposição cria reposição', () => {
  const value = draft('ocultista', 0, ['ocultismo', 'artes'])
  assert.equal(initialTrainingPlan(value.sheet_data).requiredFree, 4)
  choose(value, '', '', ['acrobacia', 'atletismo', 'ciencias', 'crime'])
  const saved = finishCreation(value).sheet_data
  assert.equal(training(saved, 'ocultismo'), 5)
  assert.equal(training(saved, 'vontade'), 5)
  assert.equal(training(saved, 'crime'), 5)
  assert.equal(saved.skills.find(skill => skill.id === 'ocultismo').training, 'trained')
})

test('sobreposição obrigatória do Combatente concede escolha livre substituta, sem bônus duplo', () => {
  const value = draft('combatente', 1, ['luta', 'reflexos'])
  assert.equal(initialTrainingPlan(value.sheet_data).requiredFree, 2)
  choose(value, 'luta', 'reflexos', ['acrobacia', 'artes', 'atletismo', 'ciencias'])
  const saved = finishCreation(value).sheet_data
  assert.equal(training(saved, 'luta'), 5)
  assert.equal(training(saved, 'reflexos'), 5)
  assert.equal(initialTrainingPlan(saved).requiredFree, 4)
  assert.equal(
    adaptSheet(saved).sheet.modules.initial_training_v1.free_skills,
    value.sheet_data.modules.initial_training_v1.free_skills
  )
})

test('escolhas ausentes, duplicadas ou forjadas são rejeitadas antes de persistir', () => {
  const value = draft('combatente')
  assert.ok(creationErrors(value, 3).some(error => error.includes('Luta ou Pontaria')))
  choose(value, 'luta', 'fortitude', ['luta', 'luta'])
  assert.throws(() => finishCreation(value), /repetidas|diferentes/)
  choose(value, 'luta', 'fortitude', ['sobrevivencia', 'tatica'])
  value.sheet_data.modules.initial_training_v1.free_skills = 'texto inválido'
  assert.throws(() => finishCreation(value), /inválidas/)
})

test('fichas antigas sem módulo de escolhas continuam legíveis', () => {
  const value = draft('combatente')
  delete value.sheet_data.modules.initial_training_v1
  assert.ok(adaptSheet(value.sheet_data).sheet)
})
