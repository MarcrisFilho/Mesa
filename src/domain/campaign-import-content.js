// Conteúdo da ficha no formato "mesa-campanha" versão 2: inventário, ataques,
// habilidades e rituais viram as mesmas instâncias que a ficha cria à mão.
import {
  isObject,
  list,
  plain,
  readBoolean,
  readChoice,
  readDice,
  readEffects,
  readNumber,
  readText,
  show,
  unknownFields,
} from './homebrew-import.js'
import {readList, readMap} from './campaign-import-readers.js'
import {
  CUSTOM_EXTRA_FIELDS,
  customDocument,
  findCreation,
  findRow,
  homebrewFields,
  unknownMessage,
} from './campaign-import-catalog.js'
import {readRitualPick} from './campaign-import-evolution.js'
import {officialItemSnapshot} from './rules/official-item.js'
import {manualCatalogInstance} from './rules/manual-catalog-content.js'
import {ownedAbilityIds} from './rules/official-ability-effects.js'
import {equipmentResourceProjection} from './rules/equipment-effects.js'
import {ATTACK_OVERRIDE_MODULE, attackOverrideKey, parseDamageOverride} from './rules/sheet-overrides.js'
import {
  EQUIPMENT_STATE,
  EQUIPMENT_UPGRADES,
  equipmentBase,
  equipmentProfile,
  validateEquipmentConfiguration,
} from './rules/equipment-customization.js'

export const INVENTORY_FIELDS = [
  'ref',
  'official',
  'homebrew',
  'quantity',
  'equipped',
  'in_hand',
  'choices',
  'upgrades',
  'modifications',
  'curses',
  'bonus_effects',
  'slots',
  'charges',
  'max_charges',
  'status',
  'attack',
  'notes',
]
export const WEAPON_ATTACK_FIELDS = [
  'kind',
  'skill',
  'bonus',
  'damage',
  'damage_type',
  'range',
  'critical_threshold',
  'critical_multiplier',
]
export const ATTACK_FIELDS = [
  'name',
  'damage',
  'damage_type',
  'range',
  'attack_kind',
  'skill',
  'bonus',
  'critical_threshold',
  'critical_multiplier',
]
export const ABILITY_KINDS = [
  'origem',
  'classe',
  'trilha',
  'poder de classe',
  'poder geral',
  'poder paranormal',
  'personalizada',
  'equipamento',
]
export const ABILITY_FIELDS = [
  'name',
  'official',
  'homebrew',
  'kind',
  'source',
  'description',
  'element',
  'activation',
  'cost_pe',
  'cost_pv',
  'cost_sanidade',
  'range',
  'duration',
  'uses',
  'prerequisites',
  'limitations',
  'effects',
  'toggle_effects',
  'rolls',
  'attack',
  'active',
  'notes',
]
export const RITUAL_EXTRA_FIELDS = [
  'affinity',
  'prerequisites',
  'dt',
  'damage_type',
  'cost_pv',
  'cost_sanidade',
  'instance_notes',
]
const ABILITY_DOCUMENT_FIELDS = [
  'element',
  'activation',
  'cost_pe',
  'cost_pv',
  'cost_sanidade',
  'duration',
  'prerequisites',
  'limitations',
  'effects',
  'toggle_effects',
]

const uuid = () => crypto.randomUUID()
const compactId = prefix => `${prefix}_${uuid().replaceAll('-', '')}`
const instance = (snapshot, patch = {}) => ({
  schema_version: 1,
  snapshot,
  quantity: 1,
  equipped: false,
  state: {},
  modifications: [],
  curses: [],
  adjustments: [],
  notes: '',
  ...patch,
})

// Mesmo instantâneo que o banco monta ao conceder um ritual oficial.
export function officialRitualInstance(row, element, rules) {
  const data = row.data ?? {}
  const mechanics = {
    circle: row.circle,
    execution: data.execucao,
    range: data.alcance,
    target: data.alvo_ou_area,
    duration: data.duracao,
    resistance: data.resistencia,
    properties: {catalog_id: row.id},
    extensions: {catalog_json: JSON.stringify(data)},
  }
  for (const key of Object.keys(mechanics))
    if (mechanics[key] === null || mechanics[key] === undefined) delete mechanics[key]
  return instance(
    {
      schema_version: 1,
      name: row.name,
      type: 'ritual',
      description: data.descricao ?? '',
      element: plain(element),
      secondary_elements: [],
      rules,
      origin: {id: `official-ritual:${row.id}`, version: '1', label: row.name, source: 'official_rituals'},
      mechanics,
      effects: [],
    },
    {state: {selected_element: element}}
  )
}

