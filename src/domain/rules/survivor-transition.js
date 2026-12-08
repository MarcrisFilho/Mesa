import {validateDocument} from '../contracts.js'
import {slug} from '../character-sheet.js'
import {BASIC_SKILLS, CLASSES} from './registry.js'
import {calculateResource, changeCurrent, materializeResources} from './character-calculations.js'
import {originTraining} from './origin.js'
import {fixedClassAbilities, validateRituals} from './nex-advancement.js'

const combat = [
  ['luta', 'pontaria'],
  ['fortitude', 'reflexos'],
]
const standardSkills = new Set(BASIC_SKILLS.map(([name]) => slug(name)))
export const SURVIVOR_CLASSES = {
  combatente: {
    description: 'Enfrenta ameaças na linha de frente.',
    gains: {pv: 8, pe: 0, sanidade: 0},
    free: 0,
    proficiencies: ['Armas táticas', 'Proteções leves'],
    abilities: 'Ataque Especial',
  },
  especialista: {
    description: 'Resolve problemas com perícias e improviso.',
    gains: {pv: 4, pe: 1, sanidade: 4},
    free: 6,
    proficiencies: ['Proteções leves'],
    abilities: 'Eclético e Perito',
  },
  ocultista: {
    description: 'Estuda o Outro Lado e usa rituais.',
    gains: {pv: 0, pe: 2, sanidade: 8},
    free: 2,
    proficiencies: [],
    abilities: 'Escolhido pelo Outro Lado',
  },
}

export const isSurvivor = sheet =>
  sheet.identity.class?.id === 'sobrevivente' &&
  [0, 5].includes(sheet.identity.nex) &&
  !sheet.modules?.survivor_transition_v1
const trained = (sheet, skill) => skill.training !== 'untrained' || originTraining(sheet, skill)

export function survivorTrainingPlan(sheet, classId, style, resistance, free = []) {
  const rule = Object.hasOwn(SURVIVOR_CLASSES, classId) ? SURVIVOR_CLASSES[classId] : null
  const fixed =
    classId === 'combatente'
      ? [style, resistance].filter(Boolean)
      : classId === 'ocultista'
        ? ['ocultismo', 'vontade']
        : []
  const available = sheet.skills.filter(
    skill => standardSkills.has(skill.id) && !trained(sheet, skill) && !fixed.includes(skill.id)
  )
  const freeCount =
    (rule?.free ?? 0) + fixed.filter(id => sheet.skills.some(skill => skill.id === id && trained(sheet, skill))).length
  const perito = sheet.skills.filter(
    skill =>
      !combat[0].includes(skill.id) && (trained(sheet, skill) || fixed.includes(skill.id) || free.includes(skill.id))
  )
  return {fixed, available, freeCount, perito}
}

