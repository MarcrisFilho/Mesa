import {useCallback, useEffect, useRef, useState} from 'react'
import {rulerDistance, rulerLabel} from '../../lib/tabletop-tools.js'

export {
  DEFAULT_SQUARE,
  cameraFor,
  readSquareSize,
  rulerDistance,
  rulerLabel,
  storeSquareSize,
  viewCenter,
} from '../../lib/tabletop-tools.js'

/* Ferramentas leves da Mesa: régua, ping, "trazer todos para cá" e a faixa de
   ícones com dicas. Régua e dicas rodam só no navegador. Ping e "trazer todos"
   usam uma mensagem de broadcast do Realtime, sem gravar nada no banco. */

const PING_LIFETIME = 1800
const PING_GAP = 600
const MAX_PINGS = 12
const inside = value => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1

export function useTabletopSignals({client, sceneId, userId, name, master, ownerId, onBring}) {
  const [pings, setPings] = useState([])
  const channel = useRef(null),
    lastPing = useRef(0),
    bring = useRef(onBring),
    timers = useRef(new Set())
  useEffect(() => {
    bring.current = onBring
  }, [onBring])
  const addPing = useCallback((payload, mine = false) => {
    if (!payload || !inside(payload.x) || !inside(payload.y)) return
    const ping = {
      id: (payload.from ?? 'local') + ':' + (payload.at ?? Date.now()) + ':' + Math.random().toString(36).slice(2, 7),
      x: payload.x,
      y: payload.y,
      name: typeof payload.name === 'string' ? payload.name.slice(0, 40) : '',
      mine,
    }
    setPings(current => [...current.slice(-(MAX_PINGS - 1)), ping])
    const timer = setTimeout(() => {
      timers.current.delete(timer)
      setPings(current => current.filter(item => item.id !== ping.id))
    }, PING_LIFETIME)
    timers.current.add(timer)
  }, [])
  useEffect(() => {
    if (!client || !sceneId) return
    const room = client.channel('mesa-tt-sinais-' + sceneId, {config: {broadcast: {self: false, ack: false}}})
    room.on('broadcast', {event: 'ping'}, ({payload}) => addPing(payload))
    room.on('broadcast', {event: 'trazer'}, ({payload}) => {
      if (master || !payload || payload.from !== ownerId || !inside(payload.x) || !inside(payload.y)) return
      bring.current?.(payload)
    })
    room.subscribe()
    channel.current = room
    const pending = timers.current
    return () => {
      channel.current = null
      for (const timer of pending) clearTimeout(timer)
      pending.clear()
      setPings([])
      void client.removeChannel(room)
    }
  }, [client, sceneId, master, ownerId, addPing])
  const sendPing = useCallback(
    (x, y) => {
      const now = Date.now()
      if (now - lastPing.current < PING_GAP || !inside(x) || !inside(y)) return false
      lastPing.current = now
      const payload = {x, y, name, from: userId, at: now}
      addPing(payload, true)
      void channel.current?.send?.({type: 'broadcast', event: 'ping', payload})
      return true
    },
    [addPing, name, userId]
  )
  const sendBring = useCallback(
    point => {
      if (!master || !point) return false
      void channel.current?.send?.({
        type: 'broadcast',
        event: 'trazer',
        payload: {x: point.x, y: point.y, zoom: point.zoom, from: userId, at: Date.now()},
      })
      return true
    },
    [master, userId]
  )
  return {pings, sendPing, sendBring}
}

