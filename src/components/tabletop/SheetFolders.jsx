import {useState} from 'react'
import {useQuery} from '@tanstack/react-query'
import {ChevronRight, Folder, FolderOpen} from 'lucide-react'
import {campaignNpcFoldersQuery} from '../../lib/mesa-queries.js'
import {currentQueryIdentity, queryClient} from '../../lib/query-cache.js'
import {folderSceneCount} from '../../lib/tabletop-folders.js'
import {withMembers} from '../../lib/encounter-catalog.js'
import {creatureFoldersEnabled, npcFolderTree} from '../../lib/npc-folders.js'
import './sheet-folders.css'

const folderKinds = {npc: ['full', 'narrative'], creature: creatureFoldersEnabled ? ['creature'] : []}
// Trocar de aba não fecha as pastas que o mestre abriu.
const remembered = new Map()

/** Pastas da Central do Mestre: a mesma leitura em cache. Sem ela, a lista aparece sem pastas. */
export function useSheetFolders(client, campaignId) {
  const {data} = useQuery(campaignNpcFoldersQuery(client, currentQueryIdentity(), campaignId), queryClient)
  const [opened, setOpened] = useState(() => remembered.get(campaignId) ?? new Set())
  return {
    folders: data?.folders ?? [],
    links: data?.items ?? [],
    opened,
    toggle: id => {
      const next = new Set(opened)
      if (!next.delete(id)) next.add(id)
      remembered.set(campaignId, next)
      setOpened(next)
    },
  }
}

function SheetFolder({node, opened, toggle, children}) {
  const open = opened.has(node.folder.id)
  return (
    <section className="sheet-folder" aria-label={'Pasta ' + node.folder.name}>
      <button type="button" aria-expanded={open} onClick={() => toggle(node.folder.id)}>
        <ChevronRight className="sheet-folder-arrow" size={14} aria-hidden="true" />
        {open ? <FolderOpen size={16} aria-hidden="true" /> : <Folder size={16} aria-hidden="true" />}
        <strong>{node.folder.name}</strong>
        <span>{folderSceneCount(node)}</span>
      </button>
      {open && (
        <div>
          {node.children.map(child => (
            <SheetFolder key={child.folder.id} node={child} opened={opened} toggle={toggle}>
              {children}
            </SheetFolder>
          ))}
          {node.scenes.length > 0 && children(node.scenes)}
        </div>
      )}
    </section>
  )
}

/** `items` precisa de `id` (da ficha ou do NPC). `children` recebe uma lista de itens e a desenha. */
export default function SheetFolders({kind, items, shelf, children}) {
  const {roots, loose} = npcFolderTree(
    shelf.folders.filter(folder => folderKinds[kind]?.includes(folder.kind)),
    shelf.links,
    items
  )
  const nodes = withMembers(roots)
  return (
    <>
      {nodes.map(node => (
        <SheetFolder key={node.folder.id} node={node} opened={shelf.opened} toggle={shelf.toggle}>
          {children}
        </SheetFolder>
      ))}
      {nodes.length > 0 && loose.length > 0 && <h5 className="sheet-folder-loose">Soltos</h5>}
      {loose.length > 0 && children(loose)}
    </>
  )
}