export const findSkill = (sheet, raw) =>
  sheet.skills.find(skill => skill.id === plain(raw) || plain(skill.name) === plain(raw))
function readSkillRef(r, at, raw, sheet) {
  if (raw === undefined) return undefined
  const skill = findSkill(sheet, raw)
  if (!skill) r.error(at, `a perícia ${show(raw)} não existe nesta ficha.`)
  return skill
}
const wholeNumber = (r, at, value, min, max) => readNumber(r, at, value, {min, max, integer: true})

// ---------------------------------------------------------------------------
// Inventário
// ---------------------------------------------------------------------------
function readUpgrades(r, at, raw, base, sheet, context) {
  return readList(r, at, raw, {max: 40}).flatMap((item, index) => {
    const path = `${at}[${index}]`
    const value = typeof item === 'string' ? {name: item} : item
    if (!isObject(value)) {
      r.error(path, 'use o nome da melhoria ou um objeto { "name": ... }.')
      return []
    }
    unknownFields(r, path, value, ['name', 'skill', 'target_element', 'element', 'ritual', 'day'])
    const needle = plain(value.name)
    const options = EQUIPMENT_UPGRADES.filter(entry => entry.targetType === base.type)
    const entry =
      EQUIPMENT_UPGRADES.find(candidate => plain(candidate.id) === needle) ??
      options.find(candidate => plain(candidate.name) === needle)
    if (!entry) {
      r.error(path, unknownMessage('a melhoria', value.name, options))
      return []
    }
    if (entry.targetType !== base.type) {
      r.error(path, `${entry.name} não se aplica a este tipo de item.`)
      return []
    }
    const application = {id: entry.id}
    const skill = readSkillRef(r, `${path}.skill`, value.skill, sheet)
    if (skill) application.skill = skill.id
    if (value.target_element !== undefined) application.targetElement = plain(value.target_element)
    if (value.element !== undefined) application.element = plain(value.element)
    if (value.ritual !== undefined)
      application.ritual = findRow(r, `${path}.ritual`, value.ritual, context.rituals, 'o ritual oficial')?.id
    if (value.day !== undefined) application.day = readBoolean(r, `${path}.day`, value.day)
    return [application]
  })
}

function readChoices(r, at, raw, row, sheet) {
  const item = row.data
  const state = {}
  const choices = readMap(r, at, raw)
  const allowed = [
    ...(item.requer_escolha ?? []),
    ...(item.mecanicas?.categoria_por_circulo ? ['circulo'] : []),
    ...(item.formas_dano ? ['attack_form'] : []),
  ]
  const informed = new Set()
  for (const [rawKey, value] of Object.entries(choices)) {
    const path = `${at}.${rawKey}`
    const key = plain(rawKey)
    if (!allowed.includes(key)) {
      r.error(path, allowed.length ? `${row.name} só aceita: ${list(allowed)}.` : `${row.name} não tem escolhas.`)
      continue
    }
    informed.add(key)
    if (key === 'pericia') {
      const skill = readSkillRef(r, path, value, sheet)
      if (skill && ['luta', 'pontaria'].includes(skill.id)) r.error(path, 'não pode ser Luta nem Pontaria.')
      else if (skill) state.choice_pericia = skill.id
    } else if (key === 'attack_form') {
      const form = readChoice(r, path, value, Object.keys(item.formas_dano))
      if (form) state.choice_attack_form = form
    } else if (key === 'elemento' && item.elementos) {
      const element = readChoice(r, path, value, item.elementos)
      if (element) state.choice_elemento = element
    } else if (key === 'circulo') {
      const circle = readChoice(r, path, String(value), Object.keys(item.mecanicas.categoria_por_circulo))
      if (circle) state.choice_circulo = circle
    } else {
      const text = readText(r, path, value, {max: 200, required: true})
      if (text) state[`choice_${key}`] = text
    }
  }
  for (const key of allowed)
    if (!informed.has(key)) {
      const options = key === 'attack_form' ? ` Opções: ${list(Object.keys(item.formas_dano))}.` : ''
      r.warn(`${at}.${key}`, `${row.name} ficou sem esta escolha; complete no inventário.${options}`)
    }
  return state
}

