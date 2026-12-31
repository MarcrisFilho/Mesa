import {parseDiceExpression} from '../dice/engine.js'
import {CREATURE_ATTRIBUTES, CREATURE_TESTS, creatureTestProfile, validateCreature} from './creature-sheet.js'
import {creatureCritical} from './creature-rolls.js'

// Dados extras da ameaça que não cabem no contrato estrito de creature_v1
// (elementos estruturados, tipo de dano e elemento de cada ataque, poderes e
// presença perturbadora). Ficam em sheet_data.modules.creature_profile_v1, que o
// gatilho do banco preserva sem validar; creature_v1 continua no formato antigo.

export const ELEMENTS = [
  ['sangue', 'Sangue'],
  ['morte', 'Morte'],
  ['conhecimento', 'Conhecimento'],
  ['energia', 'Energia'],
  ['medo', 'Medo'],
]
export const ELEMENT_LABEL = Object.fromEntries(ELEMENTS)

export const DAMAGE_TYPES = [
  ['corte', 'Corte'],
  ['impacto', 'Impacto'],
  ['perfuração', 'Perfuração'],
  ['balístico', 'Balístico'],
  ['fogo', 'Fogo'],
  ['frio', 'Frio'],
  ['eletricidade', 'Eletricidade'],
  ['químico', 'Químico'],
  ['mental', 'Mental'],
  ['sangue', 'Sangue'],
  ['morte', 'Morte'],
  ['conhecimento', 'Conhecimento'],
  ['energia', 'Energia'],
  ['medo', 'Medo'],
]
export const DAMAGE_LABEL = Object.fromEntries([['dano', 'Dano (todos)'], ...DAMAGE_TYPES])

export const SIZES = ['Minúsculo', 'Pequeno', 'Médio', 'Grande', 'Enorme', 'Colossal']
export const CREATURE_KINDS = ['Criatura paranormal', 'Pessoa', 'Animal', 'Cultista', 'Ocultista', 'Aberração']
export const ATTACK_KINDS = ['Corpo a corpo', 'À distância']
export const RANGES = ['Corpo a corpo', 'Adjacente', 'Curto (9 m)', 'Médio (18 m)', 'Longo (36 m)', 'Extremo (90 m)']
export const MOVEMENT_TYPES = ['Escalada', 'Natação', 'Voo', 'Escavação']
export const SENSES = ['Visão no escuro', 'Percepção às cegas', 'Faro', 'Visão na penumbra']
export const ATTRIBUTE_LABEL = {agi: 'Agilidade', for: 'Força', int: 'Intelecto', pre: 'Presença', vig: 'Vigor'}
export const DEFAULT_TEST_LINKS = {
  Percepção: 'pre',
  Iniciativa: 'agi',
  Fortitude: 'vig',
  Reflexos: 'agi',
  Vontade: 'pre',
}
export const SKILL_SUGGESTIONS = [
  ['Luta', 'for'],
  ['Pontaria', 'agi'],
  ['Atletismo', 'for'],
  ['Acrobacia', 'agi'],
  ['Furtividade', 'agi'],
  ['Intimidação', 'pre'],
  ['Enganação', 'pre'],
  ['Ocultismo', 'int'],
  ['Investigação', 'int'],
  ['Sobrevivência', 'int'],
]

const key = () => crypto.randomUUID()
const int = (value, fallback = 0) => (Number.isInteger(value) ? value : fallback)
const str = value => (typeof value === 'string' ? value : '')
const elementOrEmpty = value => (ELEMENT_LABEL[value] ? value : '')
const damageOrEmpty = value => (DAMAGE_LABEL[value] && value !== 'dano' ? value : '')

