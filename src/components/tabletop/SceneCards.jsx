import {useState} from 'react'
import {Folder, FolderOpen, FolderPlus, GripVertical, Image, PenLine, Play, Plus, Trash2} from 'lucide-react'
import {MAX_FOLDER_DEPTH, cleanFolderName, folderSceneCount, folderTree} from '../../lib/tabletop-folders'
import {SCENE_DRAG, dropOrder, orderedScenes} from '../../lib/scene-director'
import PrivateImage from '../PrivateImage'

export function SceneCover({scene, asset, onView, mediaScope}) {
  const Tag = onView ? 'button' : 'div'
  return (
    <Tag
      className="tt-scene-cover"
      {...(onView ? {type: 'button', onClick: onView, title: 'Visualizar ' + scene.name} : {})}
    >
      <PrivateImage
        asset={asset}
        compact
        mediaScope={mediaScope}
        variant="cover"
        alt=""
        draggable={false}
        loading={onView ? 'lazy' : 'eager'}
        fallback={
          <span className="tt-scene-placeholder">
            <Image size={27} strokeWidth={1.25} aria-hidden="true" />
          </span>
        }
      />
      <strong>{scene?.name ?? 'Nenhuma cena ativa'}</strong>
    </Tag>
  )
}

function SceneCard({item, sceneId, assets, campaignId, busy, drag, onView, onActivate, onEdit, onDelete}) {
  const active = item.status === 'active'
  const mark = drag.over?.id === item.id ? ' drop-' + drag.over.side : ''
  return (
    <article
      className={
        'tt-scene-card' +
        (active ? ' is-active' : '') +
        (item.id === sceneId ? ' is-viewed' : '') +
        (drag.dragging === item.id ? ' is-dragging' : '') +
        mark
      }
      draggable={!busy && drag.enabled}
      onDragStart={event => drag.start(event, item)}
      onDragEnd={drag.end}
      onDragOver={event => drag.overCard(event, item)}
      onDrop={event => drag.dropCard(event, item)}
    >
      <SceneCover
        mediaScope={'campaign:' + campaignId + ':scene:' + item.id}
        scene={item}
        asset={assets[item.cover_asset_id]}
        onView={() => onView(item.id)}
      />
      {active && <span className="tt-scene-stamp">Em cena</span>}
      {drag.enabled && <GripVertical className="tt-scene-grip" size={15} aria-hidden="true" />}
      <div className="tt-scene-actions">
        {active ? (
          <span className="tt-scene-active">Cena atual</span>
        ) : (
          <button
            className="tt-activate"
            type="button"
            disabled={busy}
            title="Definir como cena atual para todos"
            aria-label={'Colocar ' + item.name + ' em cena'}
            onClick={() => onActivate(item)}
          >
            <Play size={12} aria-hidden="true" />
            <span className="tt-activate-label">Colocar em cena</span>
          </button>
        )}
        <div className="tt-scene-icons">
          <button
            type="button"
            title="Editar cena"
            aria-label={'Editar ' + item.name}
            disabled={busy}
            onClick={() => onEdit(item)}
          >
            <PenLine size={14} />
          </button>
          <button
            className="tt-scene-trash"
            type="button"
            title="Excluir cena"
            aria-label={'Excluir ' + item.name}
            disabled={busy}
            onClick={() => onDelete(item)}
          >
            <Trash2 size={15} />
          </button>
        </div>
      </div>
    </article>
  )
}

export function FolderNameForm({initial = '', label, busy, onSubmit, onCancel}) {
  const [name, setName] = useState(initial)
  const clean = cleanFolderName(name)
  return (
    <form
      className="tt-folder-form"
      onSubmit={event => {
        event.preventDefault()
        if (clean) onSubmit(clean)
      }}
    >
      <input
        autoFocus
        maxLength={80}
        value={name}
        aria-label={label}
        placeholder="Nome da pasta"
        onChange={event => setName(event.target.value)}
        onKeyDown={event => {
          if (event.key === 'Escape') onCancel()
        }}
      />
      <button type="submit" className="tt-folder-save" disabled={busy || !clean}>
        Salvar
      </button>
      <button type="button" className="tt-folder-cancel" onClick={onCancel}>
        Cancelar
      </button>
    </form>
  )
}

