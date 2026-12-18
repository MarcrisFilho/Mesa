// Importação de Homebrew por arquivo JSON (formato "mesa-homebrew", versão 1).
// Só domínio: lê o texto, valida cada entrada e monta documentos de Criação
// prontos para salvar. Nada de rede aqui; a tela decide onde gravar.
// O guia em public/docs/mesa-homebrew-json.pdf descreve este mesmo formato.
import {
  checkCreation,
  parseDice,
  starterCreation,
  suggestedRitualCost,
  ritualRollEffect,
  ELEMENTS,
} from './creations.js'
import {validateDocument} from './contracts.js'
import {ATTRIBUTES, BASIC_SKILLS} from './rules/registry.js'

export const IMPORT_FORMAT = 'mesa-homebrew'
export const IMPORT_VERSION = 1
export const IMPORT_MAX_ENTRIES = 100
export const IMPORT_MAX_BYTES = 1024 * 1024
export const IMPORT_GUIDE_URL = '/docs/mesa-homebrew-json.pdf'
export const IMPORT_EXAMPLE_URL = '/docs/mesa-homebrew-exemplo.json'

export const IMPORT_TYPES = ['weapon', 'equipment', 'item', 'ritual', 'ability', 'power', 'curse', 'modification']
export const TYPE_ALIASES = {
  arma: 'weapon',
  equipamento: 'equipment',
  item: 'item',
  ritual: 'ritual',
  habilidade: 'ability',
  poder: 'power',
  maldicao: 'curse',
  modificacao: 'modification',
}
export const CATEGORIES = ['0', 'I', 'II', 'III', 'IV']
export const WEAPON_TYPES = ['corpo_a_corpo', 'arremesso', 'disparo', 'fogo']
export const PROFICIENCIES = ['simples', 'tatica', 'pesada']
export const AMMUNITION = ['balas_curtas', 'balas_longas', 'cartuchos', 'flechas', 'combustivel', 'foguete']
export const EQUIPMENT_TYPES = ['geral', 'acessorio', 'municao', 'protecao']
export const ARMOR_TYPES = ['light', 'heavy', 'shield']
export const RITUAL_VERSIONS = ['discente', 'verdadeiro', 'outra']
export const EFFECT_TARGETS = [
  'attribute',
  'skill',
  'defense',
  'attack',
  'damage',
  'movement',
  'resource_max',
  'resistance',
]
export const EFFECT_OPERATIONS = ['add', 'subtract', 'multiply', 'replace', 'minimum', 'maximum']
export const EFFECT_DURATIONS = ['instant', 'round', 'turn', 'scene', 'session', 'second', 'until_removed']
export const EFFECT_STACKING = ['stack', 'highest', 'lowest', 'replace']
export const COMPARISONS = ['eq', 'ne', 'gt', 'gte', 'lt', 'lte']
export const WEAPON_EFFECT_FIELDS = {
  attack_bonus: 'weapon_attack_bonus',
  extra_base_dice: 'weapon_base_dice',
  damage_flat: 'weapon_damage_flat',
  extra_damage_dice: 'weapon_damage_dice',
  extra_damage_type: 'weapon_damage_dice_type',
  extra_damage_on_critical: 'weapon_damage_dice_critical',
  damage_type: 'weapon_damage_type',
  critical_threat: 'weapon_critical_threat',
  critical_multiplier: 'weapon_critical_multiplier',
  range_steps: 'weapon_range_steps',
  automatic: 'weapon_automatic',
}

export const plain = value =>
  String(value ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9:]+/g, '_')
    .replace(/^_|_$/g, '')

