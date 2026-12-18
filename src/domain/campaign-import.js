// Importação de NPCs e criaturas por arquivo JSON (formato "mesa-campanha", versão 1).
// Só domínio: valida cada entrada e monta as linhas prontas para gravar na campanha.
// O guia em public/docs/mesa-campanha-json.pdf descreve este mesmo formato.
import {
  customOrigin,
  isObject,
  list,
  plain,
  readChoice,
  readDice,
  readNumber,
  readRoot,
  readText,
  readTextList,
  reporter,
  show,
  unknownFields,
} from './homebrew-import.js'
import {emptySheet, basicSkills, prepareSheetSave} from './character-sheet.js'
import {ATTRIBUTES, BASIC_SKILLS, CLASSES, RESOURCE_RULE, TRAINING} from './rules/registry.js'
import {VALID_NEX} from './rules/progression.js'
import {
  ATTACK_KINDS,
  DAMAGE_TYPES,
  ELEMENTS as CREATURE_ELEMENTS,
  SIZES,
  blankAttack,
  blankPower,
  blankWizardDraft,
  buildCreature,
  SKILL_SUGGESTIONS,
  wizardErrors,
} from './rules/creature-profile.js'
import {CREATURE_RESISTANCES, CREATURE_TESTS, validateCreature} from './rules/creature-sheet.js'

export const CAMPAIGN_IMPORT_FORMAT = 'mesa-campanha'
export const CAMPAIGN_IMPORT_VERSION = 1
export const CAMPAIGN_IMPORT_MAX_ENTRIES = 60
export const CAMPAIGN_IMPORT_GUIDE_URL = '/docs/mesa-campanha-json.pdf'
export const CAMPAIGN_IMPORT_EXAMPLE_URL = '/docs/mesa-campanha-exemplo.json'

export const CAMPAIGN_KINDS = ['creature', 'npc', 'npc_sheet']
export const CAMPAIGN_KIND_LABEL = {creature: 'Criatura', npc: 'NPC sem ficha', npc_sheet: 'NPC com ficha'}
const KIND_ALIASES = {
  criatura: 'creature',
  ameaca: 'creature',
  npc_sem_ficha: 'npc',
  npc_narrativo: 'npc',
  npc_com_ficha: 'npc_sheet',
  npc_ficha: 'npc_sheet',
}
export const NPC_CLASSES = Object.keys(CLASSES).filter(id => id !== 'sobrevivente')
export const TRAINING_LEVELS = Object.keys(TRAINING)
const TRAINING_ALIASES = {nao_treinado: 'untrained', treinado: 'trained', veterano: 'veteran'}
const SHEET_ATTRIBUTES = Object.fromEntries(
  ATTRIBUTES.flatMap(([key, short, name]) => [
    [key, key],
    [plain(short), key],
    [plain(name), key],
  ])
)
const CREATURE_ATTRIBUTE_KEYS = {
  agi: 'agi',
  agility: 'agi',
  agilidade: 'agi',
  for: 'for',
  strength: 'for',
  forca: 'for',
  int: 'int',
  intellect: 'int',
  intelecto: 'int',
  pre: 'pre',
  presence: 'pre',
  presenca: 'pre',
  vig: 'vig',
  vigor: 'vig',
}
const SKILL_IDS = Object.fromEntries(BASIC_SKILLS.map(([name]) => [plain(name), plain(name)]))
const TEST_NAMES = Object.fromEntries(CREATURE_TESTS.map(name => [plain(name), name]))
const DAMAGE_KEYS = Object.fromEntries(DAMAGE_TYPES.map(([key]) => [plain(key), key]))
const RESISTANCE_KEYS = Object.fromEntries(CREATURE_RESISTANCES.map(key => [plain(key), key]))
const CREATURE_ELEMENT_KEYS = CREATURE_ELEMENTS.map(([key]) => key)

