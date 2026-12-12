import catalog from './mesa_modificacoes_maldicoes.json' with {type: 'json'}
import {favoriteCategoryReduction} from './official-ability-effects.js'
import {officialItemData} from './official-item.js'

export const EQUIPMENT_STATE = 'equipment_customization_v1'
export const EQUIPMENT_RITUAL_STATE = 'equipment_ritual_v1'
export const EQUIPMENT_UPGRADES = catalog.items
export const EQUIPMENT_RULES = catalog.rules
export const UPGRADE_BY_ID = new Map(EQUIPMENT_UPGRADES.map(entry => [entry.id, entry]))
export const CURSE_ELEMENTS = ['conhecimento', 'energia', 'morte', 'sangue']
export const PROTECTION_ELEMENTS = [...CURSE_ELEMENTS, 'medo']
export const CATEGORY_LABELS = [
  '0',
  'I',
  'II',
  'III',
  'IV',
  'V',
  'VI',
  'VII',
  'VIII',
  'IX',
  'X',
  'XI',
  'XII',
  'XIII',
  'XIV',
  'XV',
  'XVI',
]
// Ordem Paranormal RPG, tabela 3.1 e relações elementais do capítulo 5.
// Patentes e limite de itens por categoria (I, II, III, IV). O limite só gera aviso.
export const RANKS = [
  {id: 'recruta', label: 'Recruta', limits: [2, 0, 0, 0]},
  {id: 'operador', label: 'Operador', limits: [3, 1, 0, 0]},
  {id: 'agente_especial', label: 'Agente especial', limits: [3, 2, 1, 0]},
  {id: 'oficial_de_operacoes', label: 'Oficial de operações', limits: [3, 3, 2, 1]},
  {id: 'agente_de_elite', label: 'Agente de elite', limits: [3, 3, 3, 2]},
]
const rankLimits = Object.fromEntries(RANKS.map(rank => [rank.id, rank.limits]))
export const rankCategoryLimits = rank => rankLimits[normalizeEquipmentName(rank)] ?? null
const oppressor = {conhecimento: 'sangue', energia: 'conhecimento', morte: 'energia', sangue: 'morte'}
const heavyAmmo = new Set(['balas_curtas', 'balas_longas'])
export const LARGE_CALIBER_AMMUNITION = ['balas_curtas', 'balas_longas', 'cartuchos']
const armorTypes = {
  protecao_leve: 'light',
  protecao_pesada: 'heavy',
  escudo: 'shield',
  light: 'light',
  heavy: 'heavy',
  shield: 'shield',
}
const firearmMods = new Set([
  'alongada',
  'calibre-grosso',
  'ferrolho-automatico',
  'mira-laser',
  'mira-telescopica',
  'silenciador',
  'visao-de-calor',
])
const skillMods = new Set(['aprimorado', 'funcao-adicional', 'instrumental'])
const prefix = 'modification-accessory-'
export const ADDITIONAL_FUNCTION = prefix + 'funcao-adicional'
export const ENHANCED = prefix + 'aprimorado'
// Armas valem sempre como empunhadas: modificações e maldições ficam ativas
// mesmo sem marcar "Equipado". Os outros itens continuam dependendo da marca.
export const isEquippedItem = row =>
  row?.data?.quantity > 0 && (row.data.equipped === true || row.data.snapshot?.type === 'weapon')
export const normalizeEquipmentName = value =>
  String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
export const categoryLabel = value => (Number.isInteger(value) ? (CATEGORY_LABELS[value] ?? String(value)) : '—')
export const curseElement = (entry, application) => (entry.element === 'variable' ? application.element : entry.element)
export const upgradeIdentity = application =>
  application.id + (application.id === ENHANCED ? ':' + (application.skill ?? '') : '')
export const ritualCanBeStored = ritual =>
  /\b(ser(?:es)?|criatura[s]?|pessoa[s]?|area|esfera|cone|cilindro|quadrado|cubo[s]?)\b/.test(
    normalizeEquipmentName(ritual?.data?.alvo_ou_area).replaceAll('_', ' ')
  )
