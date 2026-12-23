import {useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react'
import {useNavigate} from 'react-router-dom'
import {
  ChevronRight,
  Dices,
  Focus,
  Minus,
  Plus,
  Search,
  Settings2,
  Swords,
  UserRound,
  Users,
  Waypoints,
  X,
} from 'lucide-react'
import DicePanel from '../../components/character/DicePanel.jsx'
import MasterWindow from '../../components/tabletop/MasterWindow.jsx'
import MyCharacterPanel from '../../components/tabletop/MyCharacterPanel.jsx'
import {MarksLayer} from '../../components/tabletop/TabletopMarks.jsx'
import {
  MapToolLayer,
  RailButton,
  useTabletopSignals,
  useToolShortcuts,
} from '../../components/tabletop/TabletopTools.jsx'
import {TabletopWorld} from '../../components/tabletop/TabletopWorld.jsx'
import {useTabletopCamera} from '../../components/tabletop/useTabletopCamera.js'
import useTokenGestures from '../../components/tabletop/useTokenGestures.js'
import {calculateResource} from '../../domain/rules/character-calculations.js'
import {mapPoint} from '../../lib/tabletop-camera.js'
import {AREA_SHAPES, MARK_COLORS} from '../../lib/tabletop-marks.js'
import {mapSvg, svgBlob, svgUrl, tokenSvg} from '../case/art.js'
import {CASE_TITLE, MAP, nearDesk} from '../case/documents.js'
import {useDemo} from '../context.js'
import {Blocked} from '../guide/Guide.jsx'
import DemoCombat from './DemoCombat.jsx'
import DemoSheet from './DemoSheet.jsx'
import DocumentDialog from './DocumentDialog.jsx'
import MapRail from './MapRail.jsx'
import '../../pages/tabletop.css'
import '../../brand/screens/tabletop.css'
import '../../components/tabletop/tabletop-tools.css'
import '../../components/tabletop/master-window.css'
import '../../components/encounters/encounters.css'
import '../../components/mural-button.css'

const none = Object.freeze([])
const nothing = () => {}
const tokenArt = `url("${svgUrl(tokenSvg())}")`
const PANELS = [
  ['character', 'Meu personagem', UserRound, 'Sua ficha, seu token e as variações.'],
  ['tools', 'Mapa', Focus, 'Zoom e enquadramento da cena.'],
  ['dice', 'Dados', Dices, 'Role dados para a mesa.'],
  ['combat', 'Combate', Swords, 'Sua vez e a ordem de iniciativa.'],
]

// Mesa local montada com as peças do Tabletop: mapa, token, câmera, ferramentas, painéis e ficha.
export default function TabletopModule() {
  const {case: state, client, perform, session, child, guide} = useDemo()
  const navigate = useNavigate()
  const {ids, token, role, clues, combat} = state
  const master = role === 'master'
  const scene = useMemo(
    () => ({
      id: ids.scene,
      name: 'Sala do chefe',
      status: 'active',
      visibility: 'campaign',
      map_asset_id: ids.map,
      width: MAP.width,
      height: MAP.height,
    }),
    [ids.scene, ids.map]
  )
  const mapPreview = useMemo(() => ({assetId: ids.map, blob: svgBlob(mapSvg())}), [ids.map])
  const [tool, setTool] = useState('select'),
    [square, setSquare] = useState(MAP.square),
    [color, setColor] = useState(MARK_COLORS[0][0]),
    [shape, setShape] = useState(AREA_SHAPES[0][0]),
    [selected, setSelected] = useState(''),
    [panel, setPanel] = useState('character'),
    [sidebar, setSidebar] = useState(() => window.innerWidth >= 1280),
    [sheet, setSheet] = useState(false),
    [masterOpen, setMasterOpen] = useState(false),
    [masterTab, setMasterTab] = useState('scenes'),
    [register, setRegister] = useState(false),
    [toast, setToast] = useState(null)
  const say = useCallback(text => setToast({text, id: crypto.randomUUID()}), [])
  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(null), 5000)
    return () => clearTimeout(timer)
  }, [toast])
  useEffect(() => {
    if (!master) setMasterOpen(false)
  }, [master])

  // ------------------------------------------------------------ câmera e token
  const viewport = useRef(null),
    world = useRef(null),
    drag = useRef(null),
    currentScene = useRef(ids.scene),
    opener = useRef(null)
  const [size, setSize] = useState({width: 0, height: 0})
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const {width, height} = entry.contentRect
      setSize({width, height})
    })
    observer.observe(viewport.current)
    return () => observer.disconnect()
  }, [])
  const fit = size.width ? Math.max(0.05, Math.min((size.width - 24) / MAP.width, (size.height - 24) / MAP.height)) : 0
  const {camera, cameraRef, pan, setCamera, startPan, movePan, endPan, zoomBy} = useTabletopCamera({
    sceneId: scene.id,
    panResetKey: scene.id,
    initialZoom: 1,
    loading: false,
    viewport,
    world,
    drag,
    onPanStart: () => setSelected(''),
  })
  const fitMap = () => {
    if (!drag.current && !pan.current) setCamera({zoom: 1, x: 0, y: 0})
  }
  const touring = guide.mode !== 'free'
  const wasCentered = useRef(true)
  useEffect(() => {
    const centered = camera.zoom === 1 && !camera.x && !camera.y
    if (centered && wasCentered.current) return
    wasCentered.current = centered
    if (touring) void perform('signal', {type: centered ? 'map.centered' : 'map.moved'})
  }, [camera, perform, touring])

  const gestures = useTokenGestures({
    client,
    sceneId: scene.id,
    currentScene,
    world,
    drag,
    pan,
    camera: cameraRef,
    canMove: () => true,
    busy: false,
    onSelect: row => setSelected(row.id),
    onClear: () => setSelected(''),
    onRow: nothing,
    onError: say,
    onRefresh: async () => {},
  })
  const moveTo = (x, y) => {
    const clamp = value => Math.max(0.02, Math.min(0.98, value))
    void perform('token.move', {x: clamp(x), y: clamp(y)}).catch(cause => say(cause.message))
  }
  const handlers = useRef({})
  Object.assign(handlers.current, {
    ...gestures,
    selectToken: row => setSelected(row.id),
    clearMapPreview: nothing,
    clearTokenPreview: nothing,
  })
  // Tocar no token e depois no lugar: alternativa ao arraste.
  const tap = useRef(null)
  const onPointerDown = event => {
    tap.current =
      selected && tool === 'select' && event.button === 0 && !event.target.closest('button,.tt-token')
        ? {x: event.clientX, y: event.clientY}
        : null
    startPan(event)
  }
  const onPointerUp = event => {
    endPan(event)
    const from = tap.current
    tap.current = null
    if (!from || Math.hypot(event.clientX - from.x, event.clientY - from.y) > 6) return
    const at = mapPoint(event.clientX, event.clientY, world.current.getBoundingClientRect())
    moveTo(at.x, at.y)
    setSelected(token.id)
  }
  // Setas no token: meio quadrado por vez, ou um inteiro com Shift.
  const onTokenKey = event => {
    const arrow = {ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1]}[event.key]
    if (!arrow || !event.target.closest('.tt-token-hit')) return
    event.preventDefault()
    const now = session.state.case.token,
      step = (event.shiftKey ? 1 : 0.5) * MAP.square
    moveTo(now.x + (arrow[0] * step) / MAP.width, now.y + (arrow[1] * step) / MAP.height)
  }
  const live = {...token, ...gestures.pending[token.id]}
  const tokenItems = [
    {
      token,
      x: Number(live.x),
      y: Number(live.y),
      size: Number(live.size),
      rotation: Number(live.rotation),
      flipped: live.flipped,
      asset: null,
      visualState: token.visual_state,
      selected: selected === token.id,
      canMove: true,
      // Só há uma pessoa na demonstração: quem move já vê o token no destino.
      local: true,
      tokenBase: Math.max(30, MAP.height * fit * 0.12),
      own: !master,
    },
  ]
  const resize = delta =>
    gestures.transformToken(token, origin => ({
      size: Math.round(Math.max(0.4, Math.min(3, origin.size + delta)) * 10) / 10,
    }))

  // ------------------------------------------------------------ ferramentas do mapa
  const marks = useTabletopSignals({
    client,
    sceneId: scene.id,
    userId: ids.user,
    name: 'Você',
    master,
    ownerId: master ? ids.user : ids.master,
    onBring: nothing,
    color,
  })
  const choose = name => setTool(current => (current === name ? 'select' : name))
  useToolShortcuts(
    {
      v: () => setTool('select'),
      m: () => choose('measure'),
      p: () => choose('ping'),
      l: () => choose('laser'),
      a: () => choose('area'),
      d: () => choose('draw'),
      e: () => choose('erase'),
      f: fitMap,
      Escape: () => (tool === 'select' ? setSelected('') : setTool('select')),
    },
    !sheet
  )

  // ------------------------------------------------------------ ações da cena
  const openSheet = () => {
    setSheet(true)
    void perform('signal', {type: 'sheet.opened'})
  }
  const closeSheet = useCallback(() => setSheet(false), [])
  const closeMaster = useCallback(() => setMasterOpen(false), [])
  const toggleMaster = () => {
    setMasterOpen(!masterOpen)
    if (!masterOpen) void perform('signal', {type: 'panel.opened'})
  }
  const openDrawer = async () => {
    const result = await perform('drawer.open')
    if (result === 'open') setRegister(true)
    else if (result === 'far') say('Lia está longe da mesa. Aproxime o token para examinar a gaveta.')
    else say('A gaveta está trancada. Neste caso, quem libera é o mestre.')
  }
  const switchRole = async () => {
    setSheet(false)
    await perform('role', {role: master ? 'player' : 'master'})
  }
  const openMural = () => {
    // Direto do clique, para o navegador aceitar a janela nova.
    if (session.peer?.open() === 'focused') void perform('signal', {type: 'mural.opened'})
  }

  const stats = useMemo(() => {
    const rows = state.instances.map(({id, data}) => ({id, data}))
    return [
      ['pv', 'PV', 'pv'],
      ['pe', 'PE', 'pe'],
      ['san', 'SAN', 'sanidade'],
    ].map(([key, label, resource]) => ({
      key,
      label,
      current: state.sheet.sheet_data.resources[resource].current,
      max: calculateResource(state.sheet.sheet_data, resource, rows).effective,
    }))
  }, [state.sheet, state.instances])
  const mapTools = (
    <div className="tt-tool-list">
      <button type="button" onClick={() => zoomBy(-0.2)}>
        <Minus size={16} aria-hidden="true" /> Reduzir zoom
      </button>
      <span>{Math.round(camera.zoom * 100)}%</span>
      <button type="button" onClick={() => zoomBy(0.2)}>
        <Plus size={16} aria-hidden="true" /> Aumentar zoom
      </button>
      <button type="button" onClick={fitMap}>
        <Focus size={16} aria-hidden="true" /> Ajustar mapa à tela
      </button>
    </div>
  )
  const locked = !clues.register && guide.mode === 'full'
  return (
    <div className="shell shell-tabletop shell-plain demo-tabletop" style={{'--demo-lia': tokenArt}}>
      <div className="tt-page">
        <header className="tt-header">
          <span className="tt-campaign-name">{CASE_TITLE}</span>
          <span className="tt-header-divider" aria-hidden="true" />
          <strong className="tt-scene-title">{scene.name}</strong>
          <button
            type="button"
            className="tt-master-launch demo-role"
            data-demo="papel"
            title={(master ? 'Voltar a jogador' : 'Simular mestre') + ': muda só o seu papel nesta demo'}
            onClick={() => void switchRole()}
          >
            <Users size={16} aria-hidden="true" />
            <span>{master ? 'Voltar a jogador' : 'Simular mestre'}</span>
          </button>
          {master && (
            <button
              type="button"
              ref={opener}
              className="tt-master-launch"
              data-demo="painel"
              title="Painel do Mestre"
              aria-controls="tt-master-window"
              aria-expanded={masterOpen}
              onClick={toggleMaster}
            >
              <Settings2 size={16} aria-hidden="true" />
              <span>Painel do Mestre</span>
            </button>
          )}
          <button
            type="button"
            className="tt-master-launch tt-mural-launch"
            data-demo="mural"
            title="Abrir o mural de investigação em outra janela"
            onClick={openMural}
          >
            <Waypoints size={16} aria-hidden="true" />
            <span>Mural de Investigação</span>
          </button>
        </header>
        <div className="tt-main">
          <div className={'tt-stage' + (master || !sidebar ? ' is-collapsed' : '')}>
            <div
              className={'tt-viewport is-' + tool}
              ref={viewport}
              onPointerDown={onPointerDown}
              onPointerMove={movePan}
              onPointerUp={onPointerUp}
              onPointerCancel={endPan}
              onLostPointerCapture={endPan}
              onKeyDown={onTokenKey}
            >
              <TabletopWorld
                mediaScope={'demo:' + scene.id}
                master={master}
                scene={scene}
                fit={fit}
                camera={camera}
                mapAsset={null}
                mapPreview={mapPreview}
                tokenItems={tokenItems}
                handlers={handlers}
                world={world}
                viewer={ids.user}
              >
                <span
                  className={'demo-desk' + (nearDesk(token) ? ' is-near' : '')}
                  data-demo="mesa-chefe"
                  aria-hidden="true"
                />
                <button
                  type="button"
                  className="demo-drawer"
                  data-demo="gaveta"
                  disabled={tool !== 'select'}
                  onClick={() => void openDrawer()}
                >
                  <Search size={15} aria-hidden="true" />
                  <span>{clues.register ? 'Ler registro' : locked ? 'Gaveta trancada' : 'Examinar gaveta'}</span>
                </button>
                <MapToolLayer
                  mode={tool}
                  scene={scene}
                  pings={marks.pings}
                  onPing={marks.sendPing}
                  squareSize={square}
                />
                <MarksLayer
                  mode={tool}
                  scene={scene}
                  marks={marks.marks}
                  lasers={marks.lasers}
                  squareSize={square}
                  color={color}
                  shape={shape}
                  userId={ids.user}
                  master={master}
                  onPlace={marks.placeMark}
                  onErase={marks.eraseMark}
                  onLaser={marks.sendLaser}
                />
              </TabletopWorld>
            </div>
            <MapRail
              map={{
                tool,
                choose,
                zoomBy,
                fitMap,
                zoom: camera.zoom,
                square,
                setSquare,
                color,
                setColor,
                shape,
                setShape,
              }}
              marks={marks}
              master={master}
            />
            {!master && !sidebar && (
              <nav className="tt-rail tt-rail-right" aria-label="Painéis do jogador">
                {PANELS.map(([key, label, Icon, description]) => (
                  <RailButton
                    key={key}
                    icon={Icon}
                    label={label}
                    description={description}
                    badge={
                      key === 'combat' &&
                      combat.status === 'active' && <span className="tt-rail-dot" aria-hidden="true" />
                    }
                    onClick={() => {
                      setPanel(key)
                      setSidebar(true)
                    }}
                  />
                ))}
              </nav>
            )}
            {toast && (
              <div className="tt-toast" role="status" key={toast.id}>
                {toast.text}
              </div>
            )}
            {child.blocked && !touring && (
              <div className="demo-blocked">
                <Blocked navigate={navigate} />
              </div>
            )}
            {!master && sidebar && (
              <aside className="tt-right-sidebar tt-player-tools" aria-label="Ferramentas do jogador">
                <div className="tt-right-heading">
                  <strong>Ferramentas</strong>
                  <button type="button" onClick={() => setSidebar(false)} aria-label="Recolher painel">
                    <ChevronRight size={19} aria-hidden="true" />
                  </button>
                </div>
                <nav className="tt-right-nav" aria-label="Opções do tabletop">
                  {PANELS.map(([key, label, Icon]) => (
                    <button
                      type="button"
                      key={key}
                      aria-current={panel === key ? 'page' : undefined}
                      onClick={() => setPanel(key)}
                    >
                      <Icon size={15} aria-hidden="true" />
                      {label}
                    </button>
                  ))}
                </nav>
                <div className="tt-side-content">
                  {panel === 'character' && (
                    <>
                      <MyCharacterPanel
                        members={[{link_id: ids.link, name: token.display_name}]}
                        tokens={[token]}
                        entities={[{id: ids.link, sheet_data: state.sheet.sheet_data}]}
                        scene={scene}
                        busy={false}
                        availableKeys={none}
                        variants={none}
                        onOpenSheet={openSheet}
                        onSelectToken={row => setSelected(row.id)}
                        onRemoveToken={() =>
                          say('Nesta demo Lia fica na cena. No MESA este botão recolhe o seu token.')
                        }
                        onAddToken={nothing}
                        onChooseToken={nothing}
                        onChooseVariant={nothing}
                      />
                      <Stats stats={stats} />
                    </>
                  )}
                  {panel === 'tools' && (
                    <section className="tt-player-map" aria-label="Câmera do mapa">
                      {mapTools}
                    </section>
                  )}
                  {panel === 'dice' && <DicePanel client={client} campaignId={ids.campaign} tabletop />}
                  {panel === 'combat' && <DemoCombat master={false} />}
                </div>
              </aside>
            )}
            {master && (
              <MasterWindow
                viewer={ids.user}
                opener={opener}
                open={masterOpen}
                scene={scene}
                tab={masterTab}
                onTab={setMasterTab}
                onClose={closeMaster}
                live={combat.status === 'active'}
                raised={!sheet}
                onRaise={nothing}
              >
                {masterTab === 'scenes' && (
                  <div className="demo-master-scene">
                    <section>
                      <h3>Pista da cena</h3>
                      <p>
                        {clues.register
                          ? 'O registro de chegadas já está com os jogadores, na mesa e no mural.'
                          : 'O registro de chegadas está na gaveta. Os jogadores ainda não podem ler.'}
                      </p>
                      <button
                        type="button"
                        className="btn btn-accent"
                        data-demo="revelar"
                        disabled={clues.register}
                        onClick={() =>
                          void perform('register.reveal').then(() => say('Registro entregue aos jogadores.'))
                        }
                      >
                        {clues.register ? 'Registro revelado' : 'Revelar registro'}
                      </button>
                    </section>
                    <section>
                      <h3>Mapa da cena</h3>
                      {mapTools}
                    </section>
                    <p className="demo-simulated">
                      Painel resumido: no MESA o mestre também cria cenas, envia mapas, esconde áreas e toma notas aqui.
                    </p>
                  </div>
                )}
                {masterTab === 'characters' && (
                  <div className="demo-master-scene">
                    <section>
                      <h3>{token.display_name}</h3>
                      <Stats stats={stats} />
                      <div className="tt-size-control">
                        <span>Tamanho no mapa</span>
                        <button
                          type="button"
                          aria-label="Diminuir token"
                          disabled={live.size <= 0.4}
                          onClick={() => resize(-0.1)}
                        >
                          −
                        </button>
                        <output>{Math.round(live.size * 100)}%</output>
                        <button
                          type="button"
                          aria-label="Aumentar token"
                          disabled={live.size >= 3}
                          onClick={() => resize(0.1)}
                        >
                          +
                        </button>
                      </div>
                      <button type="button" className="btn btn-outline" onClick={openSheet}>
                        Abrir ficha
                      </button>
                    </section>
                  </div>
                )}
                {masterTab === 'combat' && <DemoCombat master />}
                {masterTab === 'dice' && <DicePanel client={client} campaignId={ids.campaign} master tabletop />}
              </MasterWindow>
            )}
          </div>
        </div>
      </div>
      {sheet && <SheetWindow onClose={closeSheet} />}
      {register && <DocumentDialog kind="register" onClose={() => setRegister(false)} />}
    </div>
  )
}

