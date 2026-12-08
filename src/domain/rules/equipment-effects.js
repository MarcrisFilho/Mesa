import {EQUIPMENT_STATE, equipmentProfile, normalizeEquipmentName, curseElement} from './equipment-customization.js'
import {ownedAbilityIds} from './official-ability-effects.js'

const attributes = {AGI: 'agility', FOR: 'strength', INT: 'intellect', PRE: 'presence', VIG: 'vigor'}
const physicalDamage = ['balistico', 'corte', 'impacto', 'perfuracao']
const untilRemoved = {unit: 'until_removed'}
const resistanceSkills = ['fortitude', 'reflexos', 'vontade']
const skillFor = (sheet, value) =>
  sheet.skills.find(skill =>
    [skill.name, skill.id].some(text => normalizeEquipmentName(text) === normalizeEquipmentName(value))
  )?.id
export const normalizeForEquipmentSkill = (skill, value) =>
  [skill.id, skill.name].some(name => normalizeEquipmentName(name) === value)
const resourceUpgrade = effect =>
  effect.activation === 'one_day_of_use_manual' && effect.application.day === true
    ? {key: effect.type === 'max_hp_bonus' ? 'pv' : 'pe', value: effect.value}
    : null

// The encounter projection reads these derived values without exposing items.
export function equipmentResourceProjection(profile) {
  const modifiers = {}
  for (const effect of profile.effects) {
    const resource = resourceUpgrade(effect)
    if (resource) modifiers[resource.key] = Math.max(modifiers[resource.key] ?? 0, resource.value)
    if (effect.type === 'attribute_bonus') {
      const key =
        'attribute_' + attributes[effect.attribute] + (effect.excludeDerived?.includes('PE') ? '_except_pe' : '')
      modifiers[key] = Math.max(modifiers[key] ?? 0, effect.value)
    }
  }
  return modifiers
}