export const blankAttack = (attributes = {}) => ({
  id: key(),
  name: '',
  kind: 'Corpo a corpo',
  range: 'Corpo a corpo',
  attribute: (attributes.for ?? 0) >= (attributes.agi ?? 0) ? 'for' : 'agi',
  bonus: 0,
  extraDice: 0,
  damage: '1d6',
  damageType: 'corte',
  element: '',
  critMargin: 20,
  critMultiplier: 2,
})
export const blankPower = () => ({
  id: key(),
  name: '',
  element: '',
  cost: '',
  action: 'Padrão',
  description: '',
  damage: '',
  damageType: '',
  dt: null,
})

export function blankWizardDraft() {
  return {
    name: '',
    type: 'Criatura paranormal',
    size: 'Médio',
    vd: 20,
    primaryElement: 'sangue',
    secondaryElement: '',
    appearance: '',
    behavior: '',
    history: '',
    attributes: {agi: 1, for: 1, int: 1, pre: 1, vig: 1},
    hp: 20,
    defense: 12,
    resistances: {},
    immunities: [],
    immunitiesNote: '',
    vulnerabilities: [],
    vulnerabilitiesNote: '',
    presence: {enabled: false, dt: 15, damage: '1d6', nexImmune: 25},
    movement: 9,
    alternativeMovement: [],
    senses: [],
    sensesNote: '',
    tests: Object.fromEntries(
      CREATURE_TESTS.map(name => [name, {attribute: DEFAULT_TEST_LINKS[name], bonus: 0, extraDice: 0}])
    ),
    extraSkills: [],
    attacks: [],
    abilities: [],
    powers: [],
  }
}

/** Normaliza o módulo creature_profile_v1 de uma linha de campaign_characters. */
export function creatureProfile(row) {
  const source = row?.sheet_data?.modules?.creature_profile_v1 ?? {}
  const presence = source.presence && typeof source.presence === 'object' ? source.presence : null
  return {
    version: 1,
    primaryElement: elementOrEmpty(source.primaryElement),
    secondaryElement: elementOrEmpty(source.secondaryElement),
    presence: presence
      ? {dt: int(presence.dt, null), damage: str(presence.damage), nexImmune: int(presence.nexImmune, null)}
      : null,
    attacks: Object.fromEntries(
      Object.entries(source.attacks && typeof source.attacks === 'object' ? source.attacks : {}).map(([id, item]) => [
        id,
        {element: elementOrEmpty(item?.element), damageType: damageOrEmpty(item?.damageType)},
      ])
    ),
    powers: (Array.isArray(source.powers) ? source.powers : []).map(power => ({
      id: str(power?.id) || key(),
      name: str(power?.name),
      element: elementOrEmpty(power?.element),
      cost: str(power?.cost),
      action: str(power?.action),
      description: str(power?.description),
      damage: str(power?.damage),
      damageType: damageOrEmpty(power?.damageType),
      dt: int(power?.dt, null),
    })),
    immunities: (Array.isArray(source.immunities) ? source.immunities : []).filter(item => DAMAGE_LABEL[item]),
    vulnerabilities: (Array.isArray(source.vulnerabilities) ? source.vulnerabilities : []).filter(
      item => DAMAGE_LABEL[item]
    ),
    immunitiesNote: str(source.immunitiesNote),
    vulnerabilitiesNote: str(source.vulnerabilitiesNote),
    senses: (Array.isArray(source.senses) ? source.senses : []).filter(item => typeof item === 'string'),
    sensesNote: str(source.sensesNote),
    present: Boolean(row?.sheet_data?.modules?.creature_profile_v1),
  }
}

export const criticalText = (margin, multiplier) => `${margin >= 20 ? '20' : margin}/x${multiplier}`
function parseCritical(text) {
  const {threshold, multiplier} = creatureCritical(str(text)) ?? {threshold: 20, multiplier: 2}
  return {critMargin: threshold, critMultiplier: multiplier}
}
const labelList = (keys, note) =>
  [keys.map(item => DAMAGE_LABEL[item] ?? item).join(', '), note.trim()].filter(Boolean).join('. ')

