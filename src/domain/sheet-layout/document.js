// O documento de preferências: formato, validação, projeção por largura e operações sobre a coleção
// "Meus layouts". Guarda só referências de blocos, nunca dado de personagem.
import {BAND_IDS, BANDS, BLOCK_IDS, minimumFor} from './blocks.js'
import {MAX_ROWS, byPosition, firstFree, hasOverlap, nodeBlocks, placedBlocks, stack} from './grid.js'
import {presetById} from './presets.js'

export const FORMAT = 1
export const MAX_LAYOUTS = 20
export const MAX_NAME = 60
const MAX_NODES = 40
const ID = /^[a-z][a-z0-9-]{0,39}$/
const LAYOUT_ID = /^[a-z0-9-]{1,40}$/
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)
export const cleanName = value =>
  String(value ?? '')
    .replace(/[<>\p{Cc}]|:\/\//gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_NAME)

// ------------------------------------------------------------ Projeção por largura

function toMedium(nodes) {
  const placed = []
  let row = 0
  for (const node of [...nodes].sort(byPosition)) {
    const min = minimumFor(nodeBlocks(node), 6)
    const size = {w: node.w >= 8 || min.w > 3 ? 6 : 3, h: Math.max(node.h, min.h)}
    const cell = firstFree(placed, size, 6, row)
    if (!cell) continue
    const {pinned: _pinned, ...rest} = node
    placed.push({...rest, ...size, ...cell})
    row = cell.y
  }
  return placed
}
function toNarrow(nodes) {
  return stack(
    [...nodes].sort(byPosition).map(({pinned: _pinned, fit: _fit, ...node}) => ({
      ...node,
      h: Math.max(node.type === 'tabs' ? 4 : 2, minimumFor(nodeBlocks(node), 1).h),
    }))
  )
}
// A variante ajustada à mão vale como está; sem ajuste, acompanha a grade larga.
export function resolveVariant(layout, band) {
  const own = band === 'wide' ? layout.wide : layout[band]
  if (own) return {...own, cols: BANDS[band].cols, derived: false}
  const project = band === 'medium' ? toMedium : toNarrow
  return {nodes: project(layout.wide.nodes), hidden: layout.wide.hidden, cols: BANDS[band].cols, derived: true}
}
export function editVariant(layout, band, nodes) {
  const placed = placedBlocks(nodes)
  const unknown = resolveVariant(layout, band).hidden.filter(id => !BLOCK_IDS.includes(id))
  const hidden = [...BLOCK_IDS.filter(id => !placed.includes(id)), ...unknown.filter(id => !placed.includes(id))]
  return {...layout, [band]: {nodes, hidden}}
}
export const resetVariant = (layout, band) => (band === 'wide' ? layout : {...layout, [band]: null})
export const customBands = layout => BAND_IDS.filter(band => band !== 'wide' && layout[band])

// O que esta ficha mostra: blocos sem suporte ou sem permissão saem só da tela, não do que está salvo.
export function visibleNodes(nodes, available) {
  const missing = new Set()
  const shown = nodes.flatMap(node => {
    const ids = nodeBlocks(node).filter(id => available.includes(id) || !missing.add(id))
    if (!ids.length) return []
    if (node.type !== 'tabs') return [node]
    if (ids.length === node.blockIds.length) return [node]
    const {blockIds, initial, type: _type, ...frame} = node
    if (ids.length === 1) return [{...frame, type: 'block', blockId: ids[0]}]
    const at = blockIds.indexOf(initial)
    const next = ids.includes(initial) ? initial : (blockIds.slice(at).find(id => ids.includes(id)) ?? ids.at(-1))
    return [{...frame, type: 'tabs', blockIds: ids, initial: next}]
  })
  return {nodes: shown, missing: [...missing]}
}
export const newBlocks = (variant, available) =>
  available.filter(id => !placedBlocks(variant.nodes).includes(id) && !variant.hidden.includes(id))

// ------------------------------------------------------------ Validação

function readNode(raw, cols, seen) {
  if (!isObject(raw) || !ID.test(raw.id) || seen.nodes.has(raw.id)) return null
  const {id, type, x, y, w, h} = raw
  if (![x, y, w, h].every(Number.isInteger)) return null
  if (x < 0 || y < 0 || w < 1 || h < 1 || x + w > cols || y + h > MAX_ROWS) return null
  const listed = type === 'tabs' ? raw.blockIds : type === 'block' ? [raw.blockId] : null
  if (!Array.isArray(listed) || !listed.length || listed.length > 40) return null
  if (!listed.every(block => typeof block === 'string' && ID.test(block))) return null
  seen.nodes.add(id)
  const blockIds = listed.filter(block => !seen.blocks.has(block) && seen.blocks.add(block))
  if (blockIds.length < listed.length) seen.repaired = true
  if (!blockIds.length) return undefined
  const frame = {id, x, y, w, h}
  if (raw.pinned === true) frame.pinned = true
  if (raw.collapsed === true) frame.collapsed = true
  if (raw.fit === 'limited') frame.fit = 'limited'
  if (blockIds.length === 1) return {...frame, type: 'block', blockId: blockIds[0]}
  return {...frame, type: 'tabs', blockIds, initial: blockIds.includes(raw.initial) ? raw.initial : blockIds[0]}
}
function readVariant(raw, cols, notes) {
  if (!isObject(raw) || !Array.isArray(raw.nodes) || raw.nodes.length > MAX_NODES) return null
  const seen = {nodes: new Set(), blocks: new Set(), repaired: false}
  let nodes = []
  for (const entry of raw.nodes) {
    const node = readNode(entry, cols, seen)
    if (node === null) return null
    if (node) nodes.push(node)
  }
  if (hasOverlap(nodes)) {
    // Recoloca um por vez, na ordem estável, até ninguém mais se sobrepor.
    seen.repaired = true
    const free = [...nodes].sort(byPosition).map(({pinned: _pinned, ...node}) => node)
    nodes = []
    for (const node of free) {
      let {y} = node
      for (let next; (next = nodes.filter(other => hasOverlap([other, {...node, y}]))).length;)
        y = Math.max(...next.map(other => other.y + other.h))
      if (y + node.h > MAX_ROWS) return null
      nodes.push({...node, y})
    }
  }
  if (seen.repaired) notes.push('repaired')
  const hidden = (Array.isArray(raw.hidden) ? raw.hidden : []).filter(
    (id, at, all) => typeof id === 'string' && ID.test(id) && all.indexOf(id) === at && !seen.blocks.has(id)
  )
  return {nodes, hidden: hidden.slice(0, 80)}
}

// Passos de formato: MIGRATIONS[n] leva um layout do formato n para o n + 1.
export const MIGRATIONS = {}
export function migrateLayout(raw, migrations = MIGRATIONS, target = FORMAT) {
  let layout = raw
  while (Number.isInteger(layout?.format) && layout.format < target) {
    const step = migrations[layout.format]
    if (!step) return null
    layout = {...step(layout), format: layout.format + 1}
  }
  return layout
}
// {status: 'ok', layout, notes} | {status: 'future' | 'invalid'}. O registro original nunca é descartado aqui.
export function readLayout(raw) {
  if (isObject(raw) && Number.isInteger(raw.format) && raw.format > FORMAT) return {status: 'future'}
  const source = migrateLayout(raw)
  if (!isObject(source) || source.format !== FORMAT || !LAYOUT_ID.test(source.id) || !cleanName(source.name))
    return {status: 'invalid'}
  const notes = []
  const wide = readVariant(source.wide, 12, notes)
  const medium = source.medium == null ? undefined : readVariant(source.medium, 6, notes)
  const narrow = source.narrow == null ? undefined : readVariant(source.narrow, 1, notes)
  if (!wide || medium === null || narrow === null) return {status: 'invalid'}
  return {
    status: 'ok',
    notes: [...new Set(notes)],
    layout: {
      format: FORMAT,
      id: source.id,
      name: cleanName(source.name),
      origin: ID.test(source.origin) ? source.origin : 'blank',
      revision: Number.isSafeInteger(source.revision) && source.revision > 0 ? source.revision : 1,
      wide,
      medium: medium ?? null,
      narrow: narrow ?? null,
    },
  }
}

// ------------------------------------------------------------ Preferências da ficha

export const CONTEXTS = {full: 'Ficha completa', window: 'Janela do tabletop'}
export const EMPTY_PREFERENCES = {readable: true, active: {full: 'original', window: 'inherit'}, entries: []}
const REF = /^(original|inherit|preset:[a-z]{1,30}|layout:[a-z0-9-]{1,40})$/

export function readPreferences(raw) {
  if (raw == null) return EMPTY_PREFERENCES
  if (!isObject(raw) || raw.format !== FORMAT || !Array.isArray(raw.layouts))
    return {...EMPTY_PREFERENCES, readable: false}
  const seen = new Set()
  const entries = raw.layouts.map((entry, at) => {
    const known = isObject(entry) && LAYOUT_ID.test(entry.id) && !seen.has(entry.id)
    const id = known ? entry.id : `ilegivel-${at + 1}`
    seen.add(id)
    const read = known ? readLayout(entry) : {status: 'invalid'}
    return {...read, id, raw: entry, name: read.layout?.name ?? (cleanName(entry?.name) || 'Layout sem nome')}
  })
  const ref = (value, fallback) => (typeof value === 'string' && REF.test(value) ? value : fallback)
  const full = ref(raw.active?.full, 'original')
  return {
    readable: true,
    active: {full: full === 'inherit' ? 'original' : full, window: ref(raw.active?.window, 'inherit')},
    entries,
  }
}
export const writePreferences = prefs => ({
  format: FORMAT,
  active: prefs.active,
  layouts: prefs.entries.map(entry => entry.layout ?? entry.raw),
})

export const findEntry = (prefs, id) => prefs.entries.find(entry => entry.id === id)
// Qual layout vale neste contexto. `layout` nulo é a ficha original; `problem` explica a volta a ela.
export function resolveActive(prefs, context) {
  const own = prefs.active[context]
  const inherited = context === 'window' && own === 'inherit'
  const ref = inherited ? prefs.active.full : own
  const [kind, id] = ref.split(':')
  if (kind === 'preset') return {ref, inherited, layout: presetById(id), problem: presetById(id) ? '' : 'missing'}
  if (kind !== 'layout') return {ref: 'original', inherited, layout: null, problem: ''}
  const entry = findEntry(prefs, id)
  if (entry?.status === 'ok') return {ref, inherited, layout: entry.layout, problem: entry.notes[0] ?? ''}
  return {ref, inherited, layout: null, problem: entry?.status ?? 'missing'}
}
export const setActive = (prefs, context, ref) => ({...prefs, active: {...prefs.active, [context]: ref}})

// Outro contexto também mostra este layout? Então salvar aqui precisa criar uma cópia.
export function isShared(prefs, id, context) {
  const ref = `layout:${id}`
  if (context === 'window') return prefs.active.full === ref
  return prefs.active.window === ref
}
export function uniqueName(prefs, wanted) {
  const base = cleanName(wanted) || 'Meu layout',
    names = new Set(prefs.entries.map(entry => entry.name))
  if (!names.has(base)) return base
  for (let n = 2; ; n++) {
    const suffix = ` (${n})`
    const name = base.slice(0, MAX_NAME - suffix.length) + suffix
    if (!names.has(name)) return name
  }
}
const entryOf = layout => ({status: 'ok', notes: [], id: layout.id, name: layout.name, layout, raw: layout})
function append(prefs, layout) {
  if (prefs.entries.length >= MAX_LAYOUTS)
    throw new Error(`Você já tem ${MAX_LAYOUTS} layouts nesta ficha. Exclua um para salvar outro.`)
  return {...prefs, entries: [...prefs.entries, entryOf(layout)]}
}
// Grava a composição e ativa no mesmo documento. Modelo de fábrica, layout em uso no outro contexto
// e "Salvar como" sempre viram um layout novo.
export function saveLayout(prefs, {context, layout, name, copy = false, newId}) {
  const current = findEntry(prefs, layout.id)
  const update = !copy && current?.status === 'ok' && !isShared(prefs, layout.id, context)
  const {summary: _summary, ...body} = layout
  if (update) {
    const wanted = cleanName(name) || current.name
    const others = {...prefs, entries: prefs.entries.filter(entry => entry !== current)}
    const next = {...body, name: uniqueName(others, wanted), revision: current.layout.revision + 1}
    const entries = prefs.entries.map(entry => (entry === current ? entryOf(next) : entry))
    return {prefs: setActive({...prefs, entries}, context, `layout:${layout.id}`), layout: next, copied: false}
  }
  const next = {...body, id: newId, name: uniqueName(prefs, name || layout.name), revision: 1}
  return {prefs: setActive(append(prefs, next), context, `layout:${newId}`), layout: next, copied: Boolean(current)}
}
export function duplicateLayout(prefs, id, newId) {
  const source = findEntry(prefs, id)?.layout
  if (!source) throw new Error('Layout não encontrado.')
  return append(prefs, {...source, id: newId, name: uniqueName(prefs, `${source.name} (cópia)`), revision: 1})
}
export function renameLayout(prefs, id, name) {
  const source = findEntry(prefs, id)
  if (!source?.layout) throw new Error('Layout não encontrado.')
  if (!cleanName(name)) throw new Error('Dê um nome ao layout.')
  const others = {...prefs, entries: prefs.entries.filter(entry => entry !== source)}
  const next = {...source.layout, name: uniqueName(others, name), revision: source.layout.revision + 1}
  return {...prefs, entries: prefs.entries.map(entry => (entry === source ? entryOf(next) : entry))}
}
export function deleteLayout(prefs, id) {
  const ref = `layout:${id}`
  const clear = value => (value === ref ? 'original' : value)
  return {
    ...prefs,
    active: {full: clear(prefs.active.full), window: clear(prefs.active.window)},
    entries: prefs.entries.filter(entry => entry.id !== id),
  }
}
