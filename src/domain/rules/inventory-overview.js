import {effectiveAttribute} from './character-calculations.js'
import {categoryLabel, equipmentProfile, rankCategoryLimits} from './equipment-customization.js'
import {officialItemCurrentStats} from './official-item.js'
import {favoriteCategoryReduction} from './official-ability-effects.js'

export const INVENTORY_CATEGORIES = ['0', 'I', 'II', 'III', 'IV']

// Mochila militar: não ocupa espaço e aumenta a capacidade de carga em 2 (uma vez, mesmo com várias).
export const BACKPACK_CAPACITY_BONUS = 2
const BACKPACK_ID = 'mochila_militar'

// Reconhece a mochila pelo registro do catálogo, pelo id guardado nas propriedades ou pela origem,
// para que cópias antigas ou com o JSON do catálogo ausente também apliquem o efeito.
function isBackpack(snapshot, catalog) {
  return (
    catalog?.id === BACKPACK_ID ||
    snapshot?.mechanics?.properties?.catalog_id === BACKPACK_ID ||
    snapshot?.origin?.id === `official-item:${BACKPACK_ID}`
  )
}

// Peso/carga digitado pelo jogador: aceita vírgula ou ponto ("0,5", "1.5"). Vazio vira null.
export function parseItemWeight(text) {
  const clean = String(text ?? '')
    .trim()
    .replace(',', '.')
  if (!clean) return null
  if (!/^\d+(\.\d+)?$/.test(clean)) return NaN
  const value = Math.round(Number(clean) * 100) / 100
  return value <= 1000 ? value : NaN
}

export function formatItemWeight(value) {
  return Number.isFinite(value) ? value.toLocaleString('pt-BR', {maximumFractionDigits: 2}) : '—'
}

function catalogData(snapshot) {
  try {
    return JSON.parse(snapshot.mechanics?.extensions?.catalog_json ?? 'null')
  } catch {
    return null
  }
}

function damageText(snapshot, catalog) {
  if (catalog?.dano) return String(catalog.dano)
  const dice = snapshot.mechanics?.damage
  if (!Array.isArray(dice) || !dice.length) return null
  return dice
    .map(entry => `${entry.count}d${entry.sides}${entry.modifier > 0 ? `+${entry.modifier}` : entry.modifier || ''}`)
    .join(' + ')
}

export function inventoryItemSummary(row, sheet, rows = [], attack = null) {
  const snapshot = row.data.snapshot
  const catalog = catalogData(snapshot)
  const profile = equipmentProfile(row, sheet, rows)
  const legacy =
    catalog && !profile.item && !profile.entries.length
      ? officialItemCurrentStats(catalog, row.data.modifications, row.data.state)
      : null
  const legacyIndex = INVENTORY_CATEGORIES.indexOf(legacy?.category)
  const reduction = legacy && profile.type === 'weapon' ? favoriteCategoryReduction(sheet, rows, row.id) : 0
  const category = legacy
    ? legacyIndex < 0
      ? legacy.category
      : categoryLabel(Math.max(0, legacyIndex - reduction))
    : profile.category === null
      ? profile.categoryIncrease
        ? 'Indefinida +' + profile.categoryIncrease
        : (profile.baseLabel ?? null)
      : categoryLabel(profile.category)
  const backpack = isBackpack(snapshot, catalog)
  const slots = Number.isFinite(legacy?.slots) ? legacy.slots : backpack ? 0 : profile.slots
  return {
    name: snapshot.name,
    weapon: snapshot.type === 'weapon',
    category,
    slots,
    assumedSlots: !backpack && !profile.hasBaseSlots && !Number.isFinite(legacy?.slots),
    damage: attack?.damage?.length
      ? [...attack.damage, ...attack.extraDamage]
          .map(
            entry => `${entry.count}d${entry.sides}${entry.modifier > 0 ? '+' + entry.modifier : entry.modifier || ''}`
          )
          .join(' + ')
      : damageText(snapshot, catalog),
    critical: attack
      ? `${attack.critical.threshold}/x${attack.critical.multiplier}`
      : (catalog?.critico ??
        (snapshot.mechanics?.critical
          ? [
              snapshot.mechanics.critical.threshold,
              snapshot.mechanics.critical.multiplier && `x${snapshot.mechanics.critical.multiplier}`,
            ]
              .filter(Boolean)
              .join('/')
          : null)),
    range: attack?.range ?? catalog?.alcance ?? snapshot.mechanics?.range ?? null,
    type: typeof catalog?.tipo === 'string' ? catalog.tipo.replaceAll('_', ' ') : snapshot.type,
    damageType: catalog?.tipo_dano ?? snapshot.mechanics?.damage_type ?? null,
    quantity: Number.isInteger(row.data.quantity) && row.data.quantity >= 0 ? row.data.quantity : 0,
    backpack,
  }
}

export function inventoryOverview(sheet, rows) {
  const counts = Object.fromEntries(INVENTORY_CATEGORIES.map(category => [category, 0]))
  let used = 0,
    assumed = 0,
    uncategorized = 0,
    outsideRank = 0,
    backpack = false
  for (const row of rows) {
    const item = inventoryItemSummary(row, sheet, rows)
    if (!item.quantity) continue
    used += item.slots * item.quantity
    if (item.assumedSlots) assumed += item.quantity
    if (Object.hasOwn(counts, item.category)) counts[item.category] += item.quantity
    else if (typeof item.category === 'string' && /^([IVX]+|\d+)$/.test(item.category)) outsideRank += item.quantity
    else uncategorized += item.quantity
    // Basta carregar a mochila no inventário: não depende de marcar "Equipado".
    if (item.backpack) backpack = true
  }
  const strength = effectiveAttribute(sheet, 'strength', rows)
  const optimized =
    sheet.identity?.class?.id === 'especialista' &&
    sheet.identity?.nex >= 10 &&
    (sheet.identity?.path?.label === 'Técnico' ||
      sheet.progression?.some(event =>
        event.choices?.some(choice => choice.id === 'especialista_trilha_inventario_otimizado')
      ))
  const intellect = optimized ? effectiveAttribute(sheet, 'intellect', rows) : 0
  const points = Number.isFinite(strength) && Number.isFinite(intellect) ? strength + intellect : null
  const backpackBonus = backpack ? BACKPACK_CAPACITY_BONUS : 0
  const maximum = points === null ? null : Math.max(2, points * 5) + backpackBonus
  // Categoria estendida: mais itens que a patente permite. Só aviso, nada é bloqueado.
  const limits = rankCategoryLimits(sheet.identity?.rank)
  const extended = limits
    ? INVENTORY_CATEGORIES.slice(1).filter((category, index) => counts[category] > limits[index])
    : []
  return {
    counts,
    used: Math.round(used * 100) / 100,
    maximum,
    backpackBonus,
    overloaded: maximum !== null && Math.round(used * 100) / 100 > maximum,
    assumed,
    uncategorized,
    outsideRank,
    limits,
    extended,
    outsideExtended: Boolean(limits) && outsideRank > 0,
  }
}