/** Teste no formato de creature_v1. Atributo 0 cai em 1 dado fixo (o contrato não guarda "pior de dois"). */
function testConfig(entry, attributes) {
  const attribute = CREATURE_ATTRIBUTES.includes(entry.attribute) ? entry.attribute : ''
  const extraDice = Math.max(0, int(entry.extraDice))
  const linked = attribute ? int(attributes[attribute], 0) + extraDice : 0
  if (attribute && linked >= 1)
    return {dice: null, sides: 20, bonus: int(entry.bonus), modifier: 0, attribute, extraDice}
  return {
    dice: Math.max(1, attribute ? 1 : int(entry.dice, 1)),
    sides: 20,
    bonus: int(entry.bonus),
    modifier: 0,
    attribute: '',
    extraDice: 0,
  }
}

export function testExpression(entry, attributes) {
  try {
    return creatureTestProfile(testConfig(entry, attributes), attributes).expression
  } catch {
    return null
  }
}

/** Converte o rascunho do assistente nos dois módulos persistidos. */
export function buildCreature(draft, previous = {}) {
  const attributes = Object.fromEntries(
    CREATURE_ATTRIBUTES.map(item => [item, Math.max(0, Math.min(100, int(draft.attributes?.[item], 0)))])
  )
  const hp = draft.hp == null || draft.hp === '' ? null : Math.max(0, int(Number(draft.hp), 0))
  const currentHp = previous.hp?.current
  const creature = {
    name: str(draft.name).trim(),
    type: str(draft.type).trim(),
    size: str(draft.size).trim(),
    vd: draft.vd == null || draft.vd === '' ? null : Math.max(0, int(Number(draft.vd), 0)),
    elements: [draft.primaryElement, draft.secondaryElement]
      .filter(item => ELEMENT_LABEL[item])
      .filter((item, index, list) => list.indexOf(item) === index)
      .map(item => ELEMENT_LABEL[item])
      .join(' / '),
    hp: {
      current: hp == null ? null : Number.isInteger(currentHp) ? Math.min(currentHp, hp) : hp,
      max: hp,
    },
    attributes,
    defense: draft.defense == null || draft.defense === '' ? null : Math.max(0, int(Number(draft.defense), 0)),
    movement: draft.movement == null || draft.movement === '' ? null : Math.max(0, int(Number(draft.movement), 0)),
    alternativeMovement: (draft.alternativeMovement ?? [])
      .filter(item => str(item.type).trim())
      .map(item => ({type: item.type.trim(), meters: item.meters == null ? null : Math.max(0, int(item.meters, 0))})),
    senses: [...(draft.senses ?? []), str(draft.sensesNote).trim()].filter(Boolean).join(', '),
    tests: Object.fromEntries(CREATURE_TESTS.map(name => [name, testConfig(draft.tests?.[name] ?? {}, attributes)])),
    extraSkills: (draft.extraSkills ?? [])
      .filter(item => str(item.name).trim())
      .map(item => ({name: item.name.trim(), ...testConfig(item, attributes)})),
    resistances: Object.fromEntries(
      Object.entries(draft.resistances ?? {}).filter(
        ([name, value]) => DAMAGE_LABEL[name] && Number.isInteger(value) && value > 0
      )
    ),
    immunities: labelList(draft.immunities ?? [], str(draft.immunitiesNote)),
    vulnerabilities: labelList(draft.vulnerabilities ?? [], str(draft.vulnerabilitiesNote)),
    attacks: (draft.attacks ?? []).map(attack => ({
      id: attack.id,
      name: str(attack.name).trim(),
      type: str(attack.kind),
      range: str(attack.range),
      ...testConfig(attack, attributes),
      damage: str(attack.damage).replace(/\s+/g, ''),
      critical: criticalText(int(attack.critMargin, 20), int(attack.critMultiplier, 2)),
    })),
    abilities: (draft.abilities ?? []).map(item => ({name: str(item.name).trim(), description: str(item.description)})),
    appearance: str(draft.appearance),
    behavior: str(draft.behavior),
    history: str(draft.history),
    portraitId: previous.portraitId ?? null,
    tokenId: previous.tokenId ?? null,
  }
  const profile = {
    version: 1,
    primaryElement: elementOrEmpty(draft.primaryElement),
    secondaryElement: draft.secondaryElement !== draft.primaryElement ? elementOrEmpty(draft.secondaryElement) : '',
    presence: draft.presence?.enabled
      ? {
          dt: int(Number(draft.presence.dt), 0),
          damage: str(draft.presence.damage).replace(/\s+/g, ''),
          nexImmune: draft.presence.nexImmune == null ? null : int(Number(draft.presence.nexImmune), 0),
        }
      : null,
    attacks: Object.fromEntries(
      (draft.attacks ?? []).map(attack => [
        attack.id,
        {element: elementOrEmpty(attack.element), damageType: damageOrEmpty(attack.damageType)},
      ])
    ),
    powers: (draft.powers ?? []).map(power => ({
      id: power.id,
      name: str(power.name).trim(),
      element: elementOrEmpty(power.element),
      cost: str(power.cost).trim(),
      action: str(power.action).trim(),
      description: str(power.description),
      damage: str(power.damage).replace(/\s+/g, ''),
      damageType: damageOrEmpty(power.damageType),
      dt: power.dt == null || power.dt === '' ? null : int(Number(power.dt), 0),
    })),
    immunities: [...(draft.immunities ?? [])],
    immunitiesNote: str(draft.immunitiesNote).trim(),
    vulnerabilities: [...(draft.vulnerabilities ?? [])],
    vulnerabilitiesNote: str(draft.vulnerabilitiesNote).trim(),
    senses: [...(draft.senses ?? [])],
    sensesNote: str(draft.sensesNote).trim(),
  }
  return {creature, profile}
}

