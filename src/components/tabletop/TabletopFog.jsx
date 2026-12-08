import {useRef, useState} from 'react'
import {changedFog, drawFog, fogPoint, transformFog} from '../../lib/tabletop-fog.js'

const edges = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw']
const styleFor = area => ({
  left: area.x * 100 + '%',
  top: area.y * 100 + '%',
  width: area.width * 100 + '%',
  height: area.height * 100 + '%',
})

export default function TabletopFog({areas, master, mode, selected, onSelect, onSave, revision, busy, loaded}) {
  const gesture = useRef(null)
  const [preview, setPreview] = useState(null)
  function start(event) {
    if (!event.isPrimary || event.button !== 0 || event.shiftKey || busy || gesture.current) return
    event.stopPropagation()
    event.preventDefault()
    const layer = event.currentTarget,
      bounds = layer.getBoundingClientRect()
    if (!bounds.width || !bounds.height) return
    const id = mode === 'draw' ? crypto.randomUUID() : event.target.closest('[data-fog-id]')?.dataset.fogId
    if (!id) {
      onSelect('')
      return
    }
    const original = mode === 'draw' ? null : areas[id]
    if (mode !== 'draw' && !original) return
    const origin = fogPoint(bounds, event.clientX, event.clientY)
    const edge = event.target.dataset.fogEdge ?? 'move'
    layer.setPointerCapture(event.pointerId)
    gesture.current = {id, original, origin, edge, revision, pointer: event.pointerId}
    onSelect(id)
  }
  function candidate(event, current) {
    const point = fogPoint(event.currentTarget.getBoundingClientRect(), event.clientX, event.clientY)
    return current.original
      ? transformFog(current.original, current.origin, point, current.edge)
      : drawFog(current.origin, point)
  }
  function move(event) {
    const current = gesture.current
    if (current?.pointer !== event.pointerId) return
    event.stopPropagation()
    setPreview({id: current.id, area: candidate(event, current)})
  }
  function finish(event) {
    const current = gesture.current
    if (current?.pointer !== event.pointerId) return
    event.stopPropagation()
    gesture.current = null
    setPreview(null)
    if (event.type !== 'pointerup') return
    const next = candidate(event, current)
    if (next && changedFog(current.original, next)) onSave(current.id, next, current.revision)
  }
  const displayed = preview?.area ? {...areas, [preview.id]: preview.area} : areas
  return (
    <>
      <div className={'tt-fog-mask' + (master ? ' tt-fog-master' : loaded ? '' : ' pending')} aria-hidden="true">
        {Object.entries(displayed)
          .filter(([, area]) => area.hidden)
          .map(([id, area]) => (
            <div key={id} style={styleFor(area)} />
          ))}
      </div>
      {master && (mode === 'draw' || mode === 'edit') && (
        <div
          className={'tt-fog-editor tt-fog-' + mode}
          aria-label="Editor de ocultação"
          onPointerDown={start}
          onPointerMove={move}
          onPointerUp={finish}
          onPointerCancel={finish}
          onLostPointerCapture={finish}
        >
          {Object.entries(displayed).map(([id, area]) => (
            <div
              key={id}
              data-fog-id={id}
              style={styleFor(area)}
              className={'tt-fog-outline' + (id === selected ? ' selected' : '') + (!area.hidden ? ' revealed' : '')}
            >
              {id === selected &&
                mode === 'edit' &&
                edges.map(edge => <span key={edge} data-fog-edge={edge} className={'tt-fog-handle ' + edge} />)}
            </div>
          ))}
        </div>
      )}
    </>
  )
}