export function equipmentEffectSources(sheet, instances) {
  const output = [],
    garments = []
  const equippedArmor = instances.filter(
    row =>
      row.data?.snapshot &&
      row.data.equipped &&
      row.data.quantity > 0 &&
      ['light', 'heavy'].includes(equipmentProfile(row, sheet).armor)
  )
  const add = (
    row,
    entry,
    kind,
    key,
    value,
    {operation = 'add', context, excludeResource, combination = 'highest', bonusGroup} = {}
  ) => {
    if (!key || !Number.isFinite(value) || value <= 0) return
    const bonusType = bonusGroup ?? (entry.kind === 'curse' ? 'curse_equipment' : 'equipment_upgrade')
    output.push({
      instanceId: row.id,
      type: entry.kind,
      name: entry.name,
      rules: sheet.rules,
      equipment: true,
      equipped: true,
      context,
      excludeResource,
      effect: {
        schema_version: 1,
        id: (entry.id + ':' + key).slice(0, 80),
        source: {id: entry.id, version: '1', label: entry.name},
        target: {kind, key},
        operation,
        value,
        bonus_type: bonusType,
        trigger: 'equipped',
        duration: untilRemoved,
        conditions: [],
        priority: 0,
        stacking: combination,
        active: true,
      },
    })
  }
  for (const row of instances) {
    if (!row.data?.snapshot || row.data.quantity <= 0) continue
    const profile = equipmentProfile(row, sheet)
    const conceal = profile.effects.find(effect => effect.type === 'skill_bonus' && effect.context === 'conceal_item')
    if (conceal)
      add(row, conceal.entry, 'skill', skillFor(sheet, conceal.skill), conceal.value, {
        context: 'equipment:conceal:' + row.id,
      })
    if (
      !profile.use ||
      (profile.armor && profile.armor !== 'shield' && (equippedArmor.length !== 1 || equippedArmor[0] !== row))
    )
      continue
    const armorSource = {id: 'armor_base', kind: 'modification', name: row.data.snapshot.name}
    const loadEffect = profile.effects.some(effect => effect.type === 'ignore_load_penalty')
    if (profile.armor === 'heavy' && profile.item?.id === 'protecao_pesada') {
      const hardened = profile.effects.some(effect => effect.type === 'armor_damage_resistance_set')
      for (const damage of physicalDamage)
        add(row, armorSource, 'resistance', damage, hardened ? 5 : 2, {operation: 'minimum'})
      // Older sheets exposed the armor's RD under the generic damage key.
      if (hardened && !row.data.state?.[EQUIPMENT_STATE])
        add(row, armorSource, 'resistance', 'damage', 5, {operation: 'minimum'})
    }
    for (const effect of profile.effects) {
      const {entry, application, value} = effect
      if (effect.automation === 'automatic') {
        switch (effect.type) {
          case 'attribute_bonus':
            add(row, entry, 'attribute', attributes[effect.attribute], value, {
              excludeResource: effect.excludeDerived?.includes('PE') ? 'pe' : undefined,
            })
            break
          case 'defense_bonus':
            if (
              entry.kind === 'curse' ||
              row.data.state?.[EQUIPMENT_STATE] ||
              sheet.modules?.combat_config?.automatic_defense === true
            )
              add(row, entry, 'defense', 'base', value)
            break
          case 'element_resistance':
            add(row, entry, 'resistance', effect.damageType ?? curseElement(entry, application), value)
            break
          case 'mental_resistance':
            add(row, entry, 'resistance', 'mental', value)
            break
          case 'damage_resistance_by_armor_type':
            add(row, entry, 'resistance', 'damage', value[profile.armor])
            break
          case 'skill_bonus':
            add(row, entry, 'skill', skillFor(sheet, effect.skill), value)
            break
          case 'movement_meters_bonus':
            add(row, entry, 'movement', 'base', value)
            break
          case 'ability_power_ritual_dc_bonus':
            add(row, entry, 'skill', 'equipment_dc', value)
            break
        }
      }
      const resource = resourceUpgrade(effect)
      if (resource) add(row, entry, 'resource_max', resource.key, resource.value)
      if (effect.type === 'skill_kit') {
        const skill = sheet.skills.find(candidate => candidate.id === application.skill)
        const penalty = sheet.modules?.equipment_test_config?.['kit_penalty_' + application.skill]
        if (skill && Number.isFinite(penalty))
          add(row, entry, 'skill', application.skill, Math.min(skill.penalty, penalty, 5), {
            context: 'equipment:kit:' + row.id,
            bonusGroup: 'equipment_cancel_penalty',
          })
      }
      if (effect.type === 'resistance_test_bonus') {
        const context = 'equipment:' + effect.context + ':' + row.id
        for (const skill of resistanceSkills) add(row, entry, 'skill', skillFor(sheet, skill), value, {context})
      }
    }
    if (loadEffect) {
      const skill = sheet.skills.find(skill => skill.id === skillFor(sheet, 'Furtividade'))
      const penalty = sheet.modules?.equipment_test_config?.stealth_load_penalty
      if (skill && Number.isFinite(penalty))
        add(
          row,
          {id: 'curse-armor-sombria-load', name: 'Sombria', kind: 'curse'},
          'skill',
          skill.id,
          Math.min(skill.penalty, penalty, 5),
          {bonusGroup: 'equipment_cancel_penalty'}
        )
    }
    if (profile.type !== 'accessory') continue
    for (const {skill, value} of profile.skills) {
      const reviewed = sheet.modules?.passive_compatibility_v1
      let decision
      if (reviewed?.version === 1) {
        try {
          decision = JSON.parse(reviewed.manual_decisions ?? '{}')['skill:' + skill]
        } catch {
          /* invalid legacy decision */
        }
      }
      if (decision === 'manual' || (sheet.modules?.skill_adjustments?.[skill] && decision !== 'separate')) continue
      const entry = {id: 'accessory_function', kind: 'modification', name: row.data.snapshot.name}
      if (profile.item?.id === 'vestimenta') garments.push({row, entry, skill, value})
      else add(row, entry, 'skill', skill, value)
    }
  }
  const worn = new Set(),
    skills = new Set()
  for (const {row, entry, skill, value} of garments.sort(
    (a, b) => b.value - a.value || a.row.id.localeCompare(b.row.id)
  )) {
    if ((!worn.has(row.id) && worn.size >= 2) || skills.has(skill)) continue
    worn.add(row.id)
    skills.add(skill)
    add(row, entry, 'skill', skill, value)
  }
  return output
}

