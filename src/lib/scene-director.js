// Página de cenas do mestre: regras de arrastar e soltar, sem rede.
import {MAX_FOLDER_DEPTH, folderDepth} from './tabletop-folders.js'

export const SCENE_DRAG = 'application/x-mesa-scene'
export const FOLDER_DRAG = 'application/x-mesa-folder'
export const CAST_DRAG = 'application/x-mesa-cast'

export const orderedScenes = rows =>
  [...rows].sort(
    (a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || new Date(b.created_at ?? 0) - new Date(a.created_at ?? 0)
  )

/** Cenas mostradas no quadro: todas, as soltas ou as de uma pasta (só as diretas). */
export function scenesInView(scenes, folders, view) {
  const known = new Set((folders ?? []).map(folder => folder.id))
  const list = orderedScenes(scenes)
  if (view === 'all') return list
  if (view === 'loose') return list.filter(scene => !scene.folder_id || !known.has(scene.folder_id))
  return list.filter(scene => scene.folder_id === view)
}

/** Nova ordem dos ids ao soltar `dragId` antes (ou depois) de `targetId`. Null se nada muda. */
export function dropOrder(ids, dragId, targetId, after = false) {
  if (dragId === targetId || !ids.includes(targetId)) return null
  const rest = ids.filter(id => id !== dragId)
  const at = rest.indexOf(targetId) + (after ? 1 : 0)
  rest.splice(at, 0, dragId)
  return rest.join() === ids.join() ? null : rest
}

/** Altura da subárvore (1 = pasta sem filhas). */
function subtreeHeight(folders, folderId, seen = new Set()) {
  if (seen.has(folderId)) return 0
  seen.add(folderId)
  const children = folders.filter(folder => folder.parent_id === folderId)
  return 1 + children.reduce((top, child) => Math.max(top, subtreeHeight(folders, child.id, seen)), 0)
}

/** A pasta `dragId` pode entrar em `targetId` (null = raiz)? Respeita ciclos e o limite de níveis. */
export function canNestFolder(folders = [], dragId, targetId) {
  if (!dragId || dragId === targetId) return false
  const byId = new Map(folders.map(folder => [folder.id, folder]))
  const dragged = byId.get(dragId)
  if (!dragged) return false
  if ((dragged.parent_id ?? null) === (targetId ?? null)) return false
  let cursor = targetId ? byId.get(targetId) : null
  const seen = new Set()
  while (cursor && !seen.has(cursor.id)) {
    if (cursor.id === dragId) return false
    seen.add(cursor.id)
    cursor = cursor.parent_id ? byId.get(cursor.parent_id) : null
  }
  const base = targetId ? folderDepth(folders, targetId) : 0
  return base + subtreeHeight(folders, dragId) <= MAX_FOLDER_DEPTH
}

/** Caminho legível de uma pasta: "Ordem › Andar 2". */
export function folderPath(folders = [], folderId) {
  const byId = new Map(folders.map(folder => [folder.id, folder]))
  const names = []
  const seen = new Set()
  let cursor = byId.get(folderId)
  while (cursor && !seen.has(cursor.id)) {
    seen.add(cursor.id)
    names.unshift(cursor.name)
    cursor = cursor.parent_id ? byId.get(cursor.parent_id) : null
  }
  return names.join(' › ')
}

export const castKind = {
  player_character: 'player',
  npc: 'npc',
  narrative: 'npc',
  creature: 'creature',
  other: 'creature',
}

/** Junta fichas da campanha e NPCs narrativos numa lista única para o elenco. */
export function castCandidates(roster = [], narrative = []) {
  return [
    ...roster.map(row => ({
      key: 'character:' + row.id,
      id: row.id,
      column: 'campaign_character_id',
      name: row.name,
      kind: castKind[row.kind] ?? 'creature',
    })),
    ...narrative.map(row => ({
      key: 'npc:' + row.id,
      id: row.id,
      column: 'narrative_npc_id',
      name: row.name,
      kind: 'npc',
      portrait: row.token_asset_id ?? row.portrait_asset_id ?? null,
    })),
  ].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
}

/** Posições livres perto do centro para `count` tokens novos, longe dos que já estão no mapa. */
export function castSlots(existing = [], count = 0, gap = 0.07) {
  const taken = existing.map(token => [Number(token.x ?? 0.5), Number(token.y ?? 0.5)])
  const free = []
  for (let ring = 0; free.length < count && ring < 12; ring += 1) {
    for (let dy = -ring; dy <= ring && free.length < count; dy += 1) {
      for (let dx = -ring; dx <= ring && free.length < count; dx += 1) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring) continue
        const x = Math.min(0.95, Math.max(0.05, 0.5 + dx * gap)),
          y = Math.min(0.95, Math.max(0.05, 0.5 + dy * gap))
        const clash = [...taken, ...free.map(slot => [slot.x, slot.y])].some(
          ([tx, ty]) => Math.abs(tx - x) < gap / 2 && Math.abs(ty - y) < gap / 2
        )
        if (!clash) free.push({x: Number(x.toFixed(4)), y: Number(y.toFixed(4))})
      }
    }
  }
  return free
}

export const castEntryKey = entry =>
  entry.narrative_npc_id ? 'npc:' + entry.narrative_npc_id : 'character:' + entry.campaign_character_id

export function initials(name = '') {
  const parts = String(name).trim().split(/\s+/).filter(Boolean)
  return ((parts[0]?.[0] ?? '?') + (parts.length > 1 ? parts.at(-1)[0] : '')).toUpperCase()
}

/** Agrupa candidatos pelas pastas de NPCs, na ordem da árvore do mestre. Quem não tem pasta fica em "Sem pasta", no fim. */
export function castByFolder(candidates = [], folders = [], items = []) {
  const folderOf = new Map(
    items.map(item => [
      item.campaign_character_id ? 'character:' + item.campaign_character_id : 'npc:' + item.narrative_npc_id,
      item.folder_id,
    ])
  )
  const known = new Map(folders.map(folder => [folder.id, folder]))
  const byFolder = new Map()
  for (const who of candidates) {
    const folderId = folderOf.get(who.key)
    const key = folderId && known.has(folderId) ? folderId : ''
    if (!byFolder.has(key)) byFolder.set(key, [])
    byFolder.get(key).push(who)
  }
  const groups = []
  const walk = (parentId, seen) => {
    const children = folders
      .filter(folder => (folder.parent_id ?? null) === parentId && !seen.has(folder.id))
      .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.name.localeCompare(b.name, 'pt-BR'))
    for (const folder of children) {
      seen.add(folder.id)
      if (byFolder.has(folder.id))
        groups.push({key: folder.id, label: folderPath(folders, folder.id), members: byFolder.get(folder.id)})
      walk(folder.id, seen)
    }
  }
  walk(null, new Set())
  // Pastas órfãs (pai apagado) ainda aparecem.
  for (const [key, members] of byFolder)
    if (key && !groups.some(group => group.key === key)) groups.push({key, label: folderPath(folders, key), members})
  if (byFolder.has('')) groups.push({key: '', label: groups.length ? 'Sem pasta' : '', members: byFolder.get('')})
  return groups
}
