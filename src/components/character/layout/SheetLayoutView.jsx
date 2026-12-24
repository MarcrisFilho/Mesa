import {useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react'
import {createPortal} from 'react-dom'
import {ChevronDown, Maximize2, Minimize2} from 'lucide-react'
import {availableBlocks, blockById, blockShort, blockTitle} from '../../../domain/sheet-layout/blocks.js'
import {byPosition, nodeBlocks, nodeOfBlock, nodeTitle, pixelLayout} from '../../../domain/sheet-layout/grid.js'
import {resolveVariant, visibleNodes} from '../../../domain/sheet-layout/document.js'
import './sheet-layout.css'

export const ROW = 80
export const GAP = 12
const HEADER = 38
const BODY_PADDING = 20

// De qual coluna da ficha original vem o estilo de cada bloco.
const LEFT = ['portrait', 'identity', 'attributes', 'resources', 'defenses', 'resistances']
const regionClass = id => (LEFT.includes(id) ? 'sheet-left' : id === 'skills' ? 'sheet-center' : 'sheet-right')

// Cada bloco vive num elemento próprio que só troca de lugar. Assim filtro, rolagem, texto em andamento
// e assinatura são um só, mude o layout, a largura ou o modo de edição.
function useBlockHosts() {
  const [hosts] = useState(() => new Map())
  return id => {
    if (!hosts.has(id)) {
      const host = document.createElement('div')
      host.className = `layout-block ${regionClass(id)}`
      host.dataset.block = id
      hosts.set(id, host)
    }
    return hosts.get(id)
  }
}

function BlockSlot({host, onHeight}) {
  const ref = useRef(null)
  const report = useRef(onHeight)
  report.current = onHeight
  useLayoutEffect(() => {
    const element = ref.current
    element.append(host)
    const measure = () => report.current?.(element.offsetHeight)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => {
      observer.disconnect()
      if (host.parentNode === element) host.remove()
    }
  }, [host])
  return <div className="layout-slot" ref={ref} />
}

export function LayoutTabs({node, active, onChange, idBase}) {
  const strip = useRef(null)
  useEffect(() => {
    const row = strip.current,
      tab = row?.querySelector('[aria-selected="true"]')
    if (!tab || row.scrollWidth <= row.clientWidth) return
    const box = row.getBoundingClientRect(),
      place = tab.getBoundingClientRect()
    if (place.left < box.left) row.scrollLeft -= box.left - place.left + 16
    else if (place.right > box.right) row.scrollLeft += place.right - box.right + 16
  }, [active])
  function navigate(event, index) {
    const last = node.blockIds.length - 1
    const at = {
      ArrowRight: index === last ? 0 : index + 1,
      ArrowLeft: index === 0 ? last : index - 1,
      Home: 0,
      End: last,
    }[event.key]
    if (at === undefined) return
    event.preventDefault()
    onChange(node.blockIds[at])
    event.currentTarget.parentElement.children[at].focus()
  }
  return (
    <div className="layout-tabs" role="tablist" ref={strip} aria-label={nodeTitle(node)}>
      {node.blockIds.map((id, index) => (
        <button
          type="button"
          role="tab"
          key={id}
          id={`${idBase}-tab-${id}`}
          aria-controls={`${idBase}-panel`}
          aria-selected={active === id}
          tabIndex={active === id ? 0 : -1}
          onClick={() => onChange(id)}
          onKeyDown={event => navigate(event, index)}
        >
          {blockShort(id)}
        </button>
      ))}
    </div>
  )
}

// A grade em uso: alturas medidas do conteúdo, sem mudar o modelo salvo. `frozen` é a prévia do editor.
export function LayoutSurface({nodes, cols, band, width, stage, frozen = false}) {
  const {hostFor, tabOf, setTab, folded, toggleFold, expanded, toggleExpand, sizes, setSize} = stage
  const narrow = band === 'narrow'
  const heights = {}
  const overflowing = new Set()
  for (const node of nodes) {
    const active = tabOf(node)
    const size = id => (sizes[id] ?? 0) && sizes[id] + HEADER + BODY_PADDING
    const grid = node.h * ROW - GAP
    const open = expanded.has(node.id)
    let height
    if (folded(node)) height = HEADER
    else if (node.fit === 'limited' && !narrow) height = open ? Math.max(grid, size(active)) : grid
    else {
      height = Math.max(narrow ? HEADER : grid, size(node.type === 'tabs' ? node.initial : active))
      if (narrow || open) height = Math.max(height, size(active))
    }
    heights[node.id] = Math.max(height, HEADER)
    if (!folded(node) && size(active) > height + 1) overflowing.add(node.id)
  }
  const {boxes, height} = pixelLayout(nodes, {cols, width, row: ROW, gap: GAP, heights})
  return (
    <div className="layout-surface" style={{height}} data-band={band}>
      {[...nodes].sort(byPosition).map(node => {
        const active = tabOf(node),
          closed = folded(node),
          box = boxes.get(node.id),
          idBase = `layout-${node.id}`,
          open = expanded.has(node.id)
        return (
          <section
            key={node.id}
            className="layout-node"
            data-node={node.id}
            aria-label={nodeTitle(node)}
            style={{left: box.left, top: box.top, width: box.width, height: box.height}}
          >
            <header className="layout-head">
              {node.type === 'tabs' ? (
                <LayoutTabs
                  node={node}
                  active={active}
                  idBase={idBase}
                  onChange={id => {
                    setTab(node, id)
                    if (closed) toggleFold(node)
                  }}
                />
              ) : (
                <strong className="layout-title">{blockTitle(active)}</strong>
              )}
              {(overflowing.has(node.id) || open) && !closed && (
                <button
                  type="button"
                  className="layout-tool"
                  aria-pressed={open}
                  title={open ? 'Voltar à altura do layout' : 'Expandir para ver tudo'}
                  aria-label={`${open ? 'Reduzir' : 'Expandir'} ${blockTitle(active)}`}
                  onClick={() => toggleExpand(node)}
                >
                  {open ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
                </button>
              )}
              <button
                type="button"
                className="layout-tool layout-fold"
                aria-expanded={!closed}
                title={closed ? 'Abrir' : 'Recolher'}
                aria-label={`${closed ? 'Abrir' : 'Recolher'} ${nodeTitle(node)}`}
                onClick={() => toggleFold(node)}
              >
                <ChevronDown size={16} />
              </button>
            </header>
            <div
              className="layout-body"
              hidden={closed}
              inert={frozen}
              data-scroll={overflowing.has(node.id) || undefined}
              {...(node.type === 'tabs'
                ? {role: 'tabpanel', id: `${idBase}-panel`, 'aria-labelledby': `${idBase}-tab-${active}`}
                : {})}
            >
              {!closed && <BlockSlot key={active} host={hostFor(active)} onHeight={value => setSize(active, value)} />}
            </div>
          </section>
        )
      })}
    </div>
  )
}

// Estado transitório da mesa (aba, recolhido, expandido) e montagem dos blocos. Nada daqui é gravado.
export default function SheetLayoutView({layout, band, width, renderBlock, focus, onMissing, children}) {
  const hostFor = useBlockHosts()
  const [tabs, setTabs] = useState({})
  const [folds, setFolds] = useState({})
  const [expanded, setExpanded] = useState(() => new Set())
  const [sizes, setSizes] = useState({})
  const seen = useRef(new Set())

  const variant = useMemo(() => resolveVariant(layout, band), [layout, band])
  const {nodes, missing} = useMemo(() => visibleNodes(variant.nodes, availableBlocks()), [variant])

  const tabOf = node =>
    node.type !== 'tabs' ? node.blockId : node.blockIds.includes(tabs[node.id]) ? tabs[node.id] : node.initial
  const folded = node => folds[node.id] ?? Boolean(node.collapsed)
  const setTab = (node, id) => setTabs(current => ({...current, [node.id]: id}))
  const setFold = (node, value) => setFolds(current => ({...current, [node.id]: value}))
  const stage = {
    hostFor,
    tabOf,
    setTab,
    folded,
    toggleFold: node => setFold(node, !folded(node)),
    expanded,
    toggleExpand: node =>
      setExpanded(current => {
        const next = new Set(current)
        if (!next.delete(node.id)) next.add(node.id)
        return next
      }),
    sizes,
    setSize: (id, height) =>
      setSizes(current => (Math.abs((current[id] ?? 0) - height) < 1 ? current : {...current, [id]: height})),
  }

  // Um pedido da própria ficha (usar o ataque de uma arma, por exemplo) traz o bloco para a vista.
  useEffect(() => {
    if (!focus) return
    const node = nodeOfBlock(nodes, focus.id)
    if (!node) return onMissing(focus.id)
    if (node.type === 'tabs') setTab(node, focus.id)
    setFold(node, false)
    requestAnimationFrame(() => hostFor(focus.id).scrollIntoView({block: 'nearest'}))
  }, [focus?.sequence])

  const [editing, setEditing] = useState(null)
  const shown = editing ?? nodes
  const visible = new Set(shown.filter(node => editing || !folded(node)).map(tabOf))
  const placed = new Set(shown.flatMap(nodeBlocks))
  for (const id of visible) seen.current.add(id)
  // Bloco oculto sai da memória; aba já visitada continua montada, menos a que mantém assinatura.
  for (const id of seen.current) if (!placed.has(id)) seen.current.delete(id)
  const mounted = [...seen.current].filter(id => visible.has(id) || blockById(id)?.keepAlive)

  return (
    <>
      {children({nodes, cols: variant.cols, band, width, stage, missing, setEditing})}
      {mounted.map(id => createPortal(renderBlock(id, visible.has(id)), hostFor(id), id))}
    </>
  )
}
