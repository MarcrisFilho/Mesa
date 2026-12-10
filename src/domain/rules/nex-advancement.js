import {calculateResource, changeCurrent, materializeResources} from './character-calculations.js'
import {originTraining} from './origin.js'
import {applyOfficialAbilitySelection, abilitySelectionStage, PARANORMAL_ELEMENTS} from './official-ability.js'
import {progressionMilestones} from './progression-milestones.js'
import {validateDocument} from '../contracts.js'

const ATTRIBUTE_NEX = new Set([20, 50, 80, 95])
const TRAINING_NEX = new Set([35, 70])
const ATTRIBUTE_IDS = ['agility', 'strength', 'intellect', 'presence', 'vigor']
const FEAR_RITUALS = {
  Conduíte: 'canalizar_o_medo',
  Flagelador: 'medo_tangivel',
  Graduado: 'conhecendo_o_medo',
  Intuitivo: 'presenca_do_medo',
  'Lâmina Paranormal': 'lamina_do_medo',
}
const originId = row => row.data?.snapshot?.origin?.id
const ritualKey = (id, element) => `${id}:${element ?? ''}`

export function advancementRequirements(sheet, target) {
  const classId = sheet.identity.class?.id
  const label = progressionMilestones(classId).find(row => row.nex === target)?.label
  if (!label) throw new Error('Classe ou marco de NEX sem catálogo de progressão.')
  const intellect = sheet.attributes?.intellect?.base
  const trainingCount = TRAINING_NEX.has(target)
    ? {combatente: 2, especialista: 5, ocultista: 3}[classId] + intellect
    : 0
  if (trainingCount && (!Number.isInteger(intellect) || intellect < 0 || intellect > 5))
    throw new Error('Intelecto inválido para o grau de treinamento.')
  return {
    classId,
    label,
    stage: abilitySelectionStage(classId, target),
    attribute: ATTRIBUTE_NEX.has(target),
    trainingCount,
    versatility: target === 50,
    ritual: classId === 'ocultista',
  }
}

export function advancementRitualSlots(sheet, target, mainTrail, baseRitual, instances = [], secondaryTrail = null) {
  if (sheet.identity.class?.id !== 'ocultista') return []
  if (target === 5) return Array.from({length: 3}, () => ({kind: 'normal', circle: 1}))
  const slots = [{kind: 'normal', circle: target >= 85 ? 4 : target >= 55 ? 3 : target >= 25 ? 2 : 1}]
  const graduated = mainTrail === 'Graduado' || secondaryTrail === 'Graduado'
  const blade =
    (target === 10 && mainTrail === 'Lâmina Paranormal') || (target === 50 && secondaryTrail === 'Lâmina Paranormal')
  if (
    graduated &&
    ((mainTrail === 'Graduado' && [10, 25, 55, 85].includes(target)) ||
      (target === 50 && secondaryTrail === 'Graduado') ||
      (target > 50 && [55, 85].includes(target)))
  )
    slots.push({kind: 'graduado', circle: target === 50 && secondaryTrail === 'Graduado' ? 1 : slots[0].circle})
  if (
    blade &&
    baseRitual !== 'amaldicoar_arma' &&
    !instances.some(row => originId(row) === 'official-ritual:amaldicoar_arma')
  )
    slots.push({kind: 'lamina', circle: 1, ritualId: 'amaldicoar_arma'})
  if (target === 99 && FEAR_RITUALS[mainTrail])
    slots.push({kind: 'fixed', circle: 4, ritualId: FEAR_RITUALS[mainTrail]})
  return slots
}

export function fixedClassAbilities(rows, classId, label) {
  const normalized = label.toLocaleLowerCase('pt-BR')
  return rows.filter(
    row =>
      row.family === classId &&
      row.group_name === 'classe' &&
      !['Habilidade de Trilha', 'Poder de Combatente', 'Poder de Especialista', 'Poder de Ocultista'].includes(
        row.name
      ) &&
      normalized.includes(row.name.toLocaleLowerCase('pt-BR'))
  )
}

