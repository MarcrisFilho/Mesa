import {effectiveAttribute} from './character-calculations.js'
import {criticalMarginBonus, extraDamageDice, favoriteWeaponId, ownedAbilityIds} from './official-ability-effects.js'
import {officialOriginId} from './official-origin.js'
import {
  ammunitionChoices,
  categoryLabel,
  curseElement,
  equipmentProfile,
  isEquippedItem,
  normalizeEquipmentName,
} from './equipment-customization.js'
import {equipmentActionDefinitions} from './equipment-effects.js'
import {applyAttackOverrides} from './sheet-overrides.js'

const dicePattern = /^(\d{1,3})d(\d{1,4})([+-]\d+)?$/i
const DISPARO_IDS = new Set(['arco', 'besta', 'arco_composto', 'balestra'])
const FOGO_IDS = new Set([
  'pistola',
  'revolver',
  'fuzil_de_caca',
  'submetralhadora',
  'espingarda',
  'fuzil_de_assalto',
  'fuzil_de_precisao',
  'metralhadora',
])
export const catalogOf = snapshot => {
  try {
    return JSON.parse(snapshot?.mechanics?.extensions?.catalog_json ?? 'null')
  } catch {
    return null
  }
}
const diceFrom = value => {
  const match = dicePattern.exec(value ?? '')
  return match ? [{count: Number(match[1]), sides: Number(match[2]), modifier: Number(match[3] ?? 0)}] : []
}

export function criticalProfile(value, fallback = {}) {
  if (typeof value === 'string') {
    const match = /^(?:(1[0-9]|20)(?:\s*\/\s*)?)?(?:x([2-9]))?$/i.exec(value.trim())
    if (match && (match[1] || match[2])) return {threshold: Number(match[1] ?? 20), multiplier: Number(match[2] ?? 2)}
  }
  const threshold = Number(fallback?.threshold ?? 20),
    multiplier = Number(fallback?.multiplier ?? 2)
  return {
    threshold: Number.isInteger(threshold) && threshold >= 2 && threshold <= 20 ? threshold : 20,
    multiplier: Number.isInteger(multiplier) && multiplier >= 2 && multiplier <= 10 ? multiplier : 2,
  }
}

const ranges = ['Curto', 'Médio', 'Longo', 'Extremo']
const steppedRange = (range, steps, defaultRange = range) => {
  const index = ranges.findIndex(value => normalizeEquipmentName(value) === normalizeEquipmentName(range))
  return index < 0 ? defaultRange : ranges[Math.min(ranges.length - 1, index + steps)]
}

function applyEquipmentToAttack(attack, row, sheet, instances, mode) {
  const profile = equipmentProfile(row, sheet, instances)
  const effects = profile.availableEffects
  const apply = type => effects.filter(effect => effect.type === type)
  const total = type => apply(type).reduce((sum, effect) => sum + effect.value, 0)
  const throwing = apply('throwing_weapon')[0]
  const burst = mode === 'burst' && profile.automatic && profile.firearm && attack.kind === 'ranged'
  const thrown = mode === 'throw' && Boolean(throwing)
  if (mode && !burst && !thrown) return {...attack, modeUnavailable: true}
  attack.attackBonus = total('attack_bonus')
  attack.attackDicePenalty = burst && !apply('remove_burst_penalty').length ? 1 : 0
  attack.automatic = profile.automatic && profile.firearm
  attack.throwing = Boolean(throwing)
  attack.category = profile.category === null ? attack.category : categoryLabel(profile.category)
  attack.slots = profile.slots
  attack.modifications = [
    ...profile.modifications.map(({entry}) => entry.name),
    ...profile.homebrew.filter(({entry}) => entry.kind === 'modification').map(({entry}) => entry.name),
  ]
  attack.curses = [
    ...profile.curses.map(({entry, application}) => ({
      name: entry.name,
      element: curseElement(entry, application),
    })),
    ...profile.homebrew
      .filter(({entry}) => entry.kind === 'curse')
      .map(({entry}) => ({name: entry.name, element: entry.element ?? null})),
  ]
  attack.cursesInactive = !profile.use && attack.curses.length > 0
  attack.actions = equipmentActionDefinitions(profile, sheet, instances)
  const selected = profile.config.ammo
    ? ammunitionChoices(row, sheet, instances).find(ammo => ammo.id === profile.config.ammo)
    : null
  const ammo = selected ? equipmentProfile(selected, sheet, instances) : null
  attack.ammunition = selected?.data.snapshot.name ?? null
  attack.ammunitionError =
    apply('ammunition_requirement').length && !selected ? 'Selecione munição de calibre grosso nas configurações.' : ''
  const diceToAdd = total('damage_dice_add') + Number(burst) + (thrown ? throwing.extraDamageDice : 0)
  if (attack.damage.length) {
    const [first, ...rest] = attack.damage
    attack.damage = [
      {
        ...first,
        count: Math.min(100, Math.max(1, first.count + diceToAdd)),
        modifier: (first.modifier ?? 0) + total('damage_flat_bonus'),
      },
      ...rest,
    ]
  }
  attack.extraDamage = [
    ...apply('damage_extra'),
    // Sanguinária: o 1d6 de sangramento entra no dano do acerto. As rodadas
    // seguintes do sangramento continuam com o mestre.
    ...apply('stacking_bleed').map(effect => ({...effect, damageType: effect.damageType ?? 'sangue'})),
    ...(ammo?.effects.filter(effect => effect.type === 'damage_extra') ?? []),
  ].flatMap(effect =>
    diceFrom(effect.value).map(dice => ({
      ...dice,
      damageType: effect.damageType ?? attack.damage_type,
      critical: effect.multiplyOnCritical === true,
    }))
  )
  const multiplier =
    total('critical_multiplier_bonus') +
    (ammo?.effects.find(effect => effect.type === 'critical_multiplier_bonus')?.value ?? 0)
  const damageType = apply('damage_type_set').at(-1)?.value
  if (damageType) attack.damage_type = damageType
  const width = (21 - attack.critical.threshold) * (apply('critical_threat_width_multiplier')[0]?.value ?? 1)
  attack.critical = {
    threshold: Math.min(20, Math.max(2, 21 - width - total('critical_threat_bonus'))),
    multiplier: Math.min(10, Math.max(2, attack.critical.multiplier + multiplier)),
  }
  if (thrown) {
    attack.kind = 'ranged'
    attack.range = profile.throwable ? steppedRange(attack.range, 1, 'Curto') : 'Curto'
  }
  const steps = apply('range_step')
    .filter(effect => !effect.context || attack.kind === 'ranged')
    .reduce((sum, effect) => sum + effect.value, 0)
  if (steps) attack.range = steppedRange(attack.range, steps)
  return attack
}

