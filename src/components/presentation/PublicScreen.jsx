import {memo, useEffect, useLayoutEffect, useRef, useState} from 'react'
import {UserRound} from 'lucide-react'
import PrivateImage from '../PrivateImage'
import {campaignMediaScope} from '../../lib/private-image-policy.js'
import {PublicStage, useAssets} from './PublicStage.jsx'
import './presentation.css'

const ROLL_TIME = 9000
const share = ([current, max]) => (max > 0 ? Math.max(0, Math.min(1, current / max)) : 0)

function Bar({kind, label, value}) {
  if (!value || value[0] === null || value[1] === null) return null
  return (
    <span className={'tv-bar is-' + kind}>
      <i style={{transform: `scaleX(${share(value)})`}} />
      <b>{label}</b>
      <span>
        {value[0]}/{value[1]}
      </span>
    </span>
  )
}

/* Painel pequeno no canto de baixo, à esquerda, por cima do mapa: uma linha por personagem. */
const Hud = memo(function Hud({people, style, campaignId, userId}) {
  const full = style === 'full'
  const portraits = useAssets(full ? people.map(person => person.portrait) : [], userId)
  if (!people.length) return null
  return (
    <ul className={'tv-hud is-' + style} data-count={people.length}>
      {people.map(person => (
        <li key={person.id} className={person.pv?.[1] > 0 && person.pv[0] <= 0 ? 'is-down' : undefined}>
          {full && (
            <span className="tv-face">
              <PrivateImage
                asset={portraits[person.portrait]}
                mediaScope={campaignMediaScope(campaignId)}
                variant="token"
                alt=""
                loading="eager"
                fallback={<UserRound aria-hidden="true" />}
              />
            </span>
          )}
          <strong>{person.name}</strong>
          <Bar kind="pv" label="PV" value={person.pv} />
          <Bar kind="san" label="SAN" value={person.san} />
          <Bar kind="pe" label="PE" value={person.pe} />
        </li>
      ))}
    </ul>
  )
})

function Combat({combat, style}) {
  if (!combat) return null
  const turn = combat.order.find(item => item.turn)
  return (
    <div className="tv-combat">
      <span className="tv-round">Rodada {combat.round}</span>
      {style === 'full' && combat.order.length > 0 ? (
        <ol>
          {combat.order.map((item, n) => (
            <li key={n} className={(item.turn ? 'is-turn' : '') + (item.player ? ' is-player' : '')}>
              {item.name}
            </li>
          ))}
        </ol>
      ) : (
        turn && (
          <span className="tv-turn">
            Vez de <strong>{turn.name}</strong>
          </span>
        )
      )}
    </div>
  )
}

function Roll({roll}) {
  const [gone, setGone] = useState('')
  useEffect(() => {
    if (!roll) return
    const timer = setTimeout(() => setGone(roll.id), ROLL_TIME)
    return () => clearTimeout(timer)
  }, [roll?.id]) // eslint-disable-line react-hooks/exhaustive-deps -- a mesma rolagem não recomeça a contagem
  if (!roll || gone === roll.id) return null
  return (
    <div className="tv-roll" key={roll.id}>
      <span>
        {roll.who && <strong>{roll.who}</strong>}
        {roll.name}
      </span>
      <b>{roll.total}</b>
    </div>
  )
}

/** Mapa e HUD de uma mesma leitura. Guarda o último quadro inteiro até o próximo estar pronto. */
function Frame({view, campaignId, userId, quality, onReady, lanterns}) {
  const area = useRef(null)
  const [viewport, setViewport] = useState(null)
  useLayoutEffect(() => {
    const measure = () => {
      // offsetWidth ignora a escala da prévia do mestre: ela desenha no tamanho real da TV.
      const {offsetWidth: width, offsetHeight: height} = area.current
      setViewport(known => (known?.width === width && known.height === height ? known : {width, height}))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(area.current)
    return () => observer.disconnect()
  }, [])
  const {scene} = view
  return (
    <>
      <div className="tv-map" ref={area}>
        {viewport?.width > 0 && (
          <PublicStage {...{campaignId, userId, scene, viewport, quality, onReady, lanterns}} camera={view.camera} />
        )}
        <Combat combat={view.combat} style={view.style} />
        <Roll roll={view.roll} />
        <Hud people={view.hud} style={view.style} campaignId={campaignId} userId={userId} />
      </div>
    </>
  )
}

export function Waiting({children}) {
  return (
    <div className="tv-waiting">
      <img src="/assets/branding/mesa-logo-original-376-v1.webp" alt="MESA" width="376" height="205" />
      {children && <p>{children}</p>}
    </div>
  )
}

const pictureOf = scene =>
  scene.id + ':' + (scene.covered ? 'coberta' : scene.map) + ':' + scene.width + 'x' + scene.height

/**
 * A tela dos jogadores. O mestre usa este mesmo componente na prévia. Cena nova é montada por baixo e
 * só troca quando o mapa dela está pronto: nunca há mapa de uma cena com token de outra. `lanterns` são
 * as lanternas ao vivo da cena mostrada; sem elas valem as da projeção.
 */
export default function PublicScreen({
  view,
  campaignId,
  userId,
  quality = 'auto',
  waiting = '',
  onShown,
  lanterns = null,
}) {
  const live = view?.active && !view.blackout && view.scene ? view : null
  const [shown, setShown] = useState(null)
  const swap = live && (!shown || pictureOf(shown.scene) !== pictureOf(live.scene) || shown.session !== live.session)
  const latest = useRef(live)
  latest.current = live
  useEffect(() => {
    // Tela preta, fim e espera não aguardam nada: o quadro antigo é esquecido na hora.
    if (!live) setShown(null)
    else if (!swap) setShown(live)
  }, [live, swap])
  const current = live ? (swap ? shown : live) : null
  const revision = view?.active && !swap ? view.revision : null
  useEffect(() => {
    if (revision !== null) onShown?.(revision)
  }, [revision, onShown])
  const layers = [
    current && {key: current.session + pictureOf(current.scene), view: current},
    swap && {key: live.session + pictureOf(live.scene), view: live, next: true},
  ].filter(Boolean)
  return (
    <div className="tv-screen">
      {layers.map(layer => (
        <div className={'tv-frame' + (layer.next ? ' is-next' : '')} key={layer.key} aria-hidden={layer.next}>
          <Frame
            view={layer.view}
            {...{campaignId, userId, quality}}
            lanterns={layer.view.scene.id === live.scene.id ? lanterns : null}
            onReady={() => {
              const now = latest.current
              if (now && now.session + pictureOf(now.scene) === layer.key) setShown(now)
            }}
          />
        </div>
      ))}
      {view?.active && view.blackout && <div className="tv-black" />}
      {!live && !(view?.active && view.blackout) && <Waiting>{waiting}</Waiting>}
      {live && !current && <Waiting />}
    </div>
  )
}
