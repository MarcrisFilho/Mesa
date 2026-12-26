import {memo, useEffect, useLayoutEffect, useRef} from 'react'
import {DoorClosed, DoorOpen, Flashlight, FlashlightOff, Crosshair, LocateFixed, Hourglass, Ear} from 'lucide-react'
import {compassName, directionLabel, directionTo, doorCenter, doorLabel, paintMask} from '../../lib/tabletop-vision.js'
import {createSheets, levelAt, paintLighting} from '../../lib/tabletop-lighting.js'
import {useLight} from './useSceneVision.js'
import './tabletop-vision.css'

/* Camadas da visão dentro do mapa (máscara, portas, mira) e os controles de quem joga.
   A máscara usa as medidas do mapa, então zoom e arrasto não pedem novo desenho. */

export const maskCap = dark => (window.matchMedia?.('(pointer: coarse)').matches ? 1024 : dark ? 1440 : 2048)

// Lê os tokens montados no mapa: posição (inclusive a do arrasto), giro e arte. A arte vira a
// silhueta da sombra. Só entra quem já está na tela, então a sombra não denuncia token escondido.
export function readBodies(world, scene) {
  const ratio = scene.width / (parseFloat(world.style.width) || 1)
  const bodies = []
  for (const element of world.querySelectorAll('.tt-token[data-token]')) {
    const {style} = element
    const value = name =>
      parseFloat(style.getPropertyValue('--tt-live-' + name) || style.getPropertyValue('--tt-' + name)) || 0
    bodies.push({
      id: element.dataset.token,
      element,
      x: (value('x') / 100) * scene.width,
      y: (value('y') / 100) * scene.height,
      size: (parseFloat(style.getPropertyValue('--tt-base')) || 0) * value('size') * ratio,
      angle: value('rotation'),
      flipped: value('flipped') < 0,
      image: element.querySelector('.tt-token-art img'),
    })
  }
  return bodies
}

// A arte olha para baixo na imagem, então 90 graus (sul) é a posição sem giro.
const FRONT = 90
export function dressTokens(view, lights, bodies, scene, geo) {
  for (const body of bodies) {
    const {style, dataset} = body.element,
      spot = lights.at(body.id)
    if (dataset.gesture) continue
    // Quem outra pessoa arrasta ou acabou de mover anda na tela de todos.
    if (spot && (body.id !== view.observer?.id || lights.away(body.id))) {
      style.setProperty('--tt-live-x', spot.x * 100 + '%')
      style.setProperty('--tt-live-y', spot.y * 100 + '%')
      dataset.walking = 'true'
      body.x = spot.x * scene.width
      body.y = spot.y * scene.height
    } else if (dataset.walking) {
      undoWalk(body.element)
      body.x = (parseFloat(style.getPropertyValue('--tt-x')) / 100) * scene.width
      body.y = (parseFloat(style.getPropertyValue('--tt-y')) / 100) * scene.height
    }
  }
  for (const lantern of view.lanterns()) {
    const body = bodies.find(item => item.id === lantern.id)
    if (!body) continue
    const turn = lantern.beam.direction - FRONT
    body.element.style.setProperty('--tt-aim', turn + 'deg')
    body.angle += turn
  }
  if (view.overview) return
  for (const body of bodies)
    if (body.element.classList.contains('is-own'))
      body.element.style.setProperty('--tt-lit', levelAt(view, geo, body.x, body.y, body.id, bodies).toFixed(3))
}
function undoWalk(element) {
  delete element.dataset.walking
  element.style.removeProperty('--tt-live-x')
  element.style.removeProperty('--tt-live-y')
}
function undressTokens(world) {
  for (const element of world?.querySelectorAll('.tt-token[data-token]') ?? []) {
    element.style.removeProperty('--tt-aim')
    element.style.removeProperty('--tt-lit')
    if (element.dataset.walking) undoWalk(element)
  }
}

