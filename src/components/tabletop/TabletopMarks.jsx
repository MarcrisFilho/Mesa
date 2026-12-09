import {useEffect, useLayoutEffect, useRef, useState} from 'react'
import {areaGeometry, canErase, colorValue, simplifyStroke} from '../../lib/tabletop-marks.js'

/* Camada das marcações dentro do mapa: desenho à mão livre, áreas de efeito e
   laser. Tudo é desenhado em SVG com as medidas do mapa, então acompanha o zoom. */

const MIN_STEP = 0.0025
const pointIn = event => {
  const bounds = event.currentTarget.getBoundingClientRect()
  if (!bounds.width || !bounds.height) return null
  return [
    Math.min(1, Math.max(0, (event.clientX - bounds.left) / bounds.width)),
    Math.min(1, Math.max(0, (event.clientY - bounds.top) / bounds.height)),
  ]
}
const newId = () =>
  typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : Date.now().toString(36) + Math.random().toString(36).slice(2, 10)
const toPixels = (points, scene) => points.map(([x, y]) => x * scene.width + ',' + y * scene.height).join(' ')

function AreaShape({mark, scene, squareSize, className, onErase}) {
  const shape = areaGeometry(mark, scene, squareSize)
  const color = colorValue(mark.color)
  const common = {
    className,
    style: {'--mark': color},
    vectorEffect: 'non-scaling-stroke',
    onPointerDown: onErase,
  }
  return shape.kind === 'circle' ? (
    <circle cx={shape.cx} cy={shape.cy} r={shape.r} {...common} />
  ) : (
    <polygon points={shape.points.map(point => point.join(',')).join(' ')} {...common} />
  )
}

function AreaLabel({mark, scene, squareSize}) {
  const shape = areaGeometry(mark, scene, squareSize)
  if (shape.length < 4) return null
  return (
    <span
      className="tt-area-label"
      style={{left: mark.to[0] * 100 + '%', top: mark.to[1] * 100 + '%', '--mark': colorValue(mark.color)}}
    >
      {shape.label}
    </span>
  )
}

export function MarksLayer({
  mode,
  scene,
  marks,
  lasers,
  squareSize,
  color,
  shape,
  userId,
  master,
  onPlace,
  onErase,
  onLaser,
}) {
  const [draft, setDraft] = useState(null)
  const drawing = useRef(null)
  const capturing = mode === 'draw' || mode === 'area' || mode === 'laser'
  const erasing = mode === 'erase'
  const finish = () => {
    const current = drawing.current
    drawing.current = null
    setDraft(null)
    if (!current) return
    if (current.kind === 'draw' && current.points.length > 1)
      onPlace({id: newId(), kind: 'draw', color, points: simplifyStroke(current.points)})
    if (current.kind === 'area') {
      const [ax, ay] = current.from,
        [bx, by] = current.to
      if (Math.hypot(bx - ax, by - ay) > 0.006)
        onPlace({id: newId(), kind: 'area', color, shape, from: current.from, to: current.to})
    }
  }
  const eraseHandler = mark =>
    erasing && canErase(mark, userId, master)
      ? event => {
          event.stopPropagation()
          event.preventDefault()
          onErase(mark.id)
        }
      : undefined
  return (
    <div
      className={'tt-marks-layer' + (capturing ? ' is-capturing is-' + mode : '') + (erasing ? ' is-erasing' : '')}
      onPointerDown={event => {
        if (!capturing || event.button > 0) return
        event.stopPropagation()
        const at = pointIn(event)
        if (!at) return
        event.currentTarget.setPointerCapture?.(event.pointerId)
        if (mode === 'laser') {
          drawing.current = {kind: 'laser'}
          onLaser(at[0], at[1], true)
          return
        }
        drawing.current = mode === 'draw' ? {kind: 'draw', points: [at]} : {kind: 'area', from: at, to: at}
        setDraft({...drawing.current})
      }}
      onPointerMove={event => {
        const current = drawing.current
        if (!capturing || !current) return
        event.stopPropagation()
        const at = pointIn(event)
        if (!at) return
        if (current.kind === 'laser') return onLaser(at[0], at[1])
        if (current.kind === 'draw') {
          const last = current.points[current.points.length - 1]
          if (Math.hypot(at[0] - last[0], at[1] - last[1]) < MIN_STEP) return
          current.points = [...current.points, at].slice(-600)
        } else current.to = at
        setDraft({...current})
      }}
      onPointerUp={event => {
        if (!drawing.current) return
        event.stopPropagation()
        finish()
      }}
      onPointerCancel={() => {
        drawing.current = null
        setDraft(null)
      }}
    >
      <svg
        className="tt-marks"
        viewBox={'0 0 ' + scene.width + ' ' + scene.height}
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        {marks.map(mark => {
          const erase = eraseHandler(mark)
          const className = 'tt-mark is-' + mark.kind + (erase ? ' is-erasable' : '')
          if (mark.kind === 'area')
            return (
              <AreaShape
                key={mark.id}
                mark={mark}
                scene={scene}
                squareSize={squareSize}
                className={className}
                onErase={erase}
              />
            )
          const points = toPixels(mark.points, scene)
          return (
            <g key={mark.id} className={className} style={{'--mark': colorValue(mark.color)}} onPointerDown={erase}>
              {erase && <polyline className="tt-mark-hit" points={points} vectorEffect="non-scaling-stroke" />}
              <polyline points={points} vectorEffect="non-scaling-stroke" />
            </g>
          )
        })}
        {draft?.kind === 'draw' && (
          <g className="tt-mark is-draw is-draft" style={{'--mark': colorValue(color)}}>
            <polyline points={toPixels(draft.points, scene)} vectorEffect="non-scaling-stroke" />
          </g>
        )}
        {draft?.kind === 'area' && (
          <AreaShape
            mark={{color, shape, from: draft.from, to: draft.to}}
            scene={scene}
            squareSize={squareSize}
            className="tt-mark is-area is-draft"
          />
        )}
        {Object.entries(lasers).map(([key, laser]) => {
          const last = laser.points[laser.points.length - 1]
          return (
            <g key={key} className="tt-laser" style={{'--mark': colorValue(laser.color)}}>
              {laser.points.length > 1 && (
                <polyline
                  points={toPixels(
                    laser.points.map(point => [point.x, point.y]),
                    scene
                  )}
                  vectorEffect="non-scaling-stroke"
                />
              )}
              <circle cx={last.x * scene.width} cy={last.y * scene.height} r="1" vectorEffect="non-scaling-stroke" />
            </g>
          )
        })}
      </svg>
      {marks.map(mark =>
        mark.kind === 'area' ? <AreaLabel key={mark.id} mark={mark} scene={scene} squareSize={squareSize} /> : null
      )}
      {draft?.kind === 'area' && (
        <AreaLabel mark={{color, shape, from: draft.from, to: draft.to}} scene={scene} squareSize={squareSize} />
      )}
      {Object.entries(lasers).map(([key, laser]) => {
        const last = laser.points[laser.points.length - 1]
        return laser.name && key !== userId ? (
          <span
            key={key}
            className="tt-laser-name"
            style={{left: last.x * 100 + '%', top: last.y * 100 + '%', '--mark': colorValue(laser.color)}}
          >
            {laser.name}
          </span>
        ) : null
      })}
    </div>
  )
}

