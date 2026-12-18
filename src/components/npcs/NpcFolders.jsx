import {useState} from 'react'
import {Folder, FolderInput, FolderOpen, FolderPlus, PenLine, Trash2} from 'lucide-react'
import {FolderNameForm} from '../tabletop/SceneCards'
import {MAX_FOLDER_DEPTH, folderOptions, folderSceneCount} from '../../lib/tabletop-folders.js'
import {NPC_DRAG, npcFolderTree} from '../../lib/npc-folders.js'
import '../tabletop/tabletop-tools.css'
import './npc-folders.css'

function FolderNode({node, depth, store, editing, setEditing, drag, wrap}) {
  const {folder} = node
  const [open, setOpen] = useState(true)
  const count = folderSceneCount(node)
  const editingThis = editing?.id === folder.id ? editing.kind : ''
  return (
    <section
      className={'tt-folder' + (drag.over === folder.id ? ' is-target' : '')}
      aria-label={'Pasta ' + folder.name}
      {...drag.zone(folder.id)}
    >
      <div className="tt-folder-tab">
        <button
          type="button"
          className="tt-folder-toggle"
          aria-expanded={open}
          title={open ? 'Fechar pasta' : 'Abrir pasta'}
          onClick={() => setOpen(value => !value)}
        >
          {open ? <FolderOpen size={16} aria-hidden="true" /> : <Folder size={16} aria-hidden="true" />}
          <strong>{folder.name}</strong>
          <span className="tt-folder-count">{count}</span>
        </button>
        <div className="tt-folder-tools">
          {depth < MAX_FOLDER_DEPTH && (
            <button
              type="button"
              title="Nova subpasta"
              aria-label={'Nova subpasta em ' + folder.name}
              disabled={store.busy}
              onClick={() => {
                setOpen(true)
                setEditing({kind: 'create', id: folder.id})
              }}
            >
              <FolderPlus size={14} />
            </button>
          )}
          <button
            type="button"
            title="Renomear pasta"
            aria-label={'Renomear ' + folder.name}
            disabled={store.busy}
            onClick={() => setEditing({kind: 'rename', id: folder.id})}
          >
            <PenLine size={13} />
          </button>
          <button
            type="button"
            className="tt-scene-trash"
            title="Excluir pasta"
            aria-label={'Excluir pasta ' + folder.name}
            disabled={store.busy}
            onClick={() => setEditing({kind: 'delete', id: folder.id})}
          >
            <Trash2 size={14} />
          </button>
        </div>
      </div>
      {editingThis === 'rename' && (
        <FolderNameForm
          initial={folder.name}
          label={'Novo nome de ' + folder.name}
          busy={store.busy}
          onCancel={() => setEditing(null)}
          onSubmit={async name => {
            if (await store.rename(folder, name)) setEditing(null)
          }}
        />
      )}
      {editingThis === 'delete' && (
        <div className="tt-folder-confirm" role="alert">
          <p>
            Excluir “{folder.name}”? Nenhum NPC é apagado.{' '}
            {node.scenes.length ? 'Os NPCs desta pasta vão para “Soltos”. ' : ''}
            {node.children.length ? 'As subpastas viram pastas principais.' : ''}
          </p>
          <div>
            <button type="button" className="tt-folder-cancel" onClick={() => setEditing(null)}>
              Cancelar
            </button>
            <button
              type="button"
              className="tt-folder-delete"
              disabled={store.busy}
              onClick={async () => {
                if (await store.remove(folder)) setEditing(null)
              }}
            >
              Excluir pasta
            </button>
          </div>
        </div>
      )}
      {open && (
        <div className="tt-folder-body">
          {editingThis === 'create' && (
            <FolderNameForm
              label={'Nome da subpasta em ' + folder.name}
              busy={store.busy}
              onCancel={() => setEditing(null)}
              onSubmit={async name => {
                if (await store.create(folder.kind, name, folder.id)) setEditing(null)
              }}
            />
          )}
          {node.children.map(child => (
            <FolderNode
              key={child.folder.id}
              node={child}
              depth={depth + 1}
              store={store}
              editing={editing}
              setEditing={setEditing}
              drag={drag}
              wrap={wrap}
            />
          ))}
          {node.scenes.length > 0 && <div className="cast-list npc-folder-list">{node.scenes.map(wrap)}</div>}
          {!node.scenes.length && !node.children.length && (
            <p className="tt-folder-empty">Pasta vazia. Arraste um NPC para cá.</p>
          )}
        </div>
      )}
    </section>
  )
}

