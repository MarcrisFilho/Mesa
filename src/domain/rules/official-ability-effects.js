// IDs, not display names, decide whether a confirmed official benefit applies.
export function ownedAbilityIds(sheet, instances = []) {
  const ids = new Set()
  for (const value of Object.values(sheet?.modules?.official_ability_choices_v1 ?? {}))
    if (typeof value === 'string') ids.add(value)
  for (const event of sheet?.progression ?? []) {
    for (const choice of event.choices ?? [])
      if (choice?.source === 'official_abilities' && choice.id) ids.add(choice.id)
    for (const choice of [event.snapshot?.ability_selection, event.snapshot?.versatility_selection]) {
      for (const key of ['class_power_id', 'trail_id', 'paranormal_id']) if (choice?.[key]) ids.add(choice[key])
    }
  }
  const classId = sheet?.identity?.class?.id,
    nex = sheet?.identity?.nex
  if (classId === 'combatente' && nex >= 5) ids.add('combatente_classe_ataque_especial')
  for (const row of instances) {
    if (row.data?.quantity <= 0) continue
    const origin = row.data?.snapshot?.origin?.id ?? ''
    if (origin.startsWith('manual-catalog-ability:')) ids.add(origin.slice('manual-catalog-ability:'.length))
  }
  return ids
}

export function favoriteWeaponId(sheet, instances = []) {
  const owned = ownedAbilityIds(sheet, instances)
  if (!owned.has('combatente_trilha_a_favorita')) return null
  const id = sheet?.modules?.ability_settings_v1?.favorite_weapon
  return instances.some(row => row.id === id && row.data?.snapshot?.type === 'weapon' && row.data.quantity > 0)
    ? id
    : null
}

export function favoriteCategoryReduction(sheet, instances, rowId) {
  if (!rowId || favoriteWeaponId(sheet, instances) !== rowId) return 0
  const owned = ownedAbilityIds(sheet, instances)
  return owned.has('combatente_trilha_maquina_de_matar') ? 3 : owned.has('combatente_trilha_tecnica_secreta') ? 2 : 1
}

export function extraDamageDice(sheet, instances, attack) {
  if (attack?.kind !== 'melee' || attack.source !== 'inventory' || !attack.damage?.length) return 0
  const owned = ownedAbilityIds(sheet, instances)
  let count = owned.has('combatente_poder_golpe_pesado') ? 1 : 0
  if (owned.has('combatente_trilha_maquina_de_matar') && favoriteWeaponId(sheet, instances) === attack.instanceId)
    count++
  return count
}

export function officialAbilityEffects(sheet, instances = []) {
  const owned = ownedAbilityIds(sheet, instances),
    effects = []
  const add = (ability, key, kind, value) => {
    if (!owned.has(ability)) return
    effects.push({
      instanceId: `official-ability:${ability}`,
      type: 'ability',
      name: ability,
      rules: sheet.rules,
      effect: {
        schema_version: 1,
        id: `ability_${ability}_${kind}_${key}`,
        source: {id: ability, version: '1', label: ability},
        target: {kind, key},
        operation: 'add',
        value,
        bonus_type: 'ability',
        trigger: 'always',
        duration: {unit: 'until_removed'},
        conditions: [],
        priority: 0,
        stacking: 'stack',
        active: true,
      },
    })
  }
  add('combatente_poder_reflexos_defensivos', 'base', 'defense', 2)
  for (const skill of sheet.skills ?? []) {
    const name = String(skill.name ?? '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
    if (['fortitude', 'reflexos', 'vontade'].includes(name))
      add('combatente_poder_reflexos_defensivos', skill.id, 'skill', 2)
    if (['fortitude', 'reflexos', 'vontade'].includes(name))
      add('paranormal_conhecimento_precognicao', skill.id, 'skill', 2)
    if (name === 'iniciativa') add('combatente_trilha_iniciativa_aprimorada', skill.id, 'skill', 5)
    if (['atletismo', 'crime'].includes(name)) add('especialista_trilha_gatuno', skill.id, 'skill', 5)
    if (['diplomacia', 'intimidacao', 'intuicao'].includes(name))
      add('paranormal_conhecimento_sensitivo', skill.id, 'skill', 5)
    if (name === 'percepcao') add('paranormal_conhecimento_visao_oculto', skill.id, 'skill', 5)
  }
  add('paranormal_conhecimento_precognicao', 'base', 'defense', 2)
  const nex = sheet.identity?.nex,
    steps = Number.isInteger(nex) && nex >= 5 && nex <= 99 ? Math.floor(nex / 5) : 0
  const decisions = (() => {
    if (sheet.modules?.passive_compatibility_v1?.version !== 1) return {}
    try {
      return JSON.parse(sheet.modules?.passive_compatibility_v1?.manual_decisions ?? '{}')
    } catch {
      return {}
    }
  })()
  for (const [ability, key, multiplier] of [
    ['paranormal_morte_potencial_aprimorado', 'pe', 1],
    ['paranormal_sangue_sangue_ferro', 'pv', 2],
  ]) {
    const config = sheet.modules?.[`resource_${key}`] ?? {}
    if (
      steps &&
      (config.mode === 'automatic' || decisions[`resource_max:${key}`] === 'separate') &&
      (!config.adjustment || decisions[`resource_max:${key}`] === 'separate')
    )
      add(ability, key, 'resource_max', steps * multiplier)
  }
  if (owned.has('paranormal_geral_resistir_elemento')) {
    const choices = sheet.modules?.official_ability_choices_v1 ?? {}
    let found = false
    for (const [key, id] of Object.entries(choices)) {
      if (id !== 'paranormal_geral_resistir_elemento' || !key.startsWith('paranormal_')) continue
      const element = String(choices[`element_${key.slice(11)}`] ?? '').toLowerCase()
      if (['conhecimento', 'energia', 'morte', 'sangue'].includes(element)) {
        add(id, element, 'resistance', 10)
        found = true
      }
    }
    const legacy = String(sheet.modules?.passive_compatibility_v1?.resist_element ?? '').toLowerCase()
    if (!found && ['conhecimento', 'energia', 'morte', 'sangue'].includes(legacy))
      add('paranormal_geral_resistir_elemento', legacy, 'resistance', 10)
  }
  return effects
}

export function criticalMarginBonus(sheet, instances, attack) {
  const owned = ownedAbilityIds(sheet, instances)
  let bonus = owned.has('paranormal_energia_golpe_sorte') ? 1 : 0
  if (attack.kind === 'melee' && owned.has('combatente_trilha_tecnica_letal')) bonus += 2
  return bonus
}