/** Erros que bloqueiam a etapa (em ordem). Retorna lista de mensagens em português. */
export function wizardErrors(draft, step) {
  const errors = []
  const damage = (text, label) => {
    if (!str(text).trim()) return
    try {
      parseDiceExpression(text)
    } catch {
      errors.push(`${label}: use dados como 2d6+3.`)
    }
  }
  if (step === 'identity' || step === 'all') {
    if (!str(draft.name).trim()) errors.push('Dê um nome à criatura.')
    if (str(draft.name).length > 90) errors.push('O nome aceita até 90 caracteres.')
  }
  if (step === 'defenses' || step === 'all') {
    if (draft.presence?.enabled) damage(draft.presence.damage, 'Presença perturbadora')
  }
  if (step === 'skills' || step === 'all') {
    const names = new Set(CREATURE_TESTS.map(name => name.toLocaleLowerCase('pt-BR')))
    for (const skill of draft.extraSkills ?? []) {
      const name = str(skill.name).trim().toLocaleLowerCase('pt-BR')
      if (!name) continue
      if (names.has(name)) errors.push(`Perícia repetida: ${skill.name}.`)
      names.add(name)
    }
  }
  if (step === 'attacks' || step === 'all') {
    ;(draft.attacks ?? []).forEach((attack, index) => {
      const label = attack.name?.trim() || `Ataque ${index + 1}`
      if (!str(attack.name).trim()) errors.push(`Dê um nome ao ataque ${index + 1}.`)
      damage(attack.damage, label)
    })
  }
  if (step === 'powers' || step === 'all') {
    ;(draft.abilities ?? []).forEach((item, index) => {
      if (!str(item.name).trim()) errors.push(`Dê um nome à habilidade ${index + 1}.`)
    })
    ;(draft.powers ?? []).forEach((power, index) => {
      if (!str(power.name).trim()) errors.push(`Dê um nome ao poder ${index + 1}.`)
      damage(power.damage, power.name?.trim() || `Poder ${index + 1}`)
    })
  }
  if (step === 'all' && !errors.length) {
    try {
      validateCreature(buildCreature(draft).creature)
    } catch (cause) {
      errors.push(cause.message)
    }
  }
  return errors
}