export function equipmentTestContexts(sheet, row, skill) {
  if (!row?.data || row.data.quantity <= 0) return []
  const profile = equipmentProfile(row, sheet)
  const matches = name => normalizeForEquipmentSkill(skill, name)
  const contexts = []
  const armorInUse = profile.use
  for (const effect of profile.effects) {
    if (effect.type === 'skill_bonus' && effect.context === 'conceal_item' && matches('crime'))
      contexts.push(['conceal', 'Ocultar ' + row.data.snapshot.name])
    if (armorInUse && effect.type === 'resistance_test_bonus' && resistanceSkills.some(matches))
      contexts.push([effect.context, effect.context === 'ritual' ? 'Resistir a ritual' : 'Resistir a efeito de área'])
    if (profile.use && effect.type === 'skill_kit' && effect.application.skill === skill.id)
      contexts.push(['kit', 'Usar ' + row.data.snapshot.name + ' como kit'])
  }
  if (profile.active && profile.firearm && matches('furtividade'))
    contexts.push(['hide_shot', 'Esconder-se após disparar · ' + row.data.snapshot.name])
  return contexts.map(([key, label]) => ({id: 'equipment:' + key + ':' + row.id, label}))
}

export function equipmentTestDicePenalty(sheet, instances, skill, contexts) {
  const context = contexts.find(value => value.startsWith('equipment:hide_shot:'))
  const weapon = context && instances.find(row => row.id === context.slice('equipment:hide_shot:'.length))
  if (!weapon || !equipmentTestContexts(sheet, weapon, skill).some(option => option.id === context)) return 0
  const effect = equipmentProfile(weapon, sheet).effects.find(effect => effect.type === 'reduce_stealth_penalty_dice')
  return Math.max(0, 2 - (effect?.value ?? 0))
}

export const persistentEquipmentEffect = type =>
  ['adjacent_damage', 'retaliation_damage', 'floating_weapon', 'supernatural_movement', 'disguise_armor'].includes(type)
export const attackEquipmentEffect = effect =>
  Number.isInteger(effect.pe) &&
  [
    'energy_attack',
    'conditional_damage',
    'on_hit_condition',
    'delayed_damage',
    'grant_or_discount_extra_attack',
  ].includes(effect.type)
export function equipmentActionDefinitions(profile, sheet, instances = []) {
  return profile.use
    ? profile.curses.flatMap(({entry, application}) =>
        entry.effects.flatMap(effect => {
          if (effect.type === 'item_ritual' && !profile.held) return []
          const extraAttack = effect.type === 'grant_or_discount_extra_attack'
          if (effect.automation === 'automatic' || (effect.automation === 'conditional' && !extraAttack)) return []
          const id = entry.id + ':' + effect.type + (effect.context ? ':' + effect.context : '')
          const pe = extraAttack
            ? 2 - (ownedAbilityIds(sheet, instances).has('combatente_trilha_ataque_extra') ? effect.discountPE : 0)
            : effect.pe
          return [
            {
              ...effect,
              id,
              pe,
              active: profile.activeEffects[id]?.active === true,
              persistent: persistentEquipmentEffect(effect.type),
              entry,
              application,
            },
          ]
        })
      )
    : []
}
