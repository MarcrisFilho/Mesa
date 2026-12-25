import {lazy, Suspense, useEffect, useMemo, useRef, useState} from 'react'
import {ReactFlowProvider, useReactFlow} from '@xyflow/react'
import {muralLink} from '../lib/mural-window.js'
import {Board} from './Board.jsx'
import {ItemMenu, SelectionBar} from './Actions.jsx'
import {SidePanel} from './SidePanel.jsx'
import {Files} from './Files.jsx'
import {FirstSteps, Guide, ItemList, Notices, TopBar, ViewingBar, Waiting, ZoomPill} from './Chrome.jsx'
import {ToolRail} from './Tools.jsx'
import {createActions} from './actions.js'
import {MuralChannel} from './channel.js'
import {MuralContext, useMural} from './context.js'
import {MuralImages} from './images.js'
import {ACCEPT} from './ingest.js'
import {usePrefs, useSeen} from './prefs.js'
import {play} from './sound.js'
import {MuralStore} from './store.js'
import {bakeTextures} from './textures.js'
import './mural.css'

const Archive = lazy(() => import('./Archive.jsx'))
const Notebook = lazy(() => import('./Notebook.jsx'))
const Reader = lazy(() => import('./Reader.jsx'))

// Quando uma entrega é retirada, os arquivos dela saem da memória desta janela.
export function dropRevokedImages(store, images) {
  let known = store.getState().deliveries
  return store.subscribe(() => {
    const {deliveries, viewing, role, status} = store.getState()
    if (viewing || deliveries === known) return
    const lost = [...known.keys()].some(id => !deliveries.has(id))
    known = deliveries
    if (role === 'master' || (!lost && status !== 'disabled')) return
    images.keepOnly(new Set([...deliveries.values()].flatMap(d => d.pages.flatMap(p => [p.asset, p.preview]))))
  })
}

export default function MuralApp({client, user, campaignId}) {
  const [parts, setParts] = useState(null)
  useEffect(() => {
    const store = new MuralStore(client, campaignId),
      images = new MuralImages(client),
      channel = new MuralChannel(client, campaignId, user.id)
    const stop = dropRevokedImages(store, images)
    setParts({store, images, channel})
    void store.open()
    // O canal efêmero só abre depois que o servidor confirmou o acesso.
    const stopReady = store.subscribe(() => {
      if (store.getState().status === 'ready' && !channel.started) {
        channel.started = true
        void channel.open().catch(() => {})
      }
    })
    if (import.meta.env.VITE_MURAL_LAB === 'true') window.__mural = {store, images, channel}
    return () => {
      stop()
      stopReady()
      store.close()
      images.close()
      channel.close()
    }
  }, [client, campaignId, user.id])
  if (!parts) return null
  return (
    <MuralContext.Provider value={parts}>
      <ReactFlowProvider>
        <MuralWindow {...parts} client={client} user={user} campaignId={campaignId} />
      </ReactFlowProvider>
    </MuralContext.Provider>
  )
}