const pushWarning = warnings => message => {
  if (!warnings.includes(message)) warnings.push(message)
}

// Círculo e Medo viram aviso; ritual inexistente, elemento inválido,
// troca do ritual concedido pela trilha e repetição continuam bloqueando.
export function validateRituals({
  sheet,
  target,
  choices,
  rituals,
  instances,
  mainTrail,
  secondaryTrail,
  warnings = [],
}) {
  const warn = pushWarning(warnings)
  const selections = choices.rituals ?? []
  const slots = advancementRitualSlots(sheet, target, mainTrail, selections[0]?.id, instances, secondaryTrail)
  // A habilidade de NEX 99 concede um ritual fixo de Medo: não exigir que o jogador o escolha.
  // Aceitar também a seleção explícita enviada por clientes que já preencham o slot automaticamente.
  const implicitFear = target === 99 && slots.at(-1)?.kind === 'fixed' && selections.length === slots.length - 1
  if (selections.length !== slots.length && !implicitFear)
    throw new Error(`Escolha ${slots.filter(slot => slot.kind !== 'fixed').length} ritual(is) para este avanço.`)
  const selected = [],
    existing = new Set(
      instances
        .filter(row => row.data?.snapshot?.type === 'ritual')
        .map(row => ritualKey(originId(row)?.replace(/^official-ritual:/, ''), row.data?.state?.selected_element))
    )
  for (let index = 0; index < slots.length; index++) {
    const slot = slots[index]
    const input = implicitFear && slot.kind === 'fixed' ? {id: slot.ritualId, element: 'Medo'} : selections[index]
    if (!input || typeof input.id !== 'string' || Object.keys(input).some(key => !['id', 'element'].includes(key)))
      throw new Error('Ritual selecionado inválido.')
    const row = rituals.find(entry => entry.id === input.id)
    if (!row || (slot.ritualId && row.id !== slot.ritualId))
      throw new Error('Ritual inexistente ou diferente do concedido pela trilha.')
    if (row.circle > slot.circle) warn(`${row.name}: ${row.circle}º círculo acima do permitido neste NEX.`)
    if (row.element === 'Medo' && slot.kind !== 'fixed') warn(`${row.name}: ritual de Medo depende do mestre.`)
    const element = row.element === 'Varia' ? input.element : row.element
    if (
      row.element === 'Varia' ? !row.data?.elementos?.includes(element) : input.element && input.element !== row.element
    )
      throw new Error('Elemento do ritual inválido.')
    const key = ritualKey(row.id, element)
    if (existing.has(key) || selected.some(entry => entry.key === key))
      throw new Error('Ritual já conhecido nesta ficha.')
    selected.push({id: row.id, element, key, name: row.name, kind: slot.kind})
  }
  return selected
}

function applyTraining(sheet, ids, target, count, warn) {
  if (
    !Array.isArray(ids) ||
    ids.length !== count ||
    new Set(ids).size !== count ||
    ids.some(id => typeof id !== 'string')
  )
    throw new Error(`Escolha ${count} perícias diferentes.`)
  for (const id of ids) {
    const skill = sheet.skills.find(row => row.id === id)
    if (!skill) throw new Error('Perícia inexistente.')
    const grade = skill.training === 'untrained' && originTraining(sheet, skill) ? 'trained' : skill.training
    if (grade === 'expert') throw new Error(`${skill.name} já está no grau máximo.`)
    if ((target === 35 && grade !== 'trained') || (target === 70 && !['trained', 'veteran'].includes(grade)))
      warn(`${skill.name}: pela regra, não sobe de grau neste marco.`)
    skill.training = grade === 'untrained' ? 'trained' : grade === 'trained' ? 'veteran' : 'expert'
  }
}