const FIELDS = {
  npc: ['kind', 'name', 'description', 'notes'],
  npc_sheet: [
    'kind',
    'name',
    'concept',
    'class',
    'nex',
    'origin',
    'attributes',
    'skills',
    'resources',
    'defense',
    'movement',
    'resistances',
    'attacks',
    'abilities',
    'personality',
    'objective',
    'history',
    'appearance',
    'notes',
  ],
  creature: [
    'kind',
    'name',
    'type',
    'size',
    'vd',
    'element',
    'secondary_element',
    'appearance',
    'behavior',
    'history',
    'attributes',
    'hp',
    'defense',
    'movement',
    'alternative_movement',
    'senses',
    'resistances',
    'immunities',
    'immunities_note',
    'vulnerabilities',
    'vulnerabilities_note',
    'presence',
    'tests',
    'extra_skills',
    'attacks',
    'abilities',
    'powers',
  ],
}

function readList(r, path, raw, {max = 60} = {}) {
  if (raw === undefined || raw === null) return []
  if (!Array.isArray(raw)) {
    r.error(path, 'deve ser uma lista [ ... ].')
    return []
  }
  if (raw.length > max) r.error(path, `no máximo ${max} itens.`)
  return raw.slice(0, max)
}
function readMap(r, path, raw) {
  if (raw === undefined || raw === null) return {}
  if (!isObject(raw)) {
    r.error(path, 'deve ser um objeto { "chave": valor }.')
    return {}
  }
  return raw
}
function readKey(r, path, raw, table, hint) {
  const key = table[plain(raw)]
  if (!key) r.error(path, `${show(raw)} não existe. Use: ${hint}.`)
  return key
}
function namedItems(r, path, raw, fields, max = 60) {
  return readList(r, path, raw, {max}).flatMap((item, index) => {
    const at = `${path}[${index}]`
    if (!isObject(item)) {
      r.error(at, `use um objeto { ${fields.map(f => `"${f}"`).join(', ')} }.`)
      return []
    }
    unknownFields(r, at, item, fields)
    return [[item, at]]
  })
}

// ---------------------------------------------------------------------------
// NPC sem ficha: nome e anotações do mestre.
// ---------------------------------------------------------------------------
function buildNarrative(raw, r) {
  const name = readText(r, 'name', raw.name, {max: 90, required: true})
  const description = readText(r, 'description', raw.description, {max: 2000}) ?? ''
  const notes = readText(r, 'notes', raw.notes, {max: 20000}) ?? ''
  if (r.errors.length) return null
  return {name, description, notes}
}

