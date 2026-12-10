import {calculateResource} from './character-calculations.js'
import {originTraining} from './origin.js'
import {progressionMilestones} from './progression-milestones.js'

export const PARANORMAL_ELEMENTS = ['Conhecimento', 'Energia', 'Morte', 'Sangue']
const normalize = value =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('pt-BR')
const ref = row => ({id: row.id, version: '1', label: row.name, source: 'official_abilities'})
const priorChoices = events =>
  events.flatMap(event => [event.snapshot?.ability_selection, event.snapshot?.versatility_selection]).filter(Boolean)

export function abilitySelectionStage(classId, nex) {
  const label = progressionMilestones(classId).find(stage => stage.nex === nex)?.label ?? ''
  return nex === 10
    ? 'trail'
    : /poder de (combatente|especialista|ocultista)/i.test(label)
      ? 'power'
      : nex === 50
        ? 'affinity'
        : null
}

function classRequirementMet(text, sheet, previous, targetNex) {
  if (!text) return true
  const skills = sheet.skills ?? []
  const trained = name => {
    const skill = skills.find(entry => normalize(entry.name) === normalize(name))
    return Boolean(skill && (skill.training !== 'untrained' || originTraining(sheet, skill)))
  }
  return text.split(';').every(part => {
    const clause = part.trim()
    let match = /^(Força|Agilidade|Intelecto|Presença|Vigor) (\d+)$/i.exec(clause)
    if (match)
      return (
        (sheet.attributes?.[
          {forca: 'strength', agilidade: 'agility', intelecto: 'intellect', presenca: 'presence', vigor: 'vigor'}[
            normalize(match[1])
          ]
        ]?.base ?? -1) >= Number(match[2])
      )
    match = /^NEX (\d+)%$/i.exec(clause)
    if (match) return targetNex >= Number(match[1])
    match = /^treinado em (.+)$/i.exec(clause)
    if (match)
      return match[1].includes(' ou ') ? match[1].split(' ou ').some(trained) : match[1].split(' e ').every(trained)
    if (normalize(clause) === 'protecao pesada')
      return previous.some(choice => choice.class_power_id?.endsWith('_poder_protecao_pesada'))
    if (normalize(clause) === 'especialista em elemento')
      return previous.some(choice => choice.class_power_id === 'ocultista_poder_especialista_em_elemento')
    return false // Unknown requirements must not be silently accepted.
  })
}

const pushWarning = warnings => message => {
  if (!warnings.includes(message)) warnings.push(message)
}

// Pré-requisitos e repetições do livro viram aviso (warn); só dados
// malformados ou impossíveis de aplicar continuam lançando erro.
function paranormalChoice(row, selection, previous, targetNex, warn) {
  const item = row.data
  if (row.family !== 'paranormal' || row.group_name !== 'poder_paranormal' || !item)
    throw new Error('Poder paranormal inválido.')
  if (item.id === 'paranormal_geral_aprender_ritual')
    warn('Aprender Ritual: adicione o ritual pela aba de rituais; o efeito fica manual.')
  if (item.id === 'paranormal_conhecimento_expansao_conhecimento')
    warn('Expansão de Conhecimento: adicione o poder da outra classe à mão; o efeito fica manual.')
  let element = item.elemento
  if (item.id === 'paranormal_geral_resistir_elemento') {
    element = selection.element
    if (!PARANORMAL_ELEMENTS.includes(element)) throw new Error('Escolha um elemento válido para Resistir a Elemento.')
  } else if (selection.element) throw new Error('Elemento extra inválido para este poder.')
  if (item.id === 'paranormal_sangue_sangue_fervente') {
    if (!['Agilidade', 'Força'].includes(selection.attribute)) throw new Error('Escolha Agilidade ou Força.')
  } else if (selection.attribute) throw new Error('Atributo extra inválido para este poder.')
  const acquired = previous.filter(choice => choice.paranormal_id === row.id)
  const affinity = previous.find(choice => choice.affinity_element)?.affinity_element ?? null
  const developed = previous.some(choice => choice.affinity_developed === true)
  if (
    acquired.length &&
    !(
      selection.affinity === true &&
      acquired.length === 1 &&
      developed &&
      affinity === element &&
      item.afinidade_efeito
    )
  )
    warn('Poder já adquirido ou Afinidade fora da regra.')
  if (!acquired.length && selection.affinity) warn('Pela regra, a versão de Afinidade exige ter o poder antes.')
  for (const requirement of item.requisitos ?? []) {
    if (!PARANORMAL_ELEMENTS.includes(requirement.elemento) || !Number.isInteger(requirement.outros_poderes_minimos)) {
      warn('Pré-requisito paranormal não verificado automaticamente.')
      continue
    }
    const count = new Set(
      previous
        .filter(
          choice =>
            choice.paranormal_id &&
            choice.paranormal_id !== row.id &&
            choice.paranormal_element === requirement.elemento
        )
        .map(choice => choice.paranormal_id)
    ).size
    if (count < requirement.outros_poderes_minimos)
      warn(`Pré-requisito: outros ${requirement.outros_poderes_minimos} poderes de ${requirement.elemento}.`)
  }
  if (selection.affinity && targetNex < 50) warn('Pela regra, Afinidade exige NEX 50%.')
  return element
}