// Chaves de alvo conhecidas. Fora destas listas a entrada continua válida,
// mas ganha um aviso: talvez a ficha não use aquela chave.
const ATTRIBUTE_KEYS = Object.fromEntries(
  ATTRIBUTES.flatMap(([key, short, name]) => [
    [key, key],
    [plain(short), key],
    [plain(name), key],
  ])
)
export const SKILL_KEYS = BASIC_SKILLS.map(([name]) => plain(name))
export const RESOURCE_KEYS = ['pv', 'pe', 'sanidade']
const RESOURCE_ALIASES = {pv: 'pv', vida: 'pv', pe: 'pe', esforco: 'pe', san: 'sanidade', sanidade: 'sanidade'}
const KNOWN_KEYS = {
  defense: ['base'],
  attack: ['melee', 'ranged'],
  damage: ['melee', 'ranged'],
  movement: ['base'],
}

export const COMMON_FIELDS = [
  'type',
  'name',
  'description',
  'element',
  'secondary_elements',
  'link',
  'notes',
  'effects',
]
export const TYPE_FIELDS = {
  weapon: [
    'damage',
    'damage_type',
    'critical_threshold',
    'critical_multiplier',
    'weapon_type',
    'proficiency',
    'range',
    'category',
    'ammunition_type',
  ],
  equipment: ['category', 'slots', 'weight', 'equipment_type', 'armor_type', 'ammunition_type'],
  item: ['category', 'uses', 'weight', 'equipment_type', 'armor_type', 'ammunition_type'],
  ritual: ['circle', 'cost_pe', 'execution', 'range', 'target', 'duration', 'resistance', 'rolls', 'versions'],
  ability: ['ability_type', 'activation', 'cost_pe', 'duration', 'prerequisites', 'limitations', 'toggle_effects'],
  power: ['ability_type', 'activation', 'cost_pe', 'duration', 'prerequisites', 'limitations', 'toggle_effects'],
  curse: ['application', 'cost_pe', 'restrictions', 'weapon_effects'],
  modification: ['applies_to', 'restrictions', 'weapon_effects'],
}
const EFFECT_FIELDS = [
  'target',
  'key',
  'operation',
  'value',
  'label',
  'trigger',
  'duration',
  'duration_amount',
  'stacking',
  'bonus_type',
  'priority',
  'active',
  'conditions',
]

export const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)
export const show = value => (typeof value === 'string' ? `"${value}"` : JSON.stringify(value))
export const list = values => values.map(value => `"${value}"`).join(', ')

// Coleta erros e avisos com o caminho do campo, para a prévia mostrar onde corrigir.
export function reporter() {
  const errors = [],
    warnings = []
  return {
    errors,
    warnings,
    error: (path, message) => errors.push(path ? `${path}: ${message}` : message),
    warn: (path, message) => warnings.push(path ? `${path}: ${message}` : message),
  }
}

export function readText(r, path, value, {max = 10000, required = false} = {}) {
  if (value === undefined || value === null) {
    if (required) r.error(path, 'campo obrigatório.')
    return undefined
  }
  if (typeof value !== 'string') {
    r.error(path, `deve ser texto, veio ${show(value)}.`)
    return undefined
  }
  const text = value.trim()
  if (required && !text) {
    r.error(path, 'não pode ficar vazio.')
    return undefined
  }
  if ([...text].length > max) {
    r.error(path, `passa de ${max} caracteres.`)
    return undefined
  }
  return text
}

export function readNumber(r, path, value, {min = -1e9, max = 1e9, integer = false} = {}) {
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    r.error(path, `deve ser um número (sem aspas), veio ${show(value)}.`)
    return undefined
  }
  if (integer && !Number.isInteger(value)) {
    r.error(path, `deve ser um número inteiro, veio ${value}.`)
    return undefined
  }
  if (value < min || value > max) {
    r.error(path, `deve ficar entre ${min} e ${max}, veio ${value}.`)
    return undefined
  }
  return value
}

export function readChoice(r, path, value, options) {
  if (value === undefined || value === null || value === '') return undefined
  const normalized = typeof value === 'string' ? plain(value) : value
  const match = options.find(option => plain(option) === normalized)
  if (match === undefined) {
    r.error(path, `valor ${show(value)} não existe. Use um destes: ${list(options)}.`)
    return undefined
  }
  return match
}