// ---------------------------------------------------------------------------
// NPC com ficha: ficha de personagem com valores livres (sem a criação guiada).
// ---------------------------------------------------------------------------
function buildSheetNpc(raw, r) {
  const name = readText(r, 'name', raw.name, {max: 90, required: true})
  const concept = readText(r, 'concept', raw.concept, {max: 1000}) ?? ''
  const sheet = emptySheet()
  sheet.skills = basicSkills()
  if (raw.class === 'sobrevivente' || plain(raw.class) === 'sobrevivente')
    r.error('class', 'sobrevivente não é importado; use combatente, especialista ou ocultista (ou omita).')
  const classId = plain(raw.class) === 'sobrevivente' ? undefined : readChoice(r, 'class', raw.class, NPC_CLASSES)
  if (classId) sheet.identity.class = {id: classId, version: '1', label: CLASSES[classId]}
  const nex = readNumber(r, 'nex', raw.nex, {min: 5, max: 99, integer: true}) ?? 5
  if (raw.nex !== undefined && !VALID_NEX.includes(nex))
    r.error('nex', `use um NEX da sequência: ${VALID_NEX.join(', ')}.`)
  sheet.identity.nex = VALID_NEX.includes(nex) ? nex : 5
  const origin = readText(r, 'origin', raw.origin, {max: 120})
  if (origin) sheet.identity.origin = customOrigin(origin)
  for (const field of ['history', 'appearance', 'notes']) {
    const value = readText(r, field, raw[field])
    if (value) sheet.identity[field] = value
  }
  const abilities = namedItems(r, 'abilities', raw.abilities, ['name', 'description'], 40).flatMap(([item, at]) => {
    const title = readText(r, `${at}.name`, item.name, {max: 120, required: true})
    const text = readText(r, `${at}.description`, item.description, {max: 2000}) ?? ''
    return title ? [`• ${title}${text ? `: ${text}` : ''}`] : []
  })
  if (abilities.length)
    sheet.identity.notes = [sheet.identity.notes, `Habilidades e poderes:\n${abilities.join('\n')}`]
      .filter(Boolean)
      .join('\n\n')
  if ((sheet.identity.notes ?? '').length > 10000)
    r.error('abilities', 'observações e habilidades passam de 10.000 caracteres.')

  // Atributos: padrão 1, valores livres de 0 a 10.
  sheet.attributes = Object.fromEntries(ATTRIBUTES.map(([key]) => [key, {base: 1, modifiers: []}]))
  for (const [rawKey, value] of Object.entries(readMap(r, 'attributes', raw.attributes))) {
    const at = `attributes.${rawKey}`
    const key = readKey(r, at, rawKey, SHEET_ATTRIBUTES, list(ATTRIBUTES.map(([k]) => k)))
    const number = readNumber(r, at, value, {min: 0, max: 10, integer: true})
    if (key && number !== undefined) sheet.attributes[key].base = number
  }
  // Perícias: "luta": "trained" ou {"training": "veteran", "bonus": 2}.
  const skillAdjustments = {}
  for (const [rawKey, value] of Object.entries(readMap(r, 'skills', raw.skills))) {
    const at = `skills.${rawKey}`
    const id = readKey(r, at, rawKey, SKILL_IDS, 'as perícias básicas, ex.: "luta", "percepcao"')
    const config = isObject(value) ? value : {training: value}
    if (isObject(value)) unknownFields(r, at, value, ['training', 'bonus'])
    const trainingRaw =
      typeof config.training === 'string'
        ? (TRAINING_ALIASES[plain(config.training)] ?? config.training)
        : config.training
    const training = readChoice(r, `${at}.training`, trainingRaw, TRAINING_LEVELS)
    const bonus = readNumber(r, `${at}.bonus`, config.bonus, {min: -100, max: 100, integer: true})
    const skill = sheet.skills.find(item => item.id === id)
    if (!skill) continue
    if (training) skill.training = training
    if (bonus) skillAdjustments[id] = bonus
  }
  if (Object.keys(skillAdjustments).length) sheet.modules.skill_adjustments = skillAdjustments

  sheet.modules.narrative_v1 = {
    player: 'NPC',
    personality: readText(r, 'personality', raw.personality, {max: 2000}) ?? '',
    objective: readText(r, 'objective', raw.objective, {max: 2000}) ?? '',
  }
  sheet.modules.origin_v1 = {description: '', ability: '', skill_1: '', skill_2: '', effects: '[]'}
  sheet.modules.mesa_editor_v1 = {
    resource_rules: RESOURCE_RULE.id,
    skill_rules: 'community-training-2026-11',
    progression_mode: 'nex',
  }
  // Recursos: número = máximo fixo; omitido = cálculo automático pela classe e NEX.
  const resources = readMap(r, 'resources', raw.resources)
  unknownFields(r, 'resources', resources, ['pv', 'pe', 'sanidade'])
  for (const key of ['pv', 'pe', 'sanidade']) {
    const max = readNumber(r, `resources.${key}`, resources[key], {min: 0, max: 100000, integer: true})
    if (max !== undefined) {
      sheet.resources[key] = {current: max, max}
      sheet.modules[`resource_${key}`] = {mode: 'manual', adjustment: 0}
    } else {
      if (!classId) r.error(`resources.${key}`, 'sem "class", informe o máximo (ex.: "pv": 30).')
      sheet.resources[key] = {current: null, max: null}
      sheet.modules[`resource_${key}`] = {mode: 'automatic', adjustment: 0}
    }
  }
  sheet.combat = {}
  const defense = readNumber(r, 'defense', raw.defense, {min: 0, max: 1000, integer: true})
  sheet.modules.combat_config =
    defense === undefined
      ? {automatic_defense: true, defense_adjustment: 0}
      : {automatic_defense: false, defense_adjustment: 0}
  if (defense !== undefined) sheet.combat.defense = defense
  const movement = readNumber(r, 'movement', raw.movement, {min: 0, max: 1000, integer: true})
  if (movement !== undefined) sheet.combat.movement = movement
  const resistances = {}
  for (const [rawKey, value] of Object.entries(readMap(r, 'resistances', raw.resistances))) {
    const key = plain(rawKey)
    const number = readNumber(r, `resistances.${rawKey}`, value, {min: 0, max: 1000, integer: true})
    if (!/^[a-z][a-z0-9_:-]{0,79}$/.test(key)) r.error(`resistances.${rawKey}`, 'chave inválida, ex.: "sangue".')
    else if (number !== undefined) resistances[key] = number
  }
  if (Object.keys(resistances).length) sheet.combat.resistances = resistances
  const attacks = [],
    contexts = {}
  for (const [item, at] of namedItems(r, 'attacks', raw.attacks, [
    'name',
    'damage',
    'damage_type',
    'range',
    'attack_kind',
    'critical_threshold',
    'critical_multiplier',
  ])) {
    const id = `attack_${crypto.randomUUID().replaceAll('-', '')}`
    const attackName = readText(r, `${at}.name`, item.name, {max: 120, required: true})
    const damage = readDice(r, `${at}.damage`, item.damage)
    const threshold = readNumber(r, `${at}.critical_threshold`, item.critical_threshold, {
      min: 2,
      max: 20,
      integer: true,
    })
    const multiplier = readNumber(r, `${at}.critical_multiplier`, item.critical_multiplier, {
      min: 1,
      max: 10,
      integer: true,
    })
    const kind = readChoice(r, `${at}.attack_kind`, item.attack_kind, ['melee', 'ranged'])
    const attack = {
      id,
      name: attackName ?? 'Ataque',
      damage: damage ? [damage] : [],
      critical: {threshold: threshold ?? 20, multiplier: multiplier ?? 2},
    }
    const damageType = readText(r, `${at}.damage_type`, item.damage_type, {max: 120})
    if (damageType) attack.damage_type = damageType
    const range = readText(r, `${at}.range`, item.range, {max: 120})
    if (range) attack.range = range
    if (kind) contexts[id] = kind
    attacks.push(attack)
  }
  if (attacks.length) sheet.combat.attacks = attacks
  if (Object.keys(contexts).length) sheet.modules.attack_context_v1 = contexts
  if (r.errors.length) return null
  try {
    const ready = prepareSheetSave({name, concept, sheet_data: sheet}, {sheet_data: {}})
    for (const resource of Object.values(ready.sheet_data.resources)) resource.current = resource.max
    return {kind: 'npc', name: ready.name, notes: ready.concept, sheet_data: ready.sheet_data}
  } catch (cause) {
    r.error('', `a ficha não passou na validação do site: ${cause.message}`)
    return null
  }
}

