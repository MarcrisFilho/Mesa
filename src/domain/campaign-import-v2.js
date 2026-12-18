// NPC com ficha do formato "mesa-campanha" versão 2: ficha completa, com evolução,
// inventário, habilidades, rituais, condições e segredos do mestre.
// Só domínio. Os catálogos chegam prontos em `context`; nada de rede aqui.
import {
  isObject,
  list,
  plain,
  readBoolean,
  readChoice,
  readEffects,
  readNumber,
  readText,
  readTextList,
  show,
  unknownFields,
} from './homebrew-import.js'
import {
  SHEET_ATTRIBUTES,
  SKILL_IDS,
  TRAINING_ALIASES,
  TRAINING_LEVELS,
  namedItems,
  readKey,
  readList,
  readMap,
} from './campaign-import-readers.js'
import {findRow, unknownMessage} from './campaign-import-catalog.js'
import {findTrail, readEvolution, replayEvolution} from './campaign-import-evolution.js'
import {
  ATTACK_FIELDS,
  addAttack,
  applyUpgrades,
  readAbilities,
  readInventory,
  readRituals,
  readWeaponAttack,
} from './campaign-import-content.js'
import {validateDocument} from './contracts.js'
import {basicSkills, emptySheet, prepareSheetSave} from './character-sheet.js'
import {ATTRIBUTES, CLASSES, RESOURCE_RULE} from './rules/registry.js'
import {VALID_NEX} from './rules/progression.js'
import {progressionChoices} from './rules/progression-choices.js'
import {SURVIVOR_SPECIALIZATIONS} from './rules/survivor-specialization.js'
import {calculateResource, defense} from './rules/character-calculations.js'
import {applyOfficialOrigin} from './rules/official-origin.js'
import {favoriteWeaponId} from './rules/official-ability-effects.js'
import {combatAttacks} from './rules/combat-attacks.js'
import {SHEET_OVERRIDE_MODULE} from './rules/sheet-overrides.js'
import {RANKS, equipmentProfile} from './rules/equipment-customization.js'

const ELEMENTS = ['realidade', 'morte', 'sangue', 'conhecimento', 'energia', 'medo']
const PROFICIENCIES = {
  simples: 'Armas simples',
  armas_simples: 'Armas simples',
  taticas: 'Armas táticas',
  armas_taticas: 'Armas táticas',
  pesadas: 'Armas pesadas',
  armas_pesadas: 'Armas pesadas',
  protecoes_leves: 'Proteções leves',
  protecoes_pesadas: 'Proteções pesadas',
}
const RESOURCES = ['pv', 'pe', 'sanidade']
// Sem campo próprio no MESA: ficam visíveis nas observações da ficha, com aviso.
const COMPLEMENTARY = {
  codename: 'Codinome',
  prestige: 'Prestígio',
  credit_limit: 'Limite de crédito',
  pe_per_round: 'Limite de PE por rodada',
  special_movement: 'Deslocamento especial',
}

export const SHEET_V2_FIELDS = [
  'kind',
  'name',
  'codename',
  'concept',
  'class',
  'specialization',
  'trail',
  'origin',
  'nex',
  'level',
  'rank',
  'prestige',
  'credit_limit',
  'age',
  'affinity',
  'evolution',
  'attributes',
  'test_advantage',
  'skills',
  'custom_skills',
  'proficiencies',
  'resources',
  'extra_resources',
  'pe_per_round',
  'defense',
  'dodge',
  'block',
  'ritual_dc',
  'movement',
  'special_movement',
  'resistances',
  'immunities',
  'vulnerabilities',
  'protections',
  'conditions',
  'effects',
  'abilities',
  'inventory',
  'money',
  'favorite_weapon',
  'attacks',
  'rituals',
  'personality',
  'objective',
  'history',
  'appearance',
  'notes',
  'secrets',
  'images',
]
const whole = (min, max) => ({min, max, integer: true})

function readTraining(r, at, raw) {
  const value = typeof raw === 'string' ? (TRAINING_ALIASES[plain(raw)] ?? raw) : raw
  return readChoice(r, at, value, TRAINING_LEVELS)
}