export function combatAttacks(sheet, instances = [], {attackId, mode} = {}) {
  const attributes = new Map()
  const attribute = key => {
    if (!attributes.has(key)) attributes.set(key, effectiveAttribute(sheet, key, instances))
    return attributes.get(key)
  }
  const weapons = instances
    .filter(
      row =>
        row?.data?.snapshot?.type === 'weapon' &&
        row.data.quantity > 0 &&
        (!attackId || attackId === `weapon:${row.id}`)
    )
    .map(row => {
      const snapshot = row.data.snapshot,
        catalog = catalogOf(snapshot),
        mechanics = snapshot.mechanics ?? {}
      const officialId =
        snapshot.origin?.id === `official-item:${catalog?.id}` && mechanics.properties?.catalog_id === catalog?.id
          ? catalog.id
          : null
      const forms = catalog?.formas_dano,
        form = row.data.state?.choice_attack_form
      const damage = forms ? diceFrom(forms[form] ?? '') : diceFrom(catalog?.dano)
      const fallbackDamage = Array.isArray(mechanics.damage) ? mechanics.damage : []
      const subgroup = catalog?.subgrupo ?? ''
      const weaponType = subgroup || normalizeEquipmentName(mechanics.type)
      const inferred = /^(corpo_a_corpo|melee)/.test(weaponType)
        ? 'melee'
        : /^(disparo|fogo|ranged|firearm|arma_de_fogo)/.test(weaponType) ||
            officialId === 'metralhadora' ||
            officialId === 'lanca_chamas'
          ? 'ranged'
          : null
      const override = sheet?.modules?.attack_context_v1?.[`weapon:${row.id}`]
      const kind = ['melee', 'ranged'].includes(override) ? override : inferred
      const baseDamage = damage.length ? damage : forms ? [] : fallbackDamage
      const strength = catalog && kind === 'melee' ? attribute('strength') : null
      const owned = ownedAbilityIds(sheet, instances)
      const ready = isEquippedItem(row)
      const agility =
        ready && kind === 'ranged' && DISPARO_IDS.has(officialId) && owned.has('combatente_poder_tiro_certeiro')
          ? attribute('agility')
          : 0
      const bowStrength = ready && officialId === 'arco_composto' ? attribute('strength') : 0
      const military =
        ready && kind === 'ranged' && FOGO_IDS.has(officialId) && officialOriginId(sheet) === 'militar' ? 2 : 0
      const flat =
        (Number.isFinite(agility) ? agility : 0) + (Number.isFinite(bowStrength) ? bowStrength : 0) + military
      const effectiveDamage = baseDamage.map((die, index) =>
        index === 0 ? {...die, modifier: (die.modifier ?? 0) + (Number.isFinite(strength) ? strength : 0) + flat} : die
      )
      const attack = applyEquipmentToAttack(
        {
          id: `weapon:${row.id}`,
          instanceId: row.id,
          name: snapshot.name,
          kind,
          damage: effectiveDamage,
          damage_type: mechanics.damage_type ?? catalog?.tipo_dano ?? '',
          range: mechanics.range ?? catalog?.alcance ?? '',
          critical: criticalProfile(catalog?.critico, mechanics.critical),
          category: catalog?.categoria ?? mechanics.category,
          slots: catalog?.espacos ?? mechanics.slots,
          forms: forms ?? null,
          selectedForm: form ?? '',
          source: 'inventory',
        },
        row,
        sheet,
        instances,
        attackId === `weapon:${row.id}` ? mode : undefined
      )
      if (owned.has('combatente_trilha_maquina_de_matar') && favoriteWeaponId(sheet, instances) === row.id)
        attack.critical = {...attack.critical, threshold: Math.max(2, attack.critical.threshold - 2)}
      attack.critical = {
        ...attack.critical,
        threshold: Math.max(2, attack.critical.threshold - criticalMarginBonus(sheet, instances, attack)),
      }
      const extra = extraDamageDice(sheet, instances, attack)
      if (extra && attack.damage.length)
        attack.damage = [{...attack.damage[0], count: attack.damage[0].count + extra}, ...attack.damage.slice(1)]
      return applyAttackOverrides(sheet, attack)
    })
  const nex = sheet?.identity?.nex ?? 0
  const martial = sheet?.progression?.some(event =>
    event.choices?.some(choice =>
      ['combatente_poder_artista_marcial', 'especialista_poder_artista_marcial'].includes(choice.id)
    )
  )
  const unarmedSides = martial ? (nex >= 70 ? 10 : nex >= 35 ? 8 : 6) : 3
  const strength = attribute('strength')
  const unarmed = {
    id: 'unarmed',
    name: 'Desarmado',
    kind: 'melee',
    damage: [{count: 1, sides: unarmedSides, modifier: Number.isFinite(strength) ? strength : 0}],
    damage_type: martial ? 'Impacto' : 'Impacto (não letal)',
    critical: {threshold: 20, multiplier: 2},
    source: 'unarmed',
  }
  unarmed.critical.threshold = Math.max(2, unarmed.critical.threshold - criticalMarginBonus(sheet, instances, unarmed))
  return [applyAttackOverrides(sheet, unarmed), ...weapons]
}

