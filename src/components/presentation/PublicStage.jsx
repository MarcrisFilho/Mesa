import {memo, useEffect, useMemo, useRef, useState} from 'react'
import {supabase} from '../../lib/supabase'
import {cameraFrame} from '../../lib/presentation.js'
import {assetsById, peekAssetById} from '../../lib/private-image-cache.js'
import {campaignMediaScope} from '../../lib/private-image-policy.js'
import {TabletopWorld} from '../tabletop/TabletopWorld.jsx'
import {AmbienceLayer} from '../tabletop/SceneAmbience.jsx'
import {RoomCovers} from '../tabletop/TabletopRooms.jsx'
import {CollectiveMask} from './CollectiveMask.jsx'
import '../../pages/tabletop.css'

const nothing = () => {}
// A TV não tem gesto nenhum: o mesmo mapa do Tabletop, sem quem escute.
const handlers = {current: new Proxy({}, {get: () => nothing})}
const WAIT_MAP = 10_000

/** Metadados das imagens pelos ids da projeção. O arquivo vem do cache privado de sempre. */
export function useAssets(ids, userId, options) {
  const key = [...new Set(ids.filter(Boolean))].sort().join(',')
  const [assets, setAssets] = useState({})
  useEffect(() => {
    const wanted = key ? key.split(',') : []
    let alive = true
    setAssets(known =>
      Object.fromEntries(wanted.map(id => [id, known[id] ?? peekAssetById(userId, id, options) ?? undefined]))
    )
    if (wanted.length)
      void assetsById(supabase, userId, wanted, options)
        .then(rows => alive && setAssets(known => ({...known, ...rows})))
        .catch(nothing)
    return () => {
      alive = false
    }
  }, [key, userId]) // eslint-disable-line react-hooks/exhaustive-deps -- options é constante
  return assets
}
const FULL = {thumbnail: false}

/** Mapa, tokens, clima, névoa, salas e luz de uma cena já projetada pelo servidor. */
export const PublicStage = memo(function PublicStage({
  campaignId,
  userId,
  scene,
  camera,
  viewport,
  onReady,
  quality,
  lanterns,
}) {
  const root = useRef(null)
  const maps = useAssets([scene.map], userId, FULL),
    images = useAssets(
      scene.tokens.map(token => token.image),
      userId
    )
  const {fit, ...view} = cameraFrame(camera, scene, viewport)
  const tokenBase = Math.max(30, Math.min(scene.width, scene.height) * fit * 0.09)
  const restricted = scene.mode !== 'free' && !scene.covered,
    dark = restricted && scene.mode === 'dark'
  const stage = useMemo(
    () => ({
      id: scene.id,
      name: scene.name,
      campaign_id: campaignId,
      width: scene.width,
      height: scene.height,
      map_asset_id: scene.covered ? null : scene.map,
      visibility: 'master',
      status: 'active',
    }),
    [scene.id, scene.name, scene.width, scene.height, scene.map, scene.covered, campaignId]
  )
  const fog = useMemo(
    () => ({
      areas: Object.fromEntries(scene.fog.map((area, n) => [n, {...area, hidden: true}])),
      loaded: true,
      mode: '',
    }),
    [scene.fog]
  )
  const rooms = useMemo(() => scene.rooms.map((points, id) => ({id, points})), [scene.rooms])
  const tokenItems = scene.tokens.map(item => ({
    token: {
      id: item.id,
      scene_id: scene.id,
      display_name: item.label ?? '',
      name_visible: Boolean(item.label),
      visual_state: item.state,
      narrative_npc_id: item.person ? 'pessoa' : null,
      manual_variant_image_key: item.file,
    },
    x: Number(item.x),
    y: Number(item.y),
    size: Number(item.size),
    rotation: Number(item.rotation),
    flipped: item.flipped,
    asset: images[item.image],
    own: restricted && item.player,
    tokenBase,
  }))

  // A troca de cena só aparece inteira: avisa quando o mapa está pronto para pintar.
  const ready = useRef(onReady)
  ready.current = onReady
  useEffect(() => {
    const element = root.current
    let done = false
    const finish = () => {
      if (done) return
      done = true
      ready.current?.()
    }
    const look = async () => {
      const image = element.querySelector('.tt-map')
      if (!image?.complete || !image.naturalWidth) return
      await image.decode?.().catch(nothing)
      finish()
    }
    if (!stage.map_asset_id) {
      finish()
      return
    }
    element.addEventListener('load', look, true)
    void look()
    const timer = setTimeout(finish, WAIT_MAP)
    return () => {
      done = true
      clearTimeout(timer)
      element.removeEventListener('load', look, true)
    }
  }, [stage.map_asset_id])

  return (
    <div className="tv-stage" ref={root} inert>
      {scene.covered ? (
        <div className="tv-covered">Aguardando o mestre</div>
      ) : (
        <TabletopWorld
          mediaScope={campaignMediaScope(campaignId, 'scene:' + scene.id)}
          master
          asPlayer
          scene={stage}
          fit={fit}
          camera={view}
          mapAsset={maps[scene.map]}
          tokenItems={tokenItems}
          handlers={handlers}
          variantClient={supabase}
          viewer={userId}
          restricted={restricted}
          lighting={dark ? 'player' : ''}
          ambience={
            scene.environment && (
              <AmbienceLayer
                ambience={scene.environment}
                quality={quality}
                viewport={viewport}
                world={{width: scene.width * fit, height: scene.height * fit}}
                camera={view}
              />
            )
          }
          fog={fog}
        >
          {restricted && <CollectiveMask scene={scene} lanterns={dark ? lanterns : null} />}
          <RoomCovers rooms={rooms} scene={scene} />
        </TabletopWorld>
      )}
    </div>
  )
})
