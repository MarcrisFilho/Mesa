// Pastas de NPCs e criaturas: regras puras, sem rede. A árvore é a mesma das pastas de mapas.
import {folderTree} from './tabletop-folders.js'

export const NPC_DRAG = 'application/x-mesa-npc'
// Pastas de criaturas dependem da migração 20270103120000_creature_folders.
export const creatureFoldersEnabled = import.meta.env?.VITE_PASTAS_CRIATURAS === 'true'
export const npcItemColumn = kind => (kind === 'narrative' ? 'narrative_npc_id' : 'campaign_character_id')

/** Junta cada NPC à sua pasta e monta a árvore. NPC sem vínculo vai para "Soltos". */
export function npcFolderTree(folders = [], items = [], entries = []) {
  const folderByNpc = new Map(items.map(item => [item.campaign_character_id ?? item.narrative_npc_id, item.folder_id]))
  return folderTree(
    folders,
    entries.map(entry => ({...entry, folder_id: folderByNpc.get(entry.id) ?? null}))
  )
}
