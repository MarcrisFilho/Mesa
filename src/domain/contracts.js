// Data contracts only. No official rules, formulas, evaluation or persistence.
const text = {type: 'string', maxLength: 10000}
const label = {type: 'string', minLength: 1, maxLength: 120}
const number = {type: 'number', minimum: -1000000000, maximum: 1000000000}
const integer = {type: 'integer', minimum: 0, maximum: 1000000000}
const bool = {type: 'boolean'}
const nullableNumber = {...number, type: ['number', 'null']}
const uuid = {type: 'string', pattern: '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'}
const key = {type: 'string', pattern: '^[a-z][a-z0-9_:-]{0,79}$'}
const enumeration = values => ({type: 'string', enum: values})
const array = (items, maxItems = 500) => ({type: 'array', items, maxItems})
const object = (properties, required = [], additionalProperties = false) => ({
  type: 'object',
  properties,
  required,
  additionalProperties,
  maxProperties: 100,
})
const map = value => ({type: 'object', additionalProperties: value, maxProperties: 100})
const extension = map({
  type: ['string', 'number', 'boolean', 'null'],
  maxLength: 2000,
  minimum: -1000000000,
  maximum: 1000000000,
})
const element = enumeration(['morte', 'sangue', 'conhecimento', 'energia', 'medo', 'realidade'])
const version = {type: 'integer', enum: [1]}
const reference = object({id: label, version: label, label, source: text, page: integer}, ['id', 'version'])
const rules = object({system: label, version: label, modules: array(reference, 30), options: extension}, [
  'system',
  'version',
  'modules',
  'options',
])
const target = object(
  {
    kind: enumeration(['attribute', 'skill', 'defense', 'attack', 'damage', 'movement', 'resource_max', 'resistance']),
    key,
  },
  ['kind', 'key']
)
const dice = object(
  {count: {...integer, minimum: 1, maximum: 100}, sides: {...integer, minimum: 2, maximum: 1000}, modifier: number},
  ['count', 'sides', 'modifier']
)
const condition = object({target, comparison: enumeration(['eq', 'ne', 'gt', 'gte', 'lt', 'lte']), value: number}, [
  'target',
  'comparison',
  'value',
])
const effect = object(
  {
    schema_version: version,
    id: key,
    source: reference,
    target,
    operation: enumeration(['add', 'subtract', 'multiply', 'replace', 'minimum', 'maximum', 'modify_dice']),
    value: number,
    dice,
    bonus_type: key,
    trigger: key,
    duration: object(
      {unit: enumeration(['instant', 'round', 'turn', 'scene', 'session', 'second', 'until_removed']), amount: integer},
      ['unit']
    ),
    conditions: array(condition, 30),
    priority: {type: 'integer', minimum: -1000, maximum: 1000},
    stacking: enumeration(['stack', 'highest', 'lowest', 'replace']),
    active: bool,
  },
  [
    'schema_version',
    'id',
    'source',
    'target',
    'operation',
    'bonus_type',
    'trigger',
    'duration',
    'conditions',
    'priority',
    'stacking',
    'active',
  ]
)
// Cross-field conditions use this explicit, shared subset of JSON Schema.
effect.oneOf = [
  {properties: {operation: {enum: ['modify_dice']}}, required: ['dice'], not: {required: ['value']}},
  {
    properties: {operation: {enum: ['add', 'subtract', 'multiply', 'replace', 'minimum', 'maximum']}},
    required: ['value'],
    not: {required: ['dice']},
  },
]
const resource = object(
  {current: nullableNumber, max: nullableNumber, temporary: nullableNumber, enabled: bool, label},
  ['current', 'max']
)
const attribute = object({base: nullableNumber, modifiers: array(effect, 50)}, ['base', 'modifiers'])
const skill = object(
  {id: key, name: label, attribute: key, training: label, bonus: number, penalty: number, modifiers: array(effect, 50)},
  ['id', 'name', 'attribute', 'training', 'bonus', 'penalty', 'modifiers']
)
const attack = object(
  {
    id: key,
    name: label,
    damage: array(dice, 10),
    damage_type: label,
    critical: object({threshold: nullableNumber, multiplier: nullableNumber}),
    range: text,
    effects: array(effect, 50),
  },
  ['id', 'name']
)
const combat = object({
  defense: nullableNumber,
  block: nullableNumber,
  dodge: nullableNumber,
  movement: nullableNumber,
  resistances: map(number),
  protections: array(text),
  proficiencies: array(text),
  attacks: array(attack),
  conditions: array(reference),
})
const sheet = object(
  {
    schema_version: version,
    rules,
    identity: object({
      history: text,
      appearance: text,
      age: {...integer, type: ['integer', 'null']},
      origin: reference,
      class: reference,
      path: reference,
      nex: nullableNumber,
      rank: text,
      affinity: element,
      notes: text,
    }),
    attributes: object({
      agility: attribute,
      strength: attribute,
      intellect: attribute,
      presence: attribute,
      vigor: attribute,
    }),
    skills: array(skill),
    resources: map(resource),
    combat,
    progression: array(
      object({id: key, at: label, kind: key, choices: array(reference), resource_changes: map(number), notes: text}, [
        'id',
        'at',
        'kind',
        'choices',
        'resource_changes',
      ])
    ),
    effects: array(effect),
    conditions: array(reference),
    annotations: array(text),
    modules: map(extension),
    extensions: extension,
  },
  [
    'schema_version',
    'rules',
    'identity',
    'attributes',
    'skills',
    'resources',
    'combat',
    'progression',
    'effects',
    'conditions',
    'annotations',
    'modules',
    'extensions',
  ]
)
const common = {properties: extension, effects: array(effect), extensions: extension}
const entityMechanics = {
  ...sheet,
  properties: Object.fromEntries(
    Object.entries(sheet.properties).filter(([k]) => !['schema_version', 'rules'].includes(k))
  ),
  required: sheet.required.filter(k => !['schema_version', 'rules'].includes(k)),
}
const ability = object({
  ...common,
  type: text,
  prerequisites: array(condition),
  costs: map(number),
  activation: text,
  duration: text,
  passive_effects: array(effect),
  active_effects: array(effect),
  limitations: array(text),
})
const mechanics = {
  weapon: object({
    ...common,
    type: text,
    category: text,
    damage: array(dice),
    damage_type: text,
    range: text,
    critical: object({threshold: nullableNumber, multiplier: nullableNumber}),
    modifications: array(reference),
    curses: array(reference),
  }),
  equipment: object({
    ...common,
    category: text,
    weight: nullableNumber,
    slots: nullableNumber,
    protections: map(number),
    modifications: array(reference),
    curses: array(reference),
  }),
  item: object({...common, category: text, weight: nullableNumber, uses: nullableNumber}),
  ritual: object({
    ...common,
    circle: integer,
    execution: text,
    range: text,
    target: text,
    duration: text,
    resistance: text,
    costs: map(number),
    variants: array(
      object({id: key, description: text, costs: map(number), effects: array(effect)}, [
        'id',
        'description',
        'costs',
        'effects',
      ])
    ),
  }),
  power: ability,
  ability,
  curse: object({
    ...common,
    application: text,
    benefits: array(effect),
    penalties: array(effect),
    conditions: array(condition),
    costs: map(number),
    special_effects: array(effect),
  }),
  modification: object({
    ...common,
    compatible_equipment: array(key),
    property_changes: extension,
    bonuses: array(effect),
    penalties: array(effect),
    requirements: array(condition),
  }),
  npc: entityMechanics,
  creature: entityMechanics,
  custom: object({...common, fields: extension}),
}
const creation = object(
  {
    schema_version: version,
    name: label,
    type: key,
    description: text,
    element,
    secondary_elements: array(element, 5),
    rules,
    origin: reference,
    mechanics: {type: 'object'},
    effects: array(effect),
  },
  ['schema_version', 'name', 'type', 'description', 'secondary_elements', 'rules', 'mechanics', 'effects']
)
// Conditional mechanical contract: known types are strict; custom namespaces remain possible.
creation.oneOf = Object.entries(mechanics)
  .filter(([name]) => name !== 'custom')
  .map(([name, schema]) => ({properties: {type: {enum: [name]}, mechanics: schema}}))