/** Camada dentro do mapa: captura o clique da régua/ping e desenha pings e a linha. */
export function MapToolLayer({mode, scene, pings, onPing, squareSize}) {
  const [ruler, setRuler] = useState(null)
  const clearTimer = useRef(0)
  useEffect(() => () => clearTimeout(clearTimer.current), [])
  const capturing = mode === 'measure' || mode === 'ping'
  const point = event => {
    const bounds = event.currentTarget.getBoundingClientRect()
    if (!bounds.width || !bounds.height) return null
    return {
      x: Math.min(1, Math.max(0, (event.clientX - bounds.left) / bounds.width)),
      y: Math.min(1, Math.max(0, (event.clientY - bounds.top) / bounds.height)),
    }
  }
  const distance = ruler && rulerDistance(ruler.start, ruler.end, scene, squareSize)
  return (
    <div
      className={'tt-tool-layer' + (capturing ? ' is-capturing is-' + mode : '')}
      onPointerDown={event => {
        if (!capturing || event.button > 0) return
        event.stopPropagation()
        const at = point(event)
        if (!at) return
        if (mode === 'ping') {
          onPing(at.x, at.y)
          return
        }
        clearTimeout(clearTimer.current)
        event.currentTarget.setPointerCapture?.(event.pointerId)
        setRuler({start: at, end: at, dragging: true})
      }}
      onPointerMove={event => {
        if (mode !== 'measure' || !ruler?.dragging) return
        event.stopPropagation()
        const at = point(event)
        if (at) setRuler(current => (current ? {...current, end: at} : current))
      }}
      onPointerUp={event => {
        if (mode !== 'measure' || !ruler?.dragging) return
        event.stopPropagation()
        setRuler(current => (current ? {...current, dragging: false} : current))
        clearTimeout(clearTimer.current)
        clearTimer.current = setTimeout(() => setRuler(null), 2500)
      }}
      onPointerCancel={() => setRuler(null)}
    >
      {ruler && mode === 'measure' && (
        <>
          <svg
            className="tt-ruler"
            viewBox={'0 0 ' + scene.width + ' ' + scene.height}
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <line
              x1={ruler.start.x * scene.width}
              y1={ruler.start.y * scene.height}
              x2={ruler.end.x * scene.width}
              y2={ruler.end.y * scene.height}
              vectorEffect="non-scaling-stroke"
            />
            <circle
              cx={ruler.start.x * scene.width}
              cy={ruler.start.y * scene.height}
              r="1"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
          {distance?.pixels > 2 && (
            <span
              className="tt-ruler-label"
              role="status"
              style={{left: ruler.end.x * 100 + '%', top: ruler.end.y * 100 + '%'}}
            >
              {rulerLabel(distance)}
            </span>
          )}
        </>
      )}
      {pings.map(ping => (
        <span
          key={ping.id}
          className={'tt-ping' + (ping.mine ? ' is-mine' : '')}
          style={{left: ping.x * 100 + '%', top: ping.y * 100 + '%'}}
          aria-hidden="true"
        >
          <i />
          <i />
          {ping.name && <b>{ping.name}</b>}
        </span>
      ))}
    </div>
  )
}

/** Botão da faixa de ferramentas com dica rica (nome, atalho, o que faz e como usar). */
export function RailButton({
  icon: Icon,
  label,
  shortcut,
  description,
  how,
  active,
  pressable,
  badge,
  disabled,
  onClick,
}) {
  return (
    <button
      type="button"
      className={'tt-rail-btn' + (active ? ' is-active' : '')}
      aria-label={shortcut ? label + ' (' + shortcut + ')' : label}
      aria-pressed={pressable ? Boolean(active) : undefined}
      disabled={disabled}
      onClick={onClick}
    >
      <Icon size={18} aria-hidden="true" />
      {badge}
      <span className="tt-tip" role="tooltip">
        <span className="tt-tip-head">
          <b>{label}</b>
          {shortcut && <kbd>{shortcut}</kbd>}
        </span>
        {description && <span>{description}</span>}
        {how && <em>{how}</em>}
      </span>
    </button>
  )
}

const typing = target =>
  target instanceof HTMLElement &&
  (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))

/** Atalhos de teclado da Mesa. Ignora quando alguém digita ou há janela aberta. */
export function useToolShortcuts(map, enabled = true) {
  const latest = useRef(map)
  useEffect(() => {
    latest.current = map
  }, [map])
  useEffect(() => {
    if (!enabled) return
    const onKey = event => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || typing(event.target)) return
      if (document.querySelector('dialog[open]')) return
      const action = latest.current[event.key.length === 1 ? event.key.toLowerCase() : event.key]
      if (!action) return
      event.preventDefault()
      action()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [enabled])
}