function readAttachments(r, at, raw, type, context) {
  return readList(r, at, raw, {max: 40}).flatMap((item, index) => {
    const path = `${at}[${index}]`
    if (typeof item === 'string' || (isObject(item) && item.homebrew !== undefined)) {
      if (isObject(item)) unknownFields(r, path, item, ['homebrew'])
      const found = findCreation(r, path, typeof item === 'string' ? item : item.homebrew, context, [type])
      return found ? [found.document] : []
    }
    if (!isObject(item)) {
      r.error(path, 'use o id de uma criação homebrew ou a definição completa.')
      return []
    }
    const document = customDocument(r, path, {...item, type})
    return document ? [document] : []
  })
}

function readSnapshot(r, at, item, sheet, context) {
  if (item.official !== undefined) {
    const official = findRow(r, `${at}.official`, item.official, context.items, 'o item oficial')
    return official ? {official, snapshot: officialItemSnapshot(official, sheet.rules)} : null
  }
  if (item.homebrew !== undefined) {
    const found = findCreation(r, `${at}.homebrew`, item.homebrew, context, ['weapon', 'equipment', 'item'])
    return found ? {snapshot: found.document, creationId: found.sourceId} : null
  }
  const type = {arma: 'weapon', equipamento: 'equipment'}[plain(item.type)] ?? plain(item.type)
  if (!['weapon', 'equipment', 'item'].includes(type)) {
    r.error(`${at}.type`, 'use "weapon", "equipment" ou "item" (ou cite "official" ou "homebrew").')
    return null
  }
  const source = {...item}
  for (const field of INVENTORY_FIELDS) delete source[field]
  const snapshot = customDocument(r, at, source)
  return snapshot ? {snapshot} : null
}

export function readInventory(r, raw, sheet, context) {
  const rows = []
  const refs = new Set()
  readList(r, 'inventory', raw, {max: 150}).forEach((rawItem, index) => {
    const at = `inventory[${index}]`
    const item = typeof rawItem === 'string' ? {official: rawItem} : rawItem
    if (!isObject(item)) return r.error(at, 'use o nome de um item oficial ou um objeto.')
    if (item.official !== undefined && item.homebrew !== undefined)
      return r.error(at, 'use "official" ou "homebrew", não os dois.')
    const custom = item.official === undefined && item.homebrew === undefined
    const before = r.errors.length
    unknownFields(r, at, item, [
      ...INVENTORY_FIELDS,
      ...(custom ? [...homebrewFields(item.type), ...CUSTOM_EXTRA_FIELDS] : ['name', 'description']),
    ])
    const found = readSnapshot(r, at, item, sheet, context)
    let snapshot = found?.snapshot
    let creationId = found?.creationId ?? null
    const name = readText(r, `${at}.name`, item.name, {max: 120})
    const description = readText(r, `${at}.description`, item.description)
    if (snapshot && !custom && (name || description !== undefined)) {
      if (creationId) r.warn(at, 'nome ou descrição próprios: entra como cópia independente da criação.')
      creationId = null
      snapshot = {...snapshot, name: name || snapshot.name, description: description ?? snapshot.description}
    }
    const quantity = wholeNumber(r, `${at}.quantity`, item.quantity, 0, 1000000) ?? 1
    const equipped = readBoolean(r, `${at}.equipped`, item.equipped) ?? false
    const held = readBoolean(r, `${at}.in_hand`, item.in_hand)
    const slots = readNumber(r, `${at}.slots`, item.slots, {min: 0, max: 100})
    const charges = wholeNumber(r, `${at}.charges`, item.charges, 0, 1000000)
    const maximum = wholeNumber(r, `${at}.max_charges`, item.max_charges, 0, 1000000)
    const status = readText(r, `${at}.status`, item.status, {max: 1900})
    const notes = readText(r, `${at}.notes`, item.notes) ?? ''
    const modifications = readAttachments(r, `${at}.modifications`, item.modifications, 'modification', context)
    const curses = readAttachments(r, `${at}.curses`, item.curses, 'curse', context)
    const adjustments = readEffects(r, `${at}.bonus_effects`, item.bonus_effects, snapshot?.name ?? 'Item')
    let state = {}
    if (found?.official) state = readChoices(r, `${at}.choices`, item.choices, found.official, sheet)
    else if (item.choices !== undefined) r.error(`${at}.choices`, 'só vale em item oficial.')
    if (slots !== undefined && item.official !== undefined)
      r.error(`${at}.slots`, 'item oficial já tem os próprios espaços.')
    else if (slots !== undefined) state.custom_weight = slots
    if (held !== undefined) state.in_hand = held
    const texts = [
      status,
      charges !== undefined && `Cargas: ${charges}${maximum === undefined ? '' : `/${maximum}`}`,
    ].filter(Boolean)
    if (texts.length) state.description = texts.join(' · ')
    const ref = readText(r, `${at}.ref`, item.ref, {max: 80}) ?? ''
    if (ref && refs.has(plain(ref))) r.error(`${at}.ref`, `identificador repetido: ${show(ref)}.`)
    if (ref) refs.add(plain(ref))
    if (!snapshot || r.errors.length > before) return
    if (equipped && !quantity) r.warn(at, 'equipado com quantidade 0: não terá efeito.')
    rows.push({
      id: uuid(),
      ref,
      at,
      raw: item,
      creationId,
      data: instance(snapshot, {quantity, equipped, state, modifications, curses, adjustments, notes}),
    })
  })
  return rows
}

