import {useEffect, useMemo, useRef, useState} from 'react'
import {createPortal} from 'react-dom'
import {
  DoorClosed,
  Eraser,
  Hand,
  History,
  LocateFixed,
  MousePointer2,
  PaintBucket,
  PenLine,
  Redo2,
  Scissors,
  SquareDashed,
  Trash2,
  TriangleAlert,
  Undo2,
  X,
} from 'lucide-react'
import {VISION_MODES, doorLabel, doorsOf} from '../../lib/tabletop-vision.js'
import {
  MAX_WALLS,
  addWall,
  mergeWalls,
  clampPoint,
  cutDoor,
  moveNode,
  nearestWall,
  nodesOf,
  patchWall,
  pushHistory,
  readDraft,
  redo,
  removeWall,
  snapPoint,
  splitWall,
  startHistory,
  storeDraft,
  undo,
} from '../../lib/tabletop-vision-editor.js'
import {
  MAX_ROOMS,
  addRectRoom,
  tidyPlan,
  areaOf,
  boundsOf,
  doorIdsOn,
  enclosureRoomsAt,
  sameArea,
  removeRoomWithWalls,
  roomContains,
  roomLabel,
  roomsWithoutDoor,
  upgradeLegacy,
} from '../../lib/tabletop-rooms.js'
import './tabletop-rooms.css'

/* Editor de paredes do mestre: SVG nas medidas do mapa e barra de controles fora dele.
   O rascunho fica neste navegador até publicar. Nada aqui é visto pelos jogadores. */

const TOOLS = [
  ['select', 'Selecionar', MousePointer2, 'Clique numa parede ou arraste um ponto. Setas movem o ponto escolhido.'],
  ['wall', 'Parede', PenLine, 'Clique ponto a ponto. Enter, Esc ou clique duplo termina. Shift trava em 45°.'],
  ['door', 'Porta', DoorClosed, 'Clique numa parede para abrir um vão com porta.'],
  [
    'room',
    'Sala',
    SquareDashed,
    'Clique num canto e depois no canto oposto. A sala fica oculta para os jogadores enquanto a porta estiver fechada.',
  ],
  [
    'mark',
    'Marcar sala',
    PaintBucket,
    'Clique dentro de um lugar cercado de paredes. Ele vira sala: os jogadores só entram com uma porta dele aberta.',
  ],
  ['pan', 'Mover mapa', Hand, 'Arraste o mapa. A roda dá zoom em qualquer ferramenta.'],
]
const count = (n, word) => n + ' ' + word + (n === 1 ? '' : 's')
const newId = () => crypto.randomUUID().slice(0, 18)
const settingsOf = ({mode, range, aperture, reach}) => ({mode, range, aperture, reach})
// Paredes e salas do editor. O registro do mestre traz as salas no formato da mesa; aqui fica só
// {id, name, points}, e as salas antigas (marca nas paredes) viram salas novas.
const planOf = (walls, rooms) =>
  upgradeLegacy(
    walls ?? [],
    (rooms ?? []).filter(room => room.points).map(({id, name, points}) => ({id, name: name ?? '', points}))
  )
