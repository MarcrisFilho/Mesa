import {emptySheet, basicSkills, prepareSheetSave} from './character-sheet.js'
import {ATTRIBUTES, CLASSES, RESOURCE_RULE} from './rules/registry.js'
import {materializeResources} from './rules/character-calculations.js'
import {originEffects} from './rules/origin.js'
import {officialOriginId} from './rules/official-origin.js'
import {INITIAL_TRAINING_PROFILE, initialTrainingPlan, applyInitialTraining} from './rules/initial-training.js'
import {validSurvivorSpecialization, ensureSurvivorProficiency} from './rules/survivor-specialization.js'
export function creationDraft(player = '') {
  const sheet = emptySheet()
  sheet.attributes = Object.fromEntries(ATTRIBUTES.map(([key]) => [key, {base: 1, modifiers: []}]))
  sheet.skills = basicSkills()
  sheet.identity.nex = 5
  sheet.modules.creation_v1 = {profile: INITIAL_TRAINING_PROFILE, allow_zero: true}
  sheet.modules.initial_training_v1 = {combat_style: '', combat_resistance: '', free_skills: '[]'}
  sheet.modules.narrative_v1 = {player, personality: '', objective: ''}
  sheet.modules.origin_v1 = {description: '', ability: '', skill_1: '', skill_2: '', effects: '[]'}
  sheet.modules.mesa_editor_v1 = {
    resource_rules: RESOURCE_RULE.id,
    skill_rules: 'community-training-2026-11',
    progression_mode: 'nex',
  }
  sheet.modules.combat_config = {automatic_defense: true, defense_adjustment: 0}
  for (const key of ['pv', 'pe', 'sanidade']) {
    sheet.resources[key] = {current: null, max: null}
    sheet.modules[`resource_${key}`] = {mode: 'automatic', adjustment: 0}
  }
  return {name: '', concept: '', ruleset: 'base', sheet_data: sheet}
}
export function attributeBudget(sheet) {
  const values = ATTRIBUTES.map(([k]) => sheet.attributes[k]?.base),
    zero = values.filter(v => v === 0).length
  const spent = values.reduce((sum, v) => sum + Math.max(0, v - 1), 0),
    allow = sheet.modules.creation_v1?.allow_zero === true
  const remaining = 4 + (allow && zero === 1 ? 1 : 0) - spent
  const valid = values.every(v => Number.isInteger(v) && v >= 0 && v <= 3) && zero <= (allow ? 1 : 0) && remaining >= 0
  return {remaining, valid, complete: valid && remaining === 0}
}
export function creationErrors(draft, step = 5) {
  const s = draft.sheet_data,
    o = s.modules.origin_v1 ?? {},
    errors = []
  if (!attributeBudget(s).complete)
    errors.push('Distribua todos os pontos: máximo 3 por atributo e no máximo um atributo em 0, se permitido.')
  if (step >= 1) {
    if (!s.identity.origin?.label?.trim() || !o.description?.trim() || !o.ability?.trim())
      errors.push('Preencha nome, descrição e habilidade da origem.')
    if (
      !o.skill_1 ||
      !o.skill_2 ||
      o.skill_1 === o.skill_2 ||
      ![o.skill_1, o.skill_2].every(id => s.skills.some(skill => skill.id === id))
    )
      errors.push('Escolha duas perícias diferentes para a origem.')
    if (officialOriginId(s) === 'cultista_arrependido' && !o.paranormal_power_choice?.trim())
      errors.push('Escolha e registre o poder paranormal de Cultista Arrependido.')
    try {
      originEffects(s)
    } catch (e) {
      errors.push(e.message)
    }
  }
  if (step >= 2 && !CLASSES[s.identity.class?.id]) errors.push('Escolha uma classe.')
  if (step >= 2 && s.identity.class?.id === 'sobrevivente' && !validSurvivorSpecialization(s))
    errors.push('Escolha a especialização inicial de Sobrevivente.')
  if (step >= 3) errors.push(...initialTrainingPlan(s).errors)
  if (step >= 4 && !draft.name.trim()) errors.push('Informe o nome do personagem.')
  return errors
}
export function finishCreation(draft) {
  const errors = creationErrors(draft)
  if (!['base', 'base_survival'].includes(draft.ruleset)) errors.push('Conjunto de regras inválido.')
  if (errors.length) throw new Error(errors.join(' '))
  const prepared = structuredClone(draft)
  if (prepared.sheet_data.identity.class?.id === 'sobrevivente') prepared.sheet_data.identity.nex = 0
  applyInitialTraining(prepared.sheet_data)
  ensureSurvivorProficiency(prepared.sheet_data)
  const result = prepareSheetSave(prepared, {sheet_data: prepared.sheet_data})
  result.sheet_data = materializeResources(result.sheet_data)
  for (const resource of Object.values(result.sheet_data.resources)) resource.current = resource.max
  return result
}