export const VisionMask = memo(function VisionMask({view, lights, scene, geo, tokens}) {
  const canvas = useRef(null),
    latest = useRef(null),
    dark = view.mode === 'dark'
  latest.current = {view, geo}
  const paint = useRef(() => {})
  useLayoutEffect(() => {
    const element = canvas.current
    const scale = Math.min(1, maskCap(dark) / Math.max(scene.width, scene.height))
    element.width = Math.max(1, Math.round(scene.width * scale))
    element.height = Math.max(1, Math.round(scene.height * scale))
    const context = element.getContext('2d')
    let sheets = dark ? createSheets(element.width, element.height) : null
    const world = element.closest('.tt-world')
    let frame = 0,
      slow = 0
    // Aparelho sem placa de vídeo: desenhar a luz passa do tempo de um quadro. Baixa a definição
    // da máscara, que é suave mesmo, em vez de deixar o giro engasgar.
    const lighten = spent => {
      slow = spent > 11 ? slow + 1 : Math.max(0, slow - 1)
      if (slow < 6 || Math.max(element.width, element.height) <= 720) return
      slow = 0
      element.width = Math.round(element.width * 0.7)
      element.height = Math.round(element.height * 0.7)
      sheets = createSheets(element.width, element.height)
      paint.current()
    }
    // Sem contexto o fundo preto do elemento continua cobrindo tudo.
    paint.current = () => {
      frame = 0
      if (!context || context.isContextLost?.()) return
      const {view: current, geo: walls} = latest.current
      context.setTransform(element.width / scene.width, 0, 0, element.height / scene.height, 0, 0)
      if (dark) {
        const bodies = world ? readBodies(world, scene) : []
        if (!current.covered) dressTokens(current, lights, bodies, scene, walls)
        const started = performance.now()
        paintLighting(context, current, scene.width, scene.height, {bodies, sheets})
        lighten(performance.now() - started)
      } else paintMask(context, current, scene.width, scene.height)
      element.dataset.ready = 'true'
    }
    const soon = () => {
      frame ||= requestAnimationFrame(() => paint.current())
    }
    const lost = () => delete element.dataset.ready
    element.addEventListener('contextlost', lost)
    element.addEventListener('contextrestored', soon)
    // A sombra usa a arte do token: quando a imagem chega, desenha de novo.
    world?.addEventListener('load', soon, true)
    const stop = lights.subscribe(soon)
    return () => {
      stop()
      world?.removeEventListener('load', soon, true)
      if (dark) undressTokens(world)
      cancelAnimationFrame(frame)
      element.removeEventListener('contextlost', lost)
      element.removeEventListener('contextrestored', soon)
    }
  }, [scene, dark, lights])
  // Antes de o navegador pintar: posição, porta ou modo novos nunca aparecem com a máscara antiga.
  useLayoutEffect(() => paint.current(), [view, geo, tokens, scene, dark, lights])
  return <canvas ref={canvas} className="tt-vision-mask" aria-hidden="true" />
})

export function VisionDoors({doors, scene, label, title, disabled, onPress, waiting = []}) {
  if (!doors.length) return null
  return (
    <div className="tt-vision-doors">
      <svg viewBox={'0 0 ' + scene.width + ' ' + scene.height} preserveAspectRatio="none" aria-hidden="true">
        {doors.map(({id, line: [x1, y1, x2, y2], open}) => (
          <line
            key={id}
            {...{x1, y1, x2, y2}}
            className={open ? 'is-open' : undefined}
            vectorEffect="non-scaling-stroke"
          />
        ))}
      </svg>
      {doors.map(door => {
        const [x, y] = doorCenter(door.line),
          asked = waiting.includes(door.id)
        const Icon = asked ? Hourglass : door.open ? DoorOpen : DoorClosed
        return (
          <button
            key={door.id}
            type="button"
            className={'tt-vision-door' + (asked ? ' is-asked' : '') + (door.secret ? ' is-secret' : '')}
            style={{left: (x / scene.width) * 100 + '%', top: (y / scene.height) * 100 + '%'}}
            aria-label={label(door, asked)}
            title={title?.(door, asked) ?? label(door, asked)}
            disabled={disabled?.(door, asked)}
            onPointerDown={event => event.stopPropagation()}
            onClick={() => onPress(door)}
          >
            <Icon size={17} aria-hidden="true" />
          </button>
        )
      })}
    </div>
  )
}