export function readBoolean(r, path, value) {
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'boolean') {
    r.error(path, `deve ser true ou false (sem aspas), veio ${show(value)}.`)
    return undefined
  }
  return value
}

export function readDice(r, path, value, {required = false} = {}) {
  if (value === undefined || value === null || value === '') {
    if (required) r.error(path, 'informe os dados, ex.: "2d6+2".')
    return undefined
  }
  if (typeof value !== 'string') {
    r.error(path, `use texto como "2d6+2", veio ${show(value)}.`)
    return undefined
  }
  try {
    const dice = parseDice(value.replaceAll(' ', ''))
    return dice[0]
  } catch (cause) {
    r.error(path, `${show(value)} não é uma expressão de dados válida. ${cause.message}`)
    return undefined
  }
}

export function unknownFields(r, path, object, allowed) {
  for (const field of Object.keys(object))
    if (!allowed.includes(field))
      r.error(path ? `${path}.${field}` : field, `campo desconhecido. Campos aceitos aqui: ${list(allowed)}.`)
}

function readTargetKey(r, path, kind, raw) {
  const text = readText(r, path, raw, {max: 80, required: true})
  if (!text) return undefined
  if (kind === 'attribute') {
    const key = ATTRIBUTE_KEYS[plain(text)]
    if (!key) r.error(path, `atributo ${show(raw)} não existe. Use: ${list(ATTRIBUTES.map(([key]) => key))}.`)
    return key
  }
  if (kind === 'resource_max') {
    const key = RESOURCE_ALIASES[plain(text)] ?? plain(text)
    if (!RESOURCE_KEYS.includes(key))
      r.warn(path, `recurso ${show(raw)} não é usado pela ficha (${list(RESOURCE_KEYS)}).`)
    return checkKey(r, path, key, raw)
  }
  const key = plain(text)
  if (kind === 'skill' && !SKILL_KEYS.includes(key) && !/^test:/.test(key) && key !== 'equipment_dc')
    r.warn(path, `perícia ${show(raw)} não está entre as perícias básicas; só vale se a ficha tiver essa perícia.`)
  if (KNOWN_KEYS[kind] && !KNOWN_KEYS[kind].includes(key))
    r.warn(path, `chave ${show(raw)} não é usada pela ficha para "${kind}" (${list(KNOWN_KEYS[kind])}).`)
  return checkKey(r, path, key, raw)
}
function checkKey(r, path, key, raw) {
  if (!/^[a-z][a-z0-9_:-]{0,79}$/.test(key)) {
    r.error(path, `chave ${show(raw)} inválida: use letras minúsculas sem espaços, ex.: "luta".`)
    return undefined
  }
  return key
}

const newId = prefix => `${prefix}_${crypto.randomUUID().replaceAll('-', '')}`