function applyAttribute(sheet, attribute, warn) {
  if (!ATTRIBUTE_IDS.includes(attribute)) throw new Error('Escolha um atributo válido.')
  const entry = sheet.attributes[attribute]
  if (!entry || !Number.isInteger(entry.base)) throw new Error('Atributo sem valor base na ficha.')
  if (entry.base >= 5) warn('Atributo acima de 5: fora da regra.')
  const before = Object.fromEntries(
    Object.keys(sheet.resources).map(key => [key, calculateResource(sheet, key).effective])
  )
  entry.base++
  let next = materializeResources(sheet)
  for (const key of Object.keys(next.resources)) {
    const after = calculateResource(next, key).effective
    const gain = before[key] === null || after === null ? 0 : after - before[key]
    if (gain && sheet.resources[key].current !== null)
      next = changeCurrent(next, key, sheet.resources[key].current + gain, {absolute: true})
  }
  return next
}

function applyTropaDeChoque(sheet, before, target, chosenAt10, verifiedTrail) {
  if (verifiedTrail !== 'Tropa de Choque') return sheet
  const current = sheet.modules.official_trail_resource_v1?.tropa_pv_applied
  if (!chosenAt10 && !Number.isInteger(current)) return sheet // ficha antiga: benefício pode já ter sido lançado manualmente
  if (!chosenAt10 && current !== Math.floor(before / 5))
    throw new Error('Bônus de Casca Grossa inconsistente com o histórico da ficha.')
  const desired = Math.floor(target / 5),
    difference = desired - (chosenAt10 ? 0 : current)
  if (difference <= 0) return sheet
  const previousCurrent = sheet.resources.pv?.current
  const config = sheet.modules.resource_pv ?? {}
  sheet.modules.resource_pv = {...config, adjustment: (config.adjustment ?? 0) + difference}
  sheet.modules.official_trail_resource_v1 = {...sheet.modules.official_trail_resource_v1, tropa_pv_applied: desired}
  let next = materializeResources(sheet)
  if (previousCurrent !== null && previousCurrent !== undefined)
    next = changeCurrent(next, 'pv', previousCurrent + difference, {absolute: true})
  return next
}

