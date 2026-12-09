// Pastas de cenas do mestre: funções puras, sem rede.

export const MAX_FOLDER_DEPTH = 3

const byOrder = (a, b) =>
  (a.sort_order ?? 0) - (b.sort_order ?? 0) || String(a.name).localeCompare(String(b.name), 'pt-BR')

/** Monta a árvore de pastas com as cenas de cada uma. Cena sem pasta (ou com pasta sumida) vai para "Soltos". */
export function folderTree(folders = [], scenes = []) {
  const known = new Map(folders.map(folder => [folder.id, folder]))
  const nodes = new Map(folders.map(folder => [folder.id, {folder, children: [], scenes: []}]))
  const roots = []
  for (const folder of [...folders].sort(byOrder)) {
    const node = nodes.get(folder.id)
    const parent = folder.parent_id && nodes.get(folder.parent_id)
    if (parent && parent !== node) parent.children.push(node)
    else roots.push(node)
  }
  const loose = []
  for (const scene of scenes) {
    const node = scene.folder_id && known.has(scene.folder_id) ? nodes.get(scene.folder_id) : null
    if (node) node.scenes.push(scene)
    else loose.push(scene)
  }
  return {roots, loose}
}

/** Nível da pasta (1 = raiz). Para em ciclos ou dados quebrados. */
export function folderDepth(folders = [], folderId) {
  const known = new Map(folders.map(folder => [folder.id, folder]))
  let depth = 0,
    cursor = known.get(folderId)
  const seen = new Set()
  while (cursor && !seen.has(cursor.id)) {
    seen.add(cursor.id)
    depth++
    cursor = cursor.parent_id ? known.get(cursor.parent_id) : null
  }
  return depth
}

/** Lista plana para um <select>: "Ordem › Andar 2 › Enfermaria". */
export function folderOptions(folders = []) {
  const {roots} = folderTree(folders, [])
  const options = []
  const walk = (nodes, path) => {
    for (const node of nodes) {
      const label = [...path, node.folder.name]
      options.push({id: node.folder.id, label: label.join(' › '), depth: label.length})
      walk(node.children, label)
    }
  }
  walk(roots, [])
  return options
}

/** Quantas cenas existem dentro da pasta, contando as subpastas. */
export function folderSceneCount(node) {
  return node.scenes.length + node.children.reduce((total, child) => total + folderSceneCount(child), 0)
}

export function cleanFolderName(value) {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80)
}