// ---------------------------------------------------------------------------
// Criatura: mesmo resultado do assistente "Criar criatura".
// ---------------------------------------------------------------------------
function creatureTest(r, at, raw, {allowFixed = false} = {}) {
  const config = {}
  if (raw.attribute !== undefined && raw.attribute !== null && raw.attribute !== '') {
    if (allowFixed && plain(raw.attribute) === 'nenhum') config.attribute = ''
    else
      config.attribute = readKey(
        r,
        `${at}.attribute`,
        raw.attribute,
        CREATURE_ATTRIBUTE_KEYS,
        '"agi", "for", "int", "pre", "vig"'
      )
  }
  if (config.attribute === '')
    config.dice = readNumber(r, `${at}.dice`, raw.dice, {min: 1, max: 100, integer: true}) ?? 1
  config.bonus = readNumber(r, `${at}.bonus`, raw.bonus, {min: -1000, max: 1000, integer: true}) ?? 0
  config.extraDice = readNumber(r, `${at}.extra_dice`, raw.extra_dice, {min: 0, max: 100, integer: true}) ?? 0
  return config
}
function damageType(r, at, raw) {
  if (raw === undefined || raw === null || raw === '') return ''
  return readKey(r, at, raw, DAMAGE_KEYS, list(DAMAGE_TYPES.map(([key]) => key))) ?? ''
}
function damageList(r, path, raw) {
  return readList(r, path, raw, {max: 20})
    .map((value, index) => damageType(r, `${path}[${index}]`, value))
    .filter(Boolean)
}

