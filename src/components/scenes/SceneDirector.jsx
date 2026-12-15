import {useCallback, useEffect, useMemo, useRef, useState} from 'react'
import {useQuery} from '@tanstack/react-query'
import {Link} from 'react-router-dom'
import {
  ArrowDown,
  ArrowUp,
  Clapperboard,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  GripVertical,
  Image as ImageIcon,
  Layers3,
  Map as MapIcon,
  PenLine,
  Plus,
  Search,
  Trash2,
  UserPlus,
  UsersRound,
  X,
} from 'lucide-react'
import PrivateImage from '../PrivateImage'
import ImageUploadEditor from '../ImageUploadEditor'
import {useAuth} from '../../context/AuthContext'
import {errorMessage} from '../../lib/utils'
import {assetsById, campaignMediaScope, peekAssetById} from '../../lib/private-image-cache'
import {campaignRosterSummaryQuery, narrativeNpcsQuery} from '../../lib/mesa-queries'
import {MAX_FOLDER_DEPTH, cleanFolderName, folderDepth, folderOptions, folderTree} from '../../lib/tabletop-folders'
import {requestSceneImageCleanup, saveTabletopRow} from '../../lib/tabletop-scene-sync'
import {uploadPrivateAsset} from '../../lib/image-upload.js'
import {prepareTabletopMap} from '../../lib/tabletop-map'
import {currentQueryIdentity} from '../../lib/query-cache'
import {
  CAST_DRAG,
  FOLDER_DRAG,
  SCENE_DRAG,
  canNestFolder,
  castCandidates,
  castEntryKey,
  castSlots,
  dropOrder,
  folderPath,
  initials,
  orderedScenes,
  scenesInView,
} from '../../lib/scene-director'
import './scene-director.css'

const result = async promise => {
  const {data, error} = await promise
  if (error) throw error
  return data
}
const sceneFields = 'id,campaign_id,name,status,folder_id,sort_order,cover_asset_id,map_asset_id,revision,created_at'
const CAST_TOKEN_COLUMNS = 'id,campaign_character_id,narrative_npc_id,revision,x,y'
const kindLabel = {player: 'Jogadores', npc: 'NPCs', creature: 'Criaturas'}
const hasType = (event, type) => Array.from(event.dataTransfer?.types ?? []).includes(type)

function InlineName({initial = '', placeholder, label, onSubmit, onCancel, busy}) {
  const [value, setValue] = useState(initial)
  const clean = cleanFolderName(value)
  return (
    <form
      className="sd-inline"
      onSubmit={event => {
        event.preventDefault()
        if (clean) onSubmit(clean)
      }}
    >
      <input
        autoFocus
        aria-label={label}
        maxLength={80}
        placeholder={placeholder}
        value={value}
        onChange={event => setValue(event.target.value)}
        onKeyDown={event => {
          if (event.key === 'Escape') onCancel()
        }}
      />
      <button type="submit" disabled={busy || !clean}>
        Salvar
      </button>
      <button type="button" className="sd-ghost" onClick={onCancel} aria-label="Cancelar">
        <X size={14} />
      </button>
    </form>
  )
}