export function storedEquipmentRitual(row) {
  try {
    return JSON.parse(row.data.state?.[EQUIPMENT_RITUAL_STATE] ?? 'null')?.ritual ?? null
  } catch {
    return null
  }
}
function storedEquipmentEffects(row) {
  try {
    return JSON.parse(row.data.state?.equipment_active_v1 ?? '{}') ?? {}
  } catch {
    return {}
  }
}

export function equipmentBase(row) {
  const item = officialItemData(row),
    snapshot = row.data.snapshot,
    mechanics = snapshot.mechanics ?? {}
  const properties = mechanics.properties ?? {}
  const rawGroup = item?.subgrupo ?? properties.catalog_subgroup ?? properties.equipment_type ?? mechanics.type
  const group = normalizeEquipmentName(rawGroup)
  const armorId = item?.id ?? normalizeEquipmentName(properties.armor_type)
  const armor = Object.hasOwn(armorTypes, armorId) ? armorTypes[armorId] : null
  const type =
    item?.tipo === 'item_amaldicoado_especial' || snapshot.origin?.source === 'Itens Amaldiçoados'
      ? null
      : snapshot.type === 'weapon'
        ? 'weapon'
        : armor
          ? 'armor'
          : item?.tipo === 'municao' || ['municao', 'ammunition'].includes(group)
            ? 'ammunition'
            : ['utensilio', 'vestimenta'].includes(item?.id) ||
                item?.subgrupo === 'acessorios' ||
                ['acessorio', 'acessorios', 'accessory'].includes(group)
              ? 'accessory'
              : null
  const ammo =
    item?.municao_id ?? (type === 'ammunition' ? (item?.id ?? properties.ammunition_type) : properties.ammunition_type)
  const firearm =
    /^fogo(?:_|$)|^arma_de_fogo(?:_|$)|^firearm$/.test(group) ||
    (type === 'weapon' && LARGE_CALIBER_AMMUNITION.includes(ammo))
  const melee = /^corpo_a_corpo(?:_|$)|^melee$/.test(group)
  const category =
    item?.mecanicas?.categoria_por_circulo?.[row.data.state?.choice_circulo] ?? item?.categoria ?? mechanics.category
  const baseCategory = CATEGORY_LABELS.indexOf(String(category ?? '').toUpperCase())
  // Itens criados na ficha guardam o peso (carga) em mechanics.weight; o snapshot é imutável,
  // então a edição posterior fica em state.custom_weight.
  const customWeight = row.data.state?.custom_weight
  const rawSlots =
    item?.espacos ?? (Number.isFinite(customWeight) ? customWeight : (mechanics.slots ?? mechanics.weight))
  return {
    item,
    type,
    armor,
    ammo,
    firearm,
    melee,
    hasBaseSlots: Number.isFinite(rawSlots) && rawSlots >= 0,
    automatic: item?.tags?.includes('automatica') || properties.automatic === true,
    throwable: item?.tags?.includes('arremessavel') || properties.throwable === true,
    baseSkill: row.data.state?.choice_pericia ?? properties.skill,
    baseCategory: baseCategory < 0 ? null : baseCategory,
    baseLabel: category,
    baseSlots: Number.isFinite(rawSlots) && rawSlots >= 0 ? rawSlots : item?.id === 'mochila_militar' ? 0 : 1,
  }
}

export function legacyEquipmentUpgrade(model, type, baseSkill) {
  const legacy = model?.origin?.id?.match(/^official-modification:([a-z_]+)$/)?.[1]
  if (!legacy) return null
  const id = 'modification-' + type + '-' + legacy.replaceAll('_', '-')
  if (!UPGRADE_BY_ID.has(id)) return null
  return id === ENHANCED && baseSkill ? {id, skill: baseSkill} : {id}
}

export function equipmentConfiguration(row, base = equipmentBase(row)) {
  const raw = row.data.state?.[EQUIPMENT_STATE]
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed?.upgrades)) return parsed
    } catch {
      /* invalid saved configuration */
    }
    return {upgrades: []}
  }
  return {
    upgrades: (row.data.modifications ?? [])
      .map(model => legacyEquipmentUpgrade(model, base.type, base.baseSkill))
      .filter(Boolean),
  }
}