function MuralWindow({store, images, channel, client, user, campaignId}) {
  const flow = useReactFlow()
  const board = useRef(null)
  const [prefs, setPrefs] = usePrefs(user.id)
  const [seen, markSeen] = useSeen(user.id, campaignId)
  // Começa baixo: só baixa imagem maior depois que a câmera para e mostra que precisa.
  const [detail, setDetail] = useState(0.1)
  const [tool, setTool] = useState({name: 'select'})
  const [selection, setSelection] = useState(() => new Set())
  const [link, setLink] = useState(null)
  const [editing, setEditing] = useState(null)
  const [pings, setPings] = useState([])
  const [found, setFound] = useState(null)
  const [menu, setMenu] = useState(null)
  const [reader, setReader] = useState(null)
  // null: fechada. {first}: aberta, e first é o documento para mostrar.
  const [archive, setArchive] = useState(null)
  const [notebook, setNotebook] = useState(null)
  const picker = useRef(null),
    dropPoint = useRef(undefined),
    heldPoint = useRef(undefined)
  const [files, setFiles] = useState(false)
  const [panel, setPanel] = useState(() => window.innerWidth > 1180)
  const [tab, setTab] = useState('details')
  const [list, setList] = useState(false)
  const [linkFilter, setLinkFilter] = useState({kinds: null, author: '', focus: false})
  const [calls, setCalls] = useState([])
  const [news, setNews] = useState([])
  const s = useMural(m => ({
    status: m.status,
    error: m.error,
    title: m.board.title,
    master: m.role === 'master',
    viewing: m.viewing,
    empty: m.items.size === 0,
    items: m.items,
    links: m.links,
    deliveries: m.deliveries,
  }))
  // Só em mural grande e de longe. Num caso comum, nada muda.
  const lite = detail < 0.2 && s.items.size > 150

  const now = useRef({}).current
  Object.assign(now, {tool, prefs, link, busy: Boolean(reader || notebook || files), menu})
  now.selection ??= selection

  const actions = useMemo(
    () =>
      createActions({
        store,
        client,
        channel,
        flow,
        board,
        now,
        user,
        campaignId,
        markSeen,
        set: {
          tool: setTool,
          selection: setSelection,
          link: setLink,
          editing: setEditing,
          pings: setPings,
          found: setFound,
          menu: setMenu,
          reader: setReader,
          panel: setPanel,
          tab: setTab,
          archive: setArchive,
          notebook: setNotebook,
          picking: point => {
            const {role, rights} = store.getState()
            if (role !== 'master' && !rights.upload) return
            // Quem segura o arquivo por muito tempo perde a licença do navegador para abrir a janela.
            // O lugar fica guardado para o próximo clique no botão.
            if (point && navigator.userActivation && !navigator.userActivation.isActive) {
              heldPoint.current = point
              store.notify('Agora clique em Arquivo para escolher o que vai nesse lugar.')
              return
            }
            dropPoint.current = point ?? heldPoint.current
            heldPoint.current = undefined
            picker.current?.click()
          },
        },
      }),
    [store, client, channel, flow, now, user, campaignId, markSeen]
  )
  const ui = useMemo(
    () => ({...actions, selection, tool, link, editing, pings, found}),
    [actions, selection, tool, link, editing, pings, found]
  )
  const context = useMemo(
    () => ({store, images, channel, client, campaignId, prefs, setPrefs, detail, lite, setDetail, ui, seen}),
    [store, images, channel, client, campaignId, prefs, setPrefs, detail, lite, ui, seen]
  )

  // Janela encolheu: o painel lateral sai para sobrar mural. Ele volta pelo botão.
  useEffect(() => {
    const narrow = matchMedia('(max-width: 1180px)')
    const tuck = () => narrow.matches && setPanel(false)
    narrow.addEventListener('change', tuck)
    return () => narrow.removeEventListener('change', tuck)
  }, [])
  useEffect(() => {
    document.title = `${s.title || 'Mural do caso'} | MESA`
  }, [s.title])
  // As outras janelas deste navegador só ficam sabendo que o mural está aberto ou tem novidade.
  useEffect(() => {
    const line = muralLink(campaignId, message => {
      if (message.type === 'ask') line.send({type: 'open'})
    })
    line.send({type: 'open'})
    const bye = () => line.send({type: 'closed'})
    const warn = event => {
      if (store.pending.length) event.preventDefault()
    }
    window.addEventListener('pagehide', bye)
    window.addEventListener('beforeunload', warn)
    return () => {
      bye()
      window.removeEventListener('pagehide', bye)
      window.removeEventListener('beforeunload', warn)
      line.close()
    }
  }, [campaignId, store])

  useEffect(() => {
    const stopNews = store.onNews(({deliveries, mentions}) => {
      const {role, me} = store.getState()
      const fresh = deliveries.filter(d => (role === 'master' ? d.author : d.author !== me))
      if (fresh.length) play('envelope', now.prefs.sounds)
      setNews(old =>
        [
          ...old,
          ...fresh.map(d => ({id: d.id, title: d.title, author: d.author, kind: 'delivery'})),
          ...mentions.map(comment => ({id: comment.id, kind: 'mention', comment})),
        ].slice(-4)
      )
    })
    const stopSignals = channel.onSignal(message => {
      if (message.t === 'cam') actions.followFrame(message)
      else if (message.t === 'followed') {
        const view = actions.viewInfo()
        if (view) channel.camera(view)
      } else {
        actions.showPing(message)
        if (message.t === 'call')
          setCalls(old => [...old.filter(c => c.u !== message.u), {...message, key: crypto.randomUUID()}].slice(-3))
      }
    })
    return () => {
      stopNews()
      stopSignals()
    }
  }, [store, channel, actions, now])

  // Sai da tela o que deixou de existir para esta pessoa.
  useEffect(() => {
    if ([...selection].some(id => !s.items.has(id)))
      actions.select(new Set([...selection].filter(id => s.items.has(id))))
    if (link && !s.links.has(link)) setLink(null)
    if (editing && !s.items.has(editing)) setEditing(null)
  }, [s.items, s.links, selection, link, editing, actions])
  useEffect(() => {
    setNews(old =>
      old.some(n => n.kind === 'delivery' && !s.deliveries.has(n.id))
        ? old.filter(n => n.kind !== 'delivery' || s.deliveries.has(n.id))
        : old
    )
    if (reader && s.status === 'ready' && !s.deliveries.has(reader.delivery)) {
      setReader(null)
      if (!s.viewing) store.notify('O mestre recolheu este documento.', 'warn')
    }
  }, [reader, s.deliveries, s.status, s.viewing, store])

  // Arquivo solto fora do pano não pode tirar a pessoa do mural. Ctrl+V põe a imagem copiada na mesa.
  useEffect(() => {
    const keep = event => event.dataTransfer?.types.includes('Files') && event.preventDefault()
    const paste = event => {
      if (now.busy || event.target.closest?.('input,textarea,[contenteditable],.mural-dialog')) return
      const files = [...(event.clipboardData?.files ?? [])]
      if (!files.length) return
      event.preventDefault()
      actions.dropFiles(files)
    }
    window.addEventListener('dragover', keep)
    window.addEventListener('drop', keep)
    window.addEventListener('paste', paste)
    return () => {
      window.removeEventListener('dragover', keep)
      window.removeEventListener('drop', keep)
      window.removeEventListener('paste', paste)
    }
  }, [actions, now])

  useKeyboard({store, actions, flow, now, setFiles, setMenu, setLink})

  if (s.status !== 'ready') return <Waiting status={s.status} error={s.error} store={store} />
  return (
    <MuralContext.Provider value={context}>
      <div
        ref={bakeTextures}
        className={`mural${prefs.textures ? '' : ' no-texture'}${prefs.animations ? '' : ' no-motion'}${list ? ' shows-list' : ''}`}
      >
        <TopBar
          panel={panel}
          setPanel={setPanel}
          list={list}
          setList={setList}
          archive={Boolean(archive)}
          toggleArchive={() => setArchive(archive ? null : {})}
          openFiles={() => setFiles(true)}
        />
        {s.viewing && <ViewingBar />}
        <input
          ref={picker}
          type="file"
          hidden
          multiple
          accept={ACCEPT}
          data-testid="mural-upload"
          onChange={event => {
            const files = [...event.target.files]
            event.target.value = ''
            actions.dropFiles(files, dropPoint.current)
          }}
        />
        <div className="mural-main">
          {archive && s.master && !s.viewing && (
            <Suspense fallback={<aside className="mural-drawer" />}>
              <Archive first={archive.first} onClose={() => setArchive(null)} />
            </Suspense>
          )}
          <div className="mural-stage">
            <Board
              boardRef={board}
              linkFilter={linkFilter}
              onMenu={(event, id) => {
                event.preventDefault()
                if (id && !now.selection.has(id)) actions.select(new Set([id]), {expand: true})
                setMenu({
                  x: event.clientX,
                  y: event.clientY,
                  point: flow.screenToFlowPosition({x: event.clientX, y: event.clientY}),
                  item: id,
                })
              }}
            />
            {s.empty && !s.viewing && tool.name === 'select' && (
              <FirstSteps master={s.master} openArchive={() => setArchive({})} />
            )}
            {!s.viewing && <ToolRail />}
            <ZoomPill />
            {!s.viewing && <SelectionBar />}
            <Guide />
          </div>
          {list && <ItemList openFiles={() => setFiles(true)} showMap={() => setList(false)} />}
          {panel && (
            <SidePanel
              tab={tab}
              setTab={setTab}
              onClose={() => setPanel(false)}
              linkFilter={linkFilter}
              setLinkFilter={setLinkFilter}
            />
          )}
        </div>
        {menu && <ItemMenu menu={menu} onClose={() => setMenu(null)} />}
        {files && <Files onClose={() => setFiles(false)} />}
        <Notices calls={calls} setCalls={setCalls} news={news} setNews={setNews} />
        <Suspense fallback={<div className="mural-loading">Abrindo…</div>}>
          {notebook && <Notebook key={notebook} id={notebook} onClose={() => setNotebook(null)} />}
          {reader && (
            <Reader
              key={reader.delivery + (reader.page ?? '')}
              {...reader}
              onClose={() => {
                const back = reader.focus
                setReader(null)
                requestAnimationFrame(() => back?.isConnected && back.focus?.())
              }}
            />
          )}
        </Suspense>
      </div>
    </MuralContext.Provider>
  )
}