creation.oneOf.push({
  properties: {type: {not: {enum: Object.keys(mechanics).filter(x => x !== 'custom')}}, mechanics: mechanics.custom},
})
const instance = object(
  {
    schema_version: version,
    snapshot: creation,
    quantity: {...integer, maximum: 1000000},
    equipped: bool,
    state: extension,
    modifications: array(creation, 50),
    curses: array(creation, 50),
    adjustments: array(effect, 100),
    notes: text,
  },
  ['schema_version', 'snapshot', 'quantity', 'equipped', 'state', 'modifications', 'curses', 'adjustments', 'notes']
)
const roll = object(
  {
    schema_version: version,
    id: uuid,
    character_id: uuid,
    campaign_id: uuid,
    actor_id: uuid,
    at: label,
    type: key,
    rules,
    expression: array(dice, 20),
    dice: array(object({sides: integer, result: integer, selected: bool}, ['sides', 'result', 'selected'])),
    modifiers: array(object({source: reference, value: number, effect_id: key}, ['source', 'value'])),
    result: number,
    character_revision: integer,
    command_id: uuid,
    engine_version: label,
    visibility: enumeration(['owner', 'master', 'campaign']),
  },
  [
    'schema_version',
    'id',
    'character_id',
    'actor_id',
    'at',
    'type',
    'rules',
    'expression',
    'dice',
    'modifiers',
    'result',
    'character_revision',
    'command_id',
    'engine_version',
    'visibility',
  ]
)
export const contracts = {sheet, creation, instance, effect, roll, rules}

