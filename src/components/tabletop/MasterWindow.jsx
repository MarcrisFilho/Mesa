import {useEffect, useRef} from 'react'
import {Dices, Map, RotateCcw, Swords, Users, X} from 'lucide-react'
import './master-window.css'

const tabs = [
  ['scenes', 'Cena', Map],
  ['characters', 'Personagens', Users],
  ['combat', 'Combate', Swords],
  ['dice', 'Dados', Dices],
]
const margin = 8
const coordinates = ['x', 'y', 'width', 'height']
const edges = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw']

function savedGeometry(key) {
  try {
    const value = JSON.parse(localStorage.getItem(key))
    return value && coordinates.every(name => Number.isFinite(value[name])) && value.width > 0 && value.height > 0
      ? value
      : null
  } catch {
    return null
  }
}

function limits(frame) {
  const topbar = frame.closest('.shell-tabletop')?.querySelector('.topbar')
  const top = Math.max(margin, (topbar?.getBoundingClientRect().bottom ?? 0) + 4)
  const right = window.innerWidth - margin,
    bottom = window.innerHeight - margin
  return {top, right, bottom, minWidth: Math.min(340, right - margin), minHeight: Math.min(240, bottom - top)}
}

function fit(value, frame) {
  const {top, right, bottom, minWidth, minHeight} = limits(frame)
  const width = Math.min(right - margin, Math.max(minWidth, value.width))
  const height = Math.min(bottom - top, Math.max(minHeight, value.height))
  return {
    width,
    height,
    x: Math.max(margin, Math.min(value.x, right - width)),
    y: Math.max(top, Math.min(value.y, bottom - height)),
  }
}

function paint(frame, value) {
  if (value) frame.style.right = 'auto'
  else frame.style.removeProperty('right')
  for (const name of coordinates) {
    if (value) frame.style.setProperty('--mp-' + name, Math.round(value[name]) + 'px')
    else frame.style.removeProperty('--mp-' + name)
  }
}