export function prepareSurvivorTransition({sheet, choices, abilities, rituals, instances}) {
  if (!isSurvivor(sheet) || (sheet.modules.mesa_editor_v1?.progression_mode ?? 'nex') !== 'nex')
    throw Error('Ficha indisponível para Treinamento Especial.')
  if (
    !choices ||
    typeof choices !== 'object' ||
    Array.isArray(choices) ||
    Object.keys(choices).some(
      key => !['class_id', 'combat_style', 'combat_resistance', 'training', 'perito', 'rituals'].includes(key)
    )
  )
    throw Error('Escolhas inválidas.')
  const {
    class_id: classId,
    combat_style: style,
    combat_resistance: resistance,
    training: free = [],
    perito = [],
    rituals: ritualChoices = [],
  } = choices
  if (!Object.hasOwn(SURVIVOR_CLASSES, classId)) throw Error('Escolha uma das três classes.')
  if (![free, perito, ritualChoices].every(Array.isArray)) throw Error('Listas de escolhas inválidas.')
  if (classId === 'combatente' && (!combat[0].includes(style) || !combat[1].includes(resistance)))
    throw Error('Escolha uma perícia de combate e uma de resistência.')
  if (classId !== 'combatente' && (style || resistance)) throw Error('Escolhas de Combatente indisponíveis.')
  const rule = SURVIVOR_CLASSES[classId],
    plan = survivorTrainingPlan(sheet, classId, style, resistance, free)
  if (plan.fixed.some(id => !sheet.skills.some(skill => skill.id === id)))
    throw Error('Perícia obrigatória ausente da ficha.')
  if (
    free.length !== plan.freeCount ||
    new Set(free).size !== free.length ||
    free.some(id => !plan.available.some(skill => skill.id === id))
  )
    throw Error(`Escolha ${plan.freeCount} perícias livres disponíveis.`)
  if (
    classId === 'especialista'
      ? perito.length !== 2 ||
        new Set(perito).size !== 2 ||
        perito.some(id => !plan.perito.some(skill => skill.id === id))
      : perito.length
  )
    throw Error('Escolhas de Perito inválidas.')
  if (classId !== 'ocultista' && ritualChoices.length)
    throw Error('Esta classe não recebe rituais no Treinamento Especial.')

  let next = structuredClone(sheet)
  next.identity = {...next.identity, class: {id: classId, label: CLASSES[classId], version: 'manual-1'}, nex: 5}
  delete next.identity.path
  const training = [...plan.fixed, ...free]
  for (const skill of next.skills)
    if (training.includes(skill.id) && skill.training === 'untrained') skill.training = 'trained'
  next.combat.proficiencies = [...new Set([...next.combat.proficiencies, ...rule.proficiencies])]
  const transition = {previous_class: 'sobrevivente'}
  if (sheet.identity.path) transition.previous_path = JSON.stringify(sheet.identity.path)
  if (perito.length) transition.perito = JSON.stringify(perito)
  next.modules.survivor_transition_v1 = transition
  const resources = {}
  for (const [key, gain] of Object.entries(rule.gains)) {
    const base = calculateResource(sheet, key, [], false).effective
    const afterClass = calculateResource(next, key, [], false).effective
    const config = next.modules[`resource_${key}`] ?? {}
    if (base !== null && afterClass !== null) {
      if (config.mode === 'automatic') transition[key] = base + gain - afterClass
      else if (config.mode === 'custom')
        next.modules[`resource_${key}`] = {...config, adjustment: (config.adjustment ?? 0) + base + gain - afterClass}
      else
        next.modules[`resource_${key}`] = {
          ...config,
          manual_base: (config.manual_base ?? sheet.resources[key].max) + gain,
        }
    }
    resources[key] = {before: calculateResource(sheet, key).effective, current: sheet.resources[key].current, gain}
  }
  next = materializeResources(next)
  for (const [key, entry] of Object.entries(resources)) {
    entry.after = calculateResource(next, key).effective
    if (entry.before !== null && Number.isFinite(entry.current) && entry.gain)
      next = changeCurrent(next, key, entry.current + entry.gain, {absolute: true})
    entry.currentAfter = next.resources[key].current
  }
  const granted = fixedClassAbilities(abilities, classId, rule.abilities)
  if (granted.length !== (classId === 'especialista' ? 2 : 1))
    throw Error('Habilidades iniciais indisponíveis no catálogo.')
  const known =
    classId === 'ocultista'
      ? validateRituals({sheet: next, target: 5, choices: {rituals: ritualChoices}, rituals, instances})
      : []
  const references = [
    ...granted.map(row => ({id: row.id, label: row.name, source: 'official_abilities', version: '1'})),
    ...known.map(row => ({id: row.id, label: row.name, source: 'official_rituals', version: '1'})),
  ]
  if (!validateDocument('sheet', next)) throw Error('Evolução excede o contrato da ficha.')
  return {sheet: next, resources, training, perito, references, rituals: known, proficiencies: rule.proficiencies}
}