function readEffect(r, path, raw, label) {
  if (!isObject(raw)) {
    r.error(path, 'cada efeito deve ser um objeto { "target": ..., "key": ..., "value": ... }.')
    return null
  }
  const before = r.errors.length
  unknownFields(r, path, raw, EFFECT_FIELDS)
  const kind = readChoice(r, `${path}.target`, raw.target, EFFECT_TARGETS)
  if (raw.target === undefined) r.error(`${path}.target`, `campo obrigatório. Use: ${list(EFFECT_TARGETS)}.`)
  const key = kind ? readTargetKey(r, `${path}.key`, kind, raw.key) : undefined
  if (raw.operation === 'modify_dice')
    r.error(`${path}.operation`, 'dados extras não entram por efeito; use "weapon_effects" ou "rolls".')
  const operation =
    raw.operation === 'modify_dice'
      ? undefined
      : (readChoice(r, `${path}.operation`, raw.operation, EFFECT_OPERATIONS) ?? 'add')
  const value = readNumber(r, `${path}.value`, raw.value)
  if (raw.value === undefined) r.error(`${path}.value`, 'campo obrigatório (número).')
  if (operation === 'multiply' && Math.abs(value) > 1000) r.error(`${path}.value`, 'multiplicador acima de 1000.')
  const name = readText(r, `${path}.label`, raw.label, {max: 120}) || label
  const trigger = raw.trigger === undefined ? 'always' : checkKey(r, `${path}.trigger`, plain(raw.trigger), raw.trigger)
  if (trigger && !['always', 'equipped', 'active'].includes(trigger) && !trigger.startsWith('condition:'))
    r.warn(`${path}.trigger`, `gatilho ${show(raw.trigger)} só vale quando a ficha confirmar esse gatilho.`)
  const unit = readChoice(r, `${path}.duration`, raw.duration, EFFECT_DURATIONS) ?? 'until_removed'
  const amount = readNumber(r, `${path}.duration_amount`, raw.duration_amount, {min: 0, integer: true})
  const stacking = readChoice(r, `${path}.stacking`, raw.stacking, EFFECT_STACKING) ?? 'stack'
  const bonusType =
    raw.bonus_type === undefined ? 'homebrew' : checkKey(r, `${path}.bonus_type`, plain(raw.bonus_type), raw.bonus_type)
  const priority = readNumber(r, `${path}.priority`, raw.priority, {min: -1000, max: 1000, integer: true}) ?? 0
  const active = readBoolean(r, `${path}.active`, raw.active) ?? true
  const conditions = []
  if (raw.conditions !== undefined && !Array.isArray(raw.conditions))
    r.error(`${path}.conditions`, 'deve ser uma lista.')
  for (const [index, condition] of (Array.isArray(raw.conditions) ? raw.conditions : []).entries()) {
    const at = `${path}.conditions[${index}]`
    if (!isObject(condition)) {
      r.error(at, 'cada condição deve ser um objeto { "target", "key", "comparison", "value" }.')
      continue
    }
    unknownFields(r, at, condition, ['target', 'key', 'comparison', 'value'])
    const ckind = readChoice(r, `${at}.target`, condition.target, EFFECT_TARGETS)
    const ckey = ckind ? readTargetKey(r, `${at}.key`, ckind, condition.key) : undefined
    const comparison = readChoice(r, `${at}.comparison`, condition.comparison, COMPARISONS)
    const cvalue = readNumber(r, `${at}.value`, condition.value)
    if (ckind && ckey && comparison && cvalue !== undefined)
      conditions.push({target: {kind: ckind, key: ckey}, comparison, value: cvalue})
    else if (!condition.target || condition.comparison === undefined || condition.value === undefined)
      r.error(at, 'condição incompleta: precisa de "target", "key", "comparison" e "value".')
  }
  if (conditions.length > 30) r.error(`${path}.conditions`, 'no máximo 30 condições.')
  if (r.errors.length > before) return null
  return {
    schema_version: 1,
    id: newId('effect'),
    source: {id: 'homebrew-import', version: '1', label: name},
    target: {kind, key},
    operation,
    value,
    bonus_type: bonusType,
    trigger,
    duration: amount === undefined ? {unit} : {unit, amount},
    conditions,
    priority,
    stacking,
    active,
  }
}

export function readEffects(r, path, raw, label) {
  if (raw === undefined || raw === null) return []
  if (!Array.isArray(raw)) {
    r.error(path, 'deve ser uma lista de efeitos [ {...}, {...} ].')
    return []
  }
  if (raw.length > 50) r.error(path, 'no máximo 50 efeitos por lista.')
  return raw.map((effect, index) => readEffect(r, `${path}[${index}]`, effect, label)).filter(Boolean)
}