export function findCombatAttack(sheet, instances, id, mode) {
  const generated = combatAttacks(sheet, instances, {attackId: id, mode}).find(attack => attack.id === id)
  if (mode && (!generated || generated.source !== 'inventory' || generated.modeUnavailable)) return null
  if (generated) return generated
  const legacy = sheet?.combat?.attacks?.find(attack => attack.id === id)
  if (!legacy) return null
  const kind = sheet.modules?.attack_context_v1?.[id]
  const critical = criticalProfile(null, legacy.critical)
  return {
    ...legacy,
    kind,
    critical: {...critical, threshold: Math.max(2, critical.threshold - criticalMarginBonus(sheet, instances, {kind}))},
    source: 'legacy',
  }
}

export function attackSkillId(sheet, attack) {
  const configured = sheet.modules?.attack_skill_v1?.[attack.id]
  if (configured !== undefined) return configured
  const expected = attack.kind === 'melee' ? 'luta' : attack.kind === 'ranged' ? 'pontaria' : ''
  const normalize = value =>
    String(value ?? '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLocaleLowerCase('pt-BR')
  const matches = sheet.skills.filter(skill => normalize(skill.id) === expected || normalize(skill.name) === expected)
  return matches.length === 1 ? matches[0].id : ''
}

export function isCriticalRoll(result, attack) {
  const natural = result?.dice?.find(die => die.selected)?.value
  return Number.isInteger(natural) && natural >= attack.critical.threshold
}

export function criticalDamageTerms(dice, multiplier) {
  return dice.flatMap(entry => [
    {kind: 'dice', sign: 1, count: entry.count * multiplier, sides: entry.sides},
    {kind: 'number', value: entry.modifier ?? 0},
  ])
}

export function attackDamageTerms(attack, dice, multiplier) {
  return [
    ...criticalDamageTerms(dice.slice(0, attack.damage.length), multiplier),
    ...criticalDamageTerms(dice.slice(attack.damage.length), 1),
    ...(attack.extraDamage ?? []).flatMap(entry => criticalDamageTerms([entry], entry.critical ? multiplier : 1)),
  ]
}

export function nextCriticalState(previous, type, attackId, roll = null) {
  if (type === 'attack') return {...previous, [attackId]: roll?.result?.details?.critical?.isCritical ? roll : null}
  if (type === 'damage') return {...previous, [attackId]: null}
  return previous
}
