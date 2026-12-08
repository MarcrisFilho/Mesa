import {BASIC_SKILLS} from './registry.js'
import {slug} from '../character-sheet.js'

export const INITIAL_TRAINING_PROFILE = 'mesa-base-4-v2'
const STANDARD_SKILLS = new Set(BASIC_SKILLS.map(([name]) => slug(name)))
const COMBAT_STYLE = ['luta', 'pontaria']
const COMBAT_RESISTANCE = ['fortitude', 'reflexos']
const OCCULTIST_FIXED = ['ocultismo', 'vontade']

export function initialTrainingPlan(sheet) {
  const classId = sheet.identity.class?.id
  const intellect = sheet.attributes.intellect?.base
  const origin = [sheet.modules.origin_v1?.skill_1, sheet.modules.origin_v1?.skill_2]
  const config = sheet.modules.initial_training_v1 ?? {}
  let free = []
  const errors = []
  try {
    free = JSON.parse(config.free_skills ?? '[]')
  } catch {
    errors.push('Escolhas livres de perícias inválidas.')
  }
  if (!Number.isInteger(intellect) || intellect < 0 || intellect > 3) errors.push('Intelecto inicial inválido.')
  if (!Array.isArray(free) || free.some(id => typeof id !== 'string')) {
    errors.push('Escolhas livres de perícias inválidas.')
    free = []
  }
  if (origin.some(id => !STANDARD_SKILLS.has(id)) || new Set(origin).size !== 2)
    errors.push('Escolha duas perícias válidas para a origem.')
  let fixed = [],
    baseFree = 0
  if (classId === 'combatente') {
    if (!COMBAT_STYLE.includes(config.combat_style)) errors.push('Escolha Luta ou Pontaria.')
    if (!COMBAT_RESISTANCE.includes(config.combat_resistance)) errors.push('Escolha Fortitude ou Reflexos.')
    fixed = [config.combat_style, config.combat_resistance].filter(Boolean)
    baseFree = 1
  } else if (classId === 'especialista') {
    if (config.combat_style || config.combat_resistance)
      errors.push('Escolhas obrigatórias de outra classe não são válidas.')
    baseFree = 7
  } else if (classId === 'ocultista') {
    if (config.combat_style || config.combat_resistance)
      errors.push('Escolhas obrigatórias de outra classe não são válidas.')
    fixed = OCCULTIST_FIXED
    baseFree = 3
  } else if (classId === 'sobrevivente') {
    if (config.combat_style || config.combat_resistance)
      errors.push('Escolhas obrigatórias de outra classe não são válidas.')
    baseFree = 1
  } else errors.push('Escolha uma classe válida.')
  const overlap = fixed.filter(id => origin.includes(id)).length
  const requiredFree = Number.isInteger(intellect) ? baseFree + intellect + overlap : 0
  if (free.length !== requiredFree) errors.push(`Escolha ${requiredFree} perícias livres diferentes.`)
  if (
    new Set(free).size !== free.length ||
    free.some(id => !STANDARD_SKILLS.has(id) || origin.includes(id) || fixed.includes(id))
  )
    errors.push('Perícias livres repetidas, indisponíveis ou já concedidas pela origem/classe.')
  const available = new Set(sheet.skills.map(skill => skill.id))
  if ([...origin, ...fixed, ...free].some(id => !available.has(id)))
    errors.push('Perícia selecionada ausente da ficha.')
  return {classId, intellect, origin, fixed, free, requiredFree, remaining: requiredFree - free.length, errors}
}

export function applyInitialTraining(sheet) {
  const plan = initialTrainingPlan(sheet)
  if (plan.errors.length) throw new Error(plan.errors.join(' '))
  const selected = new Set([...plan.fixed, ...plan.free])
  sheet.skills = sheet.skills.map(skill => ({...skill, training: selected.has(skill.id) ? 'trained' : skill.training}))
  return sheet
}
