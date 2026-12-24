import {useEffect, useLayoutEffect, useRef, useState} from 'react'
import {ArrowDown, ArrowUp, GripVertical, Pin, Plus, Redo2, Undo2} from 'lucide-react'
import {
  BANDS,
  BAND_IDS,
  BLOCKS,
  availableBlocks,
  blockShort,
  blockTitle,
  matchesBlock,
} from '../../../domain/sheet-layout/blocks.js'
import {
  CONTEXTS,
  customBands,
  editVariant,
  newBlocks,
  resetVariant,
  resolveVariant,
  visibleNodes,
} from '../../../domain/sheet-layout/document.js'
import * as grid from '../../../domain/sheet-layout/grid.js'
import {errorMessage} from '../../../lib/utils.js'
import {GAP, LayoutSurface, ROW} from './SheetLayoutView.jsx'
import {LayoutConflict} from './useSheetLayout.js'
import './layout-editor.css'

// Largura usada para desenhar uma faixa que não é a da tela atual.
const SIMULATED = {wide: 1240, medium: 860, narrow: 390}
const DRAG_START = 5
const clamp = (value, min, max) => Math.max(min, Math.min(max, value))

function BlockHost({host}) {
  const ref = useRef(null)
  useLayoutEffect(() => {
    const element = ref.current
    element.append(host)
    return () => {
      if (host.parentNode === element) host.remove()
    }
  }, [host])
  return <div className="layout-body" inert ref={ref} />
}

// Campo numérico que só vale ao confirmar (Enter ou sair), para digitar 12 não passar por 1.
function CellField({label, value, onCommit, disabled}) {
  const [text, setText] = useState(null)
  const commit = () => {
    if (text !== null && Number.isInteger(Number(text)) && text.trim() && Number(text) !== value) onCommit(Number(text))
    setText(null)
  }
  return (
    <label>
      {label}
      <input
        className="form-control"
        type="number"
        min={1}
        inputMode="numeric"
        disabled={disabled}
        value={text ?? value}
        onChange={event => {
          setText(event.target.value)
          // As setas do campo mudam um passo por vez e podem valer na hora.
          if (event.nativeEvent.inputType === undefined) {
            onCommit(Number(event.target.value))
            setText(null)
          }
        }}
        onBlur={commit}
        onKeyDown={event => {
          if (event.key === 'Enter') {
            event.preventDefault()
            commit()
          }
        }}
      />
    </label>
  )
}