export const accessorySkills = sheet =>
  (sheet?.skills ?? []).filter(
    skill =>
      !['luta', 'pontaria'].includes(normalizeEquipmentName(skill.id)) &&
      !['luta', 'pontaria'].includes(normalizeEquipmentName(skill.name))
  )
export const findEquipmentSkill = (sheet, value) => {
  const key = normalizeEquipmentName(value)
  return key
    ? accessorySkills(sheet).find(
        skill => normalizeEquipmentName(skill.id) === key || normalizeEquipmentName(skill.name) === key
      )?.id
    : undefined
}
// Modificações e maldições homebrew vinculadas ao item (data.modifications e
// data.curses). Os campos "Efeitos na arma" ficam em mechanics.properties
// como weapon_* e viram os mesmos efeitos automáticos do catálogo oficial.
export const HOMEBREW_WEAPON_FIELDS = [
  'weapon_attack_bonus',
  'weapon_base_dice',
  'weapon_damage_flat',
  'weapon_damage_dice',
  'weapon_damage_dice_type',
  'weapon_damage_dice_critical',
  'weapon_damage_type',
  'weapon_critical_threat',
  'weapon_critical_multiplier',
  'weapon_range_steps',
  'weapon_automatic',
]
const homebrewDiceText = value => {
  const text = String(value ?? '')
    .replaceAll(' ', '')
    .toLowerCase()
  return /^(\d{1,3})d(\d{1,4})([+-]\d{1,6})?$/.test(text) ? text : ''
}
const finiteInteger = value =>
  Number.isFinite(Number(value)) && value !== '' && value !== null ? Math.trunc(Number(value)) : 0
export function homebrewWeaponEffects(document) {
  const props = document?.mechanics?.properties ?? {}
  const effects = []
  const number = (field, type) => {
    const value = finiteInteger(props[field])
    if (value) effects.push({type, automation: 'automatic', value})
  }
  number('weapon_attack_bonus', 'attack_bonus')
  number('weapon_base_dice', 'damage_dice_add')
  number('weapon_damage_flat', 'damage_flat_bonus')
  number('weapon_critical_threat', 'critical_threat_bonus')
  number('weapon_critical_multiplier', 'critical_multiplier_bonus')
  number('weapon_range_steps', 'range_step')
  const dice = homebrewDiceText(props.weapon_damage_dice)
  if (dice)
    effects.push({
      type: 'damage_extra',
      automation: 'automatic',
      value: dice,
      ...(String(props.weapon_damage_dice_type ?? '').trim()
        ? {damageType: String(props.weapon_damage_dice_type).trim().slice(0, 40)}
        : {}),
      ...(props.weapon_damage_dice_critical === true ? {multiplyOnCritical: true} : {}),
    })
  const damageType = String(props.weapon_damage_type ?? '').trim()
  if (damageType) effects.push({type: 'damage_type_set', automation: 'automatic', value: damageType.slice(0, 40)})
  if (props.weapon_automatic === true) effects.push({type: 'set_automatic', automation: 'automatic', value: true})
  return effects
}
const homebrewCompatible = (document, snapshotType) => {
  const compatible = document?.mechanics?.compatible_equipment ?? []
  return !compatible.length || compatible.includes(snapshotType)
}
export function homebrewUpgrades(row) {
  const snapshotType = row.data?.snapshot?.type
  const list = (models, kind) =>
    (Array.isArray(models) ? models : []).flatMap((document, index) => {
      if (kind === 'modification' && document?.origin?.id?.startsWith('official-modification:')) return []
      if (kind === 'modification' && !homebrewCompatible(document, snapshotType)) return []
      const entry = {
        id: 'homebrew-' + kind + '-' + index,
        kind,
        name: document?.name || (kind === 'curse' ? 'Maldição' : 'Modificação'),
        element: document?.element ?? null,
        description: document?.description ?? '',
        homebrew: true,
      }
      return [{entry, application: {}, effects: homebrewWeaponEffects(document)}]
    })
  return [...list(row.data?.modifications, 'modification'), ...list(row.data?.curses, 'curse')]
}

const upgradesWithEffect = (entries, effectType) =>
  entries.flatMap(({entry, application}) =>
    entry.effects.filter(effect => effect.type === effectType).map(effect => ({...effect, entry, application}))
  )

