import {memo, useEffect, useLayoutEffect, useRef} from 'react'
import {ArrowLeftRight, RefreshCw, Swords, Trash2, UserRound} from 'lucide-react'
import PrivateImage from '../PrivateImage'
import TabletopFog from './TabletopFog.jsx'
import {fogCovers} from '../../lib/tabletop-fog.js'
import {reducedMotion, slideTime, tabletopVariantFile} from '../../lib/tabletop-token-motion.js'
import ScopedCharacterTokenImage from '../character/ScopedCharacterTokenImage.jsx'
import {
  expandedPrivateImagesEnabled,
  persistentImagesEnabled,
  revokePersistedSceneMap,
} from '../../lib/private-image-cache'

const percent = value => String(Number(value) * 100) + '%'

// O token movido por outra pessoa desliza até o lugar novo em vez de saltar. Quem arrastou já
// o vê no destino (local). Só anima a tela: nada é enviado.
function useSlide(x, y, {local, enabled}) {
  const element = useRef(null),
    last = useRef({x, y}),
    running = useRef(null)
  useLayoutEffect(() => {
    const from = last.current,
      node = element.current
    last.current = {x, y}
    if (from.x === x && from.y === y) return
    const world = node?.offsetParent
    // Outro movimento no meio do deslize: continua de onde o token está na tela.
    const [heldX = 0, heldY = 0] =
      running.current?.playState === 'running' ? getComputedStyle(node).translate.split(' ').map(parseFloat) : []
    running.current?.cancel()
    running.current = null
    if (!enabled || local || !world || !node.animate || node.dataset.gesture || reducedMotion()) return
    const dx = (from.x - x) * world.clientWidth + (heldX || 0),
      dy = (from.y - y) * world.clientHeight + (heldY || 0)
    if (Math.hypot(dx, dy) < 1) return
    running.current = node.animate([{translate: dx + 'px ' + dy + 'px'}, {translate: '0px 0px'}], {
      duration: slideTime(from, {x, y}),
      easing: 'ease-in-out',
    })
  }, [x, y, local, enabled])
  return [element, () => running.current?.cancel()]
}

export const TabletopToken = memo(function TabletopToken({
  token,
  x,
  y,
  size,
  rotation = 0,
  flipped = false,
  asset,
  visualState,
  mediaScope,
  selected,
  canMove,
  canRemove = false,
  canFight = false,
  tokenBase,
  pendingBlob,
  handlers,
  variantClient,
  viewer,
  own = false,
  local = false,
  slides = true,
}) {
  const [element, stopSlide] = useSlide(x, y, {local, enabled: slides})
  const fallback = token.narrative_npc_id ? (
    <UserRound aria-hidden="true" />
  ) : (
    <span>{(token.name_visible ? token.display_name : '?').slice(0, 1).toUpperCase()}</span>
  )
  const label = token.name_visible ? token.display_name : 'Token desconhecido'
  const gestureHandlers = {
    onPointerMove: event => handlers.current.tokenMove(event),
    onPointerUp: event => handlers.current.endToken(event),
    onPointerCancel: event => handlers.current.cancelToken(event),
    onLostPointerCapture: event => handlers.current.cancelToken(event),
  }
  return (
    <div
      ref={element}
      className={'tt-token' + (selected ? ' selected' : '') + (own ? ' is-own' : '')}
      data-token={token.id}
      style={{
        '--tt-x': percent(x),
        '--tt-y': percent(y),
        '--tt-base': tokenBase,
        '--tt-size': size,
        '--tt-rotation': rotation + 'deg',
        '--tt-flipped': flipped ? -1 : 1,
      }}
    >
      <button
        type="button"
        className={'tt-token-hit' + (canMove ? ' movable' : '')}
        {...gestureHandlers}
        onPointerDown={event => {
          if (canMove) stopSlide()
          handlers.current.startToken(event, token)
        }}
        onClick={event => {
          if (event.detail === 0) handlers.current.selectToken(token)
        }}
        aria-label={label}
        title={label}
      >
        <span className={'tt-token-art tt-' + (visualState ?? token.visual_state)}>
          {tabletopVariantFile(token) && variantClient ? (
            <ScopedCharacterTokenImage
              client={variantClient}
              user={viewer}
              scene={token.scene_id}
              file={tabletopVariantFile(token)}
              context={mediaScope}
              fallback={fallback}
            />
          ) : asset ? (
            <PrivateImage
              asset={asset}
              mediaScope={mediaScope}
              variant="token"
              pendingBlob={pendingBlob}
              onPreviewLoaded={handlers.current.clearTokenPreview}
              alt=""
              loading="eager"
              fetchPriority={selected ? 'high' : 'auto'}
              draggable={false}
              onDragStart={event => event.preventDefault()}
              fallback={fallback}
            />
          ) : (
            fallback
          )}
        </span>
      </button>
      {selected && canMove && (
        <div className="tt-token-controls" role="group" aria-label={'Transformar ' + label}>
          <span
            className="tt-token-resize tt-at-top-left"
            aria-hidden="true"
            {...gestureHandlers}
            onPointerDown={event => handlers.current.startToken(event, token, 'resize', [-1, -1])}
          />
          <span
            className="tt-token-resize tt-at-bottom-right"
            aria-hidden="true"
            {...gestureHandlers}
            onPointerDown={event => handlers.current.startToken(event, token, 'resize', [1, 1])}
          />
          <button
            className="tt-token-rotate"
            type="button"
            aria-label="Girar token"
            title="Arraste para girar ou use as setas do teclado"
            {...gestureHandlers}
            onPointerDown={event => handlers.current.startToken(event, token, 'rotate')}
            onKeyDown={event => handlers.current.adjustTokenAngle(event, token)}
          >
            <RefreshCw size={20} aria-hidden="true" />
          </button>
          <button
            className="tt-token-mirror"
            type="button"
            aria-label="Espelhar token na horizontal"
            aria-pressed={flipped}
            title="Espelhar na horizontal"
            onPointerDown={event => event.stopPropagation()}
            onClick={() => handlers.current.transformToken(token, origin => ({flipped: !origin.flipped}))}
          >
            <ArrowLeftRight size={22} aria-hidden="true" />
          </button>
          {canFight && (
            <button
              className="tt-token-fight"
              type="button"
              aria-label="Abrir no combate"
              title="Vida e ficha no combate"
              onPointerDown={event => event.stopPropagation()}
              onClick={() => handlers.current.openTokenInCombat(token)}
            >
              <Swords size={20} aria-hidden="true" />
            </button>
          )}
          {canRemove && (
            <button
              className="tt-token-delete"
              type="button"
              aria-label="Apagar token"
              title="Apagar token (Delete)"
              onPointerDown={event => event.stopPropagation()}
              onClick={() => handlers.current.deleteToken(token)}
            >
              <Trash2 size={20} aria-hidden="true" />
            </button>
          )}
        </div>
      )}
    </div>
  )
})