// Captura o toque só enquanto a pessoa mira. A arte e a posição do marcador não mudam.
export function AimLayer({view, lights, scene, onCommit}) {
  const pointer = useRef(null)
  const {id} = view.observer,
    [ox, oy] = view.origin
  const light = useLight(lights, id)
  const turn = event => {
    const bounds = event.currentTarget.getBoundingClientRect()
    const x = ((event.clientX - bounds.left) / bounds.width) * scene.width,
      y = ((event.clientY - bounds.top) / bounds.height) * scene.height
    if (Math.hypot(x - ox, y - oy) > 3) lights.aim(id, {direction: directionTo(ox, oy, x, y), enabled: true})
  }
  useEffect(() => {
    const onKey = event => {
      if (event.key !== 'Escape' || pointer.current === null) return
      event.stopPropagation()
      pointer.current = null
      lights.cancel(id)
    }
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      if (pointer.current !== null) lights.cancel(id)
      pointer.current = null
    }
  }, [lights, id])
  const angle = (light.direction * Math.PI) / 180,
    far = Math.min(view.beam().range, Math.max(scene.width, scene.height) * 0.12)
  return (
    <div
      className="tt-vision-aim"
      onPointerDown={event => {
        if (event.button !== 0 || !event.isPrimary) return
        event.stopPropagation()
        event.preventDefault()
        event.currentTarget.setPointerCapture(event.pointerId)
        pointer.current = event.pointerId
        turn(event)
      }}
      onPointerMove={event => {
        if (pointer.current !== event.pointerId) return
        event.stopPropagation()
        turn(event)
      }}
      onPointerUp={event => {
        if (pointer.current !== event.pointerId) return
        event.stopPropagation()
        pointer.current = null
        turn(event)
        onCommit(id)
      }}
      onPointerCancel={event => {
        if (pointer.current !== event.pointerId) return
        pointer.current = null
        lights.cancel(id)
      }}
    >
      <svg viewBox={'0 0 ' + scene.width + ' ' + scene.height} preserveAspectRatio="none" aria-hidden="true">
        <line
          x1={ox}
          y1={oy}
          x2={ox + Math.cos(angle) * far}
          y2={oy + Math.sin(angle) * far}
          vectorEffect="non-scaling-stroke"
        />
      </svg>
    </div>
  )
}

// Clique único do mestre para marcar de onde vem um ruído. O ponto não é mostrado a ninguém.
export function PointPicker({onPick}) {
  return (
    <div
      className="tt-vision-aim"
      onPointerDown={event => {
        if (event.button !== 0 || !event.isPrimary) return
        event.stopPropagation()
        const bounds = event.currentTarget.getBoundingClientRect()
        onPick((event.clientX - bounds.left) / bounds.width, (event.clientY - bounds.top) / bounds.height)
      }}
    />
  )
}

