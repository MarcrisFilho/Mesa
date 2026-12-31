import {useCallback, useEffect, useRef, useState} from 'react'
import {rulerDistance, rulerLabel} from '../../lib/tabletop-tools.js'
import {
  MAX_MARKS,
  addMark,
  canErase,
  chunkMarks,
  cleanMark,
  cleanMarks,
  lastMarkOf,
  readStoredMarks,
  storeMarks,
} from '../../lib/tabletop-marks.js'

export {
  DEFAULT_SQUARE,
  cameraFor,
  readSquareSize,
  rulerDistance,
  rulerLabel,
  storeSquareSize,
  viewCenter,
} from '../../lib/tabletop-tools.js'

/* Ferramentas leves da Mesa: régua, ping, laser, desenho, áreas de efeito,
   "trazer todos para cá" e a faixa de ícones com dicas. Régua e dicas rodam só
   no navegador. O resto usa mensagens de broadcast do Realtime, sem gravar nada
   no banco: as marcações ficam no navegador do mestre, que as reenvia para quem
   entra na cena. */

const PING_LIFETIME = 1800
const PING_GAP = 600
const MAX_PINGS = 12
const LASER_GAP = 60
const LASER_TRAIL = 700
const LASER_POINTS = 14
const LASER_LIFETIME = 1400
const inside = value => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1

