import { effectiveAttribute } from './character-calculations.js'
import { officialItemCurrentStats } from './official-item.js'
import { favoriteCategoryReduction } from './official-ability-effects.js'

export const INVENTORY_CATEGORIES = ['0', 'I', 'II', 'III', 'IV']

function catalogData(snapshot) {
 try { return JSON.parse(snapshot.mechanics?.extensions?.catalog_json ?? 'null') }
 catch { return null }
}

function damageText(snapshot, catalog) {
 if (catalog?.dano) return String(catalog.dano)
 const dice = snapshot.mechanics?.damage
 if (!Array.isArray(dice) || !dice.length) return null
 return dice.map(entry => `${entry.count}d${entry.sides}${entry.modifier > 0 ? `+${entry.modifier}` : entry.modifier || ''}`).join(' + ')
}

export function inventoryItemSummary(row,sheet,rows=[]) {
 const snapshot = row.data.snapshot
 const catalog = catalogData(snapshot)
 const stats = catalog ? officialItemCurrentStats(catalog, row.data.modifications ?? [], row.data.state ?? {}) : null
 const originalCategory = stats?.category ?? snapshot.mechanics?.category ?? null
 const reduction = snapshot.type==='weapon' ? favoriteCategoryReduction(sheet,rows,row.id) : 0
 const categoryIndex=INVENTORY_CATEGORIES.indexOf(originalCategory)
 const category=reduction&&categoryIndex>=0?INVENTORY_CATEGORIES[Math.max(0,categoryIndex-reduction)]:originalCategory
 const catalogSlots = stats?.slots
 const explicitSlots = typeof catalogSlots === 'number' ? catalogSlots : snapshot.mechanics?.slots
 const backpack = catalog?.id === 'mochila_militar'
 const slots = Number.isFinite(explicitSlots) && explicitSlots >= 0 ? explicitSlots : backpack ? 0 : 1
 return {
  name: snapshot.name,
  weapon: snapshot.type === 'weapon',
  category,
  slots,
  assumedSlots: !backpack && !(Number.isFinite(explicitSlots) && explicitSlots >= 0),
  damage: damageText(snapshot, catalog),
  critical: catalog?.critico ?? (snapshot.mechanics?.critical ? [snapshot.mechanics.critical.threshold, snapshot.mechanics.critical.multiplier && `x${snapshot.mechanics.critical.multiplier}`].filter(Boolean).join('/') : null),
  range: catalog?.alcance ?? snapshot.mechanics?.range ?? null,
  type: typeof catalog?.tipo === 'string' ? catalog.tipo.replaceAll('_', ' ') : snapshot.type,
  damageType: catalog?.tipo_dano ?? snapshot.mechanics?.damage_type ?? null,
  quantity: Number.isInteger(row.data.quantity) && row.data.quantity >= 0 ? row.data.quantity : 0,
  backpack,
 }
}

export function inventoryOverview(sheet, rows) {
 const counts = Object.fromEntries(INVENTORY_CATEGORIES.map(category => [category, 0]))
 let used = 0, assumed = 0, uncategorized = 0, backpack = false
 for (const row of rows) {
  const item = inventoryItemSummary(row,sheet,rows)
  if (!item.quantity) continue
  used += item.slots * item.quantity
  if (item.assumedSlots) assumed += item.quantity
  if (Object.hasOwn(counts, item.category)) counts[item.category] += item.quantity
  else uncategorized += item.quantity
  if (item.backpack && row.data.equipped) backpack = true
 }
 const strength = effectiveAttribute(sheet, 'strength', rows)
 const optimized = sheet.identity?.class?.id === 'especialista' && sheet.identity?.nex >= 10 && (
  sheet.identity?.path?.label === 'Técnico' || sheet.progression?.some(event => event.choices?.some(choice => choice.id === 'especialista_trilha_inventario_otimizado'))
 )
 const intellect = optimized ? effectiveAttribute(sheet, 'intellect', rows) : 0
 const points = Number.isFinite(strength) && Number.isFinite(intellect) ? strength + intellect : null
 const maximum = points === null ? null : Math.max(2, points * 5) + (backpack ? 2 : 0)
 return { counts, used, maximum, overloaded: maximum !== null && used > maximum, assumed, uncategorized }
}