export function readRoll(r, path, raw) {
  if (!isObject(raw)) {
    r.error(path, 'use { "label": "Dano", "dice": "2d6+2" }.')
    return null
  }
  unknownFields(r, path, raw, ['label', 'dice'])
  const label = readText(r, `${path}.label`, raw.label, {max: 120}) || 'Rolagem'
  const dice = readDice(r, `${path}.dice`, raw.dice, {required: true})
  if (!dice) return null
  const effect = ritualRollEffect(label, dice)
  return effect
}

function readWeaponEffects(r, path, raw, properties) {
  if (raw === undefined || raw === null) return
  if (!isObject(raw)) {
    r.error(path, 'deve ser um objeto, ex.: { "attack_bonus": 1, "extra_damage_dice": "1d6" }.')
    return
  }
  unknownFields(r, path, raw, Object.keys(WEAPON_EFFECT_FIELDS))
  for (const field of [
    'attack_bonus',
    'extra_base_dice',
    'damage_flat',
    'critical_threat',
    'critical_multiplier',
    'range_steps',
  ]) {
    const value = readNumber(r, `${path}.${field}`, raw[field], {min: -100, max: 100, integer: true})
    if (value) properties[WEAPON_EFFECT_FIELDS[field]] = value
  }
  const dice = readDice(r, `${path}.extra_damage_dice`, raw.extra_damage_dice)
  if (dice) properties.weapon_damage_dice = raw.extra_damage_dice.replaceAll(' ', '')
  for (const field of ['extra_damage_type', 'damage_type']) {
    const text = readText(r, `${path}.${field}`, raw[field], {max: 40})
    if (text) properties[WEAPON_EFFECT_FIELDS[field]] = text
  }
  for (const field of ['extra_damage_on_critical', 'automatic']) {
    const value = readBoolean(r, `${path}.${field}`, raw[field])
    if (value) properties[WEAPON_EFFECT_FIELDS[field]] = true
  }
}

export function readTextList(r, path, raw) {
  if (raw === undefined || raw === null) return undefined
  if (typeof raw === 'string') return raw.trim() ? [raw.trim()] : []
  if (!Array.isArray(raw) || raw.some(item => typeof item !== 'string')) {
    r.error(path, 'deve ser uma lista de textos [ "...", "..." ].')
    return undefined
  }
  return raw.map(item => item.trim()).filter(Boolean)
}

export function customOrigin(label) {
  const id = plain(label).replace(/:/g, '_').slice(0, 70) || 'vinculo'
  return {id: `custom:${id}`, label, version: 'manual-1'}
}

function gearFields(r, m, properties, raw) {
  const equipmentType = readChoice(r, 'equipment_type', raw.equipment_type, EQUIPMENT_TYPES)
  if (equipmentType && equipmentType !== 'geral') properties.equipment_type = equipmentType
  const armor = readChoice(r, 'armor_type', raw.armor_type, ARMOR_TYPES)
  if (equipmentType === 'protecao') properties.armor_type = armor ?? 'light'
  else if (armor) r.error('armor_type', 'só vale com "equipment_type": "protecao".')
  const ammunition = readChoice(r, 'ammunition_type', raw.ammunition_type, AMMUNITION)
  if (ammunition && equipmentType !== 'municao') r.error('ammunition_type', 'só vale com "equipment_type": "municao".')
  if (ammunition) properties.ammunition_type = ammunition
  const weight = readNumber(r, 'weight', raw.weight, {min: 0, max: 1000})
  if (weight !== undefined) m.weight = weight
}