export function applyUpgrades(r, rows, sheet, context) {
  const ritualIds = new Set(context.rituals.map(row => row.id))
  for (const row of rows) {
    if (row.raw.upgrades === undefined) continue
    const at = `${row.at}.upgrades`
    const base = equipmentBase(row)
    if (!base.type) {
      r.error(at, 'este item não aceita modificações nem maldições oficiais.')
      continue
    }
    const before = r.errors.length
    const upgrades = readUpgrades(r, at, row.raw.upgrades, base, sheet, context)
    if (r.errors.length > before || !upgrades.length) continue
    const warnings = []
    try {
      // Sem patente (NPC fora da Ordem) não há limite de requisição para avisar.
      const options = {sheet, rows, master: !sheet.identity.rank, ritualIds, warnings}
      const config = validateEquipmentConfiguration(row, {upgrades}, options)
      row.data.state[EQUIPMENT_STATE] = JSON.stringify(config)
      row.data.state.equipment_active_v1 = '{}'
      const projection = equipmentResourceProjection(equipmentProfile(row, sheet, rows))
      row.data.state.equipment_resources_v1 = JSON.stringify(projection)
    } catch (cause) {
      r.error(at, cause.message)
    }
    warnings.forEach(message => r.warn(at, message))
  }
  const armor = rows.filter(
    row => row.data.equipped && row.data.quantity > 0 && ['light', 'heavy'].includes(equipmentBase(row).armor)
  )
  if (armor.length > 1)
    r.warn('inventory', 'mais de uma proteção equipada; a ficha não soma a Defesa enquanto houver duas.')
}

// ---------------------------------------------------------------------------
// Ataques: a arma do inventário já gera o seu; aqui entram ajustes e ataques avulsos.
// ---------------------------------------------------------------------------
export function readWeaponAttack(r, row, sheet) {
  const raw = row.raw.attack
  if (raw === undefined) return
  const at = `${row.at}.attack`
  if (!isObject(raw)) return r.error(at, `use um objeto com: ${list(WEAPON_ATTACK_FIELDS)}.`)
  unknownFields(r, at, raw, WEAPON_ATTACK_FIELDS)
  const id = `weapon:${row.id}`
  const kind = readChoice(r, `${at}.kind`, raw.kind, ['melee', 'ranged'])
  if (kind) sheet.modules.attack_context_v1 = {...sheet.modules.attack_context_v1, [id]: kind}
  const skill = readSkillRef(r, `${at}.skill`, raw.skill, sheet)
  if (skill) sheet.modules.attack_skill_v1 = {...sheet.modules.attack_skill_v1, [id]: skill.id}
  const damage = readText(r, `${at}.damage`, raw.damage, {max: 200})
  if (damage && !parseDamageOverride(damage)) r.error(`${at}.damage`, 'use dados como "2d10+1d8+5".')
  const values = {
    damage,
    attack_bonus: wholeNumber(r, `${at}.bonus`, raw.bonus, -1000, 1000),
    damage_type: readText(r, `${at}.damage_type`, raw.damage_type, {max: 120}),
    range: readText(r, `${at}.range`, raw.range, {max: 120}),
    critical_threshold: wholeNumber(r, `${at}.critical_threshold`, raw.critical_threshold, 2, 20),
    critical_multiplier: wholeNumber(r, `${at}.critical_multiplier`, raw.critical_multiplier, 2, 10),
  }
  const module = {...sheet.modules[ATTACK_OVERRIDE_MODULE]}
  for (const [field, value] of Object.entries(values))
    if (value !== undefined && value !== '') module[attackOverrideKey(id, field)] = value
  if (Object.keys(module).length) sheet.modules[ATTACK_OVERRIDE_MODULE] = module
}