const when = value =>
  new Date(value).toLocaleString('pt-BR', {day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'})
const typing = target =>
  target instanceof HTMLElement &&
  (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))

export default function VisionEditor({
  scene,
  record,
  userId,
  players,
  slot,
  hidden,
  pixel,
  rpc,
  onRefresh,
  onPreview,
  onLocate,
  onMessage,
  onClose,
}) {
  const [saved] = useState(() => readDraft(userId, scene.id))
  // Desenho antigo com paredes repetidas (uma em cima da outra, ou porta coberta) é arrumado ao
  // abrir; o mestre vê o aviso e publica.
  const [repaired] = useState(() => {
    const start = saved ? planOf(saved.walls, saved.rooms) : planOf(record.walls, record.rooms)
    const tidy = tidyPlan(start, Math.max(3, Math.max(scene.width, scene.height) * 0.005), newId)
    return {plan: tidy, fixed: tidy !== start ? start.walls.length - tidy.walls.length : null}
  })
  const [history, setHistory] = useState(() => startHistory(repaired.plan)),
    [settings, setSettings] = useState(() => ({...settingsOf(record), ...saved?.settings})),
    [base, setBase] = useState(saved?.base ?? record.revision),
    [tool, setTool] = useState((saved?.walls ?? record.walls).length ? 'select' : 'wall'),
    [selected, setSelected] = useState(''),
    [node, setNode] = useState(null),
    [chain, setChain] = useState(null),
    [corner, setCorner] = useState(null),
    [roomId, setRoomId] = useState(''),
    [wipe, setWipe] = useState(false),
    [cursor, setCursor] = useState(null),
    [drag, setDrag] = useState(null),
    [doorWidth, setDoorWidth] = useState(() => Math.round(Math.max(24, Math.max(scene.width, scene.height) * 0.03))),
    [revisions, setRevisions] = useState(null),
    [warning, setWarning] = useState(0),
    [busy, setBusy] = useState(false)
  const press = useRef(null),
    surface = useRef(null)
  const plan = history.present
  const drawn = plan.walls,
    drawnRooms = plan.rooms
  const walls = drag?.walls ?? drawn
  const published = useMemo(() => planOf(record.walls, record.rooms), [record])
  const dirty = useMemo(
    () => JSON.stringify([plan, settings]) !== JSON.stringify([published, settingsOf(record)]),
    [plan, settings, published, record]
  )
  const conflict = base !== record.revision
  const apply = (nextWalls, nextRooms = drawnRooms) => {
    if (nextWalls === drawn && nextRooms === drawnRooms) return
    setHistory(current => pushHistory(current, {walls: nextWalls, rooms: nextRooms}))
  }
  // Parede nova por cima de uma que já existe não vira outra parede: aproveita a de lá.
  const drawWall = (a, b) => {
    const id = newId()
    const next = addWall(drawn, a, b, id)
    apply(next === drawn ? drawn : mergeWalls(next, snap, newId, new Set([id])))
  }

  useEffect(() => {
    if (repaired.fixed === null) return
    onMessage(
      'Arrumei paredes repetidas deste mapa' +
        (repaired.fixed > 0 ? ' (' + repaired.fixed + ' a menos)' : '') +
        ', e as portas ficaram livres. Confira e publique.'
    )
    // Só ao abrir.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const kept = storeDraft(userId, scene.id, dirty ? {base, walls: drawn, rooms: drawnRooms, settings} : null)
    if (!kept && dirty) onMessage('Este navegador não guarda o rascunho. Publique antes de sair.')
  }, [userId, scene.id, base, dirty, drawn, drawnRooms, settings, onMessage])

  const size = {width: scene.width, height: scene.height}
  const snap = 11 * pixel
  const pointOf = event => {
    const bounds = event.currentTarget.getBoundingClientRect()
    return [
      ((event.clientX - bounds.left) / bounds.width) * scene.width,
      ((event.clientY - bounds.top) / bounds.height) * scene.height,
    ]
  }
  const aimed = (event, from) => {
    let point = pointOf(event)
    if (event.shiftKey && from) {
      const step = Math.PI / 4,
        angle = Math.round(Math.atan2(point[1] - from[1], point[0] - from[0]) / step) * step,
        far = Math.hypot(point[0] - from[0], point[1] - from[1])
      point = [from[0] + Math.cos(angle) * far, from[1] + Math.sin(angle) * far]
    }
    return snapPoint(drawn, clampPoint(point, scene.width, scene.height), snap, size)
  }
  const clearChain = () => {
    setChain(null)
    setCorner(null)
    press.current = null
  }
  const choose = next => {
    setTool(next)
    clearChain()
    setCursor(null)
    setWipe(false)
  }
  const remove = () => {
    apply(removeWall(drawn, selected))
    setSelected('')
  }

  function down(event) {
    if (event.button !== 0 || !event.isPrimary || tool === 'pan') return
    if (tool === 'wall') {
      event.stopPropagation()
      event.preventDefault()
      event.currentTarget.setPointerCapture(event.pointerId)
      const {point} = aimed(event, chain)
      if (chain) {
        if (Math.hypot(point[0] - chain[0], point[1] - chain[1]) < 2) return clearChain()
        if (drawn.length >= MAX_WALLS) onMessage('Limite de ' + MAX_WALLS + ' paredes nesta cena.')
        drawWall(chain, point)
      }
      setChain(point)
      press.current = {id: event.pointerId, point, x: event.clientX, y: event.clientY}
      return
    }
    if (tool === 'room') {
      event.stopPropagation()
      event.preventDefault()
      const {point} = aimed(event, null)
      if (!corner) return setCorner(point)
      const room = newId()
      const next = addRectRoom(plan, corner, point, room, [newId(), newId(), newId(), newId()], {
        tolerance: snap,
        newId,
      })
      if (!next)
        return onMessage(
          drawn.length + 4 > MAX_WALLS
            ? 'Limite de ' + MAX_WALLS + ' paredes nesta cena.'
            : drawnRooms.length >= MAX_ROOMS
              ? 'Limite de ' + MAX_ROOMS + ' salas nesta cena.'
              : 'Sala pequena demais.'
        )
      apply(next.walls, next.rooms)
      setCorner(null)
      setTool('door')
      setSelected('')
      setRoomId(room)
      onMessage('Sala criada. Agora coloque a porta: clique numa parede dela.')
      return
    }
    if (tool === 'mark') {
      event.stopPropagation()
      event.preventDefault()
      markRoom(pointOf(event))
      return
    }
    const point = pointOf(event)
    if (tool === 'door') {
      const wall = nearestWall(drawn, point, snap * 1.6)
      if (!wall) return
      event.stopPropagation()
      if (wall.kind === 'door') return setSelected(wall.id)
      const ids = [newId(), newId()]
      const next = cutDoor(drawn, wall.id, point, doorWidth, ids)
      if (next === drawn) return onMessage('Não cabe uma porta aqui.')
      apply(next)
      setSelected(ids[0])
      setNode(null)
      return
    }
    const near = nodesOf(drawn)
      .map(item => ({...item, far: Math.hypot(item.point[0] - point[0], item.point[1] - point[1])}))
      .filter(item => item.far < snap * 1.3)
      .sort((a, b) => a.far - b.far)[0]
    if (near) {
      event.stopPropagation()
      event.preventDefault()
      event.currentTarget.setPointerCapture(event.pointerId)
      press.current = {id: event.pointerId, node: near.point, x: event.clientX, y: event.clientY}
      setNode(near.point)
      setSelected('')
      return
    }
    setNode(null)
    const wall = nearestWall(drawn, point, snap)
    setSelected(wall?.id ?? '')
    // Clique dentro de uma sala a escolhe na lista (a menor, quando há sala dentro de sala).
    const inside = drawnRooms
      .filter(room => roomContains(room.points, ...point))
      .sort((a, b) => Math.abs(areaOf(a.points)) - Math.abs(areaOf(b.points)))[0]
    if (!wall) setRoomId(inside?.id ?? '')
    // Sem parede por perto o gesto segue para a câmera e arrasta o mapa.
    if (wall) event.stopPropagation()
  }
  // Marcar sala: a área cercada sob o clique vira sala. Se já for uma sala, só a escolhe.
  // Os quartos que abrem para a área por uma porta viram salas próprias, dentro da maior.
  function markRoom(point) {
    const found = enclosureRoomsAt(drawn, point)
    if (!found)
      return onMessage('Esse lugar não está cercado de paredes. Feche as frestas entre elas e clique de novo.')
    const marked = points => drawnRooms.find(room => sameArea(room.points, points))
    const fresh = [found.points, ...found.inner].filter(points => !marked(points))
    if (!fresh.length) {
      const same = marked(found.points)
      setRoomId(same.id)
      return onMessage('Essa área já é a ' + roomLabel(drawnRooms, same.id) + '.')
    }
    if (drawnRooms.length + fresh.length > MAX_ROOMS) return onMessage('Limite de ' + MAX_ROOMS + ' salas nesta cena.')
    const added = fresh.map(points => ({id: newId(), name: '', points}))
    const next = [...drawnRooms, ...added]
    const before = marked(found.points)
    const mainId = before?.id ?? added[0].id
    const inner = added.length - (before ? 0 : 1)
    apply(drawn, next)
    setRoomId(mainId)
    const done = before
      ? count(inner, 'sala') + ' dentro da ' + roomLabel(next, mainId) + (inner === 1 ? ' marcada' : ' marcadas')
      : roomLabel(next, mainId) + ' marcada' + (inner > 0 ? ', com ' + count(inner, 'sala') + ' dentro' : '')
    if (!roomsWithoutDoor(added, drawn).length)
      return onMessage(done + '. Os jogadores só entram com uma porta aberta.')
    choose('door')
    onMessage(done + ', mas falta porta. Clique numa parede da sala em vermelho.')
  }
  const locateRoom = room => {
    const [x1, y1, x2, y2] = boundsOf(room.points)
    setRoomId(room.id)
    onLocate((x1 + x2) / 2 / scene.width, (y1 + y2) / 2 / scene.height)
  }
  const renameRoom = (id, name) =>
    apply(
      drawn,
      drawnRooms.map(room => (room.id === id ? {...room, name: name.trim().slice(0, 60)} : room))
    )
  function move(event) {
    if (tool === 'wall' || tool === 'room') setCursor(aimed(event, tool === 'wall' ? chain : null))
    const current = press.current
    if (current?.id !== event.pointerId) return
    event.stopPropagation()
    if (!current.node) return
    if (!drag && Math.hypot(event.clientX - current.x, event.clientY - current.y) < 4) return
    const {point} = snapPoint(drawn, clampPoint(pointOf(event), scene.width, scene.height), snap, {
      ...size,
      ignore: current.node,
    })
    const next = moveNode(drawn, current.node, point)
    if (next !== drawn) setDrag({walls: next, point})
  }
  function up(event) {
    const current = press.current
    if (current?.id !== event.pointerId) return
    event.stopPropagation()
    press.current = null
    if (current.node) {
      if (drag && event.type === 'pointerup') {
        apply(drag.walls)
        setNode(drag.point)
      }
      setDrag(null)
      return
    }
    // Arrastar também desenha: soltar longe do ponto inicial fecha o trecho.
    if (event.type !== 'pointerup' || Math.hypot(event.clientX - current.x, event.clientY - current.y) < 12) return
    const {point} = aimed(event, current.point)
    drawWall(current.point, point)
    setChain(point)
  }

  const keys = useRef(null)
  keys.current = event => {
    const control = event.ctrlKey || event.metaKey,
      key = event.key.toLowerCase()
    if (control && (key === 'z' || key === 'y')) {
      setHistory(key === 'y' || event.shiftKey ? redo : undo)
      clearChain()
      setNode(null)
      return true
    }
    if (control || event.altKey) return false
    if (key === 'escape') {
      if (drag) {
        press.current = null
        setDrag(null)
      } else if (chain || corner) clearChain()
      else {
        setSelected('')
        setNode(null)
        setRoomId('')
        setWipe(false)
      }
      return true
    }
    if (key === 'enter' && chain) {
      clearChain()
      return true
    }
    if ((key === 'delete' || key === 'backspace') && selected) {
      remove()
      return true
    }
    const step = {arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1]}[key]
    if (!step || !node) return false
    const far = event.shiftKey ? 10 : 1
    const to = clampPoint([node[0] + step[0] * far, node[1] + step[1] * far], scene.width, scene.height)
    const next = moveNode(drawn, node, to)
    if (next !== drawn) {
      apply(next)
      setNode(to)
    }
    return true
  }
  useEffect(() => {
    if (hidden) return
    const onKey = event => {
      if (typing(event.target)) return
      // Outro diálogo por cima do editor tem o teclado. A janela que contém o editor, não.
      if ([...document.querySelectorAll('dialog[open]')].some(dialog => !dialog.contains(surface.current))) return
      // Com uma parede em andamento, Enter termina o traço em vez de acionar o botão que ficou com o foco.
      if (event.key === 'Enter' && event.target.closest?.('.tt-vision-editor-bar')) return
      if (!keys.current(event)) return
      event.preventDefault()
      event.stopPropagation()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [hidden])

  const nodes = useMemo(() => nodesOf(walls), [walls])
  const doors = useMemo(() => doorsOf({walls: drawn}), [drawn])
  const doorless = useMemo(() => roomsWithoutDoor(drawnRooms, drawn), [drawnRooms, drawn])
  const current = drawn.find(wall => wall.id === selected)
  const load = next => {
    setHistory(startHistory(planOf(next.walls, next.rooms)))
    setRoomId('')
    setSettings(settingsOf(next))
    setBase(next.revision)
    setSelected('')
    setNode(null)
    clearChain()
  }
  // Depois de publicar ou restaurar, o editor segue a revisão que o servidor criou.
  const follow = useRef(0)
  useEffect(() => {
    if (!follow.current || record.revision < follow.current) return
    follow.current = 0
    load(record)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [record])
  const readHistory = async () => {
    try {
      setRevisions(await rpc('read_tabletop_vision_history', {p_scene: scene.id}))
    } catch {
      onMessage('O histórico não carregou. Tente de novo.')
    }
  }
  const send = async (name, args, done) => {
    setBusy(true)
    try {
      const {revision} = await rpc(name, {p_scene: scene.id, ...args})
      storeDraft(userId, scene.id, null)
      follow.current = revision
      onMessage(done)
      onRefresh()
      if (revisions) void readHistory()
    } catch (cause) {
      if (cause.code === '40001') {
        onMessage('Outra publicação chegou antes. Escolha qual versão fica.')
        onRefresh()
      } else onMessage(cause.code === '22023' ? cause.message : 'Nada foi publicado. Confira a conexão.')
    } finally {
      setBusy(false)
    }
  }
  const publish = () =>
    send(
      'publish_tabletop_vision',
      {
        p_expected: base,
        p_spec: {...settings, width: scene.width, height: scene.height, walls: drawn, rooms: drawnRooms},
      },
      'Paredes publicadas.'
    )
  const restore = revision =>
    send(
      'restore_tabletop_vision',
      {p_revision: revision, p_expected: record.revision},
      'Revisão ' + revision + ' restaurada.'
    )
  const showDoorless = () => {
    const room = doorless[warning % doorless.length]
    setWarning(value => value + 1)
    choose('door')
    locateRoom(room)
  }
  const number = (key, label, min, max, unit) => (
    <label>
      {label}
      <span>
        <input
          type="number"
          min={min}
          max={max}
          value={settings[key]}
          onChange={event => setSettings({...settings, [key]: Number(event.target.value)})}
          onBlur={() =>
            setSettings({...settings, [key]: Math.round(Math.max(min, Math.min(max, settings[key] || min)))})
          }
        />
        {unit}
      </span>
    </label>
  )
  if (hidden) return null

  const bar = (
    // Pelo React a barra é filha do mapa: sem isto, clicar nela começaria a arrastar a câmera.
    <section
      className="tt-vision-editor-bar"
      aria-label="Editor de paredes"
      onPointerDown={event => event.stopPropagation()}
    >
      <header>
        <strong>Paredes</strong>
        <small>{dirty ? 'rascunho só seu' : 'revisão ' + record.revision}</small>
        <button type="button" aria-label="Fechar editor" title="Fechar. O rascunho fica guardado." onClick={onClose}>
          <X size={17} aria-hidden="true" />
        </button>
      </header>
      {(conflict || !record.aligned) && (
        <div className="tt-vision-warning" role="alert">
          <p>
            {conflict
              ? 'A versão publicada mudou desde este rascunho.'
              : 'O mapa mudou depois destas paredes. Confira os encaixes e publique de novo.'}
          </p>
          {conflict && (
            <>
              <button type="button" onClick={() => load(record)}>
                Usar a publicada
              </button>
              <button type="button" onClick={() => setBase(record.revision)}>
                Manter o rascunho
              </button>
            </>
          )}
        </div>
      )}
      <div className="tt-vision-tools" role="group" aria-label="Ferramentas do editor">
        {TOOLS.map(([key, label, Icon]) => (
          <button key={key} type="button" data-tool={key} aria-pressed={tool === key} onClick={() => choose(key)}>
            <Icon size={17} aria-hidden="true" />
            {label}
          </button>
        ))}
      </div>
      <p className="hint">{TOOLS.find(([key]) => key === tool)[3]}</p>
      <div className="tt-vision-row">
        <button type="button" disabled={!history.past.length} onClick={() => setHistory(undo)}>
          <Undo2 size={16} aria-hidden="true" /> Desfazer
        </button>
        <button type="button" disabled={!history.future.length} onClick={() => setHistory(redo)}>
          <Redo2 size={16} aria-hidden="true" /> Refazer
        </button>
        <button
          type="button"
          className="tt-vision-wipe"
          disabled={!drawn.length && !drawnRooms.length}
          aria-expanded={wipe}
          onClick={() => setWipe(value => !value)}
        >
          <Eraser size={16} aria-hidden="true" /> Apagar tudo
        </button>
      </div>
      {wipe && (
        <div className="tt-vision-warning" role="alert">
          <p>
            Apagar {count(drawn.length, 'trecho')} de parede e porta
            {drawnRooms.length ? ' e ' + count(drawnRooms.length, 'sala') : ''}? Desfazer traz de volta.
          </p>
          <button
            type="button"
            onClick={() => {
              apply([], [])
              setSelected('')
              setNode(null)
              setRoomId('')
              clearChain()
              setWipe(false)
              setTool('wall')
            }}
          >
            Apagar tudo
          </button>
          <button type="button" onClick={() => setWipe(false)}>
            Cancelar
          </button>
        </div>
      )}
      {tool === 'door' && (
        <label className="tt-vision-range">
          Largura da porta: {doorWidth} px
          <input
            type="range"
            min={10}
            max={Math.round(Math.max(scene.width, scene.height) * 0.15)}
            value={doorWidth}
            onChange={event => setDoorWidth(Number(event.target.value))}
          />
        </label>
      )}
      {current && (
        <div className="tt-vision-selected" role="group" aria-label="Trecho selecionado">
          <strong>{current.kind === 'door' ? doorLabel(doors, current.id) : 'Parede'}</strong>
          <button
            type="button"
            onClick={() =>
              apply(patchWall(drawn, selected, {kind: current.kind === 'door' ? 'wall' : 'door', secret: false}))
            }
          >
            <DoorClosed size={15} aria-hidden="true" /> {current.kind === 'door' ? 'Virar parede' : 'Virar porta'}
          </button>
          {current.kind === 'wall' && (
            <button
              type="button"
              onClick={() => {
                const middle = [(current.a[0] + current.b[0]) / 2, (current.a[1] + current.b[1]) / 2]
                apply(splitWall(drawn, selected, middle, newId()))
              }}
            >
              <Scissors size={15} aria-hidden="true" /> Dividir
            </button>
          )}
          <button type="button" onClick={remove}>
            <Trash2 size={15} aria-hidden="true" /> Apagar
          </button>
          {current.kind === 'door' && (
            <label className="tt-check">
              <input
                type="checkbox"
                checked={Boolean(current.secret)}
                onChange={event => apply(patchWall(drawn, selected, {secret: event.target.checked}))}
              />
              Secreta: parece parede até você revelar
            </label>
          )}
        </div>
      )}
      {drawnRooms.length > 0 && (
        <details className="tt-vision-rooms" open>
          <summary>
            <SquareDashed size={14} aria-hidden="true" /> Salas ({drawnRooms.length})
          </summary>
          <ul>
            {drawnRooms.map((room, index) => {
              const doorCount = doorIdsOn(room.points, drawn).length
              return (
                <li key={room.id} className={room.id === roomId ? 'is-current' : ''}>
                  <input
                    key={room.name}
                    defaultValue={room.name}
                    placeholder={'Sala ' + (index + 1)}
                    maxLength={60}
                    aria-label={'Nome da sala ' + (index + 1)}
                    onFocus={() => setRoomId(room.id)}
                    onBlur={event => {
                      if (event.target.value.trim() !== room.name) renameRoom(room.id, event.target.value)
                    }}
                    onKeyDown={event => {
                      if (event.key === 'Enter') event.currentTarget.blur()
                    }}
                  />
                  <small className={doorCount ? '' : 'is-missing'}>
                    {doorCount ? count(doorCount, 'porta') : 'sem porta'}
                  </small>
                  <button
                    type="button"
                    title="Mostrar no mapa"
                    aria-label="Mostrar no mapa"
                    onClick={() => locateRoom(room)}
                  >
                    <LocateFixed size={15} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    title="Deixar de ser sala. As paredes ficam."
                    aria-label="Deixar de ser sala"
                    onClick={() => {
                      apply(
                        drawn,
                        drawnRooms.filter(item => item.id !== room.id)
                      )
                      setRoomId('')
                    }}
                  >
                    <X size={15} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    title="Apagar a sala e as paredes dela"
                    aria-label="Apagar a sala e as paredes dela"
                    onClick={() => {
                      const next = removeRoomWithWalls(plan, room.id)
                      apply(next.walls, next.rooms)
                      setRoomId('')
                      setSelected('')
                      setNode(null)
                    }}
                  >
                    <Trash2 size={15} aria-hidden="true" />
                  </button>
                </li>
              )
            })}
          </ul>
        </details>
      )}
      {doorless.length > 0 && (
        <button type="button" className="tt-vision-alert" onClick={showDoorless}>
          <TriangleAlert size={16} aria-hidden="true" />
          {doorless.length === 1 ? 'Uma sala está sem porta' : doorless.length + ' salas estão sem porta'}. Toda sala
          precisa de uma porta para publicar. Ver
        </button>
      )}
      <details>
        <summary>Modo e lanterna</summary>
        <div className="tt-vision-settings">
          <label>
            Modo ao publicar
            <select value={settings.mode} onChange={event => setSettings({...settings, mode: event.target.value})}>
              {VISION_MODES.map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          {number('range', 'Alcance da luz', 20, 12000, 'px')}
          {number('aperture', 'Abertura do feixe', 10, 360, '°')}
          {number('reach', 'Distância para pedir porta', 10, 12000, 'px')}
        </div>
      </details>
      <details
        onToggle={event => {
          if (event.currentTarget.open && !revisions) void readHistory()
        }}
      >
        <summary>
          <History size={14} aria-hidden="true" /> Versões publicadas
        </summary>
        <ul className="tt-vision-history">
          {(revisions ?? []).map(item => (
            <li key={item.revision}>
              <span>
                Revisão {item.revision}
                <small>
                  {when(item.created_at)} · {count(item.walls, 'parede')}, {count(item.doors, 'porta')}
                </small>
              </span>
              <button
                type="button"
                disabled={busy || item.revision === record.revision}
                onClick={() => void restore(item.revision)}
              >
                {item.revision === record.revision ? 'Atual' : 'Restaurar'}
              </button>
            </li>
          ))}
          {revisions && !revisions.length && <li>Nada publicado ainda.</li>}
        </ul>
      </details>
      <label className="tt-vision-field">
        <span>Testar como</span>
        <select
          className="form-select"
          value=""
          disabled={!players.length}
          onChange={event =>
            onPreview(event.target.value, {
              ...record,
              ...settings,
              mode: settings.mode === 'free' ? 'dark' : settings.mode,
              walls: drawn,
              rooms: drawnRooms,
            })
          }
        >
          <option value="">{players.length ? 'Escolha um jogador' : 'Nenhum token de jogador'}</option>
          {players.map(token => (
            <option key={token.id} value={token.id}>
              {token.display_name}
            </option>
          ))}
        </select>
      </label>
      <button
        type="button"
        className="tt-vision-publish"
        disabled={busy || conflict || doorless.length > 0 || (!dirty && record.aligned)}
        onClick={() => void publish()}
      >
        {busy ? 'Publicando…' : 'Publicar paredes e modo'}
      </button>
    </section>
  )
  const marker = (key, [cx, cy], radius, className) => (
    <circle key={key} {...{cx, cy, className}} r={radius * pixel} vectorEffect="non-scaling-stroke" />
  )
  return (
    <>
      <svg
        ref={surface}
        className={'tt-vision-editor is-' + tool}
        viewBox={'0 0 ' + scene.width + ' ' + scene.height}
        preserveAspectRatio="none"
        role="img"
        aria-label={'Paredes em edição: ' + drawn.length + ' trechos'}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onDoubleClick={clearChain}
        onPointerLeave={() => setCursor(null)}
      >
        {drawnRooms.map(room => (
          <polygon
            key={'sala ' + room.id}
            className={
              'tt-room-area' +
              (doorless.includes(room) ? ' is-missing' : '') +
              (room.id === roomId ? ' is-current' : '')
            }
            points={room.points.join(' ')}
            vectorEffect="non-scaling-stroke"
          />
        ))}
        {corner && cursor && (
          <rect
            className="tt-room-draft"
            x={Math.min(corner[0], cursor.point[0])}
            y={Math.min(corner[1], cursor.point[1])}
            width={Math.abs(cursor.point[0] - corner[0])}
            height={Math.abs(cursor.point[1] - corner[1])}
            vectorEffect="non-scaling-stroke"
          />
        )}
        {walls.map(wall => (
          <line
            key={wall.id}
            x1={wall.a[0]}
            y1={wall.a[1]}
            x2={wall.b[0]}
            y2={wall.b[1]}
            className={
              'is-' + wall.kind + (wall.secret ? ' is-secret' : '') + (wall.id === selected ? ' is-selected' : '')
            }
            vectorEffect="non-scaling-stroke"
          />
        ))}
        {chain && cursor && (
          <line
            className="is-drawing"
            x1={chain[0]}
            y1={chain[1]}
            x2={cursor.point[0]}
            y2={cursor.point[1]}
            vectorEffect="non-scaling-stroke"
          />
        )}
        {nodes.map(item => marker(item.key, item.point, 3.5))}
        {node && marker('node', drag?.point ?? node, 6, 'is-selected')}
        {corner && marker('canto', corner, 6, 'is-selected')}
        {cursor?.kind && marker('snap', cursor.point, 7, 'is-snap')}
      </svg>
      {slot && createPortal(bar, slot)}
    </>
  )
}