// Monta o documento de Criação a partir de uma entrada do arquivo.
export function buildHomebrewDocument(raw, r) {
  if (!isObject(raw)) {
    r.error('', 'a entrada deve ser um objeto { "type": ..., "name": ... }.')
    return null
  }
  const rawType = typeof raw.type === 'string' ? plain(raw.type) : raw.type
  const type = IMPORT_TYPES.includes(rawType) ? rawType : TYPE_ALIASES[rawType]
  if (!type) {
    r.error(
      'type',
      raw.type === undefined
        ? `campo obrigatório. Use: ${list(IMPORT_TYPES)}.`
        : `tipo ${show(raw.type)} não existe. Use: ${list(IMPORT_TYPES)}.`
    )
    return null
  }
  unknownFields(r, '', raw, [...COMMON_FIELDS, ...TYPE_FIELDS[type]])
  const document = starterCreation(type)
  const m = document.mechanics
  const properties = {}
  document.name = readText(r, 'name', raw.name, {max: 120, required: true}) ?? ''
  document.description = readText(r, 'description', raw.description) ?? ''
  const element = readChoice(r, 'element', raw.element, ELEMENTS)
  if (element) document.element = element
  if (raw.secondary_elements !== undefined) {
    if (!Array.isArray(raw.secondary_elements)) r.error('secondary_elements', 'deve ser uma lista, ex.: ["medo"].')
    else {
      const chosen = raw.secondary_elements
        .map((value, index) => readChoice(r, `secondary_elements[${index}]`, value, ELEMENTS))
        .filter(Boolean)
      const unique = [...new Set(chosen)]
      if (unique.length > 5) r.error('secondary_elements', 'no máximo 5 elementos.')
      document.secondary_elements = unique.slice(0, 5)
    }
  }
  const link = readText(r, 'link', raw.link, {max: 120})
  if (link) document.origin = customOrigin(link)
  const notes = readText(r, 'notes', raw.notes)
  if (notes) properties.notes = notes
  const label = document.name || 'Homebrew'
  document.effects = readEffects(r, 'effects', raw.effects, label)

  if (type === 'weapon') {
    const damage = readDice(r, 'damage', raw.damage)
    if (damage) m.damage = [damage]
    const damageType = readText(r, 'damage_type', raw.damage_type, {max: 40})
    if (damageType) m.damage_type = damageType
    const threshold = readNumber(r, 'critical_threshold', raw.critical_threshold, {min: 2, max: 20, integer: true})
    const multiplier = readNumber(r, 'critical_multiplier', raw.critical_multiplier, {min: 1, max: 10, integer: true})
    m.critical = {threshold: threshold ?? 20, multiplier: multiplier ?? 2}
    const weaponType = readChoice(r, 'weapon_type', raw.weapon_type, WEAPON_TYPES)
    if (weaponType) m.type = weaponType
    const proficiency = readChoice(r, 'proficiency', raw.proficiency, PROFICIENCIES)
    if (proficiency) properties.proficiency = proficiency
    const range = readText(r, 'range', raw.range, {max: 120})
    if (range) m.range = range
    const category = readChoice(r, 'category', raw.category, CATEGORIES)
    if (category) m.category = category
    const ammunition = readChoice(r, 'ammunition_type', raw.ammunition_type, AMMUNITION)
    if (ammunition) properties.ammunition_type = ammunition
  }
  if (type === 'equipment' || type === 'item') {
    const category = readChoice(r, 'category', raw.category, CATEGORIES)
    if (category) m.category = category
    if (type === 'equipment') {
      const slots = readNumber(r, 'slots', raw.slots, {min: 0, max: 100})
      if (slots !== undefined) m.slots = slots
    } else {
      const uses = readNumber(r, 'uses', raw.uses, {min: 0, max: 1000, integer: true})
      if (uses !== undefined) m.uses = uses
    }
    gearFields(r, m, properties, raw)
  }
  if (type === 'ritual') {
    const circle = readNumber(r, 'circle', raw.circle, {min: 1, max: 4, integer: true}) ?? 1
    m.circle = circle
    const cost = readNumber(r, 'cost_pe', raw.cost_pe, {min: 0, max: 1000})
    m.costs = {pe: cost ?? suggestedRitualCost(circle)}
    for (const field of ['execution', 'range', 'target', 'duration', 'resistance']) {
      const text = readText(r, field, raw[field], {max: 200})
      if (text) m[field] = text
    }
    if (raw.rolls !== undefined && !Array.isArray(raw.rolls)) r.error('rolls', 'deve ser uma lista de rolagens.')
    const rolls = (Array.isArray(raw.rolls) ? raw.rolls : [])
      .map((roll, index) => readRoll(r, `rolls[${index}]`, roll))
      .filter(Boolean)
    document.effects = [...document.effects, ...rolls]
    if (raw.versions !== undefined && !Array.isArray(raw.versions)) r.error('versions', 'deve ser uma lista.')
    const variants = []
    for (const [index, version] of (Array.isArray(raw.versions) ? raw.versions : []).entries()) {
      const at = `versions[${index}]`
      if (!isObject(version)) {
        r.error(at, 'use { "version": "discente", "description": "...", "extra_pe": 2 }.')
        continue
      }
      unknownFields(r, at, version, ['version', 'description', 'extra_pe', 'roll'])
      const kind = readChoice(r, `${at}.version`, version.version, RITUAL_VERSIONS) ?? 'outra'
      const id =
        kind !== 'outra' && !variants.some(variant => variant.id === kind) ? kind : newId('variation').slice(0, 80)
      const extra = readNumber(r, `${at}.extra_pe`, version.extra_pe, {min: 0, max: 1000})
      const roll = version.roll === undefined ? null : readRoll(r, `${at}.roll`, version.roll)
      variants.push({
        id,
        description: readText(r, `${at}.description`, version.description) ?? '',
        costs: extra === undefined ? {} : {pe: extra},
        effects: roll ? [roll] : [],
      })
    }
    if (variants.length) m.variants = variants
  }
  if (type === 'ability' || type === 'power') {
    const kind = readText(r, 'ability_type', raw.ability_type, {max: 80})
    if (kind) m.type = kind
    const activation = readText(r, 'activation', raw.activation, {max: 80})
    if (activation) m.activation = activation
    const cost = readNumber(r, 'cost_pe', raw.cost_pe, {min: 0, max: 1000})
    if (cost !== undefined) m.costs = {pe: cost}
    const duration = readText(r, 'duration', raw.duration, {max: 200})
    if (duration) m.duration = duration
    const prerequisites = readText(r, 'prerequisites', raw.prerequisites)
    if (prerequisites) properties.prerequisites_text = prerequisites
    const limitations = readTextList(r, 'limitations', raw.limitations)
    if (limitations?.length) m.limitations = limitations
    const toggles = readEffects(r, 'toggle_effects', raw.toggle_effects, label)
    if (toggles.length) m.active_effects = toggles
  }
  if (type === 'curse') {
    const application = readText(r, 'application', raw.application, {max: 120})
    if (application) m.application = application
    const cost = readNumber(r, 'cost_pe', raw.cost_pe, {min: 0, max: 1000})
    if (cost !== undefined) m.costs = {pe: cost}
  }
  if (type === 'modification') {
    if (raw.applies_to !== undefined) {
      if (!Array.isArray(raw.applies_to)) r.error('applies_to', 'deve ser uma lista, ex.: ["weapon"].')
      else
        m.compatible_equipment = [
          ...new Set(
            raw.applies_to
              .map((value, index) => readChoice(r, `applies_to[${index}]`, value, ['weapon', 'equipment', 'item']))
              .filter(Boolean)
          ),
        ]
    }
  }
  if (type === 'curse' || type === 'modification') {
    const restrictions = readText(r, 'restrictions', raw.restrictions)
    if (restrictions) properties.compatibility = restrictions
    readWeaponEffects(r, 'weapon_effects', raw.weapon_effects, properties)
    if (
      type === 'modification' &&
      raw.weapon_effects &&
      m.compatible_equipment?.length &&
      !m.compatible_equipment.includes('weapon')
    )
      r.warn('weapon_effects', 'só funcionam em armas, mas "applies_to" não inclui "weapon".')
  }
  if (Object.keys(properties).length) m.properties = properties
  if (r.errors.length) return null
  try {
    return checkCreation(document)
  } catch {
    r.error('', 'o resultado não passou na validação final do site. Revise limites de texto e números.')
    return null
  }
}