export function equipmentProfile(row, sheet, rows = [], configuration) {
  const base = equipmentBase(row)
  const config = configuration ?? equipmentConfiguration(row, base)
  const entries = (config?.upgrades ?? []).flatMap(application => {
    const entry = UPGRADE_BY_ID.get(application?.id)
    return entry?.targetType === base.type ? [{entry, application}] : []
  })
  const modifications = entries.filter(({entry}) => entry.kind === 'modification')
  const curses = entries.filter(({entry}) => entry.kind === 'curse')
  const homebrew = homebrewUpgrades(row)
  const modificationCount = modifications.length + homebrew.filter(({entry}) => entry.kind === 'modification').length
  const curseCount = curses.length + homebrew.filter(({entry}) => entry.kind === 'curse').length
  const categoryIncrease =
    modificationCount * EQUIPMENT_RULES.modificationCategoryIncrease +
    (curseCount
      ? EQUIPMENT_RULES.curseCategoryIncrease.first +
        (curseCount - 1) * EQUIPMENT_RULES.curseCategoryIncrease.additional
      : 0)
  const reduction = base.type === 'weapon' ? favoriteCategoryReduction(sheet, rows, row.id) : 0
  const category = base.baseCategory === null ? null : Math.max(0, base.baseCategory + categoryIncrease - reduction)
  const slots = Math.max(
    0,
    base.baseSlots + upgradesWithEffect(entries, 'spaces_delta').reduce((sum, effect) => sum + effect.value, 0)
  )
  const active = isEquippedItem(row)
  const validArmor =
    !base.armor ||
    base.armor === 'shield' ||
    !rows.some(other => {
      if (other.id === row.id || !other.data?.equipped || other.data.quantity <= 0) return false
      return ['light', 'heavy'].includes(equipmentBase(other).armor)
    })
  const use =
    active &&
    validArmor &&
    ((base.item?.id !== 'utensilio' && base.armor !== 'shield') || row.data.state?.in_hand === true)
  const effects = [
    ...entries.flatMap(({entry, application}) => entry.effects.map(effect => ({...effect, entry, application}))),
    ...homebrew.flatMap(({entry, application, effects: list}) => list.map(effect => ({...effect, entry, application}))),
  ]
  const availableEffects = effects.filter(effect => effect.entry.kind === 'modification' || use)
  const skills = []
  const baseSkill = findEquipmentSkill(sheet, base.baseSkill)
  const extraSkill = findEquipmentSkill(
    sheet,
    modifications.find(({entry}) => entry.id === ADDITIONAL_FUNCTION)?.application.skill
  )
  for (const skill of new Set([baseSkill, extraSkill].filter(Boolean))) {
    const enhanced = modifications.some(
      ({entry, application}) =>
        entry.id === ENHANCED && (findEquipmentSkill(sheet, application.skill) ?? baseSkill) === skill
    )
    skills.push({skill, value: enhanced ? 5 : 2})
  }
  return {
    ...base,
    active,
    use,
    held: row.data.state?.in_hand === true,
    config,
    entries,
    modifications,
    curses,
    homebrew,
    category,
    categoryIncrease,
    slots,
    skills,
    effects,
    availableEffects,
    storedRitual: storedEquipmentRitual(row),
    activeEffects: storedEquipmentEffects(row),
    automatic: base.automatic || effects.some(effect => effect.type === 'set_automatic'),
  }
}

export function ammunitionChoices(row, sheet, rows, configuration) {
  const weapon = equipmentProfile(row, sheet, rows, configuration)
  const large = weapon.effects.some(effect => effect.type === 'ammunition_requirement')
  if (weapon.type !== 'weapon' || !weapon.ammo) return []
  return rows.filter(candidate => {
    if (candidate.data.quantity <= 0) return false
    const base = equipmentBase(candidate)
    return (
      base.type === 'ammunition' &&
      base.ammo === weapon.ammo &&
      Boolean(equipmentConfiguration(candidate, base).large) === large
    )
  })
}