function FolderNode({
  node,
  depth,
  folders,
  busy,
  editing,
  setEditing,
  onCreateFolder,
  onRenameFolder,
  onDeleteFolder,
  renderScenes,
  drag,
}) {
  const {folder} = node
  const [open, setOpen] = useState(false)
  const count = folderSceneCount(node)
  const key = folder.id
  return (
    <section className={'tt-folder' + (open ? ' is-open' : '')} style={{'--tt-folder-depth': depth}}>
      <div
        className={'tt-folder-tab' + (drag.over?.folder === folder.id ? ' is-target' : '')}
        onDragOver={event => drag.overFolder(event, folder.id)}
        onDragLeave={() => drag.leaveFolder(folder.id)}
        onDrop={event => drag.dropFolder(event, folder.id)}
      >
        <button
          type="button"
          className="tt-folder-toggle"
          aria-expanded={open}
          onClick={() => setOpen(value => !value)}
          title={open ? 'Fechar pasta' : 'Abrir pasta'}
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
              disabled={busy}
              onClick={() => {
                setOpen(true)
                setEditing({kind: 'create', parent: key})
              }}
            >
              <FolderPlus size={14} />
            </button>
          )}
          <button
            type="button"
            title="Renomear pasta"
            aria-label={'Renomear ' + folder.name}
            disabled={busy}
            onClick={() => setEditing({kind: 'rename', id: key})}
          >
            <PenLine size={13} />
          </button>
          <button
            type="button"
            className="tt-scene-trash"
            title="Excluir pasta"
            aria-label={'Excluir pasta ' + folder.name}
            disabled={busy}
            onClick={() => setEditing({kind: 'delete', id: key})}
          >
            <Trash2 size={14} />
          </button>
        </div>
      </div>
      {editing?.kind === 'rename' && editing.id === key && (
        <FolderNameForm
          initial={folder.name}
          label={'Novo nome de ' + folder.name}
          busy={busy}
          onCancel={() => setEditing(null)}
          onSubmit={async name => {
            if (await onRenameFolder(folder, name)) setEditing(null)
          }}
        />
      )}
      {editing?.kind === 'delete' && editing.id === key && (
        <div className="tt-folder-confirm" role="alert">
          <p>
            Excluir “{folder.name}”? {count ? 'Os mapas de dentro vão para “Soltos”. ' : ''}
            {node.children.length ? 'As subpastas sobem um nível.' : ''}
          </p>
          <div>
            <button type="button" className="tt-folder-cancel" onClick={() => setEditing(null)}>
              Cancelar
            </button>
            <button
              type="button"
              className="tt-folder-delete"
              disabled={busy}
              onClick={async () => {
                if (await onDeleteFolder(folder)) setEditing(null)
              }}
            >
              Excluir pasta
            </button>
          </div>
        </div>
      )}
      {open && (
        <div className="tt-folder-body">
          {editing?.kind === 'create' && editing.parent === key && (
            <FolderNameForm
              label={'Nome da subpasta em ' + folder.name}
              busy={busy}
              onCancel={() => setEditing(null)}
              onSubmit={async name => {
                if (await onCreateFolder(name, key)) setEditing(null)
              }}
            />
          )}
          {node.children.map(child => (
            <FolderNode
              key={child.folder.id}
              node={child}
              depth={depth + 1}
              folders={folders}
              busy={busy}
              editing={editing}
              setEditing={setEditing}
              onCreateFolder={onCreateFolder}
              onRenameFolder={onRenameFolder}
              onDeleteFolder={onDeleteFolder}
              renderScenes={renderScenes}
              drag={drag}
            />
          ))}
          {renderScenes(node.scenes)}
          {!node.scenes.length && !node.children.length && <p className="tt-folder-empty">Pasta vazia.</p>}
        </div>
      )}
    </section>
  )
}

