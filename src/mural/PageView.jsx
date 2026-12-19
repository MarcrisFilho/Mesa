import {useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react'
import {normalRect, simplify, strokePath} from '../domain/mural-geometry.js'
import {fold} from '../domain/mural-state.js'
import {INK} from './looks.js'
import {usePageImage} from './images.js'
import {useMuralContext} from './context.js'

// Páginas de texto são sempre diagramadas com 800 px e depois ampliadas: a linha quebra no
// mesmo lugar para todo mundo e as marcas caem no mesmo ponto.
export const TEXT_WIDTH = 800
const BOXES = new Set(['highlight', 'rect', 'circle', 'arrow', 'region'])

// Ocorrências da busca, ignorando acento e caixa. O texto dobrado guarda o mesmo índice.
export function findAll(body, needle) {
  const text = [...(body ?? '')].map(char => fold(char)[0] ?? ' ').join(''),
    query = fold(needle)
  const out = []
  if (query.length < 2) return out
  for (let at = text.indexOf(query); at >= 0 && out.length < 500; at = text.indexOf(query, at + query.length))
    out.push([at, at + query.length])
  return out
}

function TextPage({body, title, marks, hits, hit, picked, region, onPick}) {
  const pieces = useMemo(() => {
    const spans = []
    for (const mark of marks)
      if (mark.shape.start !== undefined) spans.push({a: mark.shape.start, b: mark.shape.end, mark})
    for (const [n, [a, b]] of hits.entries()) spans.push({a, b, hit: n})
    if (region?.start !== undefined) spans.push({a: region.start, b: region.end, region: true})
    const cuts = [...new Set([0, body.length, ...spans.flatMap(s => [s.a, s.b])])]
      .filter(n => n >= 0 && n <= body.length)
      .sort((a, b) => a - b)
    return cuts
      .slice(0, -1)
      .map((a, n) => ({a, text: body.slice(a, cuts[n + 1]), over: spans.filter(s => s.a <= a && s.b > a)}))
  }, [body, marks, hits, region])
  return (
    <div className="reader-typed">
      {title && <h3>{title}</h3>}
      <div className="reader-text" data-text>
        {pieces.map(({a, text, over}) => {
          if (!over.length) return text
          const mark = over.find(o => o.mark)?.mark,
            found = over.find(o => o.hit !== undefined)
          return (
            <mark
              key={a}
              className={[
                found && 'is-hit',
                found && found.hit === hit && 'is-now',
                mark && 'is-mark',
                mark?.id === picked && 'is-picked',
                over.some(o => o.region) && 'is-region',
              ]
                .filter(Boolean)
                .join(' ')}
              style={mark && {'--ink': INK[mark.color] ?? INK.amber}}
              onClick={mark ? () => onPick(mark.id) : undefined}
            >
              {text}
            </mark>
          )
        })}
      </div>
    </div>
  )
}

function MarkShape({mark, w, h, picked, onPick}) {
  const {shape, kind, color} = mark
  const ink = INK[color] ?? INK.amber,
    thick = Math.max(2, w / 320)
  let body
  if (shape.points)
    body = (
      <path
        d={strokePath(shape.points, w, h)}
        fill="none"
        stroke={ink}
        strokeWidth={thick * 1.4}
        strokeLinecap="round"
      />
    )
  else if (shape.rect) {
    const [x, y, rw, rh] = [shape.rect[0] * w, shape.rect[1] * h, shape.rect[2] * w, shape.rect[3] * h]
    if (kind === 'highlight') body = <rect x={x} y={y} width={rw} height={rh} fill={ink} fillOpacity=".38" />
    else if (kind === 'circle')
      body = (
        <ellipse
          cx={x + rw / 2}
          cy={y + rh / 2}
          rx={rw / 2}
          ry={rh / 2}
          fill="transparent"
          stroke={ink}
          strokeWidth={thick}
        />
      )
    else
      body = (
        <rect
          x={x}
          y={y}
          width={rw}
          height={rh}
          fill="transparent"
          stroke={ink}
          strokeWidth={thick}
          strokeDasharray={kind === 'region' ? `${thick * 4} ${thick * 3}` : undefined}
        />
      )
  } else if (shape.line) {
    const [x1, y1, x2, y2] = shape.line.map((v, n) => v * (n % 2 ? h : w)),
      a = Math.atan2(y2 - y1, x2 - x1),
      head = thick * 6
    const wing = turn => `${x2 - head * Math.cos(a + turn)} ${y2 - head * Math.sin(a + turn)}`
    body = (
      <path
        d={`M${x1} ${y1}L${x2} ${y2}M${wing(0.5)}L${x2} ${y2}L${wing(-0.5)}`}
        fill="none"
        stroke={ink}
        strokeWidth={thick}
        strokeLinecap="round"
      />
    )
  } else if (shape.at)
    body = (
      <g transform={`translate(${shape.at[0] * w} ${shape.at[1] * h})`}>
        <circle r={thick * 4} fill={ink} stroke="#0b0b0b" strokeWidth={thick / 2} />
        <circle r={thick * 1.4} fill="#0b0b0b" />
      </g>
    )
  return (
    <g className={'reader-mark' + (picked ? ' is-picked' : '')} onClick={onPick && (() => onPick(mark.id))}>
      {body}
    </g>
  )
}

// Uma página com marcas, busca e desenho. Serve ao leitor e aos dois lados da comparação.
export function PageView({
  page,
  title,
  body,
  zoom,
  turn = 0,
  marks = [],
  picked,
  onPick = () => {},
  search = '',
  hit = 0,
  tool,
  color = 'amber',
  region,
  onRegion,
  onMark,
  label,
}) {
  const {images} = useMuralContext()
  const holder = useRef(null),
    paper = useRef(null)
  const [space, setSpace] = useState({w: 0, h: 0})
  const [textHeight, setTextHeight] = useState(1100)
  const [draft, setDraft] = useState(null)
  useLayoutEffect(() => {
    const el = holder.current
    const measure = () => setSpace({w: el.clientWidth - 40, h: el.clientHeight - 40})
    const watch = new ResizeObserver(measure)
    watch.observe(el)
    measure()
    return () => watch.disconnect()
  }, [])
  const typed = !page.asset
  useLayoutEffect(() => {
    if (typed && paper.current) setTextHeight(paper.current.offsetHeight)
  }, [typed, body])
  const base = typed ? {w: TEXT_WIDTH, h: textHeight} : {w: page.w || 1200, h: page.h || 1600}
  const flat = turn % 180 === 0
  const across = flat ? base.w : base.h,
    tall = flat ? base.h : base.w
  const fit = Math.min(space.w / across, typed ? Math.min(1.15, space.w / across) : space.h / tall) || 0.1
  const scale = Math.max(0.05, zoom === 'fit' ? fit : zoom === 'width' ? space.w / across : zoom)
  const src = usePageImage(
    images,
    typed ? null : page,
    Math.max(base.w, base.h) * scale * (globalThis.devicePixelRatio || 1)
  )
  const hits = useMemo(() => (typed ? findAll(body, search) : []), [typed, body, search])
  useEffect(() => {
    paper.current?.querySelector('mark.is-now')?.scrollIntoView({block: 'center'})
  }, [hit, search, page.id, hits])

  // Ponteiro -> fração da página, desfazendo a rotação.
  const at = event => {
    const box = paper.current.parentElement.getBoundingClientRect()
    const x = (event.clientX - box.left) / box.width,
      y = (event.clientY - box.top) / box.height
    const unit = v => Math.min(1, Math.max(0, v))
    const [u, v] = {0: [x, y], 90: [y, 1 - x], 180: [1 - x, 1 - y], 270: [1 - y, x]}[turn]
    return {x: unit(u), y: unit(v)}
  }
  const shapeOf = points => {
    const a = points[0],
      b = points[points.length - 1]
    const four = v => Math.round(v * 10000) / 10000
    if (tool === 'stroke') {
      const lean = simplify(
        points.map(p => [p.x * base.w, p.y * base.h]),
        1.5
      )
      return {points: lean.slice(0, 600).map(p => [four(p[0] / base.w), four(p[1] / base.h)])}
    }
    if (tool === 'arrow') return {line: [a.x, a.y, b.x, b.y].map(four)}
    if (tool === 'point') return {at: [four(a.x), four(a.y)]}
    return {rect: normalRect(a, b)}
  }
  const down = event => {
    if (!tool || event.button !== 0) return
    event.preventDefault()
    const el = event.currentTarget
    el.setPointerCapture(event.pointerId)
    let points = [at(event)]
    const move = e => {
      points = tool === 'stroke' ? [...points, at(e)] : [points[0], at(e)]
      setDraft({id: 'draft', kind: tool, color, shape: shapeOf(points)})
    }
    const up = e => {
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
      el.removeEventListener('pointercancel', up)
      setDraft(null)
      if (e.type !== 'pointerup') return
      const shape = shapeOf(points)
      if (tool !== 'point' && points.length < 2) return
      if (BOXES.has(tool) && shape.rect && (shape.rect[2] < 0.008 || shape.rect[3] < 0.005)) return
      if (tool === 'region') onRegion(shape)
      else onMark({kind: tool, shape})
    }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', up)
  }
  // Seleção de texto vira um trecho com início e fim.
  const selectText = () => {
    if (!typed || tool || !onRegion) return
    const selection = window.getSelection(),
      root = paper.current?.querySelector('[data-text]')
    if (
      !selection?.rangeCount ||
      selection.isCollapsed ||
      !root?.contains(selection.anchorNode) ||
      !root.contains(selection.focusNode)
    )
      return
    const range = selection.getRangeAt(0),
      before = range.cloneRange()
    before.selectNodeContents(root)
    before.setEnd(range.startContainer, range.startOffset)
    const start = before.toString().length,
      quote = range.toString()
    if (!quote.trim()) return
    onRegion({start, end: start + quote.length, quote: quote.slice(0, 500)})
    selection.removeAllRanges()
  }
  const drawn = [
    ...marks.filter(m => m.shape.start === undefined),
    ...(region?.rect ? [{id: 'region', kind: 'region', color: 'red', shape: region}] : []),
    ...(draft ? [draft] : []),
  ]
  return (
    <div className="reader-holder" ref={holder} onMouseUp={selectText} tabIndex={0} aria-label={label} role="region">
      <div className="reader-page" style={{width: across * scale, height: tall * scale}}>
        <div
          ref={paper}
          className={'reader-paper' + (typed ? ' is-typed' : '')}
          style={{
            width: base.w,
            height: typed ? undefined : base.h,
            transform: `scale(${scale}) rotate(${turn}deg) ${{0: '', 90: `translateY(-${base.h}px)`, 180: `translate(-${base.w}px, -${base.h}px)`, 270: `translateX(-${base.w}px)`}[turn]}`,
          }}
        >
          {typed ? (
            <TextPage
              body={body ?? ''}
              title={title}
              marks={marks}
              hits={hits}
              hit={hit}
              picked={picked}
              region={region}
              onPick={onPick}
            />
          ) : src ? (
            <img src={src} alt={label} draggable="false" />
          ) : (
            <span className="mural-undeveloped" />
          )}
          <svg
            className={'reader-marks' + (tool ? ' is-drawing' : '')}
            viewBox={`0 0 ${base.w} ${base.h}`}
            preserveAspectRatio="none"
            onPointerDown={down}
          >
            {tool && <rect width={base.w} height={base.h} fill="transparent" />}
            {drawn.map(mark => (
              <MarkShape
                key={mark.id}
                mark={mark}
                w={base.w}
                h={base.h}
                picked={picked === mark.id}
                onPick={tool || mark.id === 'region' ? null : onPick}
              />
            ))}
          </svg>
        </div>
      </div>
    </div>
  )
}