// Também serve à Central do Mestre: sem `sections` a janela não mostra abas próprias.
export default function MasterWindow({
  open,
  scene,
  tab,
  onTab,
  onClose,
  children,
  opener,
  live,
  viewer,
  windowId = 'tt-master-window',
  title = 'Painel do Mestre',
  titleOf = 'do Painel do Mestre',
  storageName = 'master-window',
  sections = tabs,
  className = '',
  raised = false,
  keep = false,
  // Abas em coluna na lateral, com a tecla de atalho: libera altura e deixa a janela estreita.
  rail = false,
  actions,
  onRaise,
}) {
  const frame = useRef(null),
    gesture = useRef(null),
    animation = useRef(0),
    saved = useRef(null),
    opened = useRef(false)
  const storageKey = 'mesa.tabletop.' + storageName + '.v21.' + viewer
  const titleId = windowId + '-title'
  useEffect(() => {
    if (!open) return
    const element = frame.current
    saved.current = savedGeometry(storageKey)
    const resize = () => paint(element, saved.current ? fit(saved.current, element) : null)
    const close = event => {
      if (
        event.key === 'Escape' &&
        element.contains(document.activeElement) &&
        !event.defaultPrevented &&
        !document.querySelector('dialog[open]')
      ) {
        event.preventDefault()
        onClose()
      }
    }
    window.addEventListener('resize', resize)
    window.addEventListener('keydown', close)
    resize()
    element.focus({preventScroll: true})
    return () => {
      cancelAnimationFrame(animation.current)
      animation.current = 0
      gesture.current = null
      window.removeEventListener('resize', resize)
      window.removeEventListener('keydown', close)
      opener.current?.focus({preventScroll: true})
    }
  }, [open, onClose, opener, storageKey])

  function save(value) {
    saved.current = value
    paint(frame.current, value)
    try {
      if (value) localStorage.setItem(storageKey, JSON.stringify(value))
      else localStorage.removeItem(storageKey)
    } catch {
      /* A janela também funciona sem armazenamento local. */
    }
  }

  // resize: '' move a janela; n, s, e, w e os cantos puxam aquela borda.
  function start(event, resize) {
    if (!event.isPrimary || event.button !== 0 || (!resize && event.target.closest('button'))) return
    event.preventDefault()
    const {x, y, width, height} = frame.current.getBoundingClientRect()
    gesture.current = {
      id: event.pointerId,
      origin: {x, y, width, height},
      startX: event.clientX,
      startY: event.clientY,
      resize,
    }
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  function getNext(event, active) {
    const dx = event.clientX - active.startX,
      dy = event.clientY - active.startY
    if (!active.resize) return fit({...active.origin, x: active.origin.x + dx, y: active.origin.y + dy}, frame.current)
    const {top, right, bottom, minWidth, minHeight} = limits(frame.current),
      {origin, resize} = active
    let {x, y, width, height} = origin
    if (resize.includes('e')) width = Math.min(right - origin.x, Math.max(minWidth, origin.width + dx))
    if (resize.includes('s')) height = Math.min(bottom - origin.y, Math.max(minHeight, origin.height + dy))
    if (resize.includes('w')) {
      const edge = origin.x + origin.width
      x = Math.max(margin, Math.min(edge - minWidth, origin.x + dx))
      width = edge - x
    }
    if (resize.includes('n')) {
      const edge = origin.y + origin.height
      y = Math.max(top, Math.min(edge - minHeight, origin.y + dy))
      height = edge - y
    }
    return fit({x, y, width, height}, frame.current)
  }
  function move(event) {
    const active = gesture.current
    if (active?.id !== event.pointerId) return
    active.next = getNext(event, active)
    if (!animation.current)
      animation.current = requestAnimationFrame(() => {
        animation.current = 0
        if (gesture.current === active) paint(frame.current, active.next)
      })
  }
  function finish(event) {
    const active = gesture.current
    if (active?.id !== event.pointerId) return
    gesture.current = null
    cancelAnimationFrame(animation.current)
    animation.current = 0
    if (event.type === 'pointerup') save(getNext(event, active))
    else paint(frame.current, saved.current ? fit(saved.current, frame.current) : null)
  }
  function resizeByKey(event) {
    const steps = {ArrowLeft: [-24, 0], ArrowRight: [24, 0], ArrowUp: [0, -24], ArrowDown: [0, 24]}
    const step = steps[event.key]
    if (!step) return
    event.preventDefault()
    const {x, y, width, height} = frame.current.getBoundingClientRect()
    save(fit({x, y, width: width + step[0], height: height + step[1]}, frame.current))
  }
  // `keep`: depois de aberta, fechar só esconde. O conteúdo continua montado.
  if (open) opened.current = true
  else if (!keep) opened.current = false
  if (!opened.current) return null
  const drag = {onPointerMove: move, onPointerUp: finish, onPointerCancel: finish, onLostPointerCapture: finish}
  return (
    <section
      id={windowId}
      className={
        'tt-master-window' +
        (sections.length ? '' : ' is-plain') +
        (rail ? ' has-rail' : '') +
        (raised ? ' is-raised' : '') +
        (open ? ' ' : ' is-away ') +
        className
      }
      role="dialog"
      aria-labelledby={titleId}
      ref={frame}
      tabIndex={-1}
      inert={!open}
      onPointerDownCapture={onRaise}
      onFocusCapture={onRaise}
    >
      <header className="tt-master-bar" onPointerDown={event => start(event, false)} {...drag}>
        <div>
          <h2 id={titleId}>{title}</h2>
          <span className="tt-master-scene">
            <Map size={13} />
            {scene?.name ?? 'Sem cena'}
          </span>
        </div>
        <div className="tt-master-window-actions">
          {actions}
          <button
            type="button"
            className="tt-master-icon"
            aria-label={'Restaurar tamanho e posição ' + titleOf}
            title="Restaurar janela"
            onClick={() => save(null)}
          >
            <RotateCcw size={16} />
          </button>
          <button
            type="button"
            className="tt-master-icon"
            aria-label={'Fechar ' + title}
            title="Fechar"
            onClick={onClose}
          >
            <X size={20} />
          </button>
        </div>
      </header>
      {sections.length > 0 && (
        <nav className="tt-master-nav" aria-label={'Seções ' + titleOf}>
          {sections.map(([key, label, Icon], index) => (
            <button
              type="button"
              key={key}
              aria-current={tab === key ? 'page' : undefined}
              aria-keyshortcuts={rail ? String(index + 1) : undefined}
              title={rail ? label + ' (tecla ' + (index + 1) + ')' : undefined}
              onClick={() => onTab(key)}
            >
              <Icon size={16} aria-hidden="true" />
              {label}
              {key === 'combat' && live && <span className="tt-encounter-dot" aria-label="Combate ativo" />}
            </button>
          ))}
        </nav>
      )}
      <div className="tt-master-body" data-section={tab}>
        {children}
      </div>
      {edges.map(edge => (
        <span
          key={edge}
          className={'tt-master-edge tt-master-edge-' + edge}
          aria-hidden="true"
          onPointerDown={event => start(event, edge)}
          {...drag}
        />
      ))}
      <button
        type="button"
        className="tt-master-resize"
        aria-label={'Redimensionar ' + title}
        title="Arraste qualquer borda para redimensionar, ou use as setas aqui"
        onPointerDown={event => start(event, 'se')}
        {...drag}
        onKeyDown={resizeByKey}
      />
    </section>
  )
}