// ---------------------------------------------------------------------------
// Origem
// ---------------------------------------------------------------------------
function readOriginEffects(r, raw) {
  return namedItems(r, 'origin.effects', raw, ['kind', 'target', 'value', 'context'], 10).map(([item, at], index) => {
    const kind = readChoice(r, `${at}.kind`, item.kind, ['skill', 'attribute_test', 'melee_damage'])
    if (item.kind === undefined) r.error(`${at}.kind`, 'use "skill", "attribute_test" ou "melee_damage".')
    let target = 'melee'
    if (kind === 'skill') target = readKey(r, `${at}.target`, item.target, SKILL_IDS, 'o nome de uma perícia')
    if (kind === 'attribute_test')
      target = readKey(r, `${at}.target`, item.target, SHEET_ATTRIBUTES, 'o nome de um atributo')
    const value = readNumber(r, `${at}.value`, item.value, whole(-1000, 1000))
    if (item.value === undefined) r.error(`${at}.value`, 'campo obrigatório.')
    const context = readText(r, `${at}.context`, item.context, {max: 120}) ?? ''
    return {id: `import_${index + 1}`, kind, target, value, context}
  })
}

function readOrigin(r, raw, sheet, context) {
  sheet.modules.origin_v1 = {description: '', ability: '', skill_1: '', skill_2: '', effects: '[]'}
  if (raw === undefined || raw === null) return
  if (typeof raw !== 'string' && !isObject(raw)) return r.error('origin', 'use o nome da origem ou um objeto.')
  const value = typeof raw === 'string' ? {official: raw} : raw
  const customFields = ['name', 'description', 'ability', 'effects']
  unknownFields(r, 'origin', value, ['official', 'skills', 'paranormal_power', ...customFields])
  const skills = readList(r, 'origin.skills', value.skills, {max: 2})
    .map((name, index) => readKey(r, `origin.skills[${index}]`, name, SKILL_IDS, 'nomes de perícias, ex.: "luta"'))
    .filter(Boolean)
  if (value.official !== undefined) {
    const row = findRow(r, 'origin', value.official, context.origins, 'a origem', {optional: typeof raw === 'string'})
    if (row) {
      for (const field of customFields)
        if (value[field] !== undefined) r.error(`origin.${field}`, 'só vale em origem personalizada (sem "official").')
      if (row.id === 'amnesico' && skills.length !== 2)
        return r.error('origin.skills', 'Amnésico exige as duas perícias escolhidas com o mestre.')
      if (row.id !== 'amnesico' && skills.length)
        r.warn('origin.skills', `${row.name} já define as próprias perícias; a lista foi ignorada.`)
      const names = skills.map(id => sheet.skills.find(skill => skill.id === id).name)
      applyOfficialOrigin(sheet, row, names)
      const power = readText(r, 'origin.paranormal_power', value.paranormal_power, {max: 120})
      if (power) sheet.modules.origin_v1.paranormal_power_choice = power
    } else if (typeof raw === 'string' && raw.trim()) {
      const message = unknownMessage('a origem', raw, context.origins)
      r.warn('origin', `${message} Entrou como origem personalizada, sem benefícios.`)
      sheet.identity.origin = {id: 'custom-origin', version: 'mesa-origin-v1', label: raw.trim().slice(0, 120)}
    }
    return
  }
  const name = readText(r, 'origin.name', value.name, {max: 120, required: true})
  if (!name) return
  const effects = JSON.stringify(readOriginEffects(r, value.effects))
  if (effects.length > 2000) r.error('origin.effects', 'passa do limite de texto da ficha.')
  sheet.identity.origin = {id: 'custom-origin', version: 'mesa-origin-v1', label: name}
  sheet.modules.origin_v1 = {
    description: readText(r, 'origin.description', value.description, {max: 2000}) ?? '',
    ability: readText(r, 'origin.ability', value.ability, {max: 2000}) ?? '',
    skill_1: skills[0] ?? '',
    skill_2: skills[1] ?? '',
    effects,
  }
}