export function readRoot(text, format = IMPORT_FORMAT, {versions = [IMPORT_VERSION], rootFields = []} = {}) {
  if (typeof text !== 'string' || !text.trim()) return {error: 'O arquivo está vazio.'}
  if (new TextEncoder().encode(text).length > IMPORT_MAX_BYTES) return {error: 'O arquivo passa de 1 MB.'}
  let data
  try {
    data = JSON.parse(text.replace(/^\uFEFF/, ''))
  } catch (cause) {
    return {
      error: `O arquivo não é um JSON válido (${cause.message}). Confira vírgulas, aspas duplas e chaves.`,
    }
  }
  if (Array.isArray(data)) return {entries: data, version: IMPORT_VERSION, root: {}}
  if (!isObject(data)) return {error: `O JSON deve ser um objeto { "format": "${format}", ... } ou uma lista.`}
  const extra = Object.keys(data).filter(
    key => !['format', 'version', 'entries', 'source', ...rootFields].includes(key)
  )
  if (data.format !== format) return {error: `O campo "format" deve ser "${format}", veio ${show(data.format)}.`}
  if (!versions.includes(data.version))
    return {error: `O campo "version" deve ser ${versions.join(' ou ')} (número), veio ${show(data.version)}.`}
  if (!Array.isArray(data.entries)) return {error: 'O campo "entries" deve ser uma lista.'}
  return {
    entries: data.entries,
    version: data.version,
    root: data,
    warnings: extra.length ? [`Campos ignorados na raiz do arquivo: ${list(extra)}.`] : [],
  }
}