function Stats({stats}) {
  return (
    <div className="tt-member-stats demo-stats">
      {stats.map(({key, label, current, max}) => (
        <div className={'tt-stat tt-stat-' + key} key={key}>
          <span>{label}</span>
          <div className="tt-stat-track" aria-hidden="true">
            <i style={{width: Math.max(0, Math.min(100, (current / max) * 100)) + '%'}} />
          </div>
          <b>
            {current}
            <em>/</em>
            {max}
          </b>
        </div>
      ))}
    </div>
  )
}

// Janela sobre o mapa. Não é modal: o mapa, os dados e o guia continuam ao alcance.
function SheetWindow({onClose}) {
  const frame = useRef(null)
  useEffect(() => {
    const before = document.activeElement
    frame.current?.focus({preventScroll: true})
    return () => {
      if (before?.isConnected) before.focus?.({preventScroll: true})
    }
  }, [])
  return (
    <section
      className="tt-sheet-window demo-sheet-window"
      role="dialog"
      aria-label="Ficha de Lia Campos"
      tabIndex={-1}
      ref={frame}
      onKeyDown={event => {
        if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector('dialog[open]')) return
        event.stopPropagation()
        onClose()
      }}
    >
      <div className="tt-sheet-window-bar">
        <span>FICHA DO PERSONAGEM</span>
        <button type="button" aria-label="Fechar ficha" onClick={onClose}>
          <X size={20} aria-hidden="true" />
        </button>
      </div>
      <div className="tt-sheet-window-body">
        <DemoSheet campaign onBack={onClose} />
      </div>
    </section>
  )
}
