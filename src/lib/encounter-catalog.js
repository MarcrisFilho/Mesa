// Fichas do combate nas pastas do mestre: regras puras, sem rede.
import {npcFolderTree} from './npc-folders.js'
import {folderOptions, folderSceneCount} from './tabletop-folders.js'

const folderKind = {npc: 'full', creature: 'creature'}

/** Tira as pastas sem nenhuma ficha: aqui elas só atrapalhariam a procura. */
export const withMembers = nodes =>
  nodes.filter(node => folderSceneCount(node) > 0).map(node => ({...node, children: withMembers(node.children)}))

/** Separa as fichas por tipo e coloca NPCs e criaturas nas próprias pastas. */
export function catalogSections(items = [], folders = [], links = []) {
  return ['player_character', 'npc', 'creature']
    .map(kind => {
      const {roots, loose} = npcFolderTree(
        folders.filter(folder => folder.kind === folderKind[kind]),
        links,
        items.filter(item => item.kind === kind)
      )
      return {kind, roots: withMembers(roots), loose}
    })
    .filter(section => section.roots.length || section.loose.length)
}

/** Caminho da pasta de cada ficha, para os resultados da busca. */
export function catalogFolderPaths(folders = [], links = []) {
  const labels = new Map(folderOptions(folders).map(option => [option.id, option.label]))
  return new Map(
    links
      .filter(link => link.campaign_character_id && labels.has(link.folder_id))
      .map(link => [link.campaign_character_id, labels.get(link.folder_id)])
  )
}