// ---------------------------------------------------------------------------
// Atributos, perícias, defesas e condições
// ---------------------------------------------------------------------------
function readAttributes(r, raw, sheet) {
  sheet.attributes = Object.fromEntries(ATTRIBUTES.map(([key]) => [key, {base: 1, modifiers: []}]))
  const adjustments = {}
  for (const [rawKey, value] of Object.entries(readMap(r, 'attributes', raw.attributes))) {
    const at = `attributes.${rawKey}`
    const key = readKey(r, at, rawKey, SHEET_ATTRIBUTES, list(ATTRIBUTES.map(([k]) => k)))
    const config = isObject(value) ? value : {base: value}
    unknownFields(r, at, config, ['base', 'adjustment'])
    const base = readNumber(r, at, config.base, whole(0, 100))
    const adjustment = readNumber(r, `${at}.adjustment`, config.adjustment, whole(-100, 100))
    if (key && base !== undefined) sheet.attributes[key].base = base
    if (key && adjustment) adjustments[key] = adjustment
  }
  if (Object.keys(adjustments).length) sheet.modules.attribute_adjustments = adjustments
  const advantage = readNumber(r, 'test_advantage', raw.test_advantage, whole(-20, 20))
  if (advantage) sheet.modules.roll_advantage_v1 = {value: advantage}
}

function readSkills(r, raw, sheet) {
  const notes = {}
  const values = (at, config) => ({
    training: readTraining(r, `${at}.training`, config.training),
    bonus: readNumber(r, `${at}.bonus`, config.bonus, whole(-1000, 1000)),
    penalty: readNumber(r, `${at}.penalty`, config.penalty, whole(0, 1000)),
    attribute:
      config.attribute === undefined
        ? undefined
        : readKey(r, `${at}.attribute`, config.attribute, SHEET_ATTRIBUTES, 'o nome de um atributo'),
    note: readText(r, `${at}.note`, config.note, {max: 2000}),
  })
  for (const [rawKey, value] of Object.entries(readMap(r, 'skills', raw.skills))) {
    const at = `skills.${rawKey}`
    const id = readKey(r, at, rawKey, SKILL_IDS, 'as perícias básicas; para outras, use "custom_skills"')
    const config = isObject(value) ? value : {training: value}
    unknownFields(r, at, config, ['training', 'bonus', 'penalty', 'attribute', 'note'])
    const {note, ...patch} = values(at, config)
    const skill = sheet.skills.find(item => item.id === id)
    if (!skill) continue
    for (const [field, item] of Object.entries(patch)) if (item !== undefined) skill[field] = item
    if (note) notes[id] = note
  }
  const fields = ['name', 'attribute', 'training', 'bonus', 'penalty', 'note']
  for (const [item, at] of namedItems(r, 'custom_skills', raw.custom_skills, fields, 40)) {
    const name = readText(r, `${at}.name`, item.name, {max: 120, required: true})
    const {note, attribute, training = 'untrained', bonus = 0, penalty = 0} = values(at, item)
    if (item.attribute === undefined) r.error(`${at}.attribute`, 'campo obrigatório.')
    if (!name || !attribute) continue
    if (sheet.skills.some(skill => plain(skill.name) === plain(name))) {
      r.error(`${at}.name`, `${show(name)} já existe na ficha; use "skills".`)
      continue
    }
    const id = `skill_${crypto.randomUUID().replaceAll('-', '')}`
    sheet.skills.push({id, name, attribute, training, bonus, penalty, modifiers: []})
    if (note) notes[id] = note
  }
  if (Object.keys(notes).length) sheet.modules.skill_notes = notes
}