function requirementMessage(entry, base, automatic) {
  if (
    (entry.requirements?.includes('firearm') ||
      (firearmMods.has(entry.id.slice('modification-weapon-'.length)) && entry.targetType === 'weapon')) &&
    !base.firearm
  )
    return 'Exige uma arma de fogo.'
  if (entry.requirements?.includes('automatic_weapon') && !automatic)
    return 'Exige uma arma automática ou Ferrolho Automático.'
  if (entry.requirements?.includes('short_or_long_bullets') && !heavyAmmo.has(base.ammo))
    return 'Disponível para balas curtas ou longas.'
  if (entry.requirements?.includes('heavy_armor') && base.armor !== 'heavy') return 'Exige proteção pesada.'
  if (entry.requirements?.includes('light_armor') && base.armor !== 'light') return 'Exige proteção leve.'
  if (entry.requirements?.includes('melee_weapon') && !base.melee) return 'Exige uma arma corpo a corpo.'
  if (entry.id === 'modification-weapon-calibre-grosso' && !LARGE_CALIBER_AMMUNITION.includes(base.ammo))
    return 'Exige uma arma que use munição compatível com calibre grosso.'
  return ''
}

export function equipmentUpgradeError(entry, configuration, profile) {
  if (entry.targetType !== profile.type) return 'Incompatível com este equipamento.'
  const automatic =
    profile.automatic ||
    configuration.upgrades.some(applied => applied.id === 'modification-weapon-ferrolho-automatico')
  const required = requirementMessage(entry, profile, automatic)
  if (required) return required
  if (configuration.upgrades.some(applied => entry.incompatibleWith?.includes(applied.id)))
    return 'Incompatível com uma melhoria aplicada.'
  if (
    entry.element &&
    entry.element !== 'variable' &&
    profile.curses.some(({entry: other, application}) => {
      const element = curseElement(other, application)
      return oppressor[element] === entry.element || oppressor[entry.element] === element
    })
  )
    return 'Elemento opressor de uma maldição aplicada.'
  return ''
}