export function addAttack(r, at, item, sheet, weapons) {
  const name = readText(r, `${at}.name`, item.name, {max: 120, required: true})
  if (!name) return
  if (weapons.some(row => plain(row.data.snapshot.name) === plain(name)))
    return r.warn(at, `${show(name)} já gera ataque pelo inventário; o ataque repetido foi ignorado.`)
  if (sheet.combat.attacks?.some(attack => plain(attack.name) === plain(name)))
    return r.warn(at, `ataque ${show(name)} repetido; só o primeiro foi importado.`)
  const damage = item.damage === undefined ? [] : parseDamageOverride(item.damage)
  if (!damage || damage.length > 10) return r.error(`${at}.damage`, 'use dados como "2d6+2" ou "1d10+2d6+3".')
  const kind = readChoice(r, `${at}.attack_kind`, item.attack_kind, ['melee', 'ranged'])
  let skill = readSkillRef(r, `${at}.skill`, item.skill, sheet)
  const bonus = wholeNumber(r, `${at}.bonus`, item.bonus, -1000, 1000)
  const threshold = wholeNumber(r, `${at}.critical_threshold`, item.critical_threshold, 2, 20) ?? 20
  const multiplier = wholeNumber(r, `${at}.critical_multiplier`, item.critical_multiplier, 2, 10) ?? 2
  const damageType = readText(r, `${at}.damage_type`, item.damage_type, {max: 120})
  const range = readText(r, `${at}.range`, item.range, {max: 120})
  if (!damage.length) r.warn(`${at}.damage`, 'sem dados de dano, a ficha não deixa atacar.')
  if (!kind && !skill) r.warn(at, 'sem "attack_kind" nem "skill"; entrou como corpo a corpo.')
  if (bonus) {
    // O ataque avulso não tem campo de bônus: vira uma perícia própria, que a ficha já sabe rolar.
    const base = skill ?? findSkill(sheet, kind === 'ranged' ? 'pontaria' : 'luta')
    skill = {...structuredClone(base), id: compactId('skill'), name: `${name} (ataque)`.slice(0, 120)}
    skill.bonus += bonus
    sheet.skills.push(skill)
    r.warn(`${at}.bonus`, `criada a perícia ${show(skill.name)}, cópia de ${base.name} com o bônus do ataque.`)
  }
  const id = compactId('attack')
  sheet.combat.attacks = [
    ...(sheet.combat.attacks ?? []),
    {
      id,
      name,
      damage,
      critical: {threshold, multiplier},
      ...(damageType ? {damage_type: damageType} : {}),
      ...(range ? {range} : {}),
    },
  ]
  const inferred = plain(skill?.name) === 'pontaria' ? 'ranged' : 'melee'
  sheet.modules.attack_context_v1 = {...sheet.modules.attack_context_v1, [id]: kind ?? inferred}
  if (skill) sheet.modules.attack_skill_v1 = {...sheet.modules.attack_skill_v1, [id]: skill.id}
}

// ---------------------------------------------------------------------------
// Habilidades
// ---------------------------------------------------------------------------
// O que a ficha já mostra sozinha: escolhas, classe, trilha e poder da origem.
function grantedAbilities(sheet, context) {
  const owned = ownedAbilityIds(sheet, [])
  const nex = sheet.identity.nex ?? 0
  const automatic = row =>
    row.family === sheet.identity.class?.id &&
    row.nex <= nex &&
    (row.group_name === 'classe' || (row.group_name === 'trilha' && row.track === sheet.identity.path?.label))
  const rows = context.abilities.filter(row => owned.has(row.id) || automatic(row))
  const origin = context.origins.find(row => `official_${row.id}` === sheet.identity.origin?.id)
  return {
    ids: new Set(rows.map(row => row.id)),
    names: new Set([...rows.map(row => row.name), origin?.power_name].filter(Boolean).map(plain)),
  }
}