export function useTabletopSignals({client, sceneId, userId, name, master, ownerId, onBring, color}) {
  const [pings, setPings] = useState([])
  const [marks, setMarks] = useState([])
  const [lasers, setLasers] = useState({})
  const channel = useRef(null),
    lastPing = useRef(0),
    bring = useRef(onBring),
    timers = useRef(new Set()),
    marksRef = useRef([]),
    replyTimer = useRef(0),
    laserSent = useRef(0)
  marksRef.current = marks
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
  const pushLaser = useCallback(payload => {
    if (!payload || typeof payload.from !== 'string' || !inside(payload.x) || !inside(payload.y)) return
    const now = Date.now()
    setLasers(current => {
      const previous = current[payload.from]
      const points = [
        ...(previous?.points ?? []).filter(point => now - point.t < LASER_TRAIL),
        {x: payload.x, y: payload.y, t: now},
      ]
      return {
        ...current,
        [payload.from]: {
          points: points.slice(-LASER_POINTS),
          color: typeof payload.color === 'string' ? payload.color : 'ambar',
          name: typeof payload.name === 'string' ? payload.name.slice(0, 40) : '',
          seen: now,
        },
      }
    })
  }, [])
  // Apaga rastros velhos do laser (só roda enquanto existe algum laser na tela).
  const laserActive = Object.keys(lasers).length > 0
  useEffect(() => {
    if (!laserActive) return
    const timer = setInterval(() => {
      const now = Date.now()
      setLasers(current => {
        const next = {}
        for (const [key, laser] of Object.entries(current)) {
          const points = laser.points.filter(point => now - point.t < LASER_TRAIL)
          if (now - laser.seen < LASER_LIFETIME)
            next[key] = {...laser, points: points.length ? points : laser.points.slice(-1)}
        }
        return next
      })
    }, 90)
    return () => clearInterval(timer)
  }, [laserActive])
  // Marcações do mestre ficam guardadas no navegador dele, por cena. Sem banco.
  useEffect(() => {
    setMarks(master && sceneId ? readStoredMarks(sceneId) : [])
  }, [master, sceneId])
  const persist = useCallback(
    next => {
      if (master && sceneId) storeMarks(sceneId, next)
    },
    [master, sceneId]
  )
  const updateMarks = useCallback(
    change => {
      setMarks(current => {
        const next = change(current)
        if (next !== current) persist(next)
        return next
      })
    },
    [persist]
  )
  const send = useCallback((event, payload) => {
    void channel.current?.send?.({type: 'broadcast', event, payload})
  }, [])
  const replyMarks = useCallback(() => {
    clearTimeout(replyTimer.current)
    replyTimer.current = setTimeout(() => {
      const parts = chunkMarks(marksRef.current)
      if (!parts.length) parts.push([])
      parts.forEach((list, part) => send('marcas', {from: userId, part, total: parts.length, marks: list}))
    }, 400)
  }, [send, userId])
  useEffect(() => {
    if (!client || !sceneId) return
    const room = client.channel('mesa-tt-sinais-' + sceneId, {config: {broadcast: {self: false, ack: false}}})
    room.on('broadcast', {event: 'ping'}, ({payload}) => addPing(payload))
    room.on('broadcast', {event: 'trazer'}, ({payload}) => {
      if (master || !payload || payload.from !== ownerId || !inside(payload.x) || !inside(payload.y)) return
      bring.current?.(payload)
    })
    room.on('broadcast', {event: 'laser'}, ({payload}) => pushLaser(payload))
    room.on('broadcast', {event: 'marca'}, ({payload}) => {
      const mark = cleanMark(payload?.mark)
      if (mark && mark.by === payload.from) updateMarks(current => addMark(current, mark))
    })
    room.on('broadcast', {event: 'apagar'}, ({payload}) => {
      if (!payload?.from) return
      updateMarks(current => {
        const mark = current.find(item => item.id === payload.id)
        if (!mark || (mark.by !== payload.from && payload.from !== ownerId)) return current
        return current.filter(item => item.id !== mark.id)
      })
    })
    room.on('broadcast', {event: 'limpar'}, ({payload}) => {
      if (!payload?.from) return
      if (payload.scope === 'all' && payload.from === ownerId) updateMarks(current => (current.length ? [] : current))
      else if (payload.scope === 'mine')
        updateMarks(current =>
          current.some(item => item.by === payload.from) ? current.filter(item => item.by !== payload.from) : current
        )
    })
    // Quem entra pede as marcações; só o mestre responde (ele guarda a lista).
    room.on('broadcast', {event: 'pedir-marcas'}, () => {
      if (master) replyMarks()
    })
    room.on('broadcast', {event: 'marcas'}, ({payload}) => {
      if (master || !payload || payload.from !== ownerId) return
      const list = cleanMarks(payload.marks)
      setMarks(current => (payload.part === 0 ? list : [...current, ...list].slice(-MAX_MARKS)))
    })
    room.subscribe(status => {
      if (status === 'SUBSCRIBED' && !master)
        void room.send?.({type: 'broadcast', event: 'pedir-marcas', payload: {from: userId}})
    })
    channel.current = room
    const pending = timers.current
    return () => {
      channel.current = null
      for (const timer of pending) clearTimeout(timer)
      pending.clear()
      clearTimeout(replyTimer.current)
      setPings([])
      setLasers({})
      void client.removeChannel(room)
    }
  }, [client, sceneId, master, ownerId, userId, addPing, pushLaser, updateMarks, replyMarks])
  const sendPing = useCallback(
    (x, y) => {
      const now = Date.now()
      if (now - lastPing.current < PING_GAP || !inside(x) || !inside(y)) return false
      lastPing.current = now
      const payload = {x, y, name, from: userId, at: now}
      addPing(payload, true)
      send('ping', payload)
      return true
    },
    [addPing, name, userId, send]
  )
  const sendBring = useCallback(
    point => {
      if (!master || !point) return false
      send('trazer', {x: point.x, y: point.y, zoom: point.zoom, from: userId, at: Date.now()})
      return true
    },
    [master, userId, send]
  )
  /** Laser: no máximo uma mensagem a cada 60 ms enquanto a pessoa arrasta. */
  const sendLaser = useCallback(
    (x, y, force = false) => {
      if (!inside(x) || !inside(y)) return
      const payload = {x, y, from: userId, name, color}
      pushLaser(payload)
      const now = Date.now()
      if (!force && now - laserSent.current < LASER_GAP) return
      laserSent.current = now
      send('laser', payload)
    },
    [userId, name, color, pushLaser, send]
  )
  const placeMark = useCallback(
    mark => {
      const clean = cleanMark({...mark, by: userId})
      if (!clean) return false
      updateMarks(current => addMark(current, clean))
      send('marca', {from: userId, mark: clean})
      return true
    },
    [userId, updateMarks, send]
  )
  const eraseMark = useCallback(
    id => {
      const mark = marksRef.current.find(item => item.id === id)
      if (!canErase(mark, userId, master)) return false
      updateMarks(current => current.filter(item => item.id !== id))
      send('apagar', {from: userId, id})
      return true
    },
    [userId, master, updateMarks, send]
  )
  const undoMark = useCallback(() => {
    const mark = lastMarkOf(marksRef.current, userId)
    return mark ? eraseMark(mark.id) : false
  }, [userId, eraseMark])
  const clearMarks = useCallback(
    scope => {
      if (scope === 'all' && !master) return false
      updateMarks(current => (scope === 'all' ? [] : current.filter(item => item.by !== userId)))
      send('limpar', {from: userId, scope})
      return true
    },
    [master, userId, updateMarks, send]
  )
  return {pings, sendPing, sendBring, marks, lasers, sendLaser, placeMark, eraseMark, undoMark, clearMarks}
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
          className={'tt-ping' + (ping.mine ? ' is-mine' : '') + (ping.signal ? ' is-signal' : '')}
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
  tour,
}) {
  return (
    <button
      type="button"
      data-tour={tour}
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

/**
 * A tecla é de uma janela, não do mapa: há um diálogo por cima de tudo ou o foco está num botão de painel.
 * Um painel que divide a tela com o mapa não prende os atalhos.
 */
export const keyBelongsToWindow = target =>
  Boolean(document.querySelector('dialog:modal') || (target instanceof Element && target.closest('dialog[open] *')))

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
      if (keyBelongsToWindow(event.target)) return
      const action = latest.current[event.key.length === 1 ? event.key.toLowerCase() : event.key]
      if (!action) return
      event.preventDefault()
      action()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [enabled])
}