// Validates the documented subset; never coerces, strips, evaluates, or changes input.
export function matchesSchema(schema, value) {
  if (schema.not && matchesSchema(schema.not, value)) return false
  if (schema.oneOf && schema.oneOf.filter(s => matchesSchema(s, value)).length !== 1) return false
  if (schema.enum && !schema.enum.some(v => JSON.stringify(v) === JSON.stringify(value))) return false
  const type = value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value
  if (schema.type && ![schema.type].flat().some(t => t === type || (t === 'integer' && Number.isInteger(value))))
    return false
  if (
    type === 'number' &&
    (!Number.isFinite(value) || value < (schema.minimum ?? -Infinity) || value > (schema.maximum ?? Infinity))
  )
    return false
  if (
    type === 'string' &&
    ([...value].length < (schema.minLength ?? 0) ||
      [...value].length > (schema.maxLength ?? Infinity) ||
      (schema.pattern && !new RegExp(schema.pattern).test(value)))
  )
    return false
  if (
    type === 'array' &&
    (value.length > (schema.maxItems ?? Infinity) ||
      (schema.items && !value.every(v => matchesSchema(schema.items, v))))
  )
    return false
  if (type === 'object') {
    if (
      Object.keys(value).length > (schema.maxProperties ?? Infinity) ||
      (schema.required ?? []).some(k => !Object.hasOwn(value, k))
    )
      return false
    for (const [k, v] of Object.entries(value)) {
      if (['__proto__', 'constructor', 'prototype'].includes(k)) return false
      const child = schema.properties?.[k]
      if (
        child
          ? !matchesSchema(child, v)
          : schema.additionalProperties === false ||
            (typeof schema.additionalProperties === 'object' && !matchesSchema(schema.additionalProperties, v))
      )
        return false
    }
  }
  return true
}
export function validateDocument(kind, value) {
  try {
    const encoded = JSON.stringify(value)
    let checked = value
    if (kind === 'sheet' && value?.modules?.token_state_v1 && Object.hasOwn(value.modules.token_state_v1, 'gallery')) {
      const gallery = value.modules.token_state_v1.gallery
      if (
        !Array.isArray(gallery) ||
        gallery.some(
          item =>
            !item ||
            typeof item !== 'object' ||
            Array.isArray(item) ||
            Object.keys(item).sort().join(',') !== 'asset_id,id,name' ||
            typeof item.id !== 'string' ||
            item.id.length < 1 ||
            item.id.length > 80 ||
            typeof item.name !== 'string' ||
            item.name.trim().length < 1 ||
            item.name.trim().length > 80 ||
            typeof item.asset_id !== 'string' ||
            !new RegExp(uuid.pattern, 'i').test(item.asset_id)
        ) ||
        new Set(gallery.map(item => item.id)).size !== gallery.length
      )
        return false
      checked = {...value, modules: {...value.modules, token_state_v1: {...value.modules.token_state_v1}}}
      delete checked.modules.token_state_v1.gallery
    }
    return (
      Boolean(contracts[kind]) &&
      new TextEncoder().encode(encoded).length <= 262144 &&
      matchesSchema(contracts[kind], checked)
    )
  } catch {
    return false
  }
}
