import {useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react'
import {MiniMap, ReactFlow, ViewportPortal, useReactFlow, useViewportStore} from '@xyflow/react'
import '@xyflow/react/dist/base.css'
import {RotateCw} from 'lucide-react'
import {angleTo, anchorPoint, outline, resizeBox, round, strokeItem, toAnchor} from '../domain/mural-geometry.js'
import {canEdit} from '../domain/mural-state.js'
import {heldDocument, DOC_TYPE} from './held.js'
import {INK} from './looks.js'
import {ItemNode} from './nodes.jsx'
import {Threads} from './Threads.jsx'
import {memberColor, memberName, useChannel, useMural, useMuralContext} from './context.js'

const nodeTypes = {item: ItemNode}
const HIDDEN = new Set(['view'])
const DRAW = new Set(['stroke', 'marker', 'rect', 'circle', 'arrow', 'region', 'view', 'area'])
const MAX_ZOOM = 3
const MIN_ZOOM = 0.06

export function Board({boardRef, onMenu, linkFilter}) {
  const {store, channel, ui, prefs, setDetail, lite} = useMuralContext()
  const flow = useReactFlow()
  const {items, links, deliveries, comments, remote, viewing} = useMural(s => ({
    items: s.items,
    links: s.links,
    deliveries: s.deliveries,
    comments: s.comments,
    remote: s.remote,
    viewing: s.viewing,
  }))
  const {selection, tool} = ui
  // Geometria viva: arrasto, giro e movimento suave de outra pessoa. Nada disso é gravado.
  const live = useRef(new Map())
  const [tick, setTick] = useState(0)
  const redraw = useCallback(() => setTick(n => n + 1), [])
  const cache = useRef(new Map())
  const dragging = useRef(null)

  const talk = useMemo(() => {
    const count = new Map()
    for (const note of comments.values())
      if (note.item && !note.resolved && !note.parent) count.set(note.item, (count.get(note.item) ?? 0) + 1)
    return count
  }, [comments])

  const rank = useMemo(() => {
    const order = [...items.values()].filter(i => !HIDDEN.has(i.kind))
    order.sort(
      (a, b) => (a.kind === 'region' ? 0 : 1) - (b.kind === 'region' ? 0 : 1) || a.z - b.z || (a.id < b.id ? -1 : 1)
    )
    return new Map(order.map((item, n) => [item.id, n + 1]))
  }, [items])

  const boxOf = useCallback(
    id => {
      const item = items.get(id)
      if (!item) return null
      const moving = live.current.get(id)
      return moving ? {...item, ...moving} : item
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [items, tick]
  )

  const nodes = useMemo(() => {
    const old = cache.current,
      next = new Map(),
      list = []
    const state = store.getState()
    for (const [id, zIndex] of rank) {
      const item = items.get(id)
      if (!item) continue
      const moving = live.current.get(id),
        selected = selection.has(id),
        notes = talk.get(id) ?? 0,
        title = item.delivery ? deliveries.get(item.delivery)?.title : '',
        movable = !tool.connect && ui.editing !== id && canEdit(state, item, 'move')
      const key = [
        moving?.x ?? item.x,
        moving?.y ?? item.y,
        moving?.w ?? item.w,
        moving?.h ?? item.h,
        moving?.rot ?? item.rot,
        zIndex,
        selected,
        notes,
        title,
        movable,
      ].join('|')
      let entry = old.get(id)
      if (!entry || entry.item !== item || entry.key !== key) {
        const w = moving?.w ?? item.w,
          h = moving?.h ?? item.h,
          rot = moving?.rot ?? item.rot
        const shown = moving?.w !== undefined ? {...item, w, h} : item
        const data =
          entry &&
          entry.node.data.item === shown &&
          entry.node.data.talk === notes &&
          entry.node.data.rot === rot &&
          entry.node.data.deliveryTitle === title
            ? entry.node.data
            : {item: shown, talk: notes, rot, deliveryTitle: title}
        entry = {
          item,
          key,
          node: {
            id,
            type: 'item',
            position: {x: moving?.x ?? item.x, y: moving?.y ?? item.y},
            width: w,
            height: h,
            measured: {width: w, height: h},
            data,
            selected,
            draggable: movable,
            focusable: false,
            connectable: false,
            zIndex,
          },
        }
      }
      next.set(id, entry)
      list.push(entry.node)
    }
    cache.current = next
    return list
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, rank, selection, talk, tick, tool, deliveries, ui.editing, viewing, store])

  // Quem recebe vê o cartão deslizar até o lugar novo em vez de saltar.
  const shownAt = useRef(new Map())
  useLayoutEffect(() => {
    const previous = shownAt.current
    const glides = []
    if (remote?.size && remote.size <= 40 && prefs.animations)
      for (const id of remote) {
        const item = items.get(id),
          from = previous.get(id)
        if (
          !item ||
          !from ||
          (from.x === item.x && from.y === item.y && from.rot === item.rot) ||
          dragging.current?.has(id)
        )
          continue
        glides.push({id, from, to: item})
        live.current.set(id, {x: from.x, y: from.y, rot: from.rot})
      }
    shownAt.current = items
    if (!glides.length) return undefined
    redraw()
    const start = performance.now()
    let frame = requestAnimationFrame(function step(now) {
      const t = Math.min(1, (now - start) / 240),
        e = 1 - (1 - t) ** 3
      for (const {id, from, to} of glides)
        if (t < 1)
          live.current.set(id, {
            x: from.x + (to.x - from.x) * e,
            y: from.y + (to.y - from.y) * e,
            rot: from.rot + (to.rot - from.rot) * e,
          })
        else live.current.delete(id)
      redraw()
      if (t < 1) frame = requestAnimationFrame(step)
    })
    return () => {
      cancelAnimationFrame(frame)
      for (const {id} of glides) live.current.delete(id)
    }
  }, [items, remote, prefs.animations, redraw])

  // ---------------------------------------------------------------- câmera
  const [view, setView] = useState(null)
  const surface = useRef(null)
  const cloth = useRef(null)
  const lastView = useRef('')
  const calm = useRef(0)
  const onCamera = useCallback(
    camera => {
      const el = surface.current
      if (!el) return
      const {width, height} = el.getBoundingClientRect()
      // Reavalia o recorte visível em passos: não a cada quadro.
      const step = 240 / camera.zoom,
        x = Math.floor(-camera.x / camera.zoom / step) * step,
        y = Math.floor(-camera.y / camera.zoom / step) * step
      const key = [x, y, Math.round(Math.log2(camera.zoom) * 4), width, height].join()
      if (key !== lastView.current) {
        lastView.current = key
        setView({x: x - step, y: y - step, w: width / camera.zoom + step * 3, h: height / camera.zoom + step * 3})
      }
      const first = !calm.current
      // Durante o movimento a rede inteira vira uma camada da GPU; parada, volta a ser desenhada nítida.
      el.classList.add('is-moving')
      clearTimeout(calm.current)
      // O nível de detalhe só muda quando a câmera para; trocar no meio do zoom redesenharia tudo.
      const settle = () => {
        el.classList.remove('is-moving')
        el.classList.toggle('is-far', camera.zoom < 0.3)
        setDetail(Math.max(0.05, 2 ** (Math.round(Math.log2(camera.zoom) * 2) / 2)))
      }
      calm.current = setTimeout(settle, first ? 0 : 220)
      // O pano acompanha a câmera só por transform: uma camada na GPU, sem repintar.
      cloth.current.style.transform = `translate3d(${camera.x % 512}px, ${camera.y % 512}px, 0)`
      channel?.camera({
        x: round((width / 2 - camera.x) / camera.zoom),
        y: round((height / 2 - camera.y) / camera.zoom),
        z: camera.zoom,
        w: Math.round(width),
        h: Math.round(height),
      })
    },
    [channel, setDetail]
  )

  const pageOf = useCallback(
    id => {
      const item = items.get(id)
      if (item?.kind !== 'evidence') return null
      const delivery = deliveries.get(item.delivery),
        page = delivery?.pages.find(p => p.id === item.page) ?? delivery?.pages[0]
      if (!page?.asset) return null
      const photo = ['photo', 'digital', 'video'].includes(delivery.kind)
      const area = photo
        ? {x: 12 / item.w, y: 12 / item.h, w: 1 - 24 / item.w, h: 1 - 66 / item.h}
        : {x: 0, y: 0, w: 1, h: ['map', 'floorplan'].includes(delivery.kind) ? 1 : 1 - 26 / item.h}
      return {id: page.id, area}
    },
    [items, deliveries]
  )

  // ---------------------------------------------------------------- arrasto e seleção
  const onNodesChange = useCallback(
    changes => {
      let moved = false,
        next = null
      for (const change of changes) {
        if (change.type === 'position' && change.position && change.dragging) {
          live.current.set(change.id, {x: change.position.x, y: change.position.y})
          moved = true
        } else if (change.type === 'select') {
          next ??= new Set(ui.selected())
          // Encostar basta para pegar um papel. Região é pano de fundo: só entra inteira.
          if (change.selected && area.current && store.getState().items.get(change.id)?.kind === 'region') continue
          if (change.selected) next.add(change.id)
          else next.delete(change.id)
        }
      }
      if (next) ui.select(next, {expand: true})
      if (moved) redraw()
    },
    [redraw, ui, store]
  )
  const area = useRef(null)
  const startArea = useCallback(event => {
    area.current = {x: event.clientX, y: event.clientY}
  }, [])
  const stopArea = useCallback(
    event => {
      const from = area.current
      area.current = null
      if (!from) return
      const a = flow.screenToFlowPosition({x: Math.min(from.x, event.clientX), y: Math.min(from.y, event.clientY)}),
        b = flow.screenToFlowPosition({x: Math.max(from.x, event.clientX), y: Math.max(from.y, event.clientY)})
      const whole = [...store.getState().items.values()].filter(
        item =>
          item.kind === 'region' && item.x >= a.x && item.y >= a.y && item.x + item.w <= b.x && item.y + item.h <= b.y
      )
      if (whole.length) ui.select(new Set([...ui.selected(), ...whole.map(item => item.id)]), {expand: true})
      if (tool.name === 'area') ui.setTool('select')
    },
    [flow, store, ui, tool.name]
  )
  const startDrag = useCallback(
    (_, __, dragged) => {
      dragging.current = new Set(dragged.map(node => node.id))
      channel?.select(ui.openIds([...dragging.current]), true)
    },
    [channel, ui]
  )
  const stopDrag = useCallback(
    (_, __, dragged) => {
      dragging.current = null
      const ops = dragged.map(node => {
        live.current.delete(node.id)
        return store.set_('item', node.id, {x: round(node.position.x), y: round(node.position.y)})
      })
      redraw()
      void store.commit(ops)
      channel?.select(ui.openIds([...ui.selected()]), false)
    },
    [store, redraw, channel, ui]
  )

  // ---------------------------------------------------------------- fio
  const [pointer, setPointer] = useState(null)
  const fromLink = tool.connect?.from
  const pick = useCallback(
    (event, node) => {
      const point = flow.screenToFlowPosition({x: event.clientX, y: event.clientY})
      if (tool.connect) ui.connectTo(node.id, toAnchor(boxOf(node.id), point))
      // Papel novo também pode ficar por cima de outro.
      else if (tool.place) ui.placeAt(point)
      // O caderno abre no primeiro clique. Com Ctrl ou Shift, só entra na seleção.
      else if (node.data.item.data.folded && !event.ctrlKey && !event.metaKey && !event.shiftKey) ui.openItem(node.id)
    },
    [flow, tool, ui, boxOf]
  )
  useEffect(() => {
    if (!fromLink) setPointer(null)
  }, [fromLink])
  const preview = useMemo(() => {
    const box = fromLink && boxOf(fromLink.id)
    return box && pointer ? {a: anchorPoint(box, fromLink.at), b: pointer} : null
  }, [fromLink, pointer, boxOf])

  // Clique no fundo: põe o item da ferramenta ou limpa a seleção.
  const onPaneClick = useCallback(
    event => {
      const point = flow.screenToFlowPosition({x: event.clientX, y: event.clientY})
      if (tool.name === 'ping') ui.ping(point)
      else if (tool.place) ui.placeAt(point)
      else {
        ui.select(new Set())
        ui.setLink(null)
        if (tool.connect) ui.setTool('select')
      }
    },
    [flow, tool, ui]
  )
  const onPaneMouseMove = useCallback(
    event => {
      if (!fromLink && !prefs.cursors) return
      const point = flow.screenToFlowPosition({x: event.clientX, y: event.clientY})
      if (fromLink) setPointer(point)
      if (prefs.cursors) channel?.cursor({x: Math.round(point.x), y: Math.round(point.y)})
    },
    [flow, fromLink, prefs.cursors, channel]
  )

  useLayoutEffect(() => {
    boardRef.current = {
      flow,
      boxOf,
      live: live.current,
      redraw,
      size: () => surface.current?.getBoundingClientRect() ?? {width: 1000, height: 700, left: 0, top: 0},
      middle: () => {
        const r = surface.current.getBoundingClientRect()
        return flow.screenToFlowPosition({x: r.left + r.width / 2, y: r.top + r.height / 2})
      },
    }
  })

  const drawing = DRAW.has(tool.name)
  const [landing, setLanding] = useState(false)
  const carries = event => event.dataTransfer.types.includes(DOC_TYPE) || event.dataTransfer.types.includes('Files')
  const land = event => {
    if (!carries(event)) return
    event.preventDefault()
    setLanding(false)
    const point = flow.screenToFlowPosition({x: event.clientX, y: event.clientY})
    const doc = heldDocument(event)
    if (doc) ui.dropDocument(doc, point)
    else if (event.dataTransfer.files.length) ui.dropFiles([...event.dataTransfer.files], point)
  }
  return (
    <div
      ref={surface}
      className={`mural-surface tool-${tool.name}${tool.connect ? ' is-connecting' : ''}${tool.place ? ' is-placing' : ''}${landing ? ' is-landing' : ''}`}
      onPointerMove={onPaneMouseMove}
      onDragOver={event => {
        if (!carries(event) || viewing) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'copy'
        if (!landing) setLanding(true)
      }}
      onDragLeave={event => !event.currentTarget.contains(event.relatedTarget) && setLanding(false)}
      onDrop={land}
    >
      <div ref={cloth} className="mural-cloth" aria-hidden="true" />
      <ReactFlow
        nodes={nodes}
        nodeTypes={nodeTypes}
        onNodesChange={onNodesChange}
        onNodeDragStart={startDrag}
        onNodeDragStop={stopDrag}
        onNodeClick={pick}
        onNodeDoubleClick={(_, node) => ui.openItem(node.id)}
        onNodeContextMenu={(event, node) => onMenu(event, node.id)}
        onPaneContextMenu={event => onMenu(event, null)}
        onSelectionContextMenu={event => onMenu(event, null)}
        onPaneClick={onPaneClick}
        onMove={(_, camera) => onCamera(camera)}
        onMoveStart={event => event && ui.releaseCamera()}
        onMoveEnd={(_, camera) => ui.cameraSettled(camera)}
        onInit={instance => {
          ui.startCamera(instance)
          onCamera(instance.getViewport())
        }}
        onlyRenderVisibleElements
        zIndexMode="manual"
        elevateNodesOnSelect={false}
        minZoom={MIN_ZOOM}
        maxZoom={MAX_ZOOM}
        nodesConnectable={false}
        nodesFocusable={false}
        edgesFocusable={false}
        autoPanOnNodeFocus={false}
        deleteKeyCode={null}
        selectionKeyCode="Shift"
        selectionMode="partial"
        onSelectionStart={startArea}
        onSelectionEnd={stopArea}
        multiSelectionKeyCode={['Control', 'Meta', 'Shift']}
        panActivationKeyCode="Space"
        selectionOnDrag={tool.name === 'area'}
        panOnDrag={tool.name === 'area' ? [1] : [0, 1]}
        zoomOnDoubleClick={false}
        nodeDragThreshold={3}
        selectNodesOnDrag
        forceColorMode="dark"
        proOptions={{hideAttribution: false}}
        attributionPosition="bottom-left"
      >
        <Threads
          links={links}
          boxOf={boxOf}
          pageOf={pageOf}
          view={view}
          selectedLink={ui.link}
          litItems={selection}
          focus={linkFilter.focus}
          filter={linkFilter}
          preview={preview}
          lite={lite}
          onPick={ui.pickLink}
        />
        <Overlays boxOf={boxOf} />
        <SelectionFrame boxOf={boxOf} live={live} redraw={redraw} />
        {prefs.minimap && (
          <MiniMap
            className="mural-minimap"
            pannable
            zoomable
            ariaLabel="Minimapa do mural"
            nodeColor={node => MAP_COLOR[node.data.item.kind] ?? '#8c8370'}
            nodeStrokeWidth={0}
            nodeBorderRadius={0}
            bgColor="#12100f"
            maskColor="rgb(0 0 0 / 62%)"
          />
        )}
      </ReactFlow>
      {drawing && tool.name !== 'area' && <DrawLayer />}
    </div>
  )
}
const MAP_COLOR = {
  evidence: '#e5dfd0',
  crop: '#cfc6b2',
  region: 'rgb(182 167 139 / 14%)',
  hypothesis: '#a8302c',
  question: '#d6a548',
  stroke: 'transparent',
  text: '#6f6758',
}

// ------------------------------------------------------------------ alças do papel selecionado
function SelectionFrame({boxOf, live, redraw}) {
  const {store, ui} = useMuralContext()
  const flow = useReactFlow()
  const [only] = ui.selection
  // As alças mantêm o tamanho na tela em qualquer zoom.
  const grip = useViewportStore(s => Math.min(5, Math.max(0.6, Math.round(10 / s.transform[2]) / 10)))
  const item = useMural(s => s.items.get(only)),
    allowed = useMural(s => canEdit(s, s.items.get(only), 'move'))
  if (ui.selection.size !== 1 || !item || !allowed || ui.editing === only || ui.tool.connect) return null
  const box = boxOf(only)
  if (!box) return null

  const grab = (event, change) => {
    event.preventDefault()
    event.stopPropagation()
    const handle = event.currentTarget
    handle.setPointerCapture(event.pointerId)
    const start = {...store.getState().items.get(only)}
    const from = flow.screenToFlowPosition({x: event.clientX, y: event.clientY})
    let next = null,
      frame = 0
    const move = e => {
      const point = flow.screenToFlowPosition({x: e.clientX, y: e.clientY})
      next = change(start, point, e, from)
      live.current.set(only, next)
      frame ||= requestAnimationFrame(() => {
        frame = 0
        redraw()
      })
    }
    const stop = e => {
      handle.removeEventListener('pointermove', move)
      handle.removeEventListener('pointerup', stop)
      handle.removeEventListener('pointercancel', stop)
      cancelAnimationFrame(frame)
      live.current.delete(only)
      redraw()
      if (next && e.type === 'pointerup') void store.commit([store.set_('item', only, next)])
    }
    handle.addEventListener('pointermove', move)
    handle.addEventListener('pointerup', stop)
    handle.addEventListener('pointercancel', stop)
  }
  const ratio =
    ['evidence', 'crop', 'stroke'].includes(item.kind) ||
    (item.kind === 'shape' && !['rect', 'circle', 'arrow'].includes(item.data.shape))
  const corners = ratio ? ['nw', 'ne', 'se', 'sw'] : ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']
  return (
    <ViewportPortal>
      <div
        className="mural-frame"
        style={{
          left: box.x,
          top: box.y,
          width: box.w,
          height: box.h,
          transform: `rotate(${box.rot}deg)`,
          '--grip': grip,
        }}
      >
        {corners.map(corner => (
          <span
            key={corner}
            className={`mural-handle at-${corner}`}
            onPointerDown={event =>
              grab(event, (start, point, e) => resizeBox(start, corner, point, {ratio: ratio || e.shiftKey, min: 24}))
            }
          />
        ))}
        <span
          className="mural-turn"
          title="Girar (Shift: de 15 em 15 graus)"
          onPointerDown={event =>
            grab(event, (start, point, e, from) => ({rot: angleTo(start, point, e.shiftKey, from)}))
          }
        >
          <RotateCw aria-hidden="true" />
        </span>
      </div>
    </ViewportPortal>
  )
}

// ------------------------------------------------------------------ outras pessoas e sinais
function Overlays({boxOf}) {
  const {ui} = useMuralContext()
  const members = useMural(s => s.members)
  const {selections, cursors} = useChannel(s => ({selections: s.selections, cursors: s.cursors}))
  const pings = ui.pings
  return (
    <ViewportPortal>
      <div className="mural-overlays" aria-hidden="true">
        {Object.entries(selections).map(([id, {ids, busy}]) => {
          const boxes = ids.map(boxOf).filter(Boolean)
          if (!boxes.length) return null
          const color = memberColor(members, id)
          return (
            <div key={id} style={{'--who': color}}>
              {boxes.map(box => (
                <span
                  key={box.id}
                  className={'mural-held' + (busy ? ' is-busy' : '')}
                  style={{left: box.x, top: box.y, width: box.w, height: box.h, transform: `rotate(${box.rot}deg)`}}
                />
              ))}
              <b className="mural-held-name" style={{left: outline(boxes[0]).x, top: outline(boxes[0]).y}}>
                {memberName(members, id)}
              </b>
            </div>
          )
        })}
        {Object.entries(cursors).map(([id, at]) => (
          <span
            key={id}
            className="mural-cursor"
            style={{transform: `translate(${at.x}px, ${at.y}px)`, '--who': memberColor(members, id)}}
          >
            <i />
            <b>{memberName(members, id)}</b>
          </span>
        ))}
        {pings.map(ping => (
          <span
            key={ping.key}
            className="mural-ping"
            style={{left: ping.x, top: ping.y, '--who': memberColor(members, ping.u)}}
          >
            <i />
            <i />
            <b>{memberName(members, ping.u)}</b>
          </span>
        ))}
        {ui.found && boxOf(ui.found) && <Found box={boxOf(ui.found)} />}
      </div>
    </ViewportPortal>
  )
}
const Found = ({box}) => (
  <span
    className="mural-found"
    style={{
      left: box.x - 14,
      top: box.y - 14,
      width: box.w + 28,
      height: box.h + 28,
      transform: `rotate(${box.rot}deg)`,
    }}
  />
)

// ------------------------------------------------------------------ desenho
function DrawLayer() {
  const {ui} = useMuralContext()
  const flow = useReactFlow()
  const zoom = useViewportStore(s => s.transform[2])
  const [draft, setDraft] = useState(null)
  const layer = useRef(null)
  const {tool} = ui
  const freehand = tool.name === 'stroke' || tool.name === 'marker'
  const down = event => {
    if (event.button !== 0) return
    event.preventDefault()
    layer.current.setPointerCapture(event.pointerId)
    const at = flow.screenToFlowPosition({x: event.clientX, y: event.clientY})
    const points = [[at.x, at.y]]
    let frame = 0
    const move = e => {
      const samples = freehand ? (e.getCoalescedEvents?.() ?? [e]) : [e]
      for (const sample of samples.length ? samples : [e]) {
        const p = flow.screenToFlowPosition({x: sample.clientX, y: sample.clientY})
        if (freehand) points.push([p.x, p.y])
        else points[1] = [p.x, p.y]
      }
      frame ||= requestAnimationFrame(() => {
        frame = 0
        setDraft([...points])
      })
    }
    const stop = e => {
      layer.current?.removeEventListener('pointermove', move)
      layer.current?.removeEventListener('pointerup', stop)
      layer.current?.removeEventListener('pointercancel', stop)
      cancelAnimationFrame(frame)
      setDraft(null)
      if (e.type !== 'pointerup' || points.length < 2) return
      if (freehand) {
        const {points: lean, ...box} = strokeItem(points, 8, 1.1 / zoom)
        ui.drawn({
          kind: 'stroke',
          ...box,
          data: {
            points: lean,
            color: tool.color,
            width: tool.name === 'marker' ? 18 : tool.width,
            ...(tool.name === 'marker' && {marker: true}),
          },
        })
        return
      }
      const [a, b] = points,
        pad = tool.name === 'arrow' ? 14 : 0
      const x = Math.min(a[0], b[0]) - pad,
        y = Math.min(a[1], b[1]) - pad,
        w = Math.abs(a[0] - b[0]) + pad * 2,
        h = Math.abs(a[1] - b[1]) + pad * 2
      if (w < 16 && h < 16) return
      ui.drawn({
        kind: tool.name === 'region' || tool.name === 'view' ? tool.name : 'shape',
        x: round(x),
        y: round(y),
        w: round(Math.max(16, w)),
        h: round(Math.max(16, h)),
        data:
          tool.name === 'region' || tool.name === 'view'
            ? {}
            : {
                shape: tool.name,
                color: tool.color,
                width: tool.width,
                ...(tool.name === 'arrow' && {
                  dir: [(a[0] - x) / w, (a[1] - y) / h, (b[0] - x) / w, (b[1] - y) / h].map(
                    v => Math.round(v * 1000) / 1000
                  ),
                }),
              },
      })
    }
    layer.current.addEventListener('pointermove', move)
    layer.current.addEventListener('pointerup', stop)
    layer.current.addEventListener('pointercancel', stop)
  }
  const wheel = event => {
    const camera = flow.getViewport(),
      rect = layer.current.getBoundingClientRect(),
      px = event.clientX - rect.left,
      py = event.clientY - rect.top,
      next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, camera.zoom * 2 ** (-event.deltaY * 0.002)))
    void flow.setViewport({
      x: px - ((px - camera.x) * next) / camera.zoom,
      y: py - ((py - camera.y) * next) / camera.zoom,
      zoom: next,
    })
  }
  let shape = null
  if (draft) {
    const rect = layer.current.getBoundingClientRect()
    const p = draft.map(([x, y]) => {
      const s = flow.flowToScreenPosition({x, y})
      return [s.x - rect.left, s.y - rect.top]
    })
    const look = {
      stroke: INK[tool.color] ?? INK.kraft,
      strokeWidth: (tool.name === 'marker' ? 18 : freehand || tool.name === 'arrow' ? tool.width : 2) * zoom,
      strokeOpacity: tool.name === 'marker' ? 0.4 : 1,
      fill: 'none',
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
    }
    if (freehand || tool.name === 'arrow') shape = <polyline points={p.map(q => q.join()).join(' ')} {...look} />
    else {
      const [a, b] = p,
        box = {x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w: Math.abs(a[0] - b[0]), h: Math.abs(a[1] - b[1])}
      shape =
        tool.name === 'circle' ? (
          <ellipse cx={box.x + box.w / 2} cy={box.y + box.h / 2} rx={box.w / 2} ry={box.h / 2} {...look} />
        ) : (
          <rect
            x={box.x}
            y={box.y}
            width={box.w}
            height={box.h}
            strokeDasharray={tool.name === 'rect' ? undefined : '9 7'}
            {...look}
          />
        )
    }
  }
  return (
    <div ref={layer} className="mural-draw" onPointerDown={down} onWheel={wheel}>
      <svg>{shape}</svg>
    </div>
  )
}