// Devolve a Defesa final informada, conferida só depois do inventário.
function readDefenses(r, raw, sheet) {
  const config = {automatic_defense: true, defense_adjustment: 0}
  const value = isObject(raw.defense) ? raw.defense : {total: raw.defense}
  unknownFields(r, 'defense', value, ['total', 'adjustment'])
  const total = readNumber(r, 'defense', value.total, whole(0, 1000))
  config.defense_adjustment = readNumber(r, 'defense.adjustment', value.adjustment, whole(-1000, 1000)) ?? 0
  if (total !== undefined && config.defense_adjustment)
    r.error('defense', 'informe "total" ou "adjustment", não os dois.')
  // Com ajuste e proteção ao mesmo tempo, a ficha pede revisão; aqui os dois valem separados.
  if (config.defense_adjustment) {
    const decisions = JSON.stringify({'defense:base': 'separate'})
    sheet.modules.passive_compatibility_v1 = {version: 1, manual_decisions: decisions}
  }
  sheet.modules.combat_config = config
  const overrides = {}
  for (const field of ['dodge', 'block', 'ritual_dc']) {
    const number = readNumber(r, field, raw[field], whole(0, 1000))
    if (number !== undefined) overrides[field] = number
  }
  if (Object.keys(overrides).length) sheet.modules[SHEET_OVERRIDE_MODULE] = overrides
  const movement = readNumber(r, 'movement', raw.movement, whole(0, 1000))
  if (movement !== undefined) sheet.combat.movement = movement
  const resistances = {}
  for (const [rawKey, amount] of Object.entries(readMap(r, 'resistances', raw.resistances))) {
    const key = plain(rawKey)
    const number = readNumber(r, `resistances.${rawKey}`, amount, whole(-1000, 1000))
    if (!/^[a-z][a-z0-9_:-]{0,79}$/.test(key)) r.error(`resistances.${rawKey}`, 'chave inválida, ex.: "sangue".')
    else if (number !== undefined) resistances[key] = number
  }
  if (Object.keys(resistances).length) sheet.combat.resistances = resistances
  const immunities = readTextList(r, 'immunities', raw.immunities) ?? []
  const vulnerabilities = readTextList(r, 'vulnerabilities', raw.vulnerabilities) ?? []
  const protections = [
    ...(readTextList(r, 'protections', raw.protections) ?? []),
    ...immunities.map(text => `Imunidade: ${text}`),
    ...vulnerabilities.map(text => `Vulnerabilidade: ${text}`),
  ]
  if (immunities.length || vulnerabilities.length)
    r.warn('', 'imunidades e vulnerabilidades ficam em Proteções, para uso manual; a ficha não as calcula.')
  if (protections.length) sheet.combat.protections = protections
  const proficiencies = readTextList(r, 'proficiencies', raw.proficiencies) ?? []
  if (proficiencies.length)
    sheet.combat.proficiencies = [...new Set(proficiencies.map(text => PROFICIENCIES[plain(text)] ?? text))]
  return total
}

function readConditions(r, raw, sheet) {
  const items = readList(r, 'conditions', raw, {max: 60}).map(item => (typeof item === 'string' ? {name: item} : item))
  const fields = ['name', 'active', 'duration', 'intensity', 'source', 'notes']
  for (const [item, at] of namedItems(r, 'conditions', items, fields)) {
    const name = readText(r, `${at}.name`, item.name, {max: 120, required: true})
    const rawIntensity = typeof item.intensity === 'number' ? String(item.intensity) : item.intensity
    const intensity = readText(r, `${at}.intensity`, rawIntensity, {max: 80})
    const notes = readText(r, `${at}.notes`, item.notes, {max: 1900})
    const source = readText(r, `${at}.source`, item.source, {max: 2000}) ?? ''
    const meta = {
      active: readBoolean(r, `${at}.active`, item.active) ?? true,
      duration: readText(r, `${at}.duration`, item.duration, {max: 2000}) ?? '',
      notes: [intensity && `Intensidade: ${intensity}`, notes].filter(Boolean).join('\n'),
    }
    if (!name) continue
    sheet.modules[`condition_${sheet.conditions.length}`] = meta
    const id = `condition_${crypto.randomUUID().replaceAll('-', '')}`
    sheet.conditions.push({id, version: 'manual-1', label: name, source})
  }
}