export function validateEquipmentConfiguration(
  row,
  configuration,
  {sheet, rows, master = false, ritualIds = new Set(), preview = false, warnings = []}
) {
  // Regras do livro (requisitos, incompatibilidades, patente e categoria)
  // viram avisos: o jogador e o mestre decidem. Só formato e tipo bloqueiam.
  const warn = message => {
    if (!warnings.includes(message)) warnings.push(message)
  }
  if (
    !configuration ||
    Object.keys(configuration).some(key => !['upgrades', 'ammo', 'large'].includes(key)) ||
    !Array.isArray(configuration.upgrades) ||
    configuration.upgrades.length > 40
  )
    throw Error('Configuração inválida.')
  const base = equipmentBase(row)
  if (!base.type || row.data.quantity < 1) throw Error('O item não está disponível para personalização.')
  const old = equipmentConfiguration(row, base)
  const next = {upgrades: []}
  const skills = new Set(accessorySkills(sheet).map(skill => skill.id))
  const baseSkill = findEquipmentSkill(sheet, base.baseSkill)
  const additional = configuration.upgrades.find(application => application?.id === ADDITIONAL_FUNCTION)?.skill
  const automatic =
    base.automatic ||
    configuration.upgrades.some(application => application?.id === 'modification-weapon-ferrolho-automatico')
  const seen = new Set(),
    elements = new Set()
  for (const application of configuration.upgrades) {
    const entry = UPGRADE_BY_ID.get(application?.id)
    if (!entry || entry.targetType !== base.type) throw Error('Melhoria incompatível com este item.')
    const required = requirementMessage(entry, base, automatic)
    if (required) warn(entry.name + ': ' + required)
    if (configuration.upgrades.some(other => entry.incompatibleWith?.includes(other?.id)))
      warn(entry.name + ' é incompatível com outra melhoria aplicada.')
    const valid = {id: entry.id}
    if (
      entry.targetType === 'accessory' &&
      entry.kind === 'modification' &&
      skillMods.has(entry.id.slice(prefix.length))
    ) {
      if (!skills.has(application.skill)) throw Error('Selecione uma perícia válida para ' + entry.name + '.')
      if (entry.id === ENHANCED && application.skill !== baseSkill && application.skill !== additional)
        warn('Aprimorado normalmente usa uma das perícias do acessório.')
      if (entry.id === ADDITIONAL_FUNCTION && application.skill === baseSkill)
        warn('A Função Adicional normalmente usa outra perícia.')
      else if (
        entry.id === ADDITIONAL_FUNCTION &&
        !master &&
        !old.upgrades?.some(oldEntry => oldEntry.id === entry.id && oldEntry.skill === application.skill)
      )
        warn('A Função Adicional costuma ser combinada com o mestre.')
      valid.skill = application.skill
    }
    if (entry.parameters?.targetElement) {
      if (!entry.parameters.targetElement.includes(application.targetElement))
        throw Error('Selecione o elemento alvo de Antielemento.')
      valid.targetElement = application.targetElement
    }
    if (entry.element === 'variable') {
      if (!PROTECTION_ELEMENTS.includes(application.element)) throw Error('Selecione um elemento paranormal válido.')
      valid.element = application.element
    }
    if (entry.parameters?.ritual) {
      if (
        !ritualIds.has(application.ritual) &&
        !(preview && typeof application.ritual === 'string' && application.ritual)
      )
        throw Error('Selecione um ritual oficial.')
      valid.ritual = application.ritual
    }
    if (entry.effects.some(effect => effect.activation === 'one_day_of_use_manual') && application.day === true)
      valid.day = true
    if (Object.keys(application).some(key => !Object.hasOwn(valid, key)))
      throw Error('Parâmetros incompatíveis com ' + entry.name + '.')
    const identity = upgradeIdentity(valid)
    if (seen.has(identity)) throw Error('Melhoria repetida para a mesma função.')
    seen.add(identity)
    const element = curseElement(entry, valid)
    if (element && [...elements].some(other => oppressor[other] === element || oppressor[element] === other))
      warn('Maldições de elementos opressores não deveriam coexistir no mesmo item.')
    if (element) elements.add(element)
    next.upgrades.push(valid)
  }
  if (configuration.large === true) {
    if (base.type !== 'ammunition') throw Error('Pacote incompatível com calibre grosso.')
    if (!LARGE_CALIBER_AMMUNITION.includes(base.ammo))
      warn('Esta munição normalmente não tem versão de calibre grosso.')
    next.large = true
  } else if (configuration.large !== undefined) throw Error('Calibre inválido.')
  if (configuration.ammo !== undefined) {
    if (!ammunitionChoices(row, sheet, rows, next).some(ammo => ammo.id === configuration.ammo))
      throw Error('A munição selecionada não é compatível com a arma.')
    next.ammo = configuration.ammo
  }
  const before = equipmentProfile(row, sheet, rows, old)
  const after = equipmentProfile(row, sheet, rows, next)
  const newCurse = after.curses.some(({entry}) => !before.curses.some(oldEntry => oldEntry.entry.id === entry.id))
  const additions = after.entries.some(
    ({application}) =>
      !before.entries.some(oldEntry => upgradeIdentity(oldEntry.application) === upgradeIdentity(application))
  )
  if (!master && additions) {
    const rank = normalizeEquipmentName(sheet.identity?.rank)
    const limits = Object.hasOwn(rankLimits, rank) ? rankLimits[rank] : null
    if (
      newCurse &&
      !EQUIPMENT_RULES.cursedItemUsage.eligibleRanks.some(value => normalizeEquipmentName(value) === rank)
    )
      warn('Pela regra, a patente atual não requisita maldições. Combine com o mestre.')
    if (after.category === null || after.category > 4 || !limits)
      warn('Categoria ou patente fora dos limites de requisição. Combine com o mestre.')
    else if (after.category > 0) {
      const count = rows
        .filter(other => other.id !== row.id && other.data.quantity > 0)
        .filter(other => equipmentProfile(other, sheet, rows).category === after.category)
        .reduce((sum, other) => sum + other.data.quantity, row.data.quantity)
      if (count > limits[after.category - 1])
        warn('Passa do limite de itens de categoria ' + categoryLabel(after.category) + ' da patente.')
    }
  }
  if (JSON.stringify(next).length > 2000) throw Error('Configuração excede o limite do inventário.')
  return next
}