export default function SceneDirector({client, scope, campaignId, archived = false, onNotice}) {
  const {user} = useAuth()
  const [scenes, setScenes] = useState([]),
    [folders, setFolders] = useState(null),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  const [view, setView] = useState('all'),
    [selectedId, setSelectedId] = useState(''),
    [search, setSearch] = useState(''),
    [editing, setEditing] = useState(null),
    [covers, setCovers] = useState({})
  // Capa e mapa opcionais da nova cena, já enquadrados e comprimidos no navegador.
  const [newCover, setNewCover] = useState(null),
    [newMap, setNewMap] = useState(null),
    [localCovers, setLocalCovers] = useState({})
  const [drag, setDrag] = useState(null),
    [hover, setHover] = useState(null)
  // "Na cena" = os tokens de personagens e NPCs do mapa da cena: a mesma lista do painel do Tabletop.
  const [cast, setCast] = useState(null)
  const lock = useRef(false)
  const selectedRef = useRef('')
  selectedRef.current = selectedId

  const roster = useQuery({...campaignRosterSummaryQuery(client, scope, campaignId)})
  const narrative = useQuery({...narrativeNpcsQuery(client, scope, campaignId)})

  const load = useCallback(async () => {
    try {
      const [sceneRows, folderRows] = await Promise.all([
        result(client.from('tabletop_scenes').select(sceneFields).eq('campaign_id', campaignId).order('sort_order')),
        client
          .from('tabletop_scene_folders')
          .select('id,campaign_id,parent_id,name,sort_order')
          .eq('campaign_id', campaignId)
          .order('sort_order'),
      ])
      setScenes(orderedScenes(sceneRows ?? []))
      // Sem a migração das pastas, a página mostra só as cenas.
      setFolders(folderRows.error ? null : (folderRows.data ?? []))
      setError('')
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      setLoading(false)
    }
  }, [client, campaignId])
  useEffect(() => {
    void load()
  }, [load])

  const coverKey = [...new Set(scenes.map(scene => scene.cover_asset_id).filter(Boolean))].sort().join(',')
  useEffect(() => {
    if (!coverKey) return
    let alive = true
    const ids = coverKey.split(',')
    setCovers(current => ({
      ...Object.fromEntries(ids.map(assetId => [assetId, peekAssetById(user.id, assetId)])),
      ...current,
    }))
    for (let offset = 0; offset < ids.length; offset += 60)
      void assetsById(client, user.id, ids.slice(offset, offset + 60))
        .then(rows => {
          if (alive) setCovers(current => ({...current, ...rows}))
        })
        .catch(() => {})
    return () => {
      alive = false
    }
  }, [client, user.id, coverKey])

  const selected = scenes.find(scene => scene.id === selectedId) ?? null
  useEffect(() => {
    let alive = true
    setCast(null)
    if (!selectedId) return
    const readTokens = () =>
      client
        .from('tabletop_tokens')
        .select(CAST_TOKEN_COLUMNS)
        .eq('scene_id', selectedId)
        .then(({data, error: cause}) => {
          if (cause) throw cause
          return data ?? []
        })
    void (async () => {
      try {
        // Elencos montados antes da unificação viram tokens uma única vez.
        const {data: legacy} = await client.from('tabletop_scene_cast').select('id').eq('scene_id', selectedId)
        if (legacy?.length) {
          await result(client.rpc('bring_tabletop_scene_cast', {p_scene: selectedId}))
          await result(client.from('tabletop_scene_cast').delete().eq('scene_id', selectedId).select('id'))
        }
      } catch {
        // Sem a tabela antiga ou sem nada para converter: segue com os tokens.
      }
      try {
        const rows = await readTokens()
        if (alive) setCast(rows)
      } catch (cause) {
        if (alive) {
          setCast([])
          setError(errorMessage(cause))
        }
      }
    })()
    return () => {
      alive = false
    }
  }, [client, selectedId])

  async function run(operation, message) {
    if (lock.current) return false
    lock.current = true
    setBusy(true)
    setError('')
    try {
      await operation()
      if (message) onNotice?.(message)
      return true
    } catch (cause) {
      setError(errorMessage(cause))
      void load()
      return false
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  // Pastas
  const folderList = useMemo(() => folders ?? [], [folders])
  const tree = folderTree(folderList, scenes)
  const counts = useMemo(() => {
    const map = new Map()
    for (const scene of scenes) map.set(scene.folder_id ?? '', (map.get(scene.folder_id ?? '') ?? 0) + 1)
    return map
  }, [scenes])
  const looseCount = scenes.filter(scene => !scene.folder_id || !folderList.some(f => f.id === scene.folder_id)).length
  async function createFolder(name, parentId) {
    let created
    const ok = await run(
      async () => {
        const siblings = folderList.filter(folder => (folder.parent_id ?? null) === (parentId ?? null))
        created = await result(
          client
            .from('tabletop_scene_folders')
            .insert({
              campaign_id: campaignId,
              parent_id: parentId ?? null,
              name,
              sort_order: siblings.reduce((top, folder) => Math.max(top, folder.sort_order ?? 0), 0) + 1,
            })
            .select('id,campaign_id,parent_id,name,sort_order')
            .single()
        )
        setFolders(current => [...(current ?? []), created])
      },
      'Pasta “' + name + '” criada.'
    )
    if (ok) setEditing(null)
  }
  async function renameFolder(folder, name) {
    const ok = await run(async () => {
      const updated = await result(
        client
          .from('tabletop_scene_folders')
          .update({name})
          .eq('id', folder.id)
          .select('id,campaign_id,parent_id,name,sort_order')
          .single()
      )
      setFolders(current => (current ?? []).map(item => (item.id === updated.id ? updated : item)))
    })
    if (ok) setEditing(null)
  }
  async function deleteFolder(folder) {
    const ok = await run(async () => {
      await result(client.from('tabletop_scene_folders').delete().eq('id', folder.id).select('id'))
      setFolders(current =>
        (current ?? [])
          .filter(item => item.id !== folder.id)
          .map(item => (item.parent_id === folder.id ? {...item, parent_id: null} : item))
      )
      setScenes(current => current.map(scene => (scene.folder_id === folder.id ? {...scene, folder_id: null} : scene)))
      if (view === folder.id) setView('all')
    }, 'Pasta excluída. As cenas foram para “Soltas”.')
    if (ok) setEditing(null)
  }
  async function nestFolder(folderId, parentId) {
    if (!canNestFolder(folderList, folderId, parentId)) return
    const folder = folderList.find(item => item.id === folderId)
    const target = folderList.find(item => item.id === parentId)
    await run(
      async () => {
        const updated = await result(
          client
            .from('tabletop_scene_folders')
            .update({parent_id: parentId ?? null})
            .eq('id', folderId)
            .select('id,campaign_id,parent_id,name,sort_order')
            .single()
        )
        setFolders(current => (current ?? []).map(item => (item.id === updated.id ? updated : item)))
      },
      '“' + folder.name + '” foi para ' + (target ? '“' + target.name + '”.' : 'a raiz.')
    )
  }

  // Cenas
  async function moveScene(sceneId, folderId) {
    const scene = scenes.find(item => item.id === sceneId)
    if (!scene || (scene.folder_id ?? null) === (folderId ?? null)) return
    const target = folderList.find(folder => folder.id === folderId)
    setScenes(current => current.map(item => (item.id === sceneId ? {...item, folder_id: folderId ?? null} : item)))
    await run(
      async () => {
        const updated = await saveTabletopRow(client, 'tabletop_scenes', scene, {folder_id: folderId ?? null})
        setScenes(current => current.map(item => (item.id === updated.id ? {...item, ...updated} : item)))
      },
      '“' + scene.name + '” foi para ' + (target ? '“' + target.name + '”.' : '“Soltas”.')
    )
  }
  async function reorderScenes(ids) {
    const slots = orderedScenes(scenes.filter(scene => ids.includes(scene.id))).map(scene => scene.sort_order)
    const position = new Map(ids.map((sceneId, index) => [sceneId, slots[index]]))
    setScenes(current =>
      orderedScenes(
        current.map(scene => (position.has(scene.id) ? {...scene, sort_order: position.get(scene.id)} : scene))
      )
    )
    await run(async () => {
      await result(client.rpc('order_tabletop_scenes', {p_campaign: campaignId, p_scenes: ids}))
    })
  }
  // Mesmo fluxo do Tabletop: reserva em media_assets, envio ao Storage privado e descarte se algo falhar.
  async function storeSceneImage(prepared, slot, staged) {
    const {blob} = prepared
    const asset = await result(
      client
        .from('media_assets')
        .insert({campaign_id: campaignId, slot, visibility: 'private', mime_type: blob.type, byte_size: blob.size})
        .select('*')
        .single()
    )
    staged.push(asset.id)
    return uploadPrivateAsset(client, asset, prepared)
  }
  function closeNewScene() {
    setEditing(null)
    setNewCover(null)
    setNewMap(null)
  }
  async function createScene(name) {
    let created
    const cover = newCover,
      map = newMap
    const ok = await run(
      async () => {
        const staged = []
        try {
          const coverAsset = cover ? await storeSceneImage(cover, 'scene_cover', staged) : null
          let mapFields = {}
          if (map) {
            const {blob, width, height} = await prepareTabletopMap(map)
            const mapAsset = await storeSceneImage({blob}, 'image', staged)
            mapFields = {map_asset_id: mapAsset.id, width, height}
          }
          created = await result(
            client
              .from('tabletop_scenes')
              .insert({
                campaign_id: campaignId,
                name,
                cover_asset_id: coverAsset?.id ?? null,
                ...mapFields,
                ...(view !== 'all' && view !== 'loose' && folders ? {folder_id: view} : {}),
              })
              .select(sceneFields)
              .single()
          )
          if (coverAsset) {
            setCovers(current => ({...current, [coverAsset.id]: coverAsset}))
            setLocalCovers(current => ({...current, [coverAsset.id]: cover.blob}))
          }
        } catch (cause) {
          await Promise.allSettled(
            staged.map(assetId =>
              result(client.rpc('discard_tabletop_upload', {p_campaign: campaignId, p_asset: assetId}))
            )
          )
          if (staged.length)
            void requestSceneImageCleanup(client, scope, {
              isCurrent: () => currentQueryIdentity() === scope,
              rescan: true,
            }).catch(() => {})
          throw cause
        }
        setScenes(current => orderedScenes([...current, created]))
        setSelectedId(created.id)
      },
      'Cena “' + name + '” criada.' + (map ? '' : ' Adicione o mapa no Tabletop.')
    )
    if (ok) closeNewScene()
  }
  async function renameScene(scene, name) {
    const ok = await run(async () => {
      const updated = await saveTabletopRow(client, 'tabletop_scenes', scene, {name})
      setScenes(current => current.map(item => (item.id === updated.id ? {...item, ...updated} : item)))
    })
    if (ok) setEditing(null)
  }
  async function activate(scene) {
    if (scene.status === 'active') return
    await run(
      async () => {
        await result(client.rpc('activate_tabletop_scene', {p_scene: scene.id, p_revision: scene.revision}))
        await load()
      },
      '“' + scene.name + '” agora é a cena atual para todos.'
    )
  }

  // Elenco
  const candidates = useMemo(
    () => castCandidates(roster.data ?? [], narrative.data ?? []),
    [roster.data, narrative.data]
  )
  const linked = (cast ?? []).filter(token => token.campaign_character_id || token.narrative_npc_id)
  const castKeys = new Set(linked.map(castEntryKey))
  const castMembers = linked
    .map(entry => ({entry, who: candidates.find(item => item.key === castEntryKey(entry))}))
    .filter(item => item.who)
  const available = candidates.filter(item => !castKeys.has(item.key))
  async function addCast(keys) {
    if (!selected || cast === null) return
    const picks = keys.map(key => candidates.find(item => item.key === key)).filter(Boolean)
    const fresh = picks.filter(item => !castKeys.has(item.key))
    if (!fresh.length) return
    const npcs = new Map((narrative.data ?? []).map(row => [row.id, row]))
    const slots = castSlots(cast, fresh.length)
    const sceneAtStart = selected.id
    await run(async () => {
      const rows = await result(
        client
          .from('tabletop_tokens')
          .insert(
            fresh.map((item, index) => {
              const npc = item.column === 'narrative_npc_id' ? npcs.get(item.id) : null
              return {
                scene_id: sceneAtStart,
                [item.column]: item.id,
                display_name: item.name,
                ...(npc ? {image_asset_id: npc.token_asset_id ?? npc.portrait_asset_id ?? null} : {}),
                ...(slots[index] ?? {}),
              }
            })
          )
          .select(CAST_TOKEN_COLUMNS)
      )
      if (selectedRef.current === sceneAtStart) setCast(current => [...(current ?? []), ...(rows ?? [])])
    })
  }
  async function removeCast(key) {
    const entry = linked.find(item => castEntryKey(item) === key)
    if (!entry) return
    const sceneAtStart = selected?.id
    await run(async () => {
      const deleted = await result(
        client
          .from('tabletop_tokens')
          .delete()
          .eq('id', entry.id)
          .eq('revision', entry.revision)
          .select('id')
          .maybeSingle()
      )
      if (!deleted) throw new Error('O token mudou no Tabletop. Abra a cena de novo antes de tirar.')
      if (selectedRef.current === sceneAtStart) setCast(current => (current ?? []).filter(item => item.id !== entry.id))
    })
  }

  // Arrastar e soltar
  const startDrag = (event, kind, id) => {
    event.dataTransfer.setData(kind, id)
    event.dataTransfer.setData('text/plain', id)
    event.dataTransfer.effectAllowed = 'move'
    setDrag({kind, id})
  }
  const endDrag = () => {
    setDrag(null)
    setHover(null)
  }
  const folderDropProps = targetId => ({
    onDragOver: event => {
      const ok =
        (hasType(event, SCENE_DRAG) && folders) ||
        (hasType(event, FOLDER_DRAG) && drag && canNestFolder(folderList, drag.id, targetId))
      if (!ok) return
      event.preventDefault()
      event.dataTransfer.dropEffect = 'move'
      if (hover?.folder !== (targetId ?? 'root')) setHover({folder: targetId ?? 'root'})
    },
    onDragLeave: event => {
      if (!event.currentTarget.contains(event.relatedTarget)) setHover(null)
    },
    onDrop: event => {
      event.preventDefault()
      const sceneId = event.dataTransfer.getData(SCENE_DRAG)
      const folderId = event.dataTransfer.getData(FOLDER_DRAG)
      endDrag()
      if (sceneId) void moveScene(sceneId, targetId)
      else if (folderId) void nestFolder(folderId, targetId)
    },
  })

  const needle = search.trim().toLocaleLowerCase('pt-BR')
  const shown = scenesInView(scenes, folders ? folderList : [], view).filter(
    scene => !needle || scene.name.toLocaleLowerCase('pt-BR').includes(needle)
  )
  const shownIds = shown.map(scene => scene.id)
  const childFolders =
    view === 'all' || view === 'loose' || needle ? [] : folderList.filter(folder => folder.parent_id === view)
  const viewTitle =
    view === 'all' ? 'Todas as cenas' : view === 'loose' ? 'Cenas soltas' : folderPath(folderList, view) || 'Pasta'
  const viewFolder = folderList.find(folder => folder.id === view)

  function renderFolder(node, depth) {
    const {folder} = node
    const open = view === folder.id || node.children.some(child => child.folder.id === view)
    const isTarget = hover?.folder === folder.id
    return (
      <li key={folder.id}>
        {editing?.kind === 'rename-folder' && editing.id === folder.id ? (
          <InlineName
            initial={folder.name}
            label={'Novo nome de ' + folder.name}
            busy={busy}
            onCancel={() => setEditing(null)}
            onSubmit={name => renameFolder(folder, name)}
          />
        ) : (
          <div
            className={
              'sd-drawer' +
              (view === folder.id ? ' is-current' : '') +
              (isTarget ? ' is-target' : '') +
              (drag?.kind === FOLDER_DRAG && drag.id === folder.id ? ' is-dragging' : '')
            }
            style={{'--sd-depth': depth}}
            draggable={!busy}
            onDragStart={event => startDrag(event, FOLDER_DRAG, folder.id)}
            onDragEnd={endDrag}
            {...folderDropProps(folder.id)}
          >
            <button
              type="button"
              className="sd-drawer-main"
              onClick={() => setView(folder.id)}
              onDoubleClick={() => setEditing({kind: 'rename-folder', id: folder.id})}
              aria-current={view === folder.id ? 'true' : undefined}
            >
              {open ? <FolderOpen size={15} aria-hidden="true" /> : <Folder size={15} aria-hidden="true" />}
              <span>{folder.name}</span>
              <small>{counts.get(folder.id) ?? 0}</small>
            </button>
            <span className="sd-drawer-tools">
              {depth < MAX_FOLDER_DEPTH && (
                <button
                  type="button"
                  title="Nova subpasta"
                  aria-label={'Nova subpasta em ' + folder.name}
                  disabled={busy}
                  onClick={() => setEditing({kind: 'new-folder', parent: folder.id})}
                >
                  <FolderPlus size={13} />
                </button>
              )}
              <button
                type="button"
                title="Renomear"
                aria-label={'Renomear ' + folder.name}
                disabled={busy}
                onClick={() => setEditing({kind: 'rename-folder', id: folder.id})}
              >
                <PenLine size={12} />
              </button>
              <button
                type="button"
                className="sd-danger"
                title="Excluir pasta"
                aria-label={'Excluir pasta ' + folder.name}
                disabled={busy}
                onClick={() => setEditing({kind: 'delete-folder', id: folder.id})}
              >
                <Trash2 size={12} />
              </button>
            </span>
          </div>
        )}
        {editing?.kind === 'delete-folder' && editing.id === folder.id && (
          <div className="sd-confirm" role="alert">
            <p>Excluir “{folder.name}”? As cenas vão para “Soltas” e as subpastas sobem um nível.</p>
            <div>
              <button type="button" className="sd-ghost" onClick={() => setEditing(null)}>
                Cancelar
              </button>
              <button type="button" className="sd-danger-btn" disabled={busy} onClick={() => deleteFolder(folder)}>
                Excluir
              </button>
            </div>
          </div>
        )}
        {editing?.kind === 'new-folder' && editing.parent === folder.id && (
          <InlineName
            label={'Nome da subpasta em ' + folder.name}
            placeholder="Nome da subpasta"
            busy={busy}
            onCancel={() => setEditing(null)}
            onSubmit={name => createFolder(name, folder.id)}
          />
        )}
        {node.children.length > 0 && <ul>{node.children.map(child => renderFolder(child, depth + 1))}</ul>}
      </li>
    )
  }

  const castDropProps = target => ({
    onDragOver: event => {
      if (!hasType(event, CAST_DRAG) || !drag) return
      const inCast = castKeys.has(drag.id)
      if ((target === 'cast') === inCast) return
      event.preventDefault()
      event.dataTransfer.dropEffect = 'move'
      if (hover?.cast !== target) setHover({cast: target})
    },
    onDragLeave: event => {
      if (!event.currentTarget.contains(event.relatedTarget)) setHover(null)
    },
    onDrop: event => {
      event.preventDefault()
      const key = event.dataTransfer.getData(CAST_DRAG)
      endDrag()
      if (!key) return
      if (target === 'cast') void addCast([key])
      else void removeCast(key)
    },
  })
  const chip = (who, inCast) => (
    <li
      key={who.key}
      className={'sd-chip sd-' + who.kind + (drag?.kind === CAST_DRAG && drag.id === who.key ? ' is-dragging' : '')}
      draggable={!busy && cast !== null}
      onDragStart={event => startDrag(event, CAST_DRAG, who.key)}
      onDragEnd={endDrag}
    >
      <span className="sd-chip-mark" aria-hidden="true">
        {initials(who.name)}
      </span>
      <span className="sd-chip-name">{who.name}</span>
      <button
        type="button"
        disabled={busy || cast === null}
        aria-label={(inCast ? 'Tirar ' : 'Colocar ') + who.name + (inCast ? ' da cena' : ' na cena')}
        title={inCast ? 'Tirar da cena (remove o token do mapa)' : 'Colocar na cena (cria o token no mapa)'}
        onClick={() => (inCast ? removeCast(who.key) : addCast([who.key]))}
      >
        {inCast ? <X size={13} /> : <Plus size={13} />}
      </button>
    </li>
  )

  const selectedIndex = selected ? shownIds.indexOf(selected.id) : -1
  return (
    <section className="sd" aria-label="Cenas do Tabletop">
      <header className="sd-head">
        <div className="sd-head-title">
          <span className="sd-kicker">
            <Clapperboard size={14} aria-hidden="true" /> Arquivo de cenas
          </span>
          <h2>Cenas do Tabletop</h2>
          <p>
            Arraste mapas para as pastas, reordene no quadro e escolha quem está em cada cena. É a mesma lista de
            personagens do painel do mestre no Tabletop.
          </p>
        </div>
        <div className="sd-head-tools">
          <label className="sd-search">
            <Search size={15} aria-hidden="true" />
            <input
              value={search}
              onChange={event => setSearch(event.target.value)}
              placeholder="Buscar cena"
              aria-label="Buscar cena"
            />
          </label>
          {folders && (
            <button
              type="button"
              className="sd-btn"
              disabled={busy}
              onClick={() => setEditing({kind: 'new-folder', parent: null})}
            >
              <FolderPlus size={15} /> Pasta
            </button>
          )}
          <button
            type="button"
            className="sd-btn sd-btn-accent"
            disabled={busy || archived}
            onClick={() => setEditing({kind: 'new-scene'})}
          >
            <Plus size={15} /> Nova cena
          </button>
        </div>
      </header>
      {error && (
        <p className="notice notice-error" role="alert">
          {error}
        </p>
      )}
      {loading ? (
        <div className="sd-loading" aria-busy="true">
          Carregando cenas…
        </div>
      ) : (
        <div className="sd-layout">
          <aside className="sd-drawers" aria-label="Pastas">
            <ul>
              <li>
                <div className={'sd-drawer sd-drawer-root' + (view === 'all' ? ' is-current' : '')}>
                  <button type="button" className="sd-drawer-main" onClick={() => setView('all')}>
                    <Layers3 size={15} aria-hidden="true" />
                    <span>Todas as cenas</span>
                    <small>{scenes.length}</small>
                  </button>
                </div>
              </li>
              {folders && (
                <li>
                  <div
                    className={
                      'sd-drawer sd-drawer-root' +
                      (view === 'loose' ? ' is-current' : '') +
                      (hover?.folder === 'root' && drag?.kind === SCENE_DRAG ? ' is-target' : '')
                    }
                    {...folderDropProps(null)}
                  >
                    <button type="button" className="sd-drawer-main" onClick={() => setView('loose')}>
                      <MapIcon size={15} aria-hidden="true" />
                      <span>Soltas</span>
                      <small>{looseCount}</small>
                    </button>
                  </div>
                </li>
              )}
            </ul>
            {folders ? (
              <>
                <div className="sd-drawers-label">
                  <span>Pastas</span>
                  <small>arraste para organizar</small>
                </div>
                {editing?.kind === 'new-folder' && editing.parent === null && (
                  <InlineName
                    label="Nome da nova pasta"
                    placeholder="Nome da pasta"
                    busy={busy}
                    onCancel={() => setEditing(null)}
                    onSubmit={name => createFolder(name, null)}
                  />
                )}
                <ul className="sd-tree">{tree.roots.map(node => renderFolder(node, 1))}</ul>
                {!tree.roots.length && editing?.kind !== 'new-folder' && (
                  <button
                    type="button"
                    className="sd-empty-drawer"
                    onClick={() => setEditing({kind: 'new-folder', parent: null})}
                  >
                    <FolderPlus size={18} strokeWidth={1.4} />
                    Crie a primeira pasta, como “Andar 2” ou “Cidade”.
                  </button>
                )}
              </>
            ) : (
              <p className="sd-hint">As pastas aparecem depois que a migração das pastas estiver no banco.</p>
            )}
          </aside>

          <div className="sd-board" aria-label={viewTitle}>
            <div className="sd-board-head">
              <h3>{viewTitle}</h3>
              <small>
                {shown.length} {shown.length === 1 ? 'cena' : 'cenas'}
                {viewFolder && folderDepth(folderList, viewFolder.id) < MAX_FOLDER_DEPTH && (
                  <>
                    {' · '}
                    <button
                      type="button"
                      className="sd-link"
                      onClick={() => setEditing({kind: 'new-folder', parent: viewFolder.id})}
                    >
                      nova subpasta
                    </button>
                  </>
                )}
              </small>
            </div>
            {editing?.kind === 'new-scene' && (
              <div className="sd-new-scene">
                <InlineName
                  label="Nome da nova cena"
                  placeholder="Nome da cena, como “Hospital abandonado”"
                  busy={busy}
                  onCancel={closeNewScene}
                  onSubmit={createScene}
                />
                <div className="sd-new-media">
                  <div className="sd-new-slot">
                    <ImageUploadEditor
                      profile="sceneCover"
                      label={newCover ? 'Trocar capa' : 'Capa (opcional)'}
                      disabled={busy}
                      onConfirm={setNewCover}
                    />
                    {newCover && (
                      <span className="sd-new-ready">
                        Capa pronta
                        <button
                          type="button"
                          className="sd-ghost"
                          disabled={busy}
                          onClick={() => setNewCover(null)}
                          aria-label="Remover capa"
                        >
                          <X size={12} />
                        </button>
                      </span>
                    )}
                  </div>
                  <div className="sd-new-slot">
                    <ImageUploadEditor
                      profile="map"
                      label={newMap ? 'Trocar mapa' : 'Mapa (opcional)'}
                      disabled={busy}
                      onConfirm={setNewMap}
                    />
                    {newMap && (
                      <span className="sd-new-ready">
                        Mapa pronto
                        <button
                          type="button"
                          className="sd-ghost"
                          disabled={busy}
                          onClick={() => setNewMap(null)}
                          aria-label="Remover mapa"
                        >
                          <X size={12} />
                        </button>
                      </span>
                    )}
                  </div>
                </div>
                <small>
                  {viewFolder ? 'Entra em “' + viewFolder.name + '”. ' : ''}
                  {busy && (newCover || newMap)
                    ? 'Enviando imagens…'
                    : 'Capa e mapa são opcionais; você também pode enviar depois, no Tabletop.'}
                </small>
              </div>
            )}
            <div className="sd-grid">
              {childFolders.map(folder => (
                <button
                  type="button"
                  key={folder.id}
                  className={'sd-folder-tile' + (hover?.folder === folder.id ? ' is-target' : '')}
                  onClick={() => setView(folder.id)}
                  {...folderDropProps(folder.id)}
                >
                  <FolderOpen size={26} strokeWidth={1.3} aria-hidden="true" />
                  <strong>{folder.name}</strong>
                  <small>{counts.get(folder.id) ?? 0} cenas</small>
                </button>
              ))}
              {shown.map((scene, index) => {
                const target = hover?.scene === scene.id
                return (
                  <article
                    key={scene.id}
                    className={
                      'sd-card' +
                      (scene.status === 'active' ? ' is-live' : '') +
                      (scene.id === selectedId ? ' is-selected' : '') +
                      (drag?.kind === SCENE_DRAG && drag.id === scene.id ? ' is-dragging' : '') +
                      (target ? (hover.after ? ' drop-after' : ' drop-before') : '')
                    }
                    style={{'--sd-tilt': ((index % 5) - 2) * 0.35 + 'deg'}}
                    draggable={!busy}
                    onDragStart={event => startDrag(event, SCENE_DRAG, scene.id)}
                    onDragEnd={endDrag}
                    onDragOver={event => {
                      if (!hasType(event, SCENE_DRAG) || !drag || drag.id === scene.id) return
                      event.preventDefault()
                      const box = event.currentTarget.getBoundingClientRect()
                      const after = event.clientX > box.left + box.width / 2
                      if (hover?.scene !== scene.id || hover.after !== after) setHover({scene: scene.id, after})
                    }}
                    onDragLeave={event => {
                      if (!event.currentTarget.contains(event.relatedTarget)) setHover(null)
                    }}
                    onDrop={event => {
                      event.preventDefault()
                      const dragged = event.dataTransfer.getData(SCENE_DRAG)
                      const after = hover?.after
                      endDrag()
                      const next = dragged && dropOrder(shownIds, dragged, scene.id, after)
                      if (next) void reorderScenes(next)
                    }}
                  >
                    <button
                      type="button"
                      className="sd-card-hit"
                      onClick={() => setSelectedId(scene.id)}
                      aria-pressed={scene.id === selectedId}
                      aria-label={'Selecionar ' + scene.name}
                    >
                      <span className="sd-card-photo">
                        <PrivateImage
                          asset={covers[scene.cover_asset_id]}
                          pendingBlob={localCovers[scene.cover_asset_id] ?? null}
                          compact
                          mediaScope={campaignMediaScope(campaignId, 'scene:' + scene.id)}
                          variant="cover"
                          alt=""
                          loading="lazy"
                          draggable={false}
                          fallback={
                            <span className="sd-card-empty">
                              <ImageIcon size={24} strokeWidth={1.2} aria-hidden="true" />
                              {scene.map_asset_id ? 'Sem capa' : 'Sem mapa'}
                            </span>
                          }
                        />
                        {scene.status === 'active' && <span className="sd-stamp">Em cena</span>}
                      </span>
                      <span className="sd-card-caption">
                        <GripVertical size={14} aria-hidden="true" className="sd-grip" />
                        <strong>{scene.name}</strong>
                        {view === 'all' && scene.folder_id && folders && (
                          <small>{folderPath(folderList, scene.folder_id)}</small>
                        )}
                      </span>
                    </button>
                  </article>
                )
              })}
              {!shown.length && !childFolders.length && (
                <div
                  className={'sd-board-empty' + (hover?.folder === view ? ' is-target' : '')}
                  {...(view !== 'all' && view !== 'loose' ? folderDropProps(view) : {})}
                >
                  <MapIcon size={30} strokeWidth={1.2} aria-hidden="true" />
                  <p>
                    {needle
                      ? 'Nenhuma cena com esse nome.'
                      : view === 'all'
                        ? 'Nenhuma cena ainda. Crie a primeira em “Nova cena”.'
                        : 'Pasta vazia. Arraste cenas da lateral ou de “Todas as cenas” para cá.'}
                  </p>
                </div>
              )}
            </div>
          </div>

          <aside className={'sd-dossier' + (selected ? ' is-open' : '')} aria-label="Cena selecionada">
            {selected ? (
              <>
                <div className="sd-dossier-cover">
                  <PrivateImage
                    asset={covers[selected.cover_asset_id]}
                    pendingBlob={localCovers[selected.cover_asset_id] ?? null}
                    compact
                    mediaScope={campaignMediaScope(campaignId, 'scene:' + selected.id)}
                    variant="cover"
                    alt=""
                    draggable={false}
                    fallback={
                      <span className="sd-card-empty">
                        <ImageIcon size={28} strokeWidth={1.2} aria-hidden="true" />
                      </span>
                    }
                  />
                  <button
                    type="button"
                    className="sd-dossier-close"
                    aria-label="Fechar cena"
                    onClick={() => setSelectedId('')}
                  >
                    <X size={15} />
                  </button>
                  {selected.status === 'active' && <span className="sd-stamp">Em cena</span>}
                </div>
                <div className="sd-dossier-body">
                  {editing?.kind === 'rename-scene' && editing.id === selected.id ? (
                    <InlineName
                      initial={selected.name}
                      label="Nome da cena"
                      busy={busy}
                      onCancel={() => setEditing(null)}
                      onSubmit={name => renameScene(selected, name)}
                    />
                  ) : (
                    <h3>
                      {selected.name}
                      <button
                        type="button"
                        className="sd-ghost"
                        aria-label="Renomear cena"
                        title="Renomear"
                        onClick={() => setEditing({kind: 'rename-scene', id: selected.id})}
                      >
                        <PenLine size={13} />
                      </button>
                    </h3>
                  )}
                  <p className="sd-meta">
                    {selected.status === 'active' ? 'Cena atual da mesa' : 'Preparada'}
                    {selected.folder_id && folders ? ' · ' + folderPath(folderList, selected.folder_id) : ''}
                    {!selected.map_asset_id ? ' · sem mapa' : ''}
                  </p>
                  <div className="sd-actions">
                    {selected.status !== 'active' && (
                      <button
                        type="button"
                        className="sd-btn sd-btn-accent"
                        disabled={busy || archived}
                        onClick={() => activate(selected)}
                      >
                        <Clapperboard size={15} /> Colocar em cena
                      </button>
                    )}
                    <Link className="sd-btn" to={`/campanhas/${campaignId}/tabletop?cena=${selected.id}`}>
                      <MapIcon size={15} /> Abrir no Tabletop
                    </Link>
                  </div>
                  <div className="sd-row-tools">
                    {folders && (
                      <label className="sd-select">
                        <FolderInput size={14} aria-hidden="true" />
                        <select
                          aria-label="Mover para a pasta"
                          value={
                            selected.folder_id && folderList.some(f => f.id === selected.folder_id)
                              ? selected.folder_id
                              : ''
                          }
                          disabled={busy}
                          onChange={event => moveScene(selected.id, event.target.value || null)}
                        >
                          <option value="">Soltas</option>
                          {folderOptions(folderList).map(option => (
                            <option key={option.id} value={option.id}>
                              {option.label}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    <button
                      type="button"
                      className="sd-ghost"
                      title="Mover para antes"
                      aria-label="Mover cena para antes"
                      disabled={busy || selectedIndex <= 0}
                      onClick={() => {
                        const next = dropOrder(shownIds, selected.id, shownIds[selectedIndex - 1])
                        if (next) void reorderScenes(next)
                      }}
                    >
                      <ArrowUp size={14} />
                    </button>
                    <button
                      type="button"
                      className="sd-ghost"
                      title="Mover para depois"
                      aria-label="Mover cena para depois"
                      disabled={busy || selectedIndex < 0 || selectedIndex >= shownIds.length - 1}
                      onClick={() => {
                        const next = dropOrder(shownIds, selected.id, shownIds[selectedIndex + 1], true)
                        if (next) void reorderScenes(next)
                      }}
                    >
                      <ArrowDown size={14} />
                    </button>
                  </div>

                  <section className="sd-cast">
                    <header>
                      <h4>
                        <UsersRound size={15} aria-hidden="true" /> Personagens na cena
                      </h4>
                      <small>{castMembers.length}</small>
                    </header>
                    <p className="sd-hint">
                      É a mesma lista do painel do mestre no Tabletop: colocar aqui cria o token no mapa, tirar remove o
                      token.
                    </p>
                    <>
                      <ul
                        className={'sd-cast-zone' + (hover?.cast === 'cast' ? ' is-target' : '')}
                        aria-label="Na cena"
                        {...castDropProps('cast')}
                      >
                        {cast === null ? (
                          <li className="sd-cast-empty">Carregando…</li>
                        ) : castMembers.length ? (
                          castMembers.map(({who}) => chip(who, true))
                        ) : (
                          <li className="sd-cast-empty">Nenhum personagem no mapa. Arraste para cá.</li>
                        )}
                      </ul>
                      <div className="sd-cast-quick">
                        <button
                          type="button"
                          className="sd-link"
                          disabled={busy || !available.some(item => item.kind === 'player')}
                          onClick={() => addCast(available.filter(item => item.kind === 'player').map(i => i.key))}
                        >
                          <UserPlus size={13} /> Todos os jogadores
                        </button>
                      </div>
                      <div
                        className={'sd-cast-pool' + (hover?.cast === 'pool' ? ' is-target' : '')}
                        {...castDropProps('pool')}
                      >
                        {['player', 'npc', 'creature'].map(kind => {
                          const group = available.filter(item => item.kind === kind)
                          return (
                            group.length > 0 && (
                              <div key={kind}>
                                <h5>{kindLabel[kind]}</h5>
                                <ul>{group.map(who => chip(who, false))}</ul>
                              </div>
                            )
                          )
                        })}
                        {!available.length && <p className="sd-hint">Todos os personagens já estão na cena.</p>}
                      </div>
                    </>
                  </section>
                </div>
              </>
            ) : (
              <div className="sd-dossier-empty">
                <Clapperboard size={30} strokeWidth={1.2} aria-hidden="true" />
                <h3>Escolha uma cena</h3>
                <p>Clique num mapa para ver as ações, colocar em cena e escolher quem está nela.</p>
              </div>
            )}
          </aside>
        </div>
      )}
    </section>
  )
}