/** Uma coluna de NPCs (com ou sem ficha) e as pastas só dela. `head` recebe o botão de nova pasta. */
export default function NpcFolders({kind, store, entries, renderCard, head, listClass, empty}) {
  const [editing, setEditing] = useState(null),
    [dragging, setDragging] = useState(null),
    [over, setOver] = useState(null)
  const folders = store.folders.filter(folder => folder.kind === kind)
  const {roots, loose} = npcFolderTree(folders, store.items, entries)
  const options = folderOptions(folders)
  const canMove = store.ready && options.length > 0
  const reset = () => {
    setDragging(null)
    setOver(null)
  }
  const drag = {
    over,
    // A pasta mais interna sob o cursor recebe o NPC; 'loose' tira da pasta.
    zone: target => ({
      onDragOver(event) {
        if (!dragging) return
        event.preventDefault()
        event.stopPropagation()
        if (over !== target) setOver(target)
      },
      onDragLeave(event) {
        if (!event.currentTarget.contains(event.relatedTarget)) setOver(value => (value === target ? null : value))
      },
      onDrop(event) {
        if (!dragging) return
        event.preventDefault()
        event.stopPropagation()
        const moved = dragging
        reset()
        void store.move(moved, target === 'loose' ? null : target)
      },
    }),
  }
  const wrap = entry => (
    <div
      key={entry.kind + entry.id}
      className={'npc-drag' + (dragging?.id === entry.id ? ' is-dragging' : '') + (canMove ? ' can-move' : '')}
      draggable={canMove && !store.busy}
      onDragStart={event => {
        event.dataTransfer.setData(NPC_DRAG, entry.id)
        event.dataTransfer.effectAllowed = 'move'
        setDragging(entry)
      }}
      onDragEnd={reset}
    >
      {renderCard(entry)}
      {canMove && (
        <label className="npc-folder-pick" title="Mover para pasta">
          <FolderInput size={13} aria-hidden="true" />
          <select
            aria-label={'Pasta de ' + entry.name}
            disabled={store.busy}
            value={entry.folder_id ?? ''}
            onChange={event => void store.move(entry, event.target.value || null)}
          >
            <option value="">Soltos</option>
            {options.map(option => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
      )}
    </div>
  )
  return (
    <>
      {head(
        store.ready && (
          <button
            type="button"
            className="tt-new-folder"
            disabled={store.busy}
            onClick={() => setEditing({kind: 'create', id: null})}
          >
            <FolderPlus size={15} aria-hidden="true" /> Nova pasta
          </button>
        )
      )}
      {editing?.kind === 'create' && editing.id === null && (
        <FolderNameForm
          label="Nome da nova pasta"
          busy={store.busy}
          onCancel={() => setEditing(null)}
          onSubmit={async name => {
            if (await store.create(kind, name, null)) setEditing(null)
          }}
        />
      )}
      {roots.length > 0 && (
        <div className="npc-folders">
          {roots.map(node => (
            <FolderNode
              key={node.folder.id}
              node={node}
              depth={1}
              store={store}
              editing={editing}
              setEditing={setEditing}
              drag={drag}
              wrap={wrap}
            />
          ))}
        </div>
      )}
      <div className={'npc-loose' + (over === 'loose' ? ' is-target' : '')} {...drag.zone('loose')}>
        {roots.length > 0 && (loose.length > 0 || dragging) && (
          <h3 className="tt-folder-loose">Soltos{dragging && ' · solte aqui para tirar da pasta'}</h3>
        )}
        <div className={listClass}>
          {loose.map(wrap)}
          {!entries.length && empty}
        </div>
      </div>
    </>
  )
}