// ---------------------------------------------------------------------------
// Recursos: o máximo do arquivo é final, já com todos os bônus da ficha.
// ---------------------------------------------------------------------------
function readResources(r, raw, classId) {
  const resources = readMap(r, 'resources', raw.resources)
  unknownFields(r, 'resources', resources, RESOURCES)
  return Object.fromEntries(
    RESOURCES.map(key => {
      const at = `resources.${key}`
      const value = isObject(resources[key]) ? resources[key] : {max: resources[key]}
      unknownFields(r, at, value, ['max', 'current', 'temporary', 'adjustment'])
      const result = {
        max: readNumber(r, at, value.max, whole(0, 100000)),
        current: readNumber(r, `${at}.current`, value.current, whole(-100000, 100000)),
        temporary: readNumber(r, `${at}.temporary`, value.temporary, whole(0, 100000)),
        adjustment: readNumber(r, `${at}.adjustment`, value.adjustment, whole(-100000, 100000)),
      }
      if (result.max !== undefined && result.adjustment)
        r.error(at, 'informe "max" (valor final) ou "adjustment" (soma ao automático), não os dois.')
      if (!classId && result.max === undefined) r.error(at, 'sem "class", informe o máximo (ex.: "pv": 30).')
      return [key, result]
    })
  )
}

function finishResources(r, informed, sheet, instances) {
  for (const key of RESOURCES) {
    const value = informed[key]
    const module = `resource_${key}`
    const config = sheet.modules[module] ?? {mode: 'automatic', adjustment: 0}
    if (value.max !== undefined) {
      sheet.modules[module] = {...config, mode: 'manual', adjustment: 0, manual_base: value.max}
      sheet.resources[key] = {current: value.max, max: value.max}
      // Itens que já somam ao máximo saem da base: o total fica igual ao informado.
      const effective = calculateResource(sheet, key, instances).effective
      const base = Number.isFinite(effective) ? 2 * value.max - effective : value.max
      if (base >= 0) {
        sheet.modules[module].manual_base = base
        sheet.resources[key].max = base
      }
    } else {
      sheet.modules[module] = {...config, adjustment: (config.adjustment ?? 0) + (value.adjustment ?? 0)}
      sheet.resources[key] = {current: null, max: null}
      const automatic = calculateResource(sheet, key, [], false)
      if (automatic.effective === null) {
        r.error(`resources.${key}`, `${automatic.reason} Informe o máximo, ex.: "${key}": 30.`)
        continue
      }
    }
    const maximum = calculateResource(sheet, key, instances).effective
    if (value.current > maximum) r.warn(`resources.${key}.current`, `${value.current} passa do máximo ${maximum}.`)
    if (value.current < 0) sheet.modules[module].allow_negative = true
    sheet.resources[key].current = value.current ?? maximum
    if (value.temporary !== undefined) sheet.resources[key].temporary = value.temporary
  }
}

function readExtraResources(r, raw, sheet) {
  for (const [item, at] of namedItems(r, 'extra_resources', raw, ['name', 'max', 'current', 'temporary'], 20)) {
    const label = readText(r, `${at}.name`, item.name, {max: 120, required: true})
    const max = readNumber(r, `${at}.max`, item.max, whole(0, 1000000))
    const current = readNumber(r, `${at}.current`, item.current, whole(0, 1000000)) ?? max
    const temporary = readNumber(r, `${at}.temporary`, item.temporary, whole(0, 1000000))
    if (item.max === undefined) r.error(`${at}.max`, 'campo obrigatório.')
    if (!label || max === undefined) continue
    const key = `extra_${plain(label).replaceAll(':', '_')}`.slice(0, 60)
    if (sheet.resources[key]) {
      r.error(`${at}.name`, `recurso repetido: ${show(label)}.`)
      continue
    }
    sheet.resources[key] = {current, max, label, enabled: true, ...(temporary === undefined ? {} : {temporary})}
    sheet.modules[`resource_${key}`] = {mode: 'manual', adjustment: 0, manual_base: max}
  }
}