// Lê o arquivo inteiro. `existing` (nomes já salvos no destino) só gera avisos.
export function parseHomebrewImport(text, {existing = []} = {}) {
  const root = readRoot(text)
  if (root.error) return {error: root.error, warnings: [], entries: []}
  const warnings = [...(root.warnings ?? [])]
  if (!root.entries.length) return {error: 'A lista "entries" está vazia.', warnings, entries: []}
  if (root.entries.length > IMPORT_MAX_ENTRIES)
    return {
      error: `O arquivo tem ${root.entries.length} criações; o limite é ${IMPORT_MAX_ENTRIES} por importação. Divida em arquivos menores.`,
      warnings,
      entries: [],
    }
  const taken = new Set(existing.map(name => plain(name)))
  const seen = new Map()
  const entries = root.entries.map((raw, index) => {
    const r = reporter()
    const document = buildHomebrewDocument(raw, r)
    const name =
      isObject(raw) && typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : `Entrada ${index + 1}`
    const key = plain(name)
    if (document && taken.has(key)) r.warn('name', 'já existe uma criação com este nome no destino; será criada outra.')
    if (document && seen.has(key)) r.warn('name', `nome repetido no arquivo (igual à entrada ${seen.get(key) + 1}).`)
    if (!seen.has(key)) seen.set(key, index)
    return {
      index,
      name,
      type: document?.type ?? (isObject(raw) ? (TYPE_ALIASES[plain(raw.type)] ?? raw.type) : undefined),
      document,
      ok: Boolean(document),
      errors: r.errors,
      warnings: r.warnings,
    }
  })
  return {error: '', warnings, entries}
}

export function importableDocuments(result) {
  return (result?.entries ?? []).filter(entry => entry.ok).map(entry => entry.document)
}

// Garante que cada documento continua válido antes do envio (defesa extra).
export function assertImportable(documents) {
  if (!documents.length) throw new Error('Nenhuma criação válida para importar.')
  if (documents.length > IMPORT_MAX_ENTRIES) throw new Error(`No máximo ${IMPORT_MAX_ENTRIES} criações por vez.`)
  for (const document of documents)
    if (!validateDocument('creation', document)) throw new Error(`"${document?.name}" não passou na validação.`)
  return documents
}