/** Tour guiado: destaca cada parte da tela com uma explicação curta. */
export function TabletopTour({steps, index, onNext, onBack, onClose}) {
  const step = steps[index]
  const [box, setBox] = useState(null)
  const target = step?.target
  useLayoutEffect(() => {
    if (!target) return
    const measure = () => {
      const rect = document.querySelector('[data-tour="' + target + '"]')?.getBoundingClientRect()
      setBox(rect && rect.width ? {left: rect.left, top: rect.top, width: rect.width, height: rect.height} : null)
    }
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [target])
  useEffect(() => {
    const onKey = event => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  if (!step) return null
  const last = index === steps.length - 1
  const cardStyle = box
    ? box.left > window.innerWidth / 2
      ? {
          right: Math.max(12, window.innerWidth - box.left + 14),
          top: Math.max(12, Math.min(box.top, window.innerHeight - 220)),
        }
      : {left: box.left + box.width + 14, top: Math.max(12, Math.min(box.top, window.innerHeight - 220))}
    : {left: '50%', top: '50%', transform: 'translate(-50%, -50%)'}
  return (
    <div className="tt-tour" role="dialog" aria-modal="false" aria-labelledby="tt-tour-title">
      {box && (
        <span
          className="tt-tour-spot"
          style={{left: box.left - 6, top: box.top - 6, width: box.width + 12, height: box.height + 12}}
          aria-hidden="true"
        />
      )}
      <div className="tt-tour-card" style={cardStyle}>
        <span className="tt-tour-count">
          {index + 1} de {steps.length}
        </span>
        <h2 id="tt-tour-title">{step.title}</h2>
        <p>{step.text}</p>
        <div className="tt-tour-actions">
          <button type="button" className="tt-tour-skip" onClick={onClose}>
            Pular tour
          </button>
          {index > 0 && (
            <button type="button" onClick={onBack}>
              Voltar
            </button>
          )}
          <button type="button" className="tt-tour-next" onClick={last ? onClose : onNext} autoFocus>
            {last ? 'Concluir' : 'Próximo'}
          </button>
        </div>
      </div>
    </div>
  )
}