export function applyOfficialAbilitySelection({
  sheet,
  preview,
  selection,
  rows,
  events = [],
  knownRituals = [],
  versatility = false,
  warnings = [],
}) {
  const warn = pushWarning(warnings)
  if (!selection) return {sheet: preview.sheet, references: [], selection: null, transcended: false}
  if (!selection || typeof selection !== 'object' || Array.isArray(selection) || preview.path.length !== 1)
    throw new Error('Escolha requer avanço de um estágio.')
  if (
    Object.keys(selection).some(
      key =>
        ![
          'kind',
          'id',
          'paranormal_id',
          'element',
          'attribute',
          'affinity',
          'affinity_element',
          'ritual_id',
          'item_id',
          'skill_ids',
        ].includes(key)
    )
  )
    throw new Error('Campos de escolha inválidos.')
  const classId = sheet.identity.class?.id,
    stage = versatility ? selection.kind : abilitySelectionStage(classId, preview.target)
  if (versatility && (preview.target !== 50 || !['power', 'trail'].includes(stage)))
    throw new Error('Versatilidade inválida para este marco.')
  if (!stage || selection.kind !== stage) throw new Error('Escolha incompatível com o marco de NEX.')
  if (
    (stage === 'trail' && Object.keys(selection).some(key => !['kind', 'id'].includes(key))) ||
    (stage === 'affinity' && Object.keys(selection).some(key => !['kind', 'element'].includes(key)))
  )
    throw new Error('Dados extras inválidos para esta escolha.')
  const previous = priorChoices(events),
    find = id => rows.find(row => row.id === id)
  const next = structuredClone(preview.sheet),
    references = []
  const saved = {kind: stage, nex: preview.target}
  if (stage === 'trail') {
    const row = find(selection.id)
    if (!row || row.group_name !== 'trilha' || row.nex !== 10) throw new Error('Trilha inválida.')
    if (row.family !== classId) warn('Trilha de outra classe: fora da regra.')
    if (versatility ? row.track === sheet.identity.path?.label : previous.some(choice => choice.trail))
      warn('Trilha já escolhida antes.')
    saved.trail = row.track
    saved.trail_id = row.id
    if (!versatility) next.identity.path = {id: row.id, version: '1', label: row.track, source: 'official_abilities'}
    references.push(ref(row))
  } else if (stage === 'affinity') {
    if (!PARANORMAL_ELEMENTS.includes(selection.element)) throw new Error('Elemento de Afinidade inválido.')
    if (previous.some(choice => choice.affinity_element)) warn('Afinidade já escolhida antes; a nova substitui.')
    saved.affinity_element = selection.element
  } else {
    const row = find(selection.id)
    if (!row || row.group_name !== 'poder') throw new Error('Poder de classe inválido.')
    if (row.family !== classId) warn('Poder de outra classe: fora da regra.')
    if (!classRequirementMet(row.data.requisitos, sheet, previous, preview.target))
      warn(`Pré-requisitos de ${row.name} não cumpridos ou não verificáveis: ${row.data.requisitos}.`)
    if (
      (previous.some(choice => choice.class_power_id === row.id) ||
        Object.values(sheet.modules.official_ability_choices_v1 ?? {}).includes(row.id)) &&
      !['Transcender', 'Treinamento em Perícia'].includes(row.name)
    )
      warn('Poder de classe já escolhido antes.')
    saved.class_power_id = row.id
    references.push(ref(row))
    if (row.name === 'Transcender') {
      if (selection.ritual_id || selection.item_id || selection.skill_ids)
        throw new Error('Dados extras inválidos para Transcender.')
      const paranormal = find(selection.paranormal_id)
      if (!paranormal) throw new Error('Escolha um poder paranormal.')
      saved.paranormal_element = paranormalChoice(paranormal, selection, previous, preview.target, warn)
      saved.paranormal_id = paranormal.id
      saved.affinity_power = selection.affinity === true
      references.push(ref(paranormal))
      const affinity = previous.find(choice => choice.affinity_element)?.affinity_element ?? selection.affinity_element
      if (selection.affinity_element && !PARANORMAL_ELEMENTS.includes(selection.affinity_element))
        throw new Error('Elemento de Afinidade inválido.')
      if (selection.affinity_element && previous.some(choice => choice.affinity_element))
        warn('Afinidade já escolhida antes; a nova substitui.')
      if (selection.affinity_element && preview.target < 50) warn('Pela regra, Afinidade exige NEX 50%.')
      if (selection.affinity_element) saved.affinity_element = selection.affinity_element
      if (preview.target > 50 && affinity && !previous.some(choice => choice.affinity_developed)) {
        saved.affinity_developed = true
        next.identity.affinity = normalize(affinity)
      }
      const gain = preview.resources.sanidade?.gain ?? 0
      if (gain > 0) {
        const config = next.modules.resource_sanidade ?? {}
        next.modules.resource_sanidade = {...config, adjustment: (config.adjustment ?? 0) - gain}
        next.resources.sanidade.current = sheet.resources.sanidade.current
        preview.resources.sanidade.after = calculateResource(next, 'sanidade').effective
        next.resources.sanidade.max = preview.resources.sanidade.after
        preview.resources.sanidade.gain = preview.resources.sanidade.after - preview.resources.sanidade.before
      }
    } else if (['Especialista em Elemento', 'Mestre em Elemento'].includes(row.name)) {
      if (selection.skill_ids || selection.item_id) throw new Error('Dados extras inválidos para este poder.')
      if (!PARANORMAL_ELEMENTS.includes(selection.element))
        throw new Error('Escolha um elemento válido para este poder.')
      if (
        selection.paranormal_id ||
        selection.attribute ||
        selection.affinity ||
        selection.affinity_element ||
        selection.ritual_id
      )
        throw new Error('Dados extras inválidos para este poder.')
      saved.class_power_element = selection.element
    } else if (row.name === 'Ritual Predileto') {
      if (selection.skill_ids || selection.item_id) throw new Error('Dados extras inválidos para este poder.')
      const ritual = knownRituals.find(
        entry => entry.id === selection.ritual_id && entry.data?.snapshot?.type === 'ritual' && entry.data.quantity > 0
      )
      if (!ritual) throw new Error('Escolha um ritual conhecido da ficha.')
      if (
        selection.paranormal_id ||
        selection.element ||
        selection.attribute ||
        selection.affinity ||
        selection.affinity_element
      )
        throw new Error('Dados extras inválidos para este poder.')
      saved.class_power_ritual_id = ritual.id
      references.push({id: ritual.id, version: '1', label: ritual.data.snapshot.name, source: 'content_instances'})
    } else if (row.name === 'Treinamento em Perícia') {
      if (
        !Array.isArray(selection.skill_ids) ||
        selection.skill_ids.length !== 2 ||
        new Set(selection.skill_ids).size !== 2
      )
        throw new Error('Escolha duas perícias diferentes.')
      if (
        selection.paranormal_id ||
        selection.element ||
        selection.attribute ||
        selection.affinity ||
        selection.affinity_element ||
        selection.ritual_id ||
        selection.item_id
      )
        throw new Error('Dados extras inválidos para Treinamento em Perícia.')
      for (const id of selection.skill_ids) {
        const skill = next.skills.find(entry => entry.id === id)
        if (!skill) throw new Error('Perícia escolhida não existe na ficha.')
        const grade = skill.training === 'untrained' && originTraining(next, skill) ? 'trained' : skill.training
        if (grade === 'expert') throw new Error(`${skill.name} já está no grau máximo.`)
        if ((grade === 'veteran' && preview.target < 70) || (grade === 'trained' && preview.target < 35))
          warn(`${skill.name}: pela regra, ainda não sobe de grau neste NEX.`)
        skill.training = grade === 'veteran' ? 'expert' : grade === 'trained' ? 'veteran' : 'trained'
      }
      saved.class_power_skill_ids = selection.skill_ids
    } else if (row.name === 'Mochila de Utilidades') {
      const item = knownRituals.find(
        entry =>
          entry.id === selection.item_id &&
          ['item', 'equipment'].includes(entry.data?.snapshot?.type) &&
          entry.data.quantity > 0
      )
      if (!item) throw new Error('Escolha um item existente que não seja arma para Mochila de Utilidades.')
      if (
        selection.paranormal_id ||
        selection.element ||
        selection.attribute ||
        selection.affinity ||
        selection.affinity_element ||
        selection.ritual_id ||
        selection.skill_ids
      )
        throw new Error('Dados extras inválidos para Mochila de Utilidades.')
      saved.class_power_item_id = item.id
      references.push({id: item.id, version: '1', label: item.data.snapshot.name, source: 'content_instances'})
    } else if (
      selection.paranormal_id ||
      selection.element ||
      selection.attribute ||
      selection.affinity ||
      selection.affinity_element ||
      selection.ritual_id ||
      selection.item_id ||
      selection.skill_ids
    )
      throw new Error('Dados de escolha inválidos para este poder.')
  }
  const module = next.modules.official_ability_choices_v1 ?? {}
  module[`${versatility ? 'versatility_' : 'nex_'}${preview.target}`] =
    saved.class_power_id ?? saved.trail_id ?? saved.affinity_element
  if (saved.class_power_element) module[`class_element_nex_${preview.target}`] = saved.class_power_element
  if (saved.class_power_ritual_id) module[`class_ritual_nex_${preview.target}`] = saved.class_power_ritual_id
  if (saved.class_power_item_id) module[`class_item_nex_${preview.target}`] = saved.class_power_item_id
  if (saved.class_power_skill_ids)
    module[`class_training_nex_${preview.target}`] = JSON.stringify(saved.class_power_skill_ids)
  if (saved.paranormal_id) module[`paranormal_${preview.target}`] = saved.paranormal_id
  if (saved.paranormal_element) module[`element_${preview.target}`] = saved.paranormal_element
  if (saved.affinity_element) module.affinity_element = saved.affinity_element
  if (saved.affinity_developed) module.affinity_developed = true
  next.modules.official_ability_choices_v1 = module
  return {sheet: next, references, selection: saved, transcended: Boolean(saved.paranormal_id), warnings}
}