export function applyNexAdvancement({
  sheet,
  preview,
  choices,
  abilities,
  events = [],
  rituals = [],
  instances = [],
  warnings = [],
}) {
  const warn = pushWarning(warnings)
  const required = advancementRequirements(sheet, preview.target)
  if (
    preview.path.length !== 1 ||
    !choices ||
    typeof choices !== 'object' ||
    Array.isArray(choices) ||
    Object.keys(choices).some(
      key => !['ability', 'attribute', 'training', 'versatility', 'rituals', 'affinity_element'].includes(key)
    )
  )
    throw new Error('Escolhas de evolução inválidas.')
  if (
    (choices.training !== undefined && !Array.isArray(choices.training)) ||
    (choices.rituals !== undefined && !Array.isArray(choices.rituals))
  )
    throw new Error('Listas de escolhas inválidas.')
  let next = structuredClone(preview.sheet),
    references = [],
    abilitySelection = null,
    versatilitySelection = null
  const pastTrail = events
    .map(event => event.snapshot?.ability_selection)
    .find(choice => choice?.kind === 'trail' && choice.nex === 10)
  if (
    preview.target > 10 &&
    pastTrail &&
    (sheet.identity.path?.label !== pastTrail.trail || sheet.identity.path?.id !== pastTrail.trail_id)
  )
    throw new Error('Trilha da ficha diverge do histórico confirmado.')
  const pastVersatility = events
    .map(event => event.snapshot?.versatility_selection)
    .find(choice => choice?.kind === 'trail' && choice.nex === 50)
  if (required.stage === 'trail' || required.stage === 'power') {
    if (!choices.ability) throw new Error('Escolha a trilha ou o poder obrigatório.')
    const result = applyOfficialAbilitySelection({
      sheet,
      preview,
      selection: choices.ability,
      rows: abilities,
      events,
      knownRituals: instances,
      warnings,
    })
    next = result.sheet
    references.push(...result.references)
    abilitySelection = result.selection
  } else if (choices.ability) throw new Error('Poder ou trilha não concedido neste marco.')
  if (required.attribute) next = applyAttribute(next, choices.attribute, warn)
  else if (choices.attribute) throw new Error('Aumento de atributo indisponível.')
  if (required.trainingCount) applyTraining(next, choices.training, preview.target, required.trainingCount, warn)
  else if (choices.training?.length) throw new Error('Grau de treinamento indisponível.')
  if (required.versatility) {
    if (!choices.versatility) throw new Error('Escolha um benefício de versatilidade.')
    if (choices.versatility.kind === 'trail' && !pastTrail)
      throw new Error('Trilha principal não comprovada no histórico.')
    const versatilityPreview = {...preview, sheet: next}
    const result = applyOfficialAbilitySelection({
      sheet: next,
      preview: versatilityPreview,
      selection: choices.versatility,
      rows: abilities,
      events,
      knownRituals: instances,
      versatility: true,
      warnings,
    })
    next = result.sheet
    references.push(...result.references)
    versatilitySelection = result.selection
  } else if (choices.versatility) throw new Error('Versatilidade indisponível.')
  const verifiedTrail = abilitySelection?.trail ?? pastTrail?.trail ?? null
  next = applyTropaDeChoque(
    next,
    preview.before,
    preview.target,
    required.stage === 'trail' && abilitySelection?.trail === 'Tropa de Choque',
    verifiedTrail
  )
  if (choices.affinity_element) {
    if (preview.target !== 50 || !PARANORMAL_ELEMENTS.includes(choices.affinity_element))
      throw new Error('Afinidade inválida.')
    if (next.modules.official_ability_choices_v1?.affinity_element)
      warn('Afinidade já escolhida antes; a nova substitui.')
    next.modules.official_ability_choices_v1 = {
      ...next.modules.official_ability_choices_v1,
      affinity_element: choices.affinity_element,
    }
  }
  const mainTrail = verifiedTrail
  if ([40, 65, 99].includes(preview.target)) {
    if (!mainTrail) throw new Error('Trilha principal não comprovada no histórico de evolução.')
    const fixed = abilities.find(
      row =>
        row.family === required.classId &&
        row.group_name === 'trilha' &&
        row.track === mainTrail &&
        row.nex === preview.target
    )
    if (!fixed) throw new Error('Habilidade fixa da trilha indisponível no catálogo.')
    references.push({id: fixed.id, version: '1', label: fixed.name, source: 'official_abilities'})
    next.modules.official_ability_choices_v1 = {
      ...next.modules.official_ability_choices_v1,
      [`trail_nex_${preview.target}`]: fixed.id,
    }
  }
  const fixedClass = fixedClassAbilities(abilities, required.classId, required.label)
  for (const row of fixedClass)
    references.push({id: row.id, version: '1', label: row.name, source: 'official_abilities'})
  const selectedRituals = required.ritual
    ? validateRituals({
        sheet: next,
        target: preview.target,
        choices,
        rituals,
        instances,
        mainTrail,
        secondaryTrail: versatilitySelection?.trail ?? pastVersatility?.trail,
        warnings,
      })
    : []
  if (!required.ritual && choices.rituals?.length) throw new Error('Rituais de avanço indisponíveis para esta classe.')
  for (const ritual of selectedRituals)
    references.push({id: ritual.id, version: '1', label: ritual.name, source: 'official_rituals'})
  for (const key of Object.keys(preview.resources)) {
    const finalMax = calculateResource(next, key).effective
    preview.resources[key].after = finalMax
    preview.resources[key].gain =
      preview.resources[key].before === null || finalMax === null ? 0 : finalMax - preview.resources[key].before
  }
  if (!validateDocument('sheet', next)) throw new Error('Evolução excede o contrato da ficha.')
  return {
    sheet: next,
    references,
    abilitySelection,
    versatilitySelection,
    rituals: selectedRituals,
    training: choices.training ?? [],
    attribute: choices.attribute ?? null,
    affinityElement: choices.affinity_element ?? null,
    warnings,
  }
}