function buildCreatureEntry(raw, r) {
  const draft = blankWizardDraft()
  draft.name = readText(r, 'name', raw.name, {max: 90, required: true}) ?? ''
  const type = readText(r, 'type', raw.type, {max: 90})
  if (type) draft.type = type
  const size = readChoice(r, 'size', raw.size, SIZES)
  if (size) draft.size = size
  const vd = readNumber(r, 'vd', raw.vd, {min: 0, max: 1000000, integer: true})
  if (vd !== undefined) draft.vd = vd
  const element = readChoice(r, 'element', raw.element, CREATURE_ELEMENT_KEYS)
  draft.primaryElement = raw.element === undefined ? '' : (element ?? '')
  const secondary = readChoice(r, 'secondary_element', raw.secondary_element, CREATURE_ELEMENT_KEYS)
  draft.secondaryElement = secondary ?? ''
  for (const field of ['appearance', 'behavior', 'history']) draft[field] = readText(r, field, raw[field]) ?? ''
  for (const [rawKey, value] of Object.entries(readMap(r, 'attributes', raw.attributes))) {
    const at = `attributes.${rawKey}`
    const key = readKey(r, at, rawKey, CREATURE_ATTRIBUTE_KEYS, '"agi", "for", "int", "pre", "vig"')
    const number = readNumber(r, at, value, {min: 0, max: 100, integer: true})
    if (key && number !== undefined) draft.attributes[key] = number
  }
  for (const field of ['hp', 'defense', 'movement']) {
    const value = readNumber(r, field, raw[field], {min: 0, max: 1000000, integer: true})
    if (value !== undefined) draft[field] = value
  }
  draft.alternativeMovement = namedItems(
    r,
    'alternative_movement',
    raw.alternative_movement,
    ['type', 'meters'],
    30
  ).map(([item, at]) => ({
    type: readText(r, `${at}.type`, item.type, {max: 90, required: true}) ?? '',
    meters: readNumber(r, `${at}.meters`, item.meters, {min: 0, max: 1000000, integer: true}) ?? null,
  }))
  draft.senses = readTextList(r, 'senses', raw.senses) ?? []
  draft.sensesNote = ''
  draft.resistances = {}
  for (const [rawKey, value] of Object.entries(readMap(r, 'resistances', raw.resistances))) {
    const at = `resistances.${rawKey}`
    const key = readKey(r, at, rawKey, RESISTANCE_KEYS, list(CREATURE_RESISTANCES))
    const number = readNumber(r, at, value, {min: 0, max: 1000000, integer: true})
    if (key && number) draft.resistances[key] = number
  }
  draft.immunities = damageList(r, 'immunities', raw.immunities)
  draft.immunitiesNote = readText(r, 'immunities_note', raw.immunities_note, {max: 1000}) ?? ''
  draft.vulnerabilities = damageList(r, 'vulnerabilities', raw.vulnerabilities)
  draft.vulnerabilitiesNote = readText(r, 'vulnerabilities_note', raw.vulnerabilities_note, {max: 1000}) ?? ''
  if (raw.presence !== undefined && raw.presence !== null) {
    const presence = readMap(r, 'presence', raw.presence)
    unknownFields(r, 'presence', presence, ['dt', 'damage', 'nex_immune'])
    const damage = readDice(r, 'presence.damage', presence.damage)
    draft.presence = {
      enabled: true,
      dt: readNumber(r, 'presence.dt', presence.dt, {min: 0, max: 1000, integer: true}) ?? 15,
      damage: damage ? presence.damage.replaceAll(' ', '') : '1d6',
      nexImmune: readNumber(r, 'presence.nex_immune', presence.nex_immune, {min: 0, max: 99, integer: true}) ?? null,
    }
  }
  for (const [rawKey, value] of Object.entries(readMap(r, 'tests', raw.tests))) {
    const at = `tests.${rawKey}`
    const name = readKey(r, at, rawKey, TEST_NAMES, list(CREATURE_TESTS))
    if (!isObject(value)) {
      r.error(at, 'use { "attribute": "pre", "bonus": 5, "extra_dice": 0 }.')
      continue
    }
    unknownFields(r, at, value, ['attribute', 'bonus', 'extra_dice', 'dice'])
    if (name) draft.tests[name] = {...draft.tests[name], ...creatureTest(r, at, value, {allowFixed: true})}
  }
  draft.extraSkills = namedItems(r, 'extra_skills', raw.extra_skills, [
    'name',
    'attribute',
    'bonus',
    'extra_dice',
    'dice',
  ]).map(([item, at]) => {
    const skillName = readText(r, `${at}.name`, item.name, {max: 90, required: true}) ?? ''
    const suggested = SKILL_SUGGESTIONS.find(([label]) => plain(label) === plain(skillName))?.[1]
    if (!suggested && item.attribute === undefined)
      r.error(`${at}.attribute`, 'informe o atributo da perícia: "agi", "for", "int", "pre", "vig" ou "nenhum".')
    return {
      key: crypto.randomUUID(),
      name: skillName,
      attribute: suggested ?? 'agi',
      ...creatureTest(r, at, item, {allowFixed: true}),
    }
  })
  draft.attacks = namedItems(r, 'attacks', raw.attacks, [
    'name',
    'kind',
    'range',
    'attribute',
    'bonus',
    'extra_dice',
    'damage',
    'damage_type',
    'element',
    'critical_threshold',
    'critical_multiplier',
  ]).map(([item, at]) => {
    const base = blankAttack(draft.attributes)
    const kind = readChoice(r, `${at}.kind`, item.kind, ATTACK_KINDS) ?? base.kind
    const damage = readDice(r, `${at}.damage`, item.damage)
    return {
      ...base,
      name: readText(r, `${at}.name`, item.name, {max: 90, required: true}) ?? '',
      kind,
      range:
        readText(r, `${at}.range`, item.range, {max: 90}) ??
        (kind === 'À distância' ? 'Médio (18 m)' : 'Corpo a corpo'),
      attribute: kind === 'À distância' && item.attribute === undefined ? 'agi' : base.attribute,
      ...creatureTest(r, at, item),
      damage: damage ? item.damage.replaceAll(' ', '') : item.damage === undefined ? base.damage : '',
      damageType:
        item.damage_type === undefined ? base.damageType : damageType(r, `${at}.damage_type`, item.damage_type),
      element: readChoice(r, `${at}.element`, item.element, CREATURE_ELEMENT_KEYS) ?? '',
      critMargin:
        readNumber(r, `${at}.critical_threshold`, item.critical_threshold, {min: 2, max: 20, integer: true}) ?? 20,
      critMultiplier:
        readNumber(r, `${at}.critical_multiplier`, item.critical_multiplier, {min: 1, max: 9, integer: true}) ?? 2,
    }
  })
  draft.abilities = namedItems(r, 'abilities', raw.abilities, ['name', 'description']).map(([item, at]) => ({
    key: crypto.randomUUID(),
    name: readText(r, `${at}.name`, item.name, {max: 90, required: true}) ?? '',
    description: readText(r, `${at}.description`, item.description) ?? '',
  }))
  draft.powers = namedItems(r, 'powers', raw.powers, [
    'name',
    'element',
    'cost',
    'action',
    'description',
    'damage',
    'damage_type',
    'dt',
  ]).map(([item, at]) => {
    const damage = readDice(r, `${at}.damage`, item.damage)
    const cost = typeof item.cost === 'number' ? String(item.cost) : item.cost
    return {
      ...blankPower(),
      name: readText(r, `${at}.name`, item.name, {max: 90, required: true}) ?? '',
      element: readChoice(r, `${at}.element`, item.element, CREATURE_ELEMENT_KEYS) ?? '',
      cost: readText(r, `${at}.cost`, cost, {max: 90}) ?? '',
      action: readText(r, `${at}.action`, item.action, {max: 90}) ?? 'Padrão',
      description: readText(r, `${at}.description`, item.description) ?? '',
      damage: damage ? item.damage.replaceAll(' ', '') : '',
      damageType: damageType(r, `${at}.damage_type`, item.damage_type),
      dt: readNumber(r, `${at}.dt`, item.dt, {min: 0, max: 1000, integer: true}) ?? null,
    }
  })
  if (r.errors.length) return null
  const problems = wizardErrors(draft, 'all')
  if (problems.length) {
    problems.forEach(problem => r.error('', problem))
    return null
  }
  const {creature, profile} = buildCreature(draft)
  try {
    validateCreature(creature)
  } catch (cause) {
    r.error('', cause.message)
    return null
  }
  return {
    kind: 'creature',
    name: creature.name,
    notes: '',
    sheet_data: {modules: {creature_v1: creature, creature_profile_v1: profile}},
  }
}