function customAbility(r, at, item) {
  const kind = readChoice(r, `${at}.kind`, item.kind, ABILITY_KINDS)
  const before = r.errors.length
  const range = readText(r, `${at}.range`, item.range, {max: 200})
  const uses = typeof item.uses === 'number' ? String(item.uses) : readText(r, `${at}.uses`, item.uses, {max: 200})
  const rolls = readList(r, `${at}.rolls`, item.rolls, {max: 20}).flatMap((roll, index) => {
    const path = `${at}.rolls[${index}]`
    if (!isObject(roll)) {
      r.error(path, 'use { "label": "Dano", "dice": "2d6+2" }.')
      return []
    }
    unknownFields(r, path, roll, ['label', 'dice'])
    const label = readText(r, `${path}.label`, roll.label, {max: 120}) ?? 'Rolagem'
    const dice = readDice(r, `${path}.dice`, roll.dice, {required: true})
    return dice ? [`${label}: ${roll.dice.replaceAll(' ', '')}`] : []
  })
  const source = readText(r, `${at}.source`, item.source, {max: 120})
  const document = customDocument(r, at, {
    type: kind?.startsWith('poder') ? 'power' : 'ability',
    name: item.name,
    ability_type: kind ? kind[0].toUpperCase() + kind.slice(1) : 'Personalizada',
    ...(source ? {link: source} : {}),
    description: [
      readText(r, `${at}.description`, item.description),
      range && `Alcance: ${range}`,
      uses && `Usos: ${uses}`,
      rolls.length && `Rolagens: ${rolls.join('; ')}`,
    ]
      .filter(Boolean)
      .join('\n'),
    ...Object.fromEntries(
      ABILITY_DOCUMENT_FIELDS.filter(field => item[field] !== undefined).map(field => [field, item[field]])
    ),
  })
  if (!document || r.errors.length > before) return null
  const properties = {...document.mechanics.properties, ...(range ? {range} : {}), ...(uses ? {uses} : {})}
  if (Object.keys(properties).length) document.mechanics.properties = properties
  return document
}

export function readAbilities(r, raw, sheet, context, weapons) {
  const rows = []
  const manual = []
  const taken = new Set()
  const granted = grantedAbilities(sheet, context)
  const originPowers = context.origins.map(row => ({id: `origem:${row.id}`, name: row.power_name, origin: row}))
  const onlyWith = (at, item, main, allowed) => {
    for (const field of Object.keys(item))
      if (field !== main && !allowed.includes(field)) r.error(`${at}.${field}`, `não vale junto com "${main}".`)
  }
  readList(r, 'abilities', raw, {max: 150}).forEach((rawItem, index) => {
    const at = `abilities[${index}]`
    const item = typeof rawItem === 'string' ? {official: rawItem} : rawItem
    if (!isObject(item)) return r.error(at, 'use o nome de uma habilidade oficial ou um objeto.')
    unknownFields(r, at, item, ABILITY_FIELDS)
    const notes = readText(r, `${at}.notes`, item.notes) ?? ''
    let data = null
    let creationId = null
    if (item.official !== undefined) {
      onlyWith(at, item, 'official', ['notes'])
      const options = [...context.abilities, ...originPowers]
      const row = findRow(r, `${at}.official`, item.official, options, 'a habilidade oficial', {
        prefer: candidate => candidate.family === sheet.identity.class?.id,
      })
      if (!row) return
      if (granted.ids.has(row.id) || granted.names.has(plain(row.name)))
        return r.warn(at, `${row.name} já é concedida pela ficha; não foi duplicada.`)
      data = row.origin
        ? manualCatalogInstance({...row.origin, data: row.origin}, 'origens', null, sheet.rules)
        : manualCatalogInstance(row, row.family, null, sheet.rules)
    } else if (item.homebrew !== undefined) {
      onlyWith(at, item, 'homebrew', ['notes', 'active', 'attack'])
      const found = findCreation(r, `${at}.homebrew`, item.homebrew, context, ['ability', 'power'])
      if (!found) return
      creationId = found.sourceId
      data = instance(found.document)
    } else {
      const document = customAbility(r, at, item)
      if (!document) return
      data = instance(document)
    }
    const {name, effects, mechanics} = data.snapshot
    if (granted.names.has(plain(name)))
      return r.warn(at, `${name} já é concedida pela ficha; a repetição foi ignorada.`)
    if (taken.has(plain(name))) return r.warn(at, `${name} aparece duas vezes; só a primeira foi importada.`)
    taken.add(plain(name))
    if (item.official === undefined && !effects.length && !mechanics.active_effects?.length && !item.attack)
      manual.push(name)
    data.notes = notes
    // Efeitos de ligar e desligar começam desligados, salvo "active": true.
    if (readBoolean(r, `${at}.active`, item.active))
      for (const effect of mechanics.active_effects ?? []) data.state[`effect_power_${effect.id}`] = true
    if (item.attack !== undefined) {
      if (!isObject(item.attack)) r.error(`${at}.attack`, `use um objeto com: ${list(ATTACK_FIELDS.slice(1))}.`)
      else {
        unknownFields(r, `${at}.attack`, item.attack, ATTACK_FIELDS)
        addAttack(r, `${at}.attack`, {name, ...item.attack}, sheet, weapons)
      }
    }
    rows.push({id: uuid(), ref: '', at, creationId, data})
  })
  if (manual.length)
    r.warn('abilities', `sem efeito automático, ficam como texto para uso manual: ${manual.join(', ')}.`)
  return rows
}

