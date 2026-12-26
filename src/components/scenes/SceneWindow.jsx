import {Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState} from 'react'
import {Link} from 'react-router-dom'
import {
  ArrowDown,
  ArrowUp,
  BrickWall,
  Clapperboard,
  DoorClosed,
  Eye,
  EyeOff,
  FolderInput,
  Image as ImageIcon,
  Map as MapIcon,
  Maximize2,
  MousePointer2,
  NotebookPen,
  PenLine,
  Radar,
  SquareDashed,
  Trash2,
  UsersRound,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import {Modal} from '../UI'
import PrivateImage from '../PrivateImage'
import TabletopFog from '../tabletop/TabletopFog'
import SceneNotes from '../tabletop/SceneNotes'
import {assetsById, campaignMediaScope, peekAssetById} from '../../lib/private-image-cache'
import {mergeFog} from '../../lib/tabletop-fog.js'
import {VISION_MODES, doorLabel, doorsOf, visionEnabled, visionPaused} from '../../lib/tabletop-vision.js'
import {withPoints} from '../../lib/tabletop-rooms.js'
import {folderOptions} from '../../lib/tabletop-folders'
import {folderPath} from '../../lib/scene-director'
import '../tabletop/tabletop-vision.css'
import './scene-window.css'

/* Janela da cena na Central do Mestre: mapa à esquerda, controles à direita.
   Áreas ocultas e paredes usam as mesmas funções do Tabletop (TabletopFog, VisionEditor e as RPCs). */

const VisionEditor = lazy(() => import('../tabletop/VisionEditor'))
const FIT = {zoom: 1, x: 0, y: 0},
  MAX_ZOOM = 8
// Mantém o mapa cobrindo a moldura: sem faixa vazia na borda depois de afastar ou arrastar.
const fitView = (zoom, x, y, width, height) => ({
  zoom,
  x: Math.min(0, Math.max(width - width * zoom, x)),
  y: Math.min(0, Math.max(height - height * zoom, y)),
})
const emptyFog = Object.freeze({})
const visionInUse = visionEnabled || visionPaused
// Banco sem a migração da visão: a aba mostra o aviso e o resto segue igual.
const missing = cause => ['PGRST202', '42883'].includes(cause?.code)
const TABS = [
  ['scene', 'Cena', Clapperboard],
  ['cast', 'Personagens', UsersRound],
  ['fog', 'Áreas ocultas', SquareDashed],
  ['walls', 'Paredes e luz', BrickWall],
  ['notes', 'Notas', NotebookPen],
]

export default function SceneWindow({
  client,
  userId,
  campaignId,
  scene,
  folders,
  covers,
  localCovers,
  busy,
  error,
  archived,
  renaming,
  renameField,
  castCount,
  castSection,
  canMoveBack,
  canMoveForward,
  onRename,
  onActivate,
  onMoveFolder,
  onMoveBack,
  onMoveForward,
  onClose,
}) {
  const [tab, setTab] = useState('scene')
  const [message, setMessage] = useState(null)
  const say = useCallback((text, tone = 'info') => setMessage({text, tone, id: Math.random()}), [])
  useEffect(() => {
    if (!message) return
    const timer = setTimeout(() => setMessage(current => (current?.id === message.id ? null : current)), 4200)
    return () => clearTimeout(timer)
  }, [message])

  const sceneId = scene.id
  const mediaScope = campaignMediaScope(campaignId, 'scene:' + sceneId)
  const hasMap = Boolean(scene.map_asset_id)
  const sized = hasMap && scene.width > 0 && scene.height > 0
  const live = scene.status === 'active'

  // Mapa em tamanho cheio, o mesmo arquivo que o Tabletop usa (cache compartilhado).
  const [mapAsset, setMapAsset] = useState(() =>
    hasMap ? (peekAssetById(userId, scene.map_asset_id, {thumbnail: false}) ?? null) : null
  )
  useEffect(() => {
    if (!scene.map_asset_id) return
    let alive = true
    void assetsById(client, userId, [scene.map_asset_id], {thumbnail: false})
      .then(rows => {
        if (alive) setMapAsset(rows[scene.map_asset_id] ?? null)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [client, userId, scene.map_asset_id])

  // Áreas ocultas: uma leitura ao abrir; cada gravação devolve a linha nova.
  const [fog, setFog] = useState(null),
    [fogMode, setFogMode] = useState(''),
    [fogSelected, setFogSelected] = useState(''),
    [fogBusy, setFogBusy] = useState(false)
  const readFog = useCallback(async () => {
    const {data, error} = await client
      .from('tabletop_scene_fog')
      .select('scene_id,revision,areas')
      .eq('scene_id', sceneId)
      .maybeSingle()
    if (error) throw error
    setFog(previous => mergeFog(previous, data ?? {scene_id: sceneId, revision: 0, areas: emptyFog}, sceneId))
  }, [client, sceneId])
  useEffect(() => {
    if (!sized) return
    readFog().catch(() => setFog({scene_id: sceneId, revision: 0, areas: emptyFog, failed: true}))
  }, [readFog, sized, sceneId])
  const fogAreas = fog?.areas ?? emptyFog
  const fogIds = Object.keys(fogAreas)
  const hiddenCount = fogIds.filter(id => fogAreas[id].hidden).length
  async function saveFog(areaId, area, revision = fog?.revision ?? 0) {
    if (fogBusy) return
    setFogBusy(true)
    try {
      const {data, error} = await client.rpc('save_tabletop_fog_area', {
        p_scene_id: sceneId,
        p_area_id: areaId,
        p_area: area,
        p_revision: revision,
      })
      if (error) throw error
      setFog(previous => mergeFog(previous, data, sceneId))
      if (!area) setFogSelected('')
    } catch (cause) {
      if (cause.code === '40001') {
        say('Outro mestre mexeu nas áreas. A lista foi atualizada; confira e tente de novo.', 'error')
        void readFog().catch(() => {})
      } else say('Não foi possível salvar a área oculta.', 'error')
    } finally {
      setFogBusy(false)
    }
  }

  // Visão e paredes: leitura sob demanda, sem canal. Publicar ou mudar o modo lê de novo.
  const [vision, setVision] = useState({status: visionInUse ? 'loading' : 'off', record: null}),
    [visionBusy, setVisionBusy] = useState(false),
    [editingWalls, setEditingWalls] = useState(false),
    [leaving, setLeaving] = useState(false),
    [slot, setSlot] = useState(null)
  const readVision = useCallback(async () => {
    if (!visionInUse) return
    try {
      // As salas vêm à parte. Sem elas o editor abria vazio e publicar dali apagava as salas.
      const [{data, error}, rooms] = await Promise.all([
        client.rpc('read_tabletop_vision', {p_scene: sceneId, p_known: null}),
        client.rpc('read_tabletop_rooms', {p_scene: sceneId}),
      ])
      if (error) throw error
      if (rooms.error && !missing(rooms.error)) throw rooms.error
      setVision({status: 'ready', record: {...data, rooms: withPoints(rooms.data)}})
    } catch (cause) {
      setVision(current => ({status: missing(cause) ? 'absent' : 'failed', record: current.record}))
    }
  }, [client, sceneId])
  useEffect(() => {
    if (sized) void readVision()
  }, [readVision, sized])
  const rpc = useCallback(
    async (name, args) => {
      const {data, error} = await client.rpc(name, args)
      if (error) throw error
      return data
    },
    [client]
  )
  const record = vision.record
  const doors = useMemo(() => (record ? doorsOf(record) : []), [record])
  const walls = record?.walls ?? []
  const restricted = record && record.mode !== 'free'
  async function act(name, args) {
    setVisionBusy(true)
    try {
      await rpc(name, {p_scene: sceneId, ...args})
      await readVision()
    } catch {
      say('A mudança não foi salva. Confira a conexão e tente de novo.', 'error')
    } finally {
      setVisionBusy(false)
    }
  }
  const chooseMode = next => {
    if (!record || next === record.mode) return setLeaving(false)
    if (next === 'free' && live) return setLeaving(true)
    setLeaving(false)
    void act('set_tabletop_vision_live', {p_mode: next})
  }

  // Escala do editor de paredes: quantos pixels do mapa cabem em um pixel da tela.
  const frame = useRef(null),
    [frameWidth, setFrameWidth] = useState(0)
  useEffect(() => {
    const element = frame.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) => setFrameWidth(entry.contentRect.width))
    observer.observe(element)
    return () => observer.disconnect()
  }, [sized])

  // Zoom do editor de paredes: roda do mouse (no ponto do cursor), botões e arrastar com a mão,
  // com o meio do mouse ou no vazio com "Selecionar". O resto da janela fica sempre em 100%.
  const [view, setView] = useState(FIT)
  const wallsOpen = tab === 'walls' && editingWalls
  const zoomed = wallsOpen ? view : FIT
  const frameHeight = sized ? frameWidth / (scene.width / scene.height) : 0
  const zoomTo = (zoom, cx = frameWidth / 2, cy = frameHeight / 2) =>
    setView(current => {
      const next = Math.min(MAX_ZOOM, Math.max(1, zoom(current.zoom)))
      const k = next / current.zoom
      return fitView(next, cx - (cx - current.x) * k, cy - (cy - current.y) * k, frameWidth, frameHeight)
    })
  const wheel = useRef(null)
  wheel.current = event => {
    event.preventDefault()
    const bounds = frame.current.getBoundingClientRect()
    const step = Math.exp(-Math.max(-60, Math.min(60, event.deltaY)) / 300)
    zoomTo(value => value * step, event.clientX - bounds.left, event.clientY - bounds.top)
  }
  useEffect(() => {
    const element = frame.current
    if (!element || !wallsOpen) return
    const onWheel = event => wheel.current(event)
    element.addEventListener('wheel', onWheel, {passive: false})
    return () => element.removeEventListener('wheel', onWheel)
  }, [wallsOpen, sized])
  const grab = useRef(null)
  const panStart = event => {
    if (!wallsOpen || zoomed.zoom <= 1 || (event.button !== 0 && event.button !== 1)) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    grab.current = {id: event.pointerId, x: event.clientX - zoomed.x, y: event.clientY - zoomed.y}
  }
  const panMove = event => {
    const current = grab.current
    if (current?.id !== event.pointerId) return
    setView(value => fitView(value.zoom, event.clientX - current.x, event.clientY - current.y, frameWidth, frameHeight))
  }
  const panEnd = event => {
    if (grab.current?.id === event.pointerId) grab.current = null
  }
  const pixel = frameWidth && sized ? scene.width / frameWidth / zoomed.zoom : 1

  const choose = next => {
    setTab(next)
    setFogMode(next === 'fog' && sized ? fogMode || (fogIds.length ? 'edit' : 'draw') : '')
    if (next !== 'walls') setEditingWalls(false)
    setLeaving(false)
  }
  const wallsEditor = tab === 'walls' && editingWalls && record && vision.status === 'ready' && !visionPaused

  const cover = (
    <PrivateImage
      asset={covers[scene.cover_asset_id]}
      pendingBlob={localCovers[scene.cover_asset_id] ?? null}
      compact
      mediaScope={mediaScope}
      variant="cover"
      alt=""
      draggable={false}
      fallback={
        <span className="sw-cover-empty">
          <ImageIcon size={22} strokeWidth={1.2} aria-hidden="true" />
        </span>
      }
    />
  )

  const stage = (
    <div className={'sw-stage' + (wallsEditor ? ' is-walls' : '') + (fogMode ? ' is-fog' : '')}>
      <div className="sw-stage-head">
        <span className="sw-stage-kicker">
          {wallsEditor
            ? 'Editando paredes'
            : fogMode === 'draw'
              ? 'Arraste no mapa para cobrir uma área'
              : fogMode === 'edit'
                ? 'Clique numa área e arraste o corpo ou as alças'
                : 'Mapa da cena'}
        </span>
        {sized && (
          <span className="sw-stage-stats">
            <span>
              <SquareDashed size={13} aria-hidden="true" /> {hiddenCount}
            </span>
            {visionInUse && record && (
              <>
                <span>
                  <BrickWall size={13} aria-hidden="true" /> {walls.filter(wall => wall.kind !== 'door').length}
                </span>
                <span>
                  <DoorClosed size={13} aria-hidden="true" /> {doors.length}
                </span>
                <span className={'sw-mode-pill is-' + record.mode}>
                  {VISION_MODES.find(([key]) => key === record.mode)?.[1]}
                </span>
              </>
            )}
            {wallsEditor && (
              <span className="sw-zoom" role="group" aria-label="Zoom do mapa">
                <button
                  type="button"
                  aria-label="Afastar"
                  disabled={zoomed.zoom <= 1}
                  onClick={() => zoomTo(value => value / 1.4)}
                >
                  <ZoomOut size={14} aria-hidden="true" />
                </button>
                <output aria-live="polite">{Math.round(zoomed.zoom * 100)}%</output>
                <button
                  type="button"
                  aria-label="Aproximar"
                  disabled={zoomed.zoom >= MAX_ZOOM}
                  onClick={() => zoomTo(value => value * 1.4)}
                >
                  <ZoomIn size={14} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-label="Mapa inteiro"
                  title="Mapa inteiro"
                  disabled={zoomed.zoom <= 1}
                  onClick={() => setView(FIT)}
                >
                  <Maximize2 size={14} aria-hidden="true" />
                </button>
              </span>
            )}
          </span>
        )}
      </div>
      <div className="sw-stage-body">
        {sized ? (
          <div
            ref={frame}
            className={'sw-frame' + (zoomed.zoom > 1 ? ' is-zoomed' : '')}
            style={{'--sw-ratio': scene.width / scene.height}}
            onPointerDown={panStart}
            onPointerMove={panMove}
            onPointerUp={panEnd}
            onPointerCancel={panEnd}
          >
            <div
              className="sw-canvas"
              style={{
                transform: `translate(${zoomed.x}px, ${zoomed.y}px) scale(${zoomed.zoom})`,
                '--tt-inverse-zoom': 1 / zoomed.zoom,
              }}
            >
              <PrivateImage
                asset={mapAsset?.id === scene.map_asset_id ? mapAsset : null}
                mediaScope={mediaScope}
                className="sw-map"
                alt={'Mapa da cena ' + scene.name}
                loading="eager"
                draggable={false}
                fallback={<span className="sw-map-loading">Carregando mapa…</span>}
              />
              {fog && (
                <TabletopFog
                  key={fogMode}
                  areas={fogAreas}
                  master
                  mode={fogMode}
                  selected={fogSelected}
                  onSelect={setFogSelected}
                  onSave={(id, area, revision) => void saveFog(id, area, revision)}
                  revision={fog.revision}
                  busy={fogBusy}
                  loaded
                />
              )}
              {!wallsEditor && walls.length > 0 && (
                <svg
                  className="sw-walls"
                  viewBox={'0 0 ' + scene.width + ' ' + scene.height}
                  preserveAspectRatio="none"
                  aria-hidden="true"
                >
                  {walls.map(wall => {
                    const door = wall.kind === 'door' ? doors.find(item => item.id === wall.id) : null
                    return (
                      <line
                        key={wall.id}
                        x1={wall.a[0]}
                        y1={wall.a[1]}
                        x2={wall.b[0]}
                        y2={wall.b[1]}
                        className={
                          door ? 'is-door' + (door.open ? ' is-open' : '') + (wall.secret ? ' is-secret' : '') : ''
                        }
                        vectorEffect="non-scaling-stroke"
                      />
                    )
                  })}
                </svg>
              )}
              {wallsEditor && (
                <Suspense fallback={null}>
                  <VisionEditor
                    key={sceneId}
                    scene={scene}
                    record={record}
                    userId={userId}
                    players={[]}
                    slot={slot}
                    hidden={false}
                    pixel={pixel}
                    rpc={rpc}
                    onRefresh={readVision}
                    onPreview={() => {}}
                    onLocate={() => {}}
                    onMessage={say}
                    onClose={() => setEditingWalls(false)}
                  />
                </Suspense>
              )}
            </div>
          </div>
        ) : (
          <div className="sw-nomap">
            <span className="sw-nomap-cover">{cover}</span>
            <MapIcon size={28} strokeWidth={1.2} aria-hidden="true" />
            <strong>{hasMap ? 'Mapa sem medidas' : 'Cena sem mapa'}</strong>
            <p>
              {hasMap
                ? 'Abra a cena uma vez no Tabletop para o mapa ganhar as medidas. Depois as áreas ocultas e as paredes aparecem aqui.'
                : 'Envie o mapa pelo Tabletop. Depois você organiza áreas ocultas e paredes por aqui.'}
            </p>
            <Link className="sd-btn" to={`/campanhas/${campaignId}/tabletop?cena=${sceneId}`}>
              <MapIcon size={15} /> Abrir no Tabletop
            </Link>
          </div>
        )}
      </div>
    </div>
  )

  const sceneTab = (
    <div className="sw-section">
      <div className="sw-actions">
        {!live && (
          <button type="button" className="sd-btn sd-btn-accent" disabled={busy || archived} onClick={onActivate}>
            <Clapperboard size={15} /> Colocar em cena
          </button>
        )}
        <Link className="sd-btn" to={`/campanhas/${campaignId}/tabletop?cena=${sceneId}`}>
          <MapIcon size={15} /> Abrir no Tabletop
        </Link>
      </div>
      {live && <p className="sw-live-note">Esta é a cena que os jogadores estão vendo agora.</p>}
      <dl className="sw-facts">
        <div>
          <dt>Pasta</dt>
          <dd>{scene.folder_id && folders ? folderPath(folders, scene.folder_id) || 'Soltas' : 'Soltas'}</dd>
        </div>
        <div>
          <dt>Mapa</dt>
          <dd>{sized ? scene.width + ' × ' + scene.height + ' px' : hasMap ? 'sem medidas' : 'sem mapa'}</dd>
        </div>
        <div>
          <dt>Personagens</dt>
          <dd>{castCount === null ? '…' : castCount}</dd>
        </div>
        <div>
          <dt>Áreas ocultas</dt>
          <dd>{sized ? (fog ? hiddenCount + ' de ' + fogIds.length : '…') : '—'}</dd>
        </div>
      </dl>
      <div className="sw-field">
        <span className="sw-label">Organizar</span>
        <div className="sd-row-tools">
          {folders && (
            <label className="sd-select">
              <FolderInput size={14} aria-hidden="true" />
              <select
                aria-label="Mover para a pasta"
                value={scene.folder_id && folders.some(f => f.id === scene.folder_id) ? scene.folder_id : ''}
                disabled={busy}
                onChange={event => onMoveFolder(event.target.value || null)}
              >
                <option value="">Soltas</option>
                {folderOptions(folders).map(option => (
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
            disabled={busy || !canMoveBack}
            onClick={onMoveBack}
          >
            <ArrowUp size={14} />
          </button>
          <button
            type="button"
            className="sd-ghost"
            title="Mover para depois"
            aria-label="Mover cena para depois"
            disabled={busy || !canMoveForward}
            onClick={onMoveForward}
          >
            <ArrowDown size={14} />
          </button>
        </div>
      </div>
      {sized && (
        <div className="sw-shortcuts">
          <button type="button" onClick={() => choose('fog')}>
            <SquareDashed size={16} aria-hidden="true" />
            <span>
              Áreas ocultas
              <small>Cubra salas e revele na hora certa</small>
            </span>
          </button>
          <button type="button" onClick={() => choose('walls')}>
            <BrickWall size={16} aria-hidden="true" />
            <span>
              Paredes e luz
              <small>Visão dos jogadores, portas e lanternas</small>
            </span>
          </button>
        </div>
      )}
    </div>
  )

  const fogTab = !sized ? (
    <p className="sd-hint">A cena precisa de um mapa para ter áreas ocultas.</p>
  ) : (
    <div className="sw-section">
      <p className="sw-lead">
        Áreas ocultas ficam pretas para os jogadores, por cima de tudo, até você revelar. Tokens dentro delas somem da
        tela deles.
      </p>
      <div className="sw-segment" role="group" aria-label="Ferramenta de áreas">
        <button type="button" aria-pressed={fogMode === 'draw'} onClick={() => setFogMode('draw')}>
          <PenLine size={15} aria-hidden="true" /> Desenhar
        </button>
        <button
          type="button"
          aria-pressed={fogMode === 'edit'}
          disabled={!fogIds.length}
          onClick={() => setFogMode('edit')}
        >
          <MousePointer2 size={15} aria-hidden="true" /> Ajustar
        </button>
      </div>
      {fog?.failed && <p className="sw-warning">As áreas não carregaram. Feche e abra a cena de novo.</p>}
      <ul className="sw-list" aria-label="Áreas da cena">
        {fogIds.map((id, index) => {
          const area = fogAreas[id]
          return (
            <li key={id} className={(id === fogSelected ? 'is-selected' : '') + (area.hidden ? '' : ' is-open')}>
              <button
                type="button"
                className="sw-list-name"
                onClick={() => {
                  setFogSelected(id)
                  setFogMode('edit')
                }}
              >
                <i aria-hidden="true" />
                Área {index + 1}
                <small>{area.hidden ? 'oculta' : 'revelada'}</small>
              </button>
              <button
                type="button"
                className="sw-icon"
                disabled={fogBusy}
                title={area.hidden ? 'Revelar aos jogadores' : 'Ocultar de novo'}
                aria-label={(area.hidden ? 'Revelar ' : 'Ocultar ') + 'área ' + (index + 1)}
                onClick={() => void saveFog(id, {...area, hidden: !area.hidden})}
              >
                {area.hidden ? <Eye size={15} /> : <EyeOff size={15} />}
              </button>
              <button
                type="button"
                className="sw-icon sw-icon-danger"
                disabled={fogBusy}
                title="Excluir área"
                aria-label={'Excluir área ' + (index + 1)}
                onClick={() => void saveFog(id, null)}
              >
                <Trash2 size={14} />
              </button>
            </li>
          )
        })}
        {fog && !fogIds.length && (
          <li className="sw-list-empty">Nenhuma área ainda. Use “Desenhar” e arraste sobre o mapa.</li>
        )}
      </ul>
      <p className="sd-hint">Cada mudança vale na hora para quem está no Tabletop.</p>
    </div>
  )

  let wallsTab
  if (!sized) wallsTab = <p className="sd-hint">A cena precisa de um mapa para ter paredes.</p>
  else if (!visionInUse || vision.status === 'absent')
    wallsTab = <p className="sd-hint">O sistema de visão e paredes está desligado neste site.</p>
  else if (!record)
    wallsTab = (
      <div className="sw-section">
        <p className="sd-hint">
          {vision.status === 'failed' ? 'A visão da cena não carregou.' : 'Carregando paredes e visão…'}
        </p>
        {vision.status === 'failed' && (
          <button type="button" className="sd-btn" onClick={() => void readVision()}>
            Tentar de novo
          </button>
        )}
      </div>
    )
  else if (wallsEditor) wallsTab = <div className="sw-editor-slot" ref={setSlot} />
  else
    wallsTab = (
      <div className="sw-section">
        <div className="sw-field">
          <span className="sw-label">O que os jogadores enxergam</span>
          <div className="sw-segment sw-modes" role="group" aria-label="Modo de visão dos jogadores">
            {VISION_MODES.map(([key, label]) => (
              <button
                key={key}
                type="button"
                aria-pressed={record.mode === key}
                disabled={visionBusy || (visionPaused && key !== 'free')}
                onClick={() => chooseMode(key)}
              >
                {label}
              </button>
            ))}
          </div>
          <p className="sd-hint">{VISION_MODES.find(([key]) => key === record.mode)?.[2]}</p>
        </div>
        {leaving && (
          <div className="sw-warning" role="alert">
            <p>Em Livre, todos os jogadores passam a ver o mapa inteiro agora.</p>
            <div>
              <button
                type="button"
                className="sd-btn sd-btn-accent"
                disabled={visionBusy}
                onClick={() => {
                  setLeaving(false)
                  void act('set_tabletop_vision_live', {p_mode: 'free'})
                }}
              >
                Mostrar o mapa inteiro
              </button>
              <button type="button" className="sd-btn" onClick={() => setLeaving(false)}>
                Manter
              </button>
            </div>
          </div>
        )}
        {visionPaused && (
          <p className="sw-warning">A visão está pausada neste site. Cenas em Claro ou Escuro ficam cobertas.</p>
        )}
        {!record.aligned && walls.length > 0 && (
          <p className="sw-warning" role="alert">
            O mapa mudou depois das paredes. Abra o editor, confira os encaixes e publique de novo.
          </p>
        )}
        {!visionPaused && (
          <button type="button" className="sw-big" onClick={() => setEditingWalls(true)}>
            <BrickWall size={20} aria-hidden="true" />
            <span>
              {walls.length ? 'Editar paredes e portas' : 'Desenhar paredes'}
              <small>
                {walls.length
                  ? walls.filter(wall => wall.kind !== 'door').length +
                    ' paredes, ' +
                    doors.length +
                    (doors.length === 1 ? ' porta' : ' portas') +
                    ' · revisão ' +
                    record.revision
                  : 'Clique ponto a ponto sobre o mapa. Nada aparece aos jogadores até publicar.'}
              </small>
            </span>
          </button>
        )}
        {doors.length > 0 && (
          <div className="sw-field">
            <span className="sw-label">Portas</span>
            <ul className="sw-list">
              {doors.map(door => {
                const secret = walls.find(wall => wall.id === door.id)?.secret
                const name = doorLabel(doors, door.id)
                return (
                  <li key={door.id} className={door.open ? 'is-open' : ''}>
                    <span className="sw-list-name">
                      <DoorClosed size={14} aria-hidden="true" />
                      {name}
                      <small>
                        {door.open ? 'aberta' : 'fechada'}
                        {secret && (door.secret ? ' · secreta' : ' · revelada')}
                      </small>
                    </span>
                    <button
                      type="button"
                      className="sw-chip-btn"
                      disabled={visionBusy}
                      aria-label={(door.open ? 'Fechar ' : 'Abrir ') + name}
                      onClick={() => void act('set_tabletop_door', {p_door: door.id, p_open: !door.open})}
                    >
                      {door.open ? 'Fechar' : 'Abrir'}
                    </button>
                    {secret && (
                      <button
                        type="button"
                        className="sw-chip-btn"
                        disabled={visionBusy}
                        aria-label={(door.secret ? 'Revelar ' : 'Esconder ') + name}
                        onClick={() => void act('set_tabletop_door', {p_door: door.id, p_revealed: door.secret})}
                      >
                        {door.secret ? 'Revelar' : 'Esconder'}
                      </button>
                    )}
                  </li>
                )
              })}
            </ul>
          </div>
        )}
        {restricted && (
          <label className="sw-check">
            <input
              type="checkbox"
              checked={record.signals}
              disabled={visionBusy}
              onChange={event => void act('set_tabletop_vision_live', {p_signals: event.target.checked})}
            />
            <Radar size={15} aria-hidden="true" /> Jogadores podem sinalizar pontos que enxergam
          </label>
        )}
        <p className="sd-hint">“Ver como jogador”, lanternas e ruídos ficam no painel do mestre, dentro do Tabletop.</p>
      </div>
    )

  return (
    <Modal onClose={onClose} ariaLabel={'Cena ' + scene.name} className="sw-overlay">
      <article className={'sw' + (live ? ' is-live' : '')}>
        {stage}
        <aside className="sw-panel">
          <header className="sw-head">
            <span className="sw-thumb">{cover}</span>
            <div className="sw-head-text">
              <span className="sw-kicker">
                <Clapperboard size={12} aria-hidden="true" />
                {live ? 'Em cena agora' : 'Preparada'}
              </span>
              {renaming ? (
                renameField
              ) : (
                <h2>
                  <span>{scene.name}</span>
                  <button
                    type="button"
                    className="sd-ghost"
                    aria-label="Renomear cena"
                    title="Renomear"
                    onClick={onRename}
                  >
                    <PenLine size={13} />
                  </button>
                </h2>
              )}
            </div>
            <button type="button" className="sw-close" aria-label="Fechar janela da cena" onClick={onClose}>
              <X size={18} />
            </button>
            {live && <span className="sd-stamp sw-stamp">Em cena</span>}
          </header>
          <nav className="sw-tabs" role="tablist" aria-label="Controles da cena">
            {TABS.map(([key, label, Icon]) => (
              <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => choose(key)}>
                <Icon size={15} aria-hidden="true" />
                <span>{label}</span>
                {key === 'cast' && castCount > 0 && <small>{castCount}</small>}
                {key === 'fog' && hiddenCount > 0 && <small>{hiddenCount}</small>}
              </button>
            ))}
          </nav>
          <div className="sw-body" role="tabpanel">
            {error && (
              <p className="sw-warning" role="alert">
                {error}
              </p>
            )}
            {tab === 'scene' && sceneTab}
            {tab === 'cast' && <div className="sw-section">{castSection}</div>}
            {tab === 'fog' && fogTab}
            {tab === 'walls' && wallsTab}
            {tab === 'notes' && (
              <div className="sw-section sw-notes">
                <SceneNotes client={client} sceneId={sceneId} sceneName={scene.name} />
              </div>
            )}
          </div>
          {message && (
            <p className={'sw-toast is-' + message.tone} role="status">
              {message.text}
            </p>
          )}
        </aside>
      </article>
    </Modal>
  )
}