export function SceneList({
  scenes,
  sceneId,
  assets,
  campaignId,
  busy,
  folders = null,
  onView,
  onActivate,
  onEdit,
  onDelete,
  onOrder,
  onCreate,
  onCreateFolder,
  onRenameFolder,
  onDeleteFolder,
  onMoveScene,
}) {
  const [editing, setEditing] = useState(null)
  const [dragging, setDragging] = useState(''),
    [over, setOver] = useState(null)
  const foldersReady = Array.isArray(folders) && Boolean(onCreateFolder)
  const {roots, loose} = folderTree(foldersReady ? folders : [], scenes)
  const order = orderedScenes(scenes).map(item => item.id)
  const known = new Set((foldersReady ? folders : []).map(folder => folder.id))
  const folderOf = item => (item?.folder_id && known.has(item.folder_id) ? item.folder_id : null)
  const reset = () => {
    setDragging('')
    setOver(null)
  }
  const carrying = event => Boolean(dragging) && Array.from(event.dataTransfer?.types ?? []).includes(SCENE_DRAG)
  const drag = {
    enabled: Boolean(onOrder || onMoveScene),
    dragging,
    over,
    start(event, item) {
      event.dataTransfer.setData(SCENE_DRAG, item.id)
      event.dataTransfer.setData('text/plain', item.name)
      event.dataTransfer.effectAllowed = 'move'
      setDragging(item.id)
    },
    end: reset,
    overCard(event, item) {
      if (!carrying(event) || item.id === dragging) return
      event.preventDefault()
      const box = event.currentTarget.getBoundingClientRect()
      const side = event.clientX > box.left + box.width / 2 ? 'after' : 'before'
      if (over?.id !== item.id || over.side !== side) setOver({id: item.id, side})
    },
    async dropCard(event, item) {
      if (!carrying(event)) return
      event.preventDefault()
      const moved = scenes.find(scene => scene.id === dragging),
        side = over?.side ?? 'before'
      reset()
      if (!moved || moved.id === item.id) return
      if (onMoveScene && folderOf(moved) !== folderOf(item)) await onMoveScene(moved, folderOf(item))
      const next = dropOrder(order, moved.id, item.id, side === 'after')
      if (next && onOrder) await onOrder(next)
    },
    overFolder(event, folderId) {
      if (!carrying(event) || !onMoveScene) return
      event.preventDefault()
      if (over?.folder !== folderId) setOver({folder: folderId})
    },
    leaveFolder(folderId) {
      if (over?.folder === folderId) setOver(null)
    },
    async dropFolder(event, folderId) {
      if (!carrying(event) || !onMoveScene) return
      event.preventDefault()
      const moved = scenes.find(scene => scene.id === dragging)
      reset()
      if (moved && folderOf(moved) !== folderId) await onMoveScene(moved, folderId)
    },
  }
  const renderScenes = group =>
    group.length > 0 && (
      <div className="tt-scene-list">
        {group.map(item => (
          <SceneCard
            key={item.id}
            item={item}
            sceneId={sceneId}
            assets={assets}
            campaignId={campaignId}
            busy={busy}
            drag={drag}
            onView={onView}
            onActivate={onActivate}
            onEdit={onEdit}
            onDelete={onDelete}
          />
        ))}
      </div>
    )
  return (
    <>
      <div className="tt-scene-heading">
        <h2>Cenas</h2>
        {foldersReady && (
          <button
            type="button"
            className="tt-new-folder"
            disabled={busy}
            title="Nova pasta"
            onClick={() => setEditing({kind: 'create', parent: null})}
          >
            <FolderPlus size={15} /> Pasta
          </button>
        )}
        <button type="button" className="tt-new-scene" disabled={busy} onClick={onCreate}>
          <Plus size={15} /> Nova cena
        </button>
      </div>
      {drag.enabled && scenes.length > 1 && (
        <p className="tt-scene-drag-tip">Arraste um mapa para reordenar ou solte numa pasta para guardar.</p>
      )}
      {editing?.kind === 'create' && editing.parent === null && (
        <FolderNameForm
          label="Nome da nova pasta"
          busy={busy}
          onCancel={() => setEditing(null)}
          onSubmit={async name => {
            if (await onCreateFolder(name, null)) setEditing(null)
          }}
        />
      )}
      {roots.map(node => (
        <FolderNode
          key={node.folder.id}
          node={node}
          depth={1}
          folders={folders}
          busy={busy}
          editing={editing}
          setEditing={setEditing}
          onCreateFolder={onCreateFolder}
          onRenameFolder={onRenameFolder}
          onDeleteFolder={onDeleteFolder}
          renderScenes={renderScenes}
          drag={drag}
        />
      ))}
      {roots.length > 0 && (
        <h3
          className={'tt-folder-loose' + (over?.folder === null ? ' is-target' : '')}
          onDragOver={event => drag.overFolder(event, null)}
          onDragLeave={() => drag.leaveFolder(null)}
          onDrop={event => drag.dropFolder(event, null)}
        >
          Soltos{dragging && ' · solte aqui para tirar da pasta'}
        </h3>
      )}
      {renderScenes(loose)}
      {!scenes.length && <p>Nenhuma cena cadastrada.</p>}
    </>
  )
}
