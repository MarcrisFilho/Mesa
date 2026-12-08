import {ownedAbilityIds, favoriteWeaponId} from './official-ability-effects.js'
import {officialItemData, chosenSkill} from './official-item-effects.js'

export const PASSIVE_COMPATIBILITY_VERSION = 1
const active = row => row.data?.equipped === true && row.data.quantity > 0
export function compatibilityDecisions(sheet) {
  if (sheet.modules?.passive_compatibility_v1?.version !== PASSIVE_COMPATIBILITY_VERSION) return {}
  try {
    return JSON.parse(sheet.modules?.passive_compatibility_v1?.manual_decisions ?? '{}')
  } catch {
    return {}
  }
}
export function setCompatibilityDecision(sheet, key, value) {
  const prior = sheet.modules?.passive_compatibility_v1 ?? {}
  sheet.modules.passive_compatibility_v1 = {
    ...prior,
    version: PASSIVE_COMPATIBILITY_VERSION,
    manual_decisions: JSON.stringify({...compatibilityDecisions(sheet), [key]: value}),
  }
}
export function passiveCompatibilityIssues(sheet, instances = []) {
  const issues = [],
    owned = ownedAbilityIds(sheet, instances),
    decisions = compatibilityDecisions(sheet)
  const equipped = instances.filter(active)
  const weapons = instances.filter(row => row.data?.snapshot?.type === 'weapon' && row.data.quantity > 0)
  if (owned.has('combatente_trilha_a_favorita') && weapons.length && !favoriteWeaponId(sheet, instances))
    issues.push({
      id: 'favorite_weapon',
      type: 'favorite',
      name: 'A Favorita',
      description: 'Escolha uma arma existente para aplicar a redução de categoria.',
      options: weapons.map(row => ({value: row.id, label: row.data.snapshot.name})),
    })
  const armors = equipped.filter(row => ['protecao_leve', 'protecao_pesada'].includes(officialItemData(row)?.id))
  const protections = equipped.filter(row =>
    ['protecao_leve', 'protecao_pesada', 'escudo'].includes(officialItemData(row)?.id)
  )
  if (armors.length > 1)
    issues.push({
      id: `armor:${armors
        .map(row => row.id)
        .sort()
        .join(':')}`,
      type: 'armor',
      name: 'Proteções',
      description: 'Mais de uma proteção corporal está marcada como equipada. Escolha a utilizada.',
      options: armors.map(row => ({value: row.id, label: row.data.snapshot.name})),
    })
  if (protections.length && sheet.modules?.combat_config?.automatic_defense !== true && !decisions.defense_mode)
    issues.push({
      id: 'defense_mode',
      type: 'defense_mode',
      name: 'Proteção e Defesa manual',
      description:
        'A Defesa manual pode já incluir a proteção. Escolha o cálculo automático ou mantenha o valor manual sem aplicar o bônus da proteção.',
      options: [
        {value: 'automatic', label: 'Usar Defesa automática + proteção'},
        {value: 'manual', label: 'Manter Defesa manual, sem bônus automático'},
      ],
    })
  if (
    protections.length &&
    sheet.modules?.combat_config?.automatic_defense === true &&
    (sheet.modules.combat_config.defense_adjustment ?? 0) !== 0 &&
    !decisions['defense:base']
  )
    issues.push({
      id: 'defense_adjustment',
      type: 'reconcile',
      key: 'defense:base',
      name: 'Ajuste manual de Defesa',
      description:
        'Há ajuste manual de Defesa junto da proteção. Confirme se o ajuste já inclui o equipamento para evitar duplicação.',
    })
  for (const row of equipped) {
    const item = officialItemData(row),
      id = item?.id,
      state = row.data.state ?? {}
    if (['utensilio', 'vestimenta'].includes(id)) {
      const skill = chosenSkill(sheet, state.choice_pericia)
      if (!skill)
        issues.push({
          id: `item_skill:${row.id}`,
          type: 'item_skill',
          row,
          name: row.data.snapshot.name,
          description: 'Escolha uma perícia válida, exceto Luta e Pontaria, para este acessório.',
          options: (sheet.skills ?? [])
            .filter(s => !['luta', 'pontaria'].includes(s.id))
            .map(s => ({value: s.id, label: s.name})),
        })
      else if ((sheet.modules?.skill_adjustments?.[skill.id] ?? 0) !== 0 && !decisions[`skill:${skill.id}`])
        issues.push({
          id: `skill_adjustment:${skill.id}`,
          type: 'reconcile',
          key: `skill:${skill.id}`,
          name: `Ajuste de ${skill.name}`,
          description: 'A perícia já tem ajuste manual. Confirme se ele representa o bônus deste equipamento.',
        })
    }
    if (['utensilio', 'escudo'].includes(id) && state.in_hand === undefined)
      issues.push({
        id: `hand:${row.id}`,
        type: 'hand',
        row,
        name: row.data.snapshot.name,
        description: 'Confirme se este item está empunhado. O bônus depende dessa condição.',
        options: [
          {value: 'yes', label: 'Empunhado'},
          {value: 'no', label: 'Não empunhado'},
        ],
      })
  }
  for (const [ability, key, name] of [
    ['paranormal_morte_potencial_aprimorado', 'pe', 'Potencial Aprimorado'],
    ['paranormal_sangue_sangue_ferro', 'pv', 'Sangue de Ferro'],
  ]) {
    const config = sheet.modules?.[`resource_${key}`] ?? {}
    if (
      owned.has(ability) &&
      (config.mode !== 'automatic' || (config.adjustment ?? 0) !== 0) &&
      !decisions[`resource_max:${key}`]
    )
      issues.push({
        id: `resource:${key}`,
        type: 'reconcile',
        key: `resource_max:${key}`,
        name,
        description:
          'O máximo deste recurso tem configuração manual. Confirme se o bônus do poder já foi lançado antes de ativá-lo automaticamente.',
      })
  }
  if (owned.has('paranormal_geral_resistir_elemento')) {
    const choices = sheet.modules?.official_ability_choices_v1 ?? {}
    const configured = Object.entries(choices).some(
      ([key, id]) =>
        id === 'paranormal_geral_resistir_elemento' &&
        key.startsWith('paranormal_') &&
        ['conhecimento', 'energia', 'morte', 'sangue'].includes(
          String(choices[`element_${key.slice(11)}`] ?? '').toLowerCase()
        )
    )
    if (
      !configured &&
      !['conhecimento', 'energia', 'morte', 'sangue'].includes(sheet.modules?.passive_compatibility_v1?.resist_element)
    )
      issues.push({
        id: 'resist_element',
        type: 'resist_element',
        name: 'Resistir a Elemento',
        description: 'Escolha o elemento da resistência para ativar o bônus passivo.',
        options: ['Conhecimento', 'Energia', 'Morte', 'Sangue'].map(name => ({value: name.toLowerCase(), label: name})),
      })
  }
  return issues
}