// ---------------------------------------------------------------------------
// Identidade e textos
// ---------------------------------------------------------------------------
function readIdentity(r, raw, sheet, context) {
  const classId = readChoice(r, 'class', raw.class, Object.keys(CLASSES))
  const survivor = classId === 'sobrevivente'
  if (classId) sheet.identity.class = {id: classId, version: '1', label: CLASSES[classId]}
  const level = readNumber(r, 'level', raw.level, whole(1, 100))
  const nex = readNumber(r, 'nex', raw.nex, whole(0, 99)) ?? (survivor ? 0 : 5)
  if (survivor && nex !== 0) r.error('nex', 'Sobrevivente usa NEX 0.')
  if (!survivor && !VALID_NEX.includes(nex)) r.error('nex', `use um NEX da sequência: ${VALID_NEX.join(', ')}.`)
  sheet.identity.nex = nex
  const options = Object.keys(SURVIVOR_SPECIALIZATIONS)
  const specialization = readChoice(r, 'specialization', raw.specialization, options)
  if (survivor && raw.specialization === undefined)
    r.error('specialization', `Sobrevivente exige uma destas: ${list(options)}.`)
  if (!survivor && specialization) r.error('specialization', 'só vale para a classe sobrevivente.')
  if (specialization) sheet.modules.survivor_specialization_v1 = {id: specialization}
  sheet.modules.mesa_editor_v1 = {
    resource_rules: RESOURCE_RULE.id,
    skill_rules: 'community-training-2026-11',
    progression_mode: level === undefined ? 'nex' : 'level',
    ...(level === undefined ? {} : {level}),
  }
  const trail = readText(r, 'trail', raw.trail, {max: 120}) || undefined
  if (trail && (!classId || survivor)) r.error('trail', 'exige "class": combatente, especialista ou ocultista.')
  else if (trail && nex < 10) r.error('trail', 'a trilha começa no NEX 10%.')
  else if (trail) {
    const row = findTrail(r, 'trail', trail, context, classId)
    if (row && row.family !== classId)
      r.error('trail', `${row.track} é uma trilha de ${CLASSES[row.family]}, não de ${CLASSES[classId]}.`)
  }
  const rank = readText(r, 'rank', raw.rank, {max: 120})
  if (rank) {
    const known = RANKS.find(row => plain(row.label) === plain(rank) || row.id === plain(rank))
    sheet.identity.rank = known?.label ?? rank
    if (!known) r.warn('rank', `fora do catálogo (${list(RANKS.map(row => row.label))}); entra como texto.`)
  }
  const age = readNumber(r, 'age', raw.age, whole(0, 100000))
  if (age !== undefined) sheet.identity.age = age
  return {classId, nex, level, trail, affinity: readChoice(r, 'affinity', raw.affinity, ELEMENTS)}
}

function readTexts(r, raw, sheet) {
  for (const field of ['history', 'appearance', 'notes']) {
    const value = readText(r, field, raw[field])
    if (value) sheet.identity[field] = value
  }
  const extra = []
  for (const [field, label] of Object.entries(COMPLEMENTARY)) {
    if (raw[field] === undefined) continue
    const value =
      typeof raw[field] === 'number' ? String(raw[field]) : (readTextList(r, field, raw[field]) ?? []).join('; ')
    if (!value) continue
    extra.push(`${label}: ${value}`)
    r.warn(field, `o MESA não tem campo próprio para ${label}; foi guardado nas Observações.`)
  }
  if (extra.length) sheet.identity.notes = [sheet.identity.notes, extra.join('\n')].filter(Boolean).join('\n\n')
  if ((sheet.identity.notes ?? '').length > 10000) r.error('notes', 'passa de 10.000 caracteres.')
  sheet.modules.narrative_v1 = {
    player: 'NPC',
    personality: readText(r, 'personality', raw.personality, {max: 2000}) ?? '',
    objective: readText(r, 'objective', raw.objective, {max: 2000}) ?? '',
  }
  if (raw.images !== undefined)
    r.warn('images', 'retrato e token de ficha são enviados no editor: cada imagem do MESA pertence a uma só ficha.')
  return readText(r, 'secrets', raw.secrets, {max: 20000}) ?? ''
}