/** Rascunho do assistente a partir de uma ficha existente (para editar com o mesmo fluxo). */
export function draftFromCreature(doc, profile) {
  const base = blankWizardDraft()
  const element = Object.fromEntries(ELEMENTS.map(([id, label]) => [label.toLocaleLowerCase('pt-BR'), id]))
  const fromText = str(doc.elements)
    .split(/[/,]/)
    .map(item => element[item.trim().toLocaleLowerCase('pt-BR')])
    .filter(Boolean)
  const test = config =>
    config?.attribute
      ? {attribute: config.attribute, bonus: int(config.bonus) + int(config.modifier), extraDice: int(config.extraDice)}
      : {attribute: '', dice: int(config?.dice, 1), bonus: int(config?.bonus) + int(config?.modifier), extraDice: 0}
  return {
    ...base,
    name: str(doc.name),
    type: str(doc.type),
    size: str(doc.size),
    vd: doc.vd ?? null,
    primaryElement: profile.present ? profile.primaryElement : (fromText[0] ?? ''),
    secondaryElement: profile.present ? profile.secondaryElement : (fromText[1] ?? ''),
    appearance: str(doc.appearance),
    behavior: str(doc.behavior),
    history: str(doc.history),
    attributes: Object.fromEntries(CREATURE_ATTRIBUTES.map(item => [item, doc.attributes?.[item] ?? 0])),
    hp: doc.hp?.max ?? null,
    defense: doc.defense ?? null,
    resistances: {...doc.resistances},
    immunities: profile.present ? profile.immunities : [],
    immunitiesNote: profile.present ? profile.immunitiesNote : str(doc.immunities),
    vulnerabilities: profile.present ? profile.vulnerabilities : [],
    vulnerabilitiesNote: profile.present ? profile.vulnerabilitiesNote : str(doc.vulnerabilities),
    presence: profile.presence
      ? {
          enabled: true,
          dt: profile.presence.dt ?? 15,
          damage: profile.presence.damage,
          nexImmune: profile.presence.nexImmune,
        }
      : base.presence,
    movement: doc.movement ?? null,
    alternativeMovement: (doc.alternativeMovement ?? []).map(item => ({...item})),
    senses: profile.present ? profile.senses : [],
    sensesNote: profile.present ? profile.sensesNote : str(doc.senses),
    tests: Object.fromEntries(CREATURE_TESTS.map(name => [name, test(doc.tests?.[name])])),
    extraSkills: (doc.extraSkills ?? []).map(item => ({key: key(), name: str(item.name), ...test(item)})),
    attacks: (doc.attacks ?? []).map(attack => ({
      id: /^[0-9a-f-]{36}$/i.test(str(attack.id)) ? attack.id : key(),
      name: str(attack.name),
      kind: str(attack.type) || 'Corpo a corpo',
      range: str(attack.range),
      ...test(attack),
      damage: str(attack.damage),
      damageType: profile.attacks[attack.id]?.damageType ?? '',
      element: profile.attacks[attack.id]?.element ?? '',
      ...parseCritical(attack.critical),
    })),
    abilities: (doc.abilities ?? []).map(item => ({
      key: key(),
      name: str(item.name),
      description: str(item.description),
    })),
    powers: profile.powers.map(power => ({...power})),
  }
}

/** Resumo curto usado na lista de criaturas (projeção leve da consulta). */
export function creatureCardSummary(row) {
  const toInt = value => (value == null || value === '' || Number.isNaN(Number(value)) ? null : Number(value))
  return {
    type: str(row.creature_type),
    vd: toInt(row.creature_vd),
    hp: toInt(row.creature_hp),
    defense: toInt(row.creature_defense),
    elements: str(row.creature_elements),
    primary: elementOrEmpty(row.creature_primary_element),
    portraitId: row.creature_portrait_id ?? row.editor_portrait_id ?? null,
    configured: row.creature_type != null || row.creature_hp != null || row.creature_elements != null,
  }
}