function buildEntry(raw, r) {
  if (!isObject(raw)) {
    r.error('', 'a entrada deve ser um objeto { "kind": ..., "name": ... }.')
    return {}
  }
  const rawKind = typeof raw.kind === 'string' ? plain(raw.kind) : raw.kind
  const kind = CAMPAIGN_KINDS.includes(rawKind) ? rawKind : KIND_ALIASES[rawKind]
  if (!kind) {
    r.error(
      'kind',
      raw.kind === undefined
        ? `campo obrigatório. Use: ${list(CAMPAIGN_KINDS)}.`
        : `tipo ${show(raw.kind)} não existe. Use: ${list(CAMPAIGN_KINDS)}.`
    )
    return {}
  }
  unknownFields(r, '', raw, FIELDS[kind])
  if (kind === 'npc') return {kind, narrative: buildNarrative(raw, r)}
  if (kind === 'npc_sheet') return {kind, row: buildSheetNpc(raw, r)}
  return {kind, row: buildCreatureEntry(raw, r)}
}

// Lê o arquivo inteiro. `existing` (nomes já na campanha) só gera avisos.
export function parseCampaignImport(text, {existing = []} = {}) {
  const root = readRoot(text, CAMPAIGN_IMPORT_FORMAT)
  if (root.error) return {error: root.error, warnings: [], entries: []}
  if (!root.error && !Array.isArray(JSON.parse(text.replace(/^\uFEFF/, ''))) && root.entries) {
    // readRoot confere o formato; a versão deste formato é conferida aqui.
  }
  const warnings = [...(root.warnings ?? [])]
  if (!root.entries.length) return {error: 'A lista "entries" está vazia.', warnings, entries: []}
  if (root.entries.length > CAMPAIGN_IMPORT_MAX_ENTRIES)
    return {
      error: `O arquivo tem ${root.entries.length} entradas; o limite é ${CAMPAIGN_IMPORT_MAX_ENTRIES} por importação. Divida em arquivos menores.`,
      warnings,
      entries: [],
    }
  const taken = new Set(existing.map(name => plain(name)))
  const seen = new Map()
  const entries = root.entries.map((raw, index) => {
    const r = reporter()
    const built = buildEntry(raw, r)
    const ok = !r.errors.length && Boolean(built.row || built.narrative)
    const name =
      isObject(raw) && typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : `Entrada ${index + 1}`
    const key = plain(name)
    if (ok && taken.has(key)) r.warn('name', 'já existe alguém com este nome na campanha; será criado outro.')
    if (ok && seen.has(key)) r.warn('name', `nome repetido no arquivo (igual à entrada ${seen.get(key) + 1}).`)
    if (!seen.has(key)) seen.set(key, index)
    return {
      index,
      name,
      kind: built.kind,
      row: ok ? (built.row ?? null) : null,
      narrative: ok ? (built.narrative ?? null) : null,
      ok,
      errors: r.errors,
      warnings: r.warnings,
    }
  })
  return {error: '', warnings, entries}
}

// Resumo de uma linha da prévia.
export function campaignEntrySummary(entry) {
  if (!entry.ok) return ''
  if (entry.kind === 'npc') return entry.narrative.description
  if (entry.kind === 'creature') {
    const c = entry.row.sheet_data.modules.creature_v1
    return [
      c.type,
      c.vd != null && `VD ${c.vd}`,
      c.hp?.max != null && `${c.hp.max} PV`,
      c.defense != null && `Defesa ${c.defense}`,
      c.elements,
    ]
      .filter(Boolean)
      .join(' · ')
  }
  const sheet = entry.row.sheet_data
  return [
    sheet.identity.class?.label,
    `NEX ${sheet.identity.nex}%`,
    sheet.resources.pv?.max != null && `${sheet.resources.pv.max} PV`,
    sheet.identity.origin?.label,
  ]
    .filter(Boolean)
    .join(' · ')
}

export function importablePlan(result) {
  const valid = (result?.entries ?? []).filter(entry => entry.ok)
  return {
    rows: valid.filter(entry => entry.row).map(entry => entry.row),
    narratives: valid.filter(entry => entry.narrative).map(entry => entry.narrative),
  }
}