// ---------------------------------------------------------------------------
// Rituais: os escolhidos na evolução e os citados em "rituals", sem duplicar.
// ---------------------------------------------------------------------------
function customRitual(r, at, item) {
  unknownFields(r, at, item, [...homebrewFields('ritual'), ...RITUAL_EXTRA_FIELDS])
  const source = {...item, type: 'ritual'}
  for (const field of ['affinity', 'prerequisites', 'dt', 'damage_type', 'instance_notes']) delete source[field]
  const lines = [
    ['affinity', 'Afinidade'],
    ['dt', 'DT'],
    ['damage_type', 'Tipo de dano'],
  ].flatMap(([field, label]) => {
    const raw = typeof item[field] === 'number' ? String(item[field]) : item[field]
    const value = readText(r, `${at}.${field}`, raw, {max: 2000})
    return value ? [`${label}: ${value}`] : []
  })
  const prerequisites = readText(r, `${at}.prerequisites`, item.prerequisites)
  if (lines.length && (source.description === undefined || typeof source.description === 'string'))
    source.description = [source.description, ...lines].filter(Boolean).join('\n')
  const document = customDocument(r, at, source)
  if (document && prerequisites)
    document.mechanics.properties = {...document.mechanics.properties, prerequisites_text: prerequisites}
  return document
}

export function readRituals(r, raw, stages, context, sheet) {
  const rows = []
  const picks = new Map()
  const byKey = new Map()
  const addOfficial = (pick, at) => {
    const key = `${pick.row.id}:${pick.element}`
    if (byKey.has(key)) return byKey.get(key)
    const row = {
      id: uuid(),
      ref: '',
      at,
      creationId: null,
      ritual: {id: pick.row.id, element: pick.element},
      data: officialRitualInstance(pick.row, pick.element, sheet.rules),
    }
    byKey.set(key, row)
    rows.push(row)
    return row
  }
  for (const stage of stages)
    for (const pick of stage.rituals) {
      if (byKey.has(`${pick.row.id}:${pick.element}`))
        r.error(`${stage.at}.rituals`, `${pick.row.name} (${pick.element}) já foi escolhido em outro marco.`)
      picks.set(pick, addOfficial(pick, `${stage.at}.rituals`))
    }
  readList(r, 'rituals', raw, {max: 120}).forEach((item, index) => {
    const at = `rituals[${index}]`
    if (typeof item === 'string' || (isObject(item) && item.official !== undefined)) {
      const pick = readRitualPick(r, at, item, context)
      if (pick) addOfficial(pick, at)
      return
    }
    if (!isObject(item)) return r.error(at, 'use o nome de um ritual oficial ou um objeto.')
    const notes = readText(r, `${at}.instance_notes`, item.instance_notes) ?? ''
    if (item.homebrew !== undefined) {
      unknownFields(r, at, item, ['homebrew', 'instance_notes'])
      const found = findCreation(r, `${at}.homebrew`, item.homebrew, context, ['ritual'])
      if (found)
        rows.push({id: uuid(), ref: '', at, creationId: found.sourceId, data: instance(found.document, {notes})})
      return
    }
    const document = customRitual(r, at, item)
    if (document) rows.push({id: uuid(), ref: '', at, creationId: null, data: instance(document, {notes})})
  })
  return {rows, picks}
}