function readFavorite(r, raw, sheet, inventory, weapons) {
  if (raw === undefined) return
  const needle = plain(raw)
  const weapon = weapons.find(row => plain(row.ref) === needle || plain(row.data.snapshot.name) === needle)
  if (!weapon) return r.error('favorite_weapon', `${show(raw)} não é uma arma deste inventário.`)
  sheet.modules.ability_settings_v1 = {favorite_weapon: weapon.id}
  if (!favoriteWeaponId(sheet, inventory))
    r.warn('favorite_weapon', 'só tem efeito com a habilidade A Favorita (trilha Aniquilador).')
}

function finishDefense(r, total, sheet, instances) {
  if (total === undefined) return
  const automatic = defense(sheet, instances).total
  if (automatic === total) return
  sheet.modules.combat_config = {automatic_defense: false, defense_adjustment: 0}
  sheet.combat.defense = total
  const effective = defense(sheet, instances).total
  if (Number.isFinite(effective)) sheet.combat.defense = 2 * total - effective
  r.warn('defense', `${total} é diferente do cálculo da ficha (${automatic}); foi fixado o valor informado.`)
}

export function buildSheetV2(raw, r, context) {
  const name = readText(r, 'name', raw.name, {max: 90, required: true})
  const concept = readText(r, 'concept', raw.concept, {max: 1000}) ?? ''
  const sheet = emptySheet()
  sheet.skills = basicSkills()
  const {classId, nex, level, trail, affinity} = readIdentity(r, raw, sheet, context)
  const secrets = readTexts(r, raw, sheet)
  readAttributes(r, raw, sheet)
  readSkills(r, raw, sheet)
  readOrigin(r, raw.origin, sheet, context)
  const finalDefense = readDefenses(r, raw, sheet)
  readConditions(r, raw.conditions, sheet)
  sheet.effects = readEffects(r, 'effects', raw.effects, name ?? 'Efeito')
  const informed = readResources(r, raw, classId)
  const money = readNumber(r, 'money', raw.money, whole(0, 1000000000))
  if (money !== undefined) sheet.modules.wallet_v1 = {money}

  const inventory = readInventory(r, raw.inventory, sheet, context)
  const weapons = inventory.filter(row => row.data.snapshot.type === 'weapon')
  for (const row of inventory)
    if (row.raw.attack !== undefined && !weapons.includes(row)) r.error(`${row.at}.attack`, 'só vale em armas.')
  if (level !== undefined && (raw.evolution !== undefined || trail))
    r.error('level', 'nível separado não usa "trail" nem "evolution"; registre as escolhas em "abilities".')
  const stages = level === undefined ? readEvolution(r, raw.evolution, {classId, nex, trail, context}) : []
  const rituals = readRituals(r, raw.rituals, stages, context, sheet)

  let ready = sheet
  let events = []
  if (stages.length && !r.errors.length) {
    const replay = replayEvolution(r, {
      sheet,
      stages,
      context,
      instances: [...inventory, ...rituals.rows],
      ritualInstances: rituals.picks,
    })
    if (!replay) return null
    events = replay.events
    ready = replay.sheet
    // Os valores finais do arquivo prevalecem sobre a conta refeita.
    ready.attributes = structuredClone(sheet.attributes)
    ready.skills = structuredClone(sheet.skills)
  }
  const chosenAffinity = ready.modules.official_ability_choices_v1?.affinity_element
  if (affinity) ready.identity.affinity = affinity
  else if (nex > 50 && chosenAffinity) ready.identity.affinity = plain(chosenAffinity)

  for (const row of weapons) readWeaponAttack(r, row, ready)
  readFavorite(r, raw.favorite_weapon, ready, inventory, weapons)
  for (const [item, at] of namedItems(r, 'attacks', raw.attacks, ATTACK_FIELDS)) addAttack(r, at, item, ready, weapons)
  const abilities = readAbilities(r, raw.abilities, ready, context, weapons)
  if (!r.errors.length) applyUpgrades(r, inventory, ready, context)
  const instances = [...inventory, ...abilities, ...rituals.rows]
  if (instances.length > 400) r.error('', 'a ficha passa de 400 itens, habilidades e rituais.')
  if (r.errors.length) return null

  finishResources(r, informed, ready, instances)
  readExtraResources(r, raw.extra_resources, ready)
  finishDefense(r, finalDefense, ready, instances)
  if (r.errors.length) return null
  try {
    for (const row of instances)
      if (!validateDocument('instance', row.data))
        throw new Error(`"${row.data.snapshot.name}" excede os limites do inventário.`)
    // Mesma classe e NEX dos dois lados: a evolução já está registrada no histórico.
    const same = {
      identity: {class: ready.identity.class, nex: ready.identity.nex},
      modules: {mesa_editor_v1: ready.modules.mesa_editor_v1},
    }
    const saved = prepareSheetSave({name, concept, sheet_data: ready}, {sheet_data: same})
    return {
      row: {kind: 'npc', name: saved.name, notes: saved.concept, sheet_data: saved.sheet_data},
      secrets,
      instances: instances.map(({id, creationId, ritual, data}) => ({
        id,
        creation_id: creationId,
        ...(ritual ? {ritual} : {}),
        data,
      })),
      events,
    }
  } catch (cause) {
    r.error('', `a ficha não passou na validação do site: ${cause.message}`)
    return null
  }
}