export default function LayoutEditor({control, stage, setEditing}) {
  const {draft, setDraft, context} = control
  const {layout} = draft
  const available = availableBlocks()
  const dialog = useRef(null),
    scroller = useRef(null),
    canvas = useRef(null)
  const band = draft.band ?? control.band
  const cols = BANDS[band].cols
  const width = band === control.band ? control.width : SIMULATED[band]
  const variant = resolveVariant(layout, band)
  const {nodes, missing} = visibleNodes(variant.nodes, available)
  const [selected, setSelected] = useState(null)
  const [gesture, setGesture] = useState(null)
  const [placing, setPlacing] = useState(null)
  const [preview, setPreview] = useState(false)
  const [search, setSearch] = useState('')
  const [message, setMessage] = useState(
    control.resumed ? {text: 'A ficha foi atualizada. Sua edição continua aqui, ainda sem salvar.'} : null
  )
  const [naming, setNaming] = useState(null)
  const [saving, setSaving] = useState(false)
  const [conflict, setConflict] = useState(false)
  const [room, setRoom] = useState(0)
  const [panel, setPanel] = useState('library')
  const live = useRef(null)
  live.current = {nodes, draft}
  const node = nodes.find(entry => entry.id === selected)
  const scale = room ? Math.min(1, room / width) : 1
  const step = (width + GAP) / cols
  const rows = Math.max(6, ...nodes.map(entry => entry.y + entry.h)) + 4
  const rect = box => ({
    left: box.x * step,
    top: box.y * ROW,
    width: box.w * step - GAP,
    height: box.h * ROW - GAP,
  })

  useEffect(() => {
    const element = dialog.current,
      previous = document.activeElement
    element.showModal()
    // O foco começa na janela, não no nome: no celular isso abriria o teclado.
    element.focus()
    const {overflow} = document.body.style
    document.body.style.overflow = 'hidden'
    const observer = new ResizeObserver(([entry]) => setRoom(entry.contentRect.width))
    observer.observe(scroller.current)
    return () => {
      observer.disconnect()
      element.close()
      document.body.style.overflow = overflow
      previous?.isConnected && previous.focus()
    }
  }, [])
  // A ficha monta os blocos que o rascunho mostra.
  useLayoutEffect(() => {
    setEditing(nodes)
  }, [layout, band])
  useEffect(() => () => setEditing(null), [])
  useEffect(() => {
    if (!draft.dirty) return
    const warn = event => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [draft.dirty])

  // ---------------------------------------------------------------- Mudanças e histórico
  const record = next =>
    setDraft({...draft, layout: next, past: [...draft.past.slice(-99), layout], future: [], dirty: true})
  // Aplica sobre todos os nós salvos, inclusive os que esta ficha não mostra.
  function apply(operation, done) {
    const result = operation(variant.nodes)
    if (!result.ok) {
      setMessage({error: true, text: result.reason})
      return null
    }
    const created = band !== 'wide' && variant.derived
    record(editVariant(layout, band, result.nodes))
    const pushed = result.pushed?.length
      ? ` Desceu para abrir espaço: ${result.pushed.map(id => grid.nodeTitle(grid.findNode(result.nodes, id))).join(', ')}.`
      : ''
    const own = created ? ` A largura ${BANDS[band].label.toLowerCase()} agora tem um ajuste próprio.` : ''
    setMessage(done || pushed || own ? {text: `${done ?? ''}${pushed}${own}`.trim()} : null)
    return result
  }
  function travel(from, to) {
    const next = draft[from].at(-1)
    if (!next) return
    setDraft({...draft, layout: next, [from]: draft[from].slice(0, -1), [to]: [...draft[to], layout], dirty: true})
    setMessage(null)
  }
  const undo = () => travel('past', 'future'),
    redo = () => travel('future', 'past')
  const setBand = next => {
    setDraft({...draft, band: next})
    setPlacing(null)
    setMessage(null)
  }
  const focusBlock = blockId => {
    const target = grid.nodeOfBlock(nodes, blockId)
    if (!target) return
    if (target.type === 'tabs') stage.setTab(target, blockId)
    setSelected(target.id)
    setPreview(false)
    requestAnimationFrame(() => {
      const element = canvas.current?.querySelector(`[data-node="${target.id}"]`)
      element?.scrollIntoView({block: 'center', behavior: 'smooth'})
      element?.animate?.([{outlineColor: 'transparent'}, {outlineColor: '#fff'}, {outlineColor: 'transparent'}], {
        duration: 500,
        iterations: 2,
      })
    })
  }
  const place = cell => all => {
    const {kind, blockId} = placing
    if (kind === 'add') return grid.addBlock(all, blockId, cell, cols)
    if (kind === 'extract') return grid.extractBlock(all, blockId, cell, cols)
    const moved = grid.nodeOfBlock(all, blockId)
    return grid.moveNode(all, moved.id, {...cell, x: Math.min(cell.x, cols - moved.w)}, cols)
  }
  function choose(blockId, kind = 'add') {
    setPreview(false)
    setPlacing({kind, blockId, cell: null})
    setMessage({text: `Clique na célula onde ${blockTitle(blockId)} deve ficar. Esc cancela.`})
  }
  function addFirstFree(blockId) {
    const result = apply(
      all => grid.addBlock(all, blockId, null, cols),
      `${blockTitle(blockId)} entrou na primeira posição livre.`
    )
    if (result) setSelected(grid.nodeOfBlock(result.nodes, blockId).id)
  }

  // ---------------------------------------------------------------- Gestos (mouse, caneta e toque)
  const pointIn = event => {
    const box = canvas.current.getBoundingClientRect()
    return {x: (event.clientX - box.left) / scale, y: (event.clientY - box.top) / scale}
  }
  const cellAt = event => {
    const point = pointIn(event)
    return {x: clamp(Math.floor(point.x / step), 0, cols - 1), y: Math.max(0, Math.floor(point.y / ROW))}
  }
  function plan(current, event) {
    const all = variant.nodes,
      point = pointIn(event)
    const dx = point.x - current.origin.x,
      dy = point.y - current.origin.y
    const base = grid.findNode(all, current.id)
    if (current.kind !== 'resize') {
      const zone = document
        .elementsFromPoint(event.clientX, event.clientY)
        .map(element => element.closest?.('[data-join]'))
        .find(Boolean)
      const target = zone?.dataset.join
      if (target && (target !== current.id || current.blockId)) {
        const ghost = grid.findNode(all, target)
        return {
          dx,
          dy,
          join: target,
          ghost,
          result:
            target === current.id
              ? {ok: false, reason: 'Esta aba já está neste grupo.'}
              : grid.joinTabs(all, current.id, target, cols, current.blockId),
        }
      }
    }
    if (current.kind === 'resize') {
      const w = Math.round(dx / step),
        h = Math.round(dy / ROW)
      const min = grid.minimum(base, cols)
      const next = {x: base.x, w: base.w, h: base.h}
      if (current.edge.includes('e')) next.w = clamp(base.w + w, min.w, cols - base.x)
      if (current.edge.includes('w')) {
        next.x = clamp(base.x + w, 0, base.x + base.w - min.w)
        next.w = base.x + base.w - next.x
      }
      if (current.edge.includes('s')) next.h = Math.max(min.h, base.h + h)
      const ghost = {...base, ...next}
      return {dx, dy, ghost, result: grid.resizeNode(all, current.id, next, cols)}
    }
    if (current.blockId) {
      const cell = cellAt(event)
      const result = grid.extractBlock(all, current.blockId, cell, cols)
      return {
        dx,
        dy,
        ghost: result.ok ? grid.nodeOfBlock(result.nodes, current.blockId) : {...base, ...cell, w: 1},
        result,
      }
    }
    const cell = {
      x: clamp(base.x + Math.round(dx / step), 0, cols - base.w),
      y: Math.max(0, base.y + Math.round(dy / ROW)),
    }
    const result = grid.moveNode(all, current.id, cell, cols)
    return {dx, dy, ghost: result.ok ? grid.findNode(result.nodes, current.id) : {...base, ...cell}, result}
  }
  const active = useRef(null)
  function begin(event, current) {
    if (event.button > 0 || active.current) return
    setSelected(current.id)
    setPanel('block')
    event.currentTarget.setPointerCapture(event.pointerId)
    active.current = {
      ...current,
      pointer: event.pointerId,
      client: [event.clientX, event.clientY],
      origin: pointIn(event),
    }
  }
  function follow(event) {
    const current = active.current
    if (!current || event.pointerId !== current.pointer) return
    if (!current.moving) {
      if (Math.hypot(event.clientX - current.client[0], event.clientY - current.client[1]) < DRAG_START) return
      current.moving = true
      setPlacing(null)
    }
    current.last = {clientX: event.clientX, clientY: event.clientY}
    // Perto da borda a área rola junto, para alcançar qualquer linha.
    const box = scroller.current.getBoundingClientRect()
    const pull = event.clientY < box.top + 48 ? -14 : event.clientY > box.bottom - 48 ? 14 : 0
    if (pull) scroller.current.scrollTop += pull
    current.plan = plan(current, event)
    setGesture({...current, ...current.plan})
  }
  function cancelGesture() {
    active.current = null
    setGesture(null)
  }
  function finish(event) {
    const current = active.current
    if (!current || event.pointerId !== current.pointer) return
    cancelGesture()
    if (!current.moving) {
      if (current.blockId) stage.setTab(grid.findNode(nodes, current.id), current.blockId)
      return
    }
    const {result, join} = current.plan
    const unchanged = JSON.stringify(result.nodes) === JSON.stringify(variant.nodes)
    if (result.ok && unchanged) return
    const applied = apply(() => result, join ? 'Juntou em abas.' : undefined)
    if (applied) {
      const block = current.blockId ?? grid.nodeBlocks(grid.findNode(variant.nodes, current.id))[0]
      const landed = grid.nodeOfBlock(applied.nodes, block)
      setSelected(landed.id)
      if (join) stage.setTab(landed, block)
    }
  }
  const drag = current => ({
    onPointerDown: event => begin(event, current),
    onPointerMove: follow,
    onPointerUp: finish,
    onPointerCancel: cancelGesture,
    onLostPointerCapture: () => active.current && cancelGesture(),
  })
  function nudge(event, target) {
    const move = {ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1]}[event.key]
    if (!move || event.altKey || event.ctrlKey || event.metaKey) return
    event.preventDefault()
    setSelected(target.id)
    if (event.shiftKey)
      apply(all => grid.resizeNode(all, target.id, {w: target.w + move[0], h: target.h + move[1]}, cols))
    else if (cols === 1) move[1] && apply(all => grid.moveInOrder(all, target.id, move[1], cols))
    else apply(all => grid.moveNode(all, target.id, {x: target.x + move[0], y: target.y + move[1]}, cols))
  }

  // ---------------------------------------------------------------- Salvar e sair
  async function save(options) {
    if (saving) return
    if (
      !layout.wide.nodes.length &&
      !window.confirm('Este layout está vazio. Salvar assim mesmo? A ficha vai abrir sem nenhum bloco.')
    )
      return
    setSaving(true)
    setConflict(false)
    try {
      await control.save({layout, name: draft.name, ...options})
    } catch (cause) {
      setSaving(false)
      if (cause instanceof LayoutConflict) setConflict(true)
      setMessage({error: true, text: `Não foi salvo. ${errorMessage(cause)} Sua edição continua aqui.`})
    }
  }
  function leave() {
    if (draft.dirty && !window.confirm('Sair sem salvar? Só a edição do layout será descartada.')) return
    control.discard()
  }
  function escape() {
    if (active.current) cancelGesture()
    else if (placing) {
      setPlacing(null)
      setMessage(null)
    } else if (naming !== null) setNaming(null)
    else leave()
  }
  function shortcuts(event) {
    event.stopPropagation()
    if (event.key === 'Escape') {
      event.preventDefault()
      escape()
      return
    }
    if (event.target.closest('input, textarea, select') || !(event.ctrlKey || event.metaKey)) return
    const key = event.key.toLowerCase()
    if (key === 'z' || key === 'y') {
      event.preventDefault()
      if (key === 'y' || event.shiftKey) redo()
      else undo()
    }
  }

  // ---------------------------------------------------------------- Partes da tela
  const others = customBands(layout)
  const shared = control.owned(layout.id) && control.shared(layout.id)
  const fresh = newBlocks(variant, available)
  const pushed = gesture?.result.ok ? (gesture.result.pushed ?? []) : []
  const ghostPlan = placing?.cell ? place(placing.cell)(variant.nodes) : null
  const outline = (box, className, key, text) => (
    <div key={key} className={`layout-ghost ${className}`} style={rect(box)}>
      {text}
    </div>
  )

  const library = (
    <section className="layout-library" aria-label="Biblioteca de blocos">
      <label>
        Buscar bloco
        <input
          className="form-control"
          type="search"
          value={search}
          onChange={event => setSearch(event.target.value)}
        />
      </label>
      {['Personagem', 'Testes', 'Estado', 'Ações', 'Consulta'].map(category => {
        const entries = BLOCKS.filter(
          entry => entry.category === category && available.includes(entry.id) && matchesBlock(entry, search)
        )
        if (!entries.length) return null
        return (
          <div key={category}>
            <h3>{category}</h3>
            <ul>
              {entries.map(entry => {
                const home = grid.nodeOfBlock(nodes, entry.id)
                const status = !home
                  ? fresh.includes(entry.id)
                    ? 'Novo'
                    : 'Oculto'
                  : home.type === 'tabs'
                    ? 'Em grupo'
                    : 'Visível'
                return (
                  <li key={entry.id} data-library={entry.id}>
                    <span>
                      {entry.title}
                      <small data-status={home ? 'on' : 'off'}>{status}</small>
                    </span>
                    {home ? (
                      <button type="button" className="btn btn-outline" onClick={() => focusBlock(entry.id)}>
                        Localizar
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="btn btn-outline"
                          aria-label={`Adicionar ${entry.title}`}
                          onClick={() => addFirstFree(entry.id)}
                        >
                          <Plus size={14} aria-hidden="true" /> Adicionar
                        </button>
                        {cols > 1 && (
                          <button
                            type="button"
                            className="layout-link"
                            aria-label={`Escolher lugar para ${entry.title}`}
                            onClick={() => choose(entry.id)}
                          >
                            Escolher lugar
                          </button>
                        )}
                      </>
                    )}
                  </li>
                )
              })}
            </ul>
          </div>
        )
      })}
      {missing.length > 0 && (
        <p className="hint">
          {missing.length === 1
            ? 'Um bloco salvo não está disponível'
            : `${missing.length} blocos salvos não estão disponíveis`}{' '}
          nesta ficha. O lugar deles continua guardado.
        </p>
      )}
    </section>
  )

  const inspector = node && (
    <section className="layout-inspector" aria-label="Bloco selecionado">
      <h3>{grid.nodeTitle(node)}</h3>
      {cols > 1 ? (
        <div className="layout-cells">
          <CellField
            label="Linha"
            value={node.y + 1}
            disabled={node.pinned}
            onCommit={value => apply(all => grid.moveNode(all, node.id, {x: node.x, y: value - 1}, cols))}
          />
          <CellField
            label="Coluna"
            value={node.x + 1}
            disabled={node.pinned}
            onCommit={value => apply(all => grid.moveNode(all, node.id, {x: value - 1, y: node.y}, cols))}
          />
          <CellField
            label="Largura"
            value={node.w}
            disabled={node.pinned}
            onCommit={value => apply(all => grid.resizeNode(all, node.id, {w: value}, cols))}
          />
          <CellField
            label="Altura"
            value={node.h}
            disabled={node.pinned}
            onCommit={value => apply(all => grid.resizeNode(all, node.id, {h: value}, cols))}
          />
        </div>
      ) : (
        <p className="hint">Nesta largura os blocos ficam em uma coluna, com altura automática.</p>
      )}
      <div className="btn-row">
        <button
          type="button"
          className="btn btn-outline"
          onClick={() => apply(all => grid.moveInOrder(all, node.id, -1, cols))}
        >
          Mover antes
        </button>
        <button
          type="button"
          className="btn btn-outline"
          onClick={() => apply(all => grid.moveInOrder(all, node.id, 1, cols))}
        >
          Mover depois
        </button>
      </div>
      <label>
        Agrupar com
        <select
          className="form-select"
          value=""
          onChange={event => {
            const target = event.target.value
            const result = apply(all => grid.joinTabs(all, node.id, target, cols), 'Juntou em abas.')
            if (result) setSelected(target)
          }}
        >
          <option value="">Escolha um bloco ou grupo</option>
          {nodes
            .filter(other => other.id !== node.id)
            .sort(grid.byPosition)
            .map(other => (
              <option key={other.id} value={other.id}>
                {grid.nodeTitle(other)}
              </option>
            ))}
        </select>
      </label>
      {node.type === 'tabs' && (
        <fieldset className="layout-tab-list">
          <legend>Abas do grupo</legend>
          <ul>
            {node.blockIds.map((id, index) => (
              <li key={id} data-tab={id}>
                <strong>{blockTitle(id)}</strong>
                <label>
                  <input
                    type="radio"
                    name={`initial-${node.id}`}
                    checked={node.initial === id}
                    onChange={() => apply(all => grid.setInitialTab(all, node.id, id))}
                  />
                  Inicial
                </label>
                <button
                  type="button"
                  className="layout-tool"
                  disabled={!index}
                  aria-label={`Mover a aba ${blockTitle(id)} para antes`}
                  onClick={() => apply(all => grid.moveTab(all, node.id, id, -1))}
                >
                  <ArrowUp size={14} />
                </button>
                <button
                  type="button"
                  className="layout-tool"
                  disabled={index === node.blockIds.length - 1}
                  aria-label={`Mover a aba ${blockTitle(id)} para depois`}
                  onClick={() => apply(all => grid.moveTab(all, node.id, id, 1))}
                >
                  <ArrowDown size={14} />
                </button>
                <button
                  type="button"
                  className="layout-link"
                  aria-label={`Separar ${blockTitle(id)}`}
                  onClick={() => {
                    const result = apply(
                      all => grid.extractBlock(all, id, null, cols),
                      `${blockTitle(id)} saiu do grupo.`
                    )
                    if (result) setSelected(grid.nodeOfBlock(result.nodes, id).id)
                  }}
                >
                  Separar
                </button>
                {cols > 1 && (
                  <button
                    type="button"
                    className="layout-link"
                    aria-label={`Separar ${blockTitle(id)} escolhendo o lugar`}
                    onClick={() => choose(id, 'extract')}
                  >
                    Separar em…
                  </button>
                )}
                <button
                  type="button"
                  className="layout-link"
                  aria-label={`Ocultar ${blockTitle(id)}`}
                  onClick={() => apply(all => grid.hideBlock(all, id, cols), `${blockTitle(id)} foi ocultado.`)}
                >
                  Ocultar
                </button>
              </li>
            ))}
          </ul>
          <button
            type="button"
            className="btn btn-outline"
            onClick={() => apply(all => grid.dissolveGroup(all, node.id, cols), 'Grupo desfeito.')}
          >
            Desfazer grupo
          </button>
        </fieldset>
      )}
      {cols > 1 && (
        <label>
          Altura do conteúdo
          <select
            className="form-select"
            value={node.fit ?? 'auto'}
            onChange={event => apply(all => grid.setNodeOptions(all, node.id, {fit: event.target.value}))}
          >
            <option value="auto">Automática: cresce com o conteúdo</option>
            <option value="limited">Limitada: rola por dentro</option>
          </select>
        </label>
      )}
      <label className="sheet-check">
        <input
          type="checkbox"
          checked={Boolean(node.collapsed)}
          onChange={event => apply(all => grid.setNodeOptions(all, node.id, {collapsed: event.target.checked}))}
        />
        Abrir recolhido
      </label>
      <label className="sheet-check">
        <input
          type="checkbox"
          checked={Boolean(node.pinned)}
          onChange={event => apply(all => grid.setNodeOptions(all, node.id, {pinned: event.target.checked}))}
        />
        Fixar posição
      </label>
      {node.type === 'block' && (
        <div className="btn-row">
          {cols > 1 && (
            <button type="button" className="btn btn-outline" onClick={() => choose(node.blockId, 'move')}>
              Escolher lugar
            </button>
          )}
          <button
            type="button"
            className="btn btn-outline"
            onClick={() =>
              apply(all => grid.hideBlock(all, node.blockId, cols), `${blockTitle(node.blockId)} foi ocultado.`)
            }
          >
            Ocultar
          </button>
        </div>
      )}
    </section>
  )

  return (
    <dialog
      ref={dialog}
      className="layout-editor"
      tabIndex={-1}
      aria-label="Editor de layout da ficha"
      onKeyDown={shortcuts}
      onCancel={event => {
        event.preventDefault()
        escape()
      }}
    >
      <header className="layout-editor-bar">
        <div className="layout-editor-name">
          <label>
            Nome do layout
            <input
              className="form-control"
              maxLength={60}
              value={draft.name}
              onChange={event => setDraft({...draft, name: event.target.value, dirty: true})}
            />
          </label>
          <small>
            Para: {CONTEXTS[context]}
            {shared && ' · também em uso no outro contexto: salvar cria uma cópia independente'}
          </small>
        </div>
        <div className="layout-bands" role="group" aria-label="Largura em edição">
          {BAND_IDS.map(id => (
            <button type="button" key={id} aria-pressed={band === id} onClick={() => setBand(id)}>
              {BANDS[id].label}
              <small>
                {id === 'wide' ? 'base' : layout[id] ? 'personalizada' : 'automática'}
                {id === control.band ? ' · esta tela' : ''}
              </small>
            </button>
          ))}
        </div>
        <div className="layout-editor-actions">
          <button
            type="button"
            className="layout-tool"
            aria-label="Desfazer"
            title="Desfazer (Ctrl+Z)"
            disabled={!draft.past.length}
            onClick={undo}
          >
            <Undo2 size={17} />
          </button>
          <button
            type="button"
            className="layout-tool"
            aria-label="Refazer"
            title="Refazer (Ctrl+Shift+Z)"
            disabled={!draft.future.length}
            onClick={redo}
          >
            <Redo2 size={17} />
          </button>
          <button
            type="button"
            className="btn btn-outline"
            aria-pressed={preview}
            onClick={() => setPreview(value => !value)}
          >
            {preview ? 'Voltar a editar' : 'Prévia'}
          </button>
          <button type="button" className="btn btn-outline" disabled={saving} onClick={leave}>
            Cancelar
          </button>
          <button
            type="button"
            className="btn btn-outline"
            disabled={saving}
            onClick={() => setNaming(`${draft.name} (cópia)`)}
          >
            Salvar como
          </button>
          <button
            type="button"
            className="btn btn-accent"
            disabled={saving || !draft.name.trim()}
            onClick={() => save()}
          >
            {saving ? 'Salvando…' : context === 'window' ? 'Salvar para esta janela' : 'Salvar e usar'}
          </button>
        </div>
        {naming !== null && (
          <form
            className="layout-naming"
            onSubmit={event => {
              event.preventDefault()
              if (naming.trim()) void save({name: naming, copy: true})
            }}
          >
            <label>
              Nome da cópia
              <input
                className="form-control"
                autoFocus
                maxLength={60}
                value={naming}
                onChange={event => setNaming(event.target.value)}
              />
            </label>
            <button type="submit" className="btn btn-accent" disabled={saving || !naming.trim()}>
              Salvar cópia e usar
            </button>
            <button type="button" className="btn btn-outline" onClick={() => setNaming(null)}>
              Voltar
            </button>
          </form>
        )}
        {conflict && (
          <div className="layout-naming" role="alert">
            <span>Escolha o que fazer com a sua edição.</span>
            <button type="button" className="btn btn-accent" disabled={saving} onClick={() => save({fresh: true})}>
              Salvar como cópia
            </button>
            <button
              type="button"
              className="btn btn-outline"
              disabled={saving}
              onClick={() =>
                control
                  .reload()
                  .then(control.discard)
                  .catch(cause => setMessage({error: true, text: errorMessage(cause)}))
              }
            >
              Descartar e recarregar
            </button>
          </div>
        )}
      </header>
      <p className="layout-status" role="status" data-error={message?.error || undefined}>
        {gesture
          ? gesture.result.ok
            ? gesture.join
              ? `Solte para juntar em abas com ${grid.nodeTitle(gesture.ghost)}.`
              : `Linha ${gesture.ghost.y + 1}, coluna ${gesture.ghost.x + 1}, ${gesture.ghost.w} × ${gesture.ghost.h}.${
                  pushed.length
                    ? ` Vai empurrar para baixo: ${pushed.map(id => grid.nodeTitle(grid.findNode(variant.nodes, id))).join(', ')}.`
                    : ''
                }`
            : gesture.result.reason
          : (message?.text ??
            (band === 'wide'
              ? others.length
                ? `Base das outras larguras. ${others.map(id => BANDS[id].label).join(' e ')} já ${others.length > 1 ? 'têm ajuste próprio e continuam independentes' : 'tem ajuste próprio e continua independente'}.`
                : 'Base das outras larguras. Arraste pelo título, ajuste pelas bordas.'
              : variant.derived
                ? 'Ordem automática, a partir da larga. A primeira mudança aqui cria um ajuste só desta largura.'
                : 'Esta largura tem um ajuste próprio. Mudar a larga não mexe nela.'))}
        {band !== 'wide' && !variant.derived && (
          <button
            type="button"
            className="layout-link"
            onClick={() => {
              record(resetVariant(layout, band))
              setMessage({text: 'Esta largura voltou à ordem automática.'})
            }}
          >
            Usar ordem automática
          </button>
        )}
      </p>
      <div className="layout-workspace">
        <div className="layout-scroller" ref={scroller}>
          {!nodes.length ? (
            <div className="layout-empty">
              <h2>Nenhum bloco na ficha</h2>
              <p>As informações do personagem continuam guardadas. Escolha o que mostrar.</p>
              <button
                type="button"
                className="btn btn-accent"
                onClick={() => {
                  setPanel('library')
                  dialog.current.querySelector('.layout-library input')?.focus()
                }}
              >
                Adicionar bloco
              </button>
              <button
                type="button"
                className="btn btn-outline"
                onClick={() =>
                  control
                    .use('original')
                    .then(control.discard)
                    .catch(cause => setMessage({error: true, text: errorMessage(cause)}))
                }
              >
                Restaurar original
              </button>
            </div>
          ) : null}
          <div
            className="layout-fit"
            style={{height: preview ? undefined : rows * ROW * scale, width: width * scale}}
            hidden={!nodes.length && !placing}
          >
            <div className="layout-scale" style={{width, transform: `scale(${scale})`}}>
              {preview ? (
                <LayoutSurface nodes={nodes} cols={cols} band={band} width={width} stage={stage} frozen />
              ) : (
                <div
                  className="layout-canvas"
                  ref={canvas}
                  style={{height: rows * ROW, '--step': `${step}px`, '--row': `${ROW}px`, '--gap': `${GAP}px`}}
                >
                  {[...nodes].sort(grid.byPosition).map(entry => {
                    const current = stage.tabOf(entry),
                      title = grid.nodeTitle(entry),
                      moving = gesture?.id === entry.id && gesture.kind === 'move'
                    return (
                      <section
                        key={entry.id}
                        className="layout-node is-editing"
                        data-node={entry.id}
                        data-selected={selected === entry.id || undefined}
                        data-moving={moving || undefined}
                        data-pushed={pushed.includes(entry.id) || undefined}
                        aria-label={title}
                        style={{
                          ...rect(entry),
                          transform: moving ? `translate(${gesture.dx}px, ${gesture.dy}px)` : undefined,
                        }}
                        onPointerDown={() => {
                          setSelected(entry.id)
                          setPanel('block')
                        }}
                      >
                        <header className="layout-head">
                          <button
                            type="button"
                            className="layout-handle"
                            aria-label={`Mover ${title}. Setas movem, Shift e setas redimensionam.`}
                            {...(entry.pinned ? {} : drag({kind: 'move', id: entry.id}))}
                            onFocus={() => setSelected(entry.id)}
                            onKeyDown={event => nudge(event, entry)}
                          >
                            {entry.pinned ? <Pin size={14} /> : <GripVertical size={15} />}
                            {entry.type === 'block' && <span>{title}</span>}
                          </button>
                          {entry.type === 'tabs' && (
                            <div className="layout-tabs">
                              {entry.blockIds.map(id => (
                                <button
                                  type="button"
                                  key={id}
                                  aria-pressed={current === id}
                                  aria-label={`Aba ${blockTitle(id)}. Arraste para tirar do grupo.`}
                                  data-chip={id}
                                  {...drag({kind: 'tab', id: entry.id, blockId: id})}
                                  onClick={() => stage.setTab(entry, id)}
                                >
                                  {blockShort(id)}
                                </button>
                              ))}
                            </div>
                          )}
                        </header>
                        <BlockHost host={stage.hostFor(current)} />
                        {gesture && gesture.kind !== 'resize' && !moving && (
                          <div
                            className="layout-join"
                            data-join={entry.id}
                            data-over={gesture.join === entry.id || undefined}
                          >
                            Juntar em abas
                          </div>
                        )}
                        {cols > 1 &&
                          !entry.pinned &&
                          ['w', 'e', 's', 'se'].map(edge => (
                            <span
                              key={edge}
                              className={`layout-edge is-${edge}`}
                              data-edge={edge}
                              aria-hidden="true"
                              {...drag({kind: 'resize', id: entry.id, edge})}
                            />
                          ))}
                      </section>
                    )
                  })}
                  {gesture && (
                    <>
                      {pushed.map(id => outline(grid.findNode(gesture.result.nodes, id), 'is-pushed', id))}
                      {!gesture.join &&
                        outline(
                          gesture.ghost,
                          gesture.result.ok ? 'is-target' : 'is-blocked',
                          'target',
                          gesture.kind === 'resize' ? `${gesture.ghost.w} × ${gesture.ghost.h}` : null
                        )}
                    </>
                  )}
                  {placing && (
                    <div
                      className="layout-placing"
                      onPointerMove={event => {
                        const cell = cellAt(event)
                        if (cell.x !== placing.cell?.x || cell.y !== placing.cell?.y) setPlacing({...placing, cell})
                      }}
                      onClick={event => {
                        const {blockId} = placing
                        const result = apply(place(cellAt(event)))
                        if (!result) return
                        setPlacing(null)
                        setSelected(grid.nodeOfBlock(result.nodes, blockId).id)
                      }}
                    >
                      {ghostPlan?.ok &&
                        outline(
                          grid.nodeOfBlock(ghostPlan.nodes, placing.blockId),
                          'is-target',
                          'placing',
                          blockTitle(placing.blockId)
                        )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
        <aside className="layout-panel">
          <div className="layout-panel-tabs" role="group" aria-label="Painel do editor">
            <button type="button" aria-pressed={panel === 'library'} onClick={() => setPanel('library')}>
              Adicionar bloco
            </button>
            <button type="button" aria-pressed={panel === 'block'} onClick={() => setPanel('block')}>
              Bloco selecionado
            </button>
          </div>
          {panel === 'library'
            ? library
            : (inspector ?? <p className="hint">Selecione um bloco na área ao lado para ajustar.</p>)}
        </aside>
      </div>
    </dialog>
  )
}