const TabletopMap = memo(function TabletopMap({scene, asset, mediaScope, master, pendingBlob, onPreviewLoaded}) {
  const isShared = scene.visibility === 'campaign'
  const retainAsMaster = master && expandedPrivateImagesEnabled()
  const previous = useRef(null)
  useEffect(() => {
    const old = previous.current
    if (
      persistentImagesEnabled() &&
      old?.eligible &&
      old.id &&
      old.context === mediaScope &&
      (old.id !== scene.map_asset_id || (!isShared && !retainAsMaster))
    )
      revokePersistedSceneMap(old.context, old.id)
    previous.current = {eligible: isShared || retainAsMaster, id: scene.map_asset_id, context: mediaScope}
  }, [mediaScope, scene.map_asset_id, isShared, retainAsMaster])
  const shared = isShared && scene.status === 'active'
  const persistentScene =
    (shared || retainAsMaster) && scene.campaign_id
      ? {id: scene.id, campaignId: scene.campaign_id, shared, master: retainAsMaster}
      : undefined
  return scene.map_asset_id ? (
    <PrivateImage
      mediaScope={mediaScope}
      persistentScene={persistentScene}
      asset={asset?.id === scene.map_asset_id ? asset : null}
      pendingBlob={pendingBlob}
      onPreviewLoaded={onPreviewLoaded}
      className="tt-map"
      alt={'Mapa da cena ' + scene.name}
      loading="eager"
      fetchPriority="high"
      draggable={false}
      fallback={
        <div className="tt-fallback">
          {scene.name}
          <small>Carregando mapa…</small>
        </div>
      }
    />
  ) : (
    <div className="tt-fallback">
      {scene.name}
      <small>Mapa ainda não definido</small>
    </div>
  )
})

export const TabletopWorld = memo(function TabletopWorld({
  scene,
  fit,
  camera,
  mapAsset,
  mediaScope = 'scene:' + scene.id,
  master,
  mapPreview,
  tokenItems,
  handlers,
  world,
  fog,
  variantClient,
  viewer,
  restricted = false,
  lighting = '',
  asPlayer = false,
  ambience = null,
  children,
}) {
  return (
    <div
      className={'tt-world' + (restricted ? ' is-restricted' : '') + (lighting ? ' is-dark is-dark-' + lighting : '')}
      ref={world}
      style={{
        width: fit ? scene.width * fit : 0,
        height: fit ? scene.height * fit : 0,
        '--tt-inverse-zoom': 1 / camera.zoom,
        transform: 'translate(' + camera.x + 'px,' + camera.y + 'px) scale(' + camera.zoom + ')',
      }}
    >
      <TabletopMap
        mediaScope={mediaScope}
        master={master}
        scene={scene}
        asset={mapAsset}
        pendingBlob={mapPreview && mapPreview.assetId === scene.map_asset_id ? mapPreview.blob : null}
        onPreviewLoaded={handlers.current.clearMapPreview}
      />
      {ambience}
      {fog && <TabletopFog key={scene.id + ':' + fog.mode} master={master && !asPlayer} {...fog} />}
      {tokenItems.map(
        item =>
          ((master && !asPlayer) || !fog || (fog.loaded && !fogCovers(fog.areas, item))) && (
            <TabletopToken
              key={item.token.id}
              {...item}
              // No Escuro o token desliza junto com a luz (VisionMask).
              slides={!lighting}
              mediaScope={mediaScope}
              handlers={handlers}
              variantClient={variantClient}
              viewer={viewer}
            />
          )
      )}
      {children}
    </div>
  )
})
