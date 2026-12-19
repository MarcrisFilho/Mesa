import {memo, useMemo} from 'react'
import {ViewportPortal} from '@xyflow/react'
import {anchorPoint, intersects, threadCurve} from '../domain/mural-geometry.js'
import {LINK_KIND} from '../domain/mural-state.js'
import {INK} from './looks.js'

export const THREAD = {...INK, red: '#a8302c'}
const DASH = {hypothesis: '13 9', doubt: '2 9', contradiction: '22 7 3 7'}

const Thread = memo(function Thread({link, ax, ay, bx, by, selected, lit, faded, onPick}) {
  const {path, middle} = threadCurve({x: ax, y: ay}, {x: bx, y: by})
  const color = THREAD[link.color] ?? THREAD.red,
    width = link.width + (selected || lit ? 1.4 : 0)
  const dash = link.dashed || link.kind !== 'observed' ? (DASH[link.kind] ?? DASH.hypothesis) : undefined
  const label = link.title || (link.kind === 'doubt' ? '?' : link.kind === 'contradiction' ? '×' : '')
  return (
    <g
      className={`mural-thread${selected ? ' is-selected' : ''}${lit ? ' is-lit' : ''}${faded ? ' is-faded' : ''}`}
      onClick={event => onPick(link.id, event)}
      onContextMenu={event => onPick(link.id, event)}
    >
      <path className="mural-thread-shadow" d={path} strokeWidth={width} strokeDasharray={dash} />
      <path d={path} stroke={color} strokeWidth={width} strokeDasharray={dash} strokeLinecap="round" fill="none" />
      {!dash && <path className="mural-thread-shine" d={path} strokeWidth={Math.max(0.5, width * 0.28)} />}
      <path className="mural-thread-hit" d={path} />
      {[
        [ax, ay],
        [bx, by],
      ].map(([x, y], n) => (
        <g key={n} transform={`translate(${x} ${y})`} className="mural-pin">
          <ellipse cx="3" cy="5" rx="6" ry="4" fill="rgb(0 0 0 / 45%)" />
          <circle r="6.5" fill={color} />
          <circle r="6.5" fill="url(#mural-pin-light)" />
        </g>
      ))}
      {label && (
        <foreignObject x={middle.x - 90} y={middle.y - 16} width="180" height="34" className="mural-thread-label">
          <span title={`${LINK_KIND[link.kind]}${link.note ? ': ' + link.note : ''}`} style={{borderColor: color}}>
            {label}
          </span>
        </foreignObject>
      )}
    </g>
  )
})

export function Threads({links, boxOf, pageOf, view, selectedLink, litItems, focus, filter, onPick, preview, lite}) {
  const clip = lite ? null : view
  // Só desenha o que cruza a janela. A margem evita piscar nas bordas.
  const drawn = useMemo(() => {
    const list = []
    for (const link of links.values()) {
      if (filter.kinds && !filter.kinds.includes(link.kind)) continue
      if (filter.author && link.author !== filter.author) continue
      const from = boxOf(link.from),
        to = boxOf(link.to)
      if (!from || !to) continue
      const a = anchorPoint(from, spot(link.from_at, pageOf(link.from))),
        b = anchorPoint(to, spot(link.to_at, pageOf(link.to)))
      if (clip && !intersects(threadCurve(a, b).box, clip, 120)) continue
      const lit = litItems.has(link.from) || litItems.has(link.to)
      list.push({link, a, b, lit, faded: focus && litItems.size > 0 && !lit})
    }
    return list
  }, [links, boxOf, pageOf, clip, litItems, focus, filter])
  // De longe, um traço só por cor no lugar de centenas de fios com sombra e alfinete.
  const merged = useMemo(() => {
    if (!lite) return null
    const groups = new Map()
    for (const {link, a, b, lit, faded} of drawn) {
      const color = THREAD[link.color] ?? THREAD.red,
        key = color + (lit ? '+' : faded ? '-' : '')
      const group = groups.get(key) ?? {color, lit, faded, d: ''}
      group.d += threadCurve(a, b).path
      groups.set(key, group)
    }
    return [...groups]
  }, [drawn, lite])
  return (
    <ViewportPortal>
      <svg className="mural-threads" width="1" height="1" aria-hidden="true">
        <defs>
          <radialGradient id="mural-pin-light" cx="35%" cy="30%" r="75%">
            <stop offset="0" stopColor="#fff" stopOpacity=".65" />
            <stop offset=".35" stopColor="#fff" stopOpacity=".05" />
            <stop offset="1" stopColor="#000" stopOpacity=".45" />
          </radialGradient>
        </defs>
        {merged?.map(([key, {color, lit, faded, d}]) => (
          <path key={key} d={d} fill="none" stroke={color} strokeWidth={lit ? 12 : 7} opacity={faded ? 0.16 : 1} />
        ))}
        {!merged &&
          drawn.map(({link, a, b, lit, faded}) => (
            <Thread
              key={link.id}
              link={link}
              ax={a.x}
              ay={a.y}
              bx={b.x}
              by={b.y}
              lit={lit}
              faded={faded}
              selected={selectedLink === link.id}
              onPick={onPick}
            />
          ))}
        {preview && (
          <path className="mural-thread-preview" d={threadCurve(preview.a, preview.b).path} stroke={THREAD.red} />
        )}
      </svg>
    </ViewportPortal>
  )
}

// Fio preso a um trecho: se o cartão mostra aquela página, o alfinete vai para o trecho.
function spot(at, shown) {
  if (at?.page && at.rect && shown?.id === at.page && shown.area) {
    const [x, y, w, h] = at.rect,
      area = shown.area
    return {x: area.x + (x + w / 2) * area.w, y: area.y + (y + h / 2) * area.h}
  }
  return at?.x === undefined ? undefined : at
}