export function LanternPanel({name, dark, lights, tokenId, aiming, aimButton, onAim, onCommit, onCenter, onExit}) {
  const light = useLight(lights, tokenId)
  const nudge = step => {
    lights.aim(tokenId, {direction: lights.get(tokenId).direction + step}, {glide: true})
    onCommit(tokenId, true)
  }
  const text = directionLabel(light.direction)
  return (
    <section className="tt-lantern" aria-label={onExit ? 'Prévia da visão de ' + name : 'Minha visão'}>
      <div className="tt-lantern-who">
        <small>{onExit ? 'VENDO COMO' : 'MINHA VISÃO'}</small>
        <strong>{name}</strong>
      </div>
      {dark && (
        <>
          <button
            type="button"
            className="tt-lantern-switch"
            aria-pressed={light.enabled}
            title={(light.enabled ? 'Apagar' : 'Acender') + ' a lanterna (T)'}
            onClick={() => {
              lights.aim(tokenId, {enabled: !light.enabled})
              onCommit(tokenId)
            }}
          >
            {light.enabled ? (
              <Flashlight size={18} aria-hidden="true" />
            ) : (
              <FlashlightOff size={18} aria-hidden="true" />
            )}
            {light.enabled ? 'Luz ligada' : 'Luz apagada'}
          </button>
          <div
            className="tt-lantern-dial"
            role="slider"
            tabIndex={0}
            aria-label="Direção da lanterna"
            aria-valuemin={0}
            aria-valuemax={359}
            aria-valuenow={Math.round(light.direction) % 360}
            aria-valuetext={text}
            title="Setas giram 5°. Com Shift, 1°. Q e E giram 15° em qualquer lugar do mapa."
            onKeyDown={event => {
              const sign = {ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1}[event.key]
              if (!sign || event.ctrlKey || event.metaKey || event.altKey) return
              event.preventDefault()
              event.stopPropagation()
              nudge(sign * (event.shiftKey ? 1 : 5))
            }}
          >
            <i style={{transform: `rotate(${light.direction}deg)`}} aria-hidden="true" />
          </div>
          <output className="tt-lantern-angle">{text}</output>
          <button type="button" aria-label="Girar 5 graus no sentido anti-horário" onClick={() => nudge(-5)}>
            −5°
          </button>
          <button type="button" aria-label="Girar 5 graus no sentido horário" onClick={() => nudge(5)}>
            +5°
          </button>
          <button
            type="button"
            ref={aimButton}
            aria-pressed={aiming}
            title="Mirar (G). Clique ou arraste no mapa; Esc sai. Também dá para segurar a roda do mouse no mapa."
            onClick={onAim}
          >
            <Crosshair size={17} aria-hidden="true" /> Mirar
          </button>
        </>
      )}
      <button type="button" title="Levar a câmera até o marcador" onClick={onCenter}>
        <LocateFixed size={17} aria-hidden="true" /> Centralizar
      </button>
      {onExit && (
        <button type="button" className="is-strong" onClick={onExit}>
          Sair da prévia
        </button>
      )}
    </section>
  )
}

const COVER = {
  loading: ['Conferindo a cena', 'O mapa aparece assim que a sua visão for confirmada.'],
  offline: ['Sem conexão', 'O mapa fica coberto até a mesa responder. Não precisa recarregar.'],
  failed: ['A mesa não respondeu', 'O mapa fica coberto até confirmar o que você pode ver.', true],
  denied: ['Cena indisponível', 'Você não tem acesso a esta cena agora.'],
  paused: ['Cena protegida', 'A visão está em manutenção. O mestre pode voltar a cena para Livre.'],
  map: ['Mapa em ajuste', 'O mestre trocou o mapa e precisa conferir as paredes.'],
  'no-token': ['Você não está nesta cena', 'Coloque seu token pelo painel Meu personagem ou peça ao mestre.'],
  'on-wall': ['Seu marcador está em cima de uma parede', 'Mova o marcador um pouco para voltar a enxergar.'],
}
export function VisionCover({reason, onRetry}) {
  const [title, text, retry] = COVER[reason] ?? COVER.loading
  return (
    <div className={'tt-vision-cover is-' + reason} role="status">
      <strong>{title}</strong>
      <span>{text}</span>
      {retry && (
        <button type="button" onClick={onRetry}>
          Tentar de novo
        </button>
      )}
    </div>
  )
}

export function NoiseCue({noise}) {
  const direction = Number.isInteger(noise.sector)
  const where = direction ? 'Vem do ' + compassName(noise.sector) : noise.sector === 'near' ? 'Bem perto de você' : ''
  return (
    <div className={'tt-noise' + (direction ? ' is-at-' + noise.sector : '')} role="status">
      <Ear size={18} aria-hidden="true" />
      <span>
        {noise.text}
        {where && <small>{where}</small>}
      </span>
    </div>
  )
}

export function DoorRequests({requests, doors, busy, onDecide, onLocate}) {
  if (!requests.length) return null
  return (
    <div className="tt-door-requests" role="status" aria-label="Pedidos de porta">
      {requests.map(request => (
        <article key={request.id}>
          <button type="button" className="tt-door-where" onClick={() => onLocate(request.door)}>
            <b>{request.name}</b> quer abrir a {doorLabel(doors, request.door)}
          </button>
          <button type="button" className="is-strong" disabled={busy} onClick={() => onDecide(request, true)}>
            Abrir
          </button>
          <button type="button" disabled={busy} onClick={() => onDecide(request, false)}>
            Negar
          </button>
        </article>
      ))}
    </div>
  )
}