const TOOL_KEYS = {
  v: 'select',
  s: 'area',
  n: 'note',
  b: 'notebook',
  t: 'text',
  g: 'chalktext',
  q: 'question',
  h: 'hypothesis',
  l: 'thread',
  d: 'stroke',
  m: 'marker',
  r: 'region',
  p: 'ping',
}
function useKeyboard({store, actions, flow, now, setFiles, setMenu, setLink}) {
  useEffect(() => {
    const down = event => {
      if (now.busy || store.getState().status !== 'ready') return
      if (event.target.closest?.('input,textarea,select,[contenteditable],.mural-dialog,.mural-drawer')) return
      const mod = event.ctrlKey || event.metaKey,
        key = event.key.toLowerCase(),
        ids = now.selection,
        viewing = Boolean(store.getState().viewing)
      const run = action => {
        event.preventDefault()
        action()
      }
      if (key === 'escape') {
        if (now.menu) setMenu(null)
        else if (now.tool.name !== 'select') actions.setTool('select')
        else {
          actions.select(new Set())
          setLink(null)
        }
        return
      }
      if (mod && key === 'f') return run(() => setFiles(true))
      if (!mod && key === '0') return run(actions.fitAll)
      if (!mod && (key === '+' || key === '=')) return run(() => flow.zoomIn({duration: 150}))
      if (!mod && key === '-') return run(() => flow.zoomOut({duration: 150}))
      if (!mod && key === 'enter' && ids.size === 1 && !event.target.closest('button:not(.mural-item),a'))
        return run(() => actions.openItem([...ids][0]))
      if (viewing) return
      if (mod) {
        if (key === 'z') run(() => (event.shiftKey ? store.redo() : store.undo()))
        else if (key === 'y') run(() => store.redo())
        else if (key === 'a')
          run(() =>
            actions.select(
              new Set([...store.getState().items.values()].filter(item => item.kind !== 'view').map(item => item.id))
            )
          )
        else if (key === 'd' && ids.size) run(() => actions.duplicate(ids))
        else if (key === 'g' && ids.size) run(() => (event.shiftKey ? actions.ungroup(ids) : actions.group(ids)))
        return
      }
      if (key === 'delete' || key === 'backspace') {
        if (ids.size) run(() => actions.remove(ids))
        else if (now.link) run(() => actions.removeLink(now.link))
      } else if (key.startsWith('arrow') && ids.size) {
        const step = event.shiftKey ? 40 : 8,
          dir = {arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1]}[key]
        run(() => actions.nudge(ids, dir[0] * step, dir[1] * step))
      } else if (key === ']' && ids.size) run(() => actions.layer(ids, 'front'))
      else if (key === '[' && ids.size) run(() => actions.layer(ids, 'back'))
      else if (key === 'i') run(() => actions.pickFiles())
      else if (key === 'c') run(() => actions.showDetails('comments'))
      else if (TOOL_KEYS[key]) run(() => actions.setTool(TOOL_KEYS[key]))
    }
    window.addEventListener('keydown', down)
    return () => window.removeEventListener('keydown', down)
  }, [store, actions, flow, now, setFiles, setMenu, setLink])
}