// Linhas da prévia: lidas da ficha já montada, para mostrar o que será gravado de verdade.
export function sheetPreview({row, instances, secrets}) {
  const sheet = row.sheet_data
  const of = (...types) => instances.filter(item => types.includes(item.data.snapshot.type))
  const resource = (key, label) =>
    `${label} ${sheet.resources[key].current}/${calculateResource(sheet, key, instances).effective}`
  const itemText = item => {
    const {quantity, equipped, snapshot, modifications, curses} = item.data
    const upgrades = [
      ...equipmentProfile(item, sheet, instances).entries.map(({entry}) => entry.name),
      ...[...modifications, ...curses].map(entry => entry.name),
    ]
    return [
      quantity === 1 ? '' : `${quantity}× `,
      snapshot.name,
      upgrades.length ? ` (${upgrades.join(', ')})` : '',
      equipped ? ' · equipado' : '',
    ].join('')
  }
  const attacks = [...combatAttacks(sheet, instances), ...(sheet.combat.attacks ?? [])].filter(
    attack => attack.source !== 'unarmed'
  )
  const ritualText = ({data}) =>
    `${data.snapshot.name}${data.state.selected_element ? ` (${data.state.selected_element})` : ''}`
  return [
    ['Identidade', [sheet.identity.class?.label, sheet.identity.path?.label, `NEX ${sheet.identity.nex}%`]],
    ['Origem', [sheet.identity.origin?.label]],
    ['Patente', [sheet.identity.rank]],
    ['Atributos', ATTRIBUTES.map(([key, short]) => `${short} ${sheet.attributes[key].base}`)],
    [
      'Combate',
      [
        resource('pv', 'PV'),
        resource('pe', 'PE'),
        resource('sanidade', 'SAN'),
        `Defesa ${defense(sheet, instances).total}`,
      ],
    ],
    ['Evolução', [...progressionChoices(sheet)].map(([nex, labels]) => `${nex}%: ${labels.join(', ')}`)],
    ['Inventário', of('weapon', 'equipment', 'item').map(itemText)],
    ['Ataques', attacks.map(attack => attack.name)],
    ['Habilidades adicionadas', of('ability', 'power').map(item => item.data.snapshot.name)],
    ['Rituais', of('ritual').map(ritualText)],
    ['Condições', sheet.conditions.map(item => item.label)],
    ['Segredos do mestre', [secrets && 'sim, visíveis só para o mestre']],
  ]
    .map(([label, items]) => ({label, items: items.filter(Boolean)}))
    .filter(line => line.items.length)
}
