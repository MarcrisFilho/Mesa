import {useState} from 'react'
import {ChevronDown, ChevronUp, Folder, FolderOpen, FolderPlus, Image, PenLine, Plus, Trash2} from 'lucide-react'
import {
  MAX_FOLDER_DEPTH,
  cleanFolderName,
  folderOptions,
  folderSceneCount,
  folderTree,
} from '../../lib/tabletop-folders'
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

function SceneCard({
  item,
  group,
  index,
  sceneId,
  assets,
  campaignId,
  busy,
  folders,
  onView,
  onActivate,
  onEdit,
  onDelete,
  onReorder,
  onMove,
}) {
  const active = item.status === 'active'
  return (
    <article className={'tt-scene-card' + (active ? ' is-active' : '') + (item.id === sceneId ? ' is-viewed' : '')}>
      <SceneCover
        mediaScope={'campaign:' + campaignId + ':scene:' + item.id}
        scene={item}
        asset={assets[item.cover_asset_id]}
        onView={() => onView(item.id)}
      />
      <div className="tt-scene-actions">
        {active ? (
          <span className="tt-scene-active">Cena atual</span>
        ) : (
          <button className="tt-activate" type="button" disabled={busy} onClick={() => onActivate(item)}>
            Definir como atual
          </button>
        )}
        <div className="tt-scene-icons">
          <button
            type="button"
            title="Subir cena"
            aria-label={'Subir ' + item.name}
            disabled={busy || index === 0}
            onClick={() => onReorder(item, group[index - 1])}
          >
            <ChevronUp size={15} />
          </button>
          <button
            type="button"
            title="Descer cena"
            aria-label={'Descer ' + item.name}
            disabled={busy || index === group.length - 1}
            onClick={() => onReorder(item, group[index + 1])}
          >
            <ChevronDown size={15} />
          </button>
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
        {folders && folders.length > 0 && onMove && (
          <label className="tt-scene-folder-pick">
            <span>Pasta</span>
            <select
              value={item.folder_id && folders.some(folder => folder.id === item.folder_id) ? item.folder_id : ''}
              disabled={busy}
              aria-label={'Pasta de ' + item.name}
              onChange={event => onMove(item, event.target.value || null)}
            >
              <option value="">Soltos</option>
              {folderOptions(folders).map(option => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
    </article>
  )
}

function FolderNameForm({initial = '', label, busy, onSubmit, onCancel}) {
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
}) {
  const {folder} = node
  const [open, setOpen] = useState(true)
  const count = folderSceneCount(node)
  const key = folder.id
  return (
    <section className={'tt-folder' + (open ? ' is-open' : '')} style={{'--tt-folder-depth': depth}}>
      <div className="tt-folder-tab">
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
  onReorder,
  onCreate,
  onCreateFolder,
  onRenameFolder,
  onDeleteFolder,
  onMoveScene,
}) {
  const [editing, setEditing] = useState(null)
  const foldersReady = Array.isArray(folders) && Boolean(onCreateFolder)
  const {roots, loose} = folderTree(foldersReady ? folders : [], scenes)
  const renderScenes = group =>
    group.length > 0 && (
      <div className="tt-scene-list">
        {group.map((item, index) => (
          <SceneCard
            key={item.id}
            item={item}
            group={group}
            index={index}
            sceneId={sceneId}
            assets={assets}
            campaignId={campaignId}
            busy={busy}
            folders={foldersReady ? folders : null}
            onView={onView}
            onActivate={onActivate}
            onEdit={onEdit}
            onDelete={onDelete}
            onReorder={onReorder}
            onMove={onMoveScene}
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
        />
      ))}
      {roots.length > 0 && loose.length > 0 && <h3 className="tt-folder-loose">Soltos</h3>}
      {renderScenes(loose)}
      {!scenes.length && <p>Nenhuma cena cadastrada.</p>}
    </>
  )
}
