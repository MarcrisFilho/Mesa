import {memo, useEffect, useRef} from 'react'
import {ArrowLeftRight, RefreshCw, UserRound} from 'lucide-react'
import PrivateImage from '../PrivateImage'
import TabletopFog from './TabletopFog.jsx'
import {fogCovers} from '../../lib/tabletop-fog.js'
import {tabletopVariantFile} from '../../lib/tabletop-token-motion.js'
import ScopedCharacterTokenImage from '../character/ScopedCharacterTokenImage.jsx'
import {
  expandedPrivateImagesEnabled,
  persistentImagesEnabled,
  revokePersistedSceneMap,
} from '../../lib/private-image-cache'

const percent = value => String(Number(value) * 100) + '%'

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
  tokenBase,
  pendingBlob,
  handlers,
  variantClient,
  viewer,
  own = false,
}) {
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
        onPointerDown={event => handlers.current.startToken(event, token)}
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
      {fog && <TabletopFog key={scene.id + ':' + fog.mode} master={master && !asPlayer} {...fog} />}
      {tokenItems.map(
        item =>
          ((master && !asPlayer) || !fog || (fog.loaded && !fogCovers(fog.areas, item))) && (
            <TabletopToken
              key={item.token.id}
              {...item}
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
