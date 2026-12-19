import {useEffect, useMemo, useState} from 'react'
import {useReactFlow, useViewportStore} from '@xyflow/react'
import {
  ArrowUpRight,
  BoxSelect,
  Circle,
  Clock3,
  Crosshair,
  FolderOpen,
  Frame,
  HelpCircle,
  Highlighter,
  Lightbulb,
  List,
  Map as MapIcon,
  Megaphone,
  MessageSquare,
  Minus,
  MousePointer2,
  PanelRight,
  PenLine,
  Plus,
  Redo2,
  Scan,
  Search,
  Shapes,
  Spline,
  Square,
  SquareDashed,
  StickyNote,
  Type,
  Undo2,
} from 'lucide-react'
import {itemTitle} from '../domain/mural-state.js'
import {NEW_ITEM} from './actions.js'
import {INK, INK_LABEL, SYMBOLS} from './looks.js'
import {initials, memberColor, memberName, useChannel, useMural, useMuralContext} from './context.js'

export function Waiting({status, error, store}) {
  const text = {
    loading: ['Abrindo o mural', 'Buscando as pistas que você pode ver.'],
    offline: ['Sem conexão', 'O mural tenta de novo sozinho. Você também pode tentar agora.'],
    disabled: ['Mural fechado', 'O mestre fechou o mural desta campanha por enquanto.'],
    denied: ['Mural indisponível', 'Esta conta não participa da campanha ou o mural ainda não foi instalado.'],
  }[status]
  return (
    <main className="mural mural-waiting" role="status">
      <h1>{text[0]}</h1>
      <p>{text[1]}</p>
      {error && <p className="mural-small">{error}</p>}
      {status !== 'loading' && (
        <button className="mural-button" onClick={() => store.sync({full: true})}>
          Tentar de novo
        </button>
      )}
    </main>
  )
}

export function FirstSteps({master, openArchive}) {
  return (
    <div className="mural-empty">
      <h2>O mural está vazio</h2>
      <p>
        {master
          ? 'Guarde fotos e documentos no acervo e revele a primeira pista. Ela já aparece presa no pano.'
          : 'Quando o mestre revelar uma pista, ela aparece aqui. Enquanto isso, comece com uma nota.'}
      </p>
      {master && (
        <button className="mural-button is-red" onClick={openArchive}>
          Abrir o acervo
        </button>
      )}
    </div>
  )
}

export function TopBar({panel, setPanel, openArchive, openFiles, list, setList}) {
  const {ui} = useMuralContext()
  const s = useMural(m => ({
    title: m.board.title,
    master: m.role === 'master',
    viewing: m.viewing,
    unsent: m.unsent,
    saving: m.saving,
    online: m.online,
    members: m.members,
    me: m.me,
  }))
  const {online, following} = useChannel(c => ({online: c.online, following: c.following}))
  return (
    <header className="mural-top">
      <span className="mural-brand">
        <img src="/assets/branding/mesa-logo-header-v1.webp" alt="MESA" width="78" height="40" />
        <strong>{s.title}</strong>
      </span>
      {s.master && (
        <button className="mural-button is-kraft" onClick={openArchive}>
          <FolderOpen aria-hidden="true" /> <span>Acervo do mestre</span>
        </button>
      )}
      <button className="mural-button" onClick={openFiles}>
        <Search aria-hidden="true" /> <span>Arquivo de pistas</span>
      </button>
      <span className="mural-sync" role="status">
        {s.unsent
          ? 'Sem conexão. Suas mudanças serão enviadas.'
          : s.saving
            ? 'Salvando…'
            : s.online
              ? ''
              : 'Reconectando…'}
      </span>
      <ul className="mural-people" aria-label="No mural agora">
        {s.members
          .filter(member => online.includes(member.id) || member.id === s.me)
          .map(member => {
            const mine = member.id === s.me || Boolean(s.viewing)
            const hint = mine
              ? `${member.name} (você)`
              : following === member.id
                ? `Parar de acompanhar ${member.name}`
                : `Acompanhar ${member.name}`
            return (
              <li key={member.id}>
                <button
                  style={{'--who': memberColor(s.members, member.id)}}
                  aria-pressed={following === member.id}
                  disabled={mine}
                  title={hint}
                  aria-label={hint}
                  onClick={() => ui.follow(member.id)}
                >
                  {initials(member.name)}
                </button>
              </li>
            )
          })}
      </ul>
      {!s.viewing && (
        <button
          className="mural-button"
          onClick={ui.callOut}
          title="Avisa quem está no mural e mostra o caminho até aqui"
        >
          <Megaphone aria-hidden="true" /> <span>Chamar atenção</span>
        </button>
      )}
      <button className="mural-button only-small" aria-pressed={list} onClick={() => setList(!list)}>
        {list ? <MapIcon aria-hidden="true" /> : <List aria-hidden="true" />} {list ? 'Mural' : 'Lista'}
      </button>
      <button
        className="mural-icon"
        aria-label={panel ? 'Recolher painel' : 'Abrir painel'}
        aria-pressed={panel}
        onClick={() => setPanel(!panel)}
      >
        <PanelRight aria-hidden="true" />
      </button>
    </header>
  )
}

const NOBODY = '00000000-0000-0000-0000-000000000000'
export function ViewingBar() {
  const {store} = useMuralContext()
  const {viewing, members} = useMural(s => ({viewing: s.viewing, members: s.members}))
  return (
    <div className="mural-viewing" role="status">
      <span>
        Você está vendo exatamente o que{' '}
        <select
          value={viewing}
          onChange={event => store.viewAs(event.target.value).catch(e => store.notify(e.message, 'error'))}
          aria-label="Ver como"
        >
          {members
            .filter(member => !member.master)
            .map(member => (
              <option key={member.id} value={member.id}>
                {member.name}
              </option>
            ))}
        </select>{' '}
        recebe. Anotações pessoais de outras pessoas ficam de fora.
      </span>
      <button className="mural-button" onClick={() => store.viewAs(null)}>
        Voltar à visão do mestre
      </button>
    </div>
  )
}
export {NOBODY}

const TOOLS = [
  ['select', MousePointer2, 'Selecionar e mover (V)'],
  ['area', BoxSelect, 'Selecionar uma área (S)'],
  ['note', StickyNote, 'Nova nota (N)'],
  ['question', HelpCircle, 'Pergunta (Q)'],
  ['hypothesis', Lightbulb, 'Hipótese (H)'],
  ['text', Type, 'Texto livre (T)'],
  ['thread', Spline, 'Ligar com barbante (L)'],
  ['comment', MessageSquare, 'Comentários (C)'],
  ['ping', Crosshair, 'Sinalizar um ponto (P)'],
]
const DRAWINGS = [
  ['stroke', PenLine, 'Desenho livre (D)'],
  ['marker', Highlighter, 'Marca-texto (M)'],
  ['arrow', ArrowUpRight, 'Seta'],
  ['circle', Circle, 'Círculo'],
  ['rect', Square, 'Retângulo'],
  ['region', SquareDashed, 'Região temática (R)'],
  ['timeline', Clock3, 'Linha do tempo'],
  ['view', Frame, 'Guardar enquadramento'],
]
const CREATES = new Set(['note', 'question', 'hypothesis', 'text', 'timeline', 'region', 'view'])
const INKED = new Set(['stroke', 'marker', 'arrow', 'circle', 'rect', 'symbol'])

const ToolButton = ({icon: Icon, label, ...props}) => (
  <button aria-label={label} title={label} {...props}>
    <Icon aria-hidden="true" />
  </button>
)
export function ToolRail() {
  const {ui} = useMuralContext()
  const {rights, master} = useMural(s => ({rights: s.rights, master: s.role === 'master'}))
  const [more, setMore] = useState(false)
  const {tool} = ui
  const drawing = DRAWINGS.some(([name]) => name === tool.name) || tool.name === 'symbol'
  const can = name => {
    if (master || ['select', 'area', 'ping', 'comment'].includes(name)) return true
    return Boolean(name === 'thread' ? rights.link : CREATES.has(name) ? rights.create : rights.draw)
  }
  const choose = name => {
    if (name === 'comment') return ui.showDetails('comments')
    ui.setTool(tool.name === name ? 'select' : name)
  }
  const ink = patch => ui.setTool(INKED.has(tool.name) ? tool.name : 'stroke', {symbol: tool.symbol, ...patch})
  return (
    <>
      <nav className="mural-rail" aria-label="Ferramentas do mural">
        {TOOLS.filter(([name]) => can(name)).map(([name, icon, label]) => (
          <ToolButton
            key={name}
            icon={icon}
            label={label}
            aria-pressed={tool.name === name}
            onClick={() => choose(name)}
          />
        ))}
        {(can('stroke') || can('region')) && (
          <ToolButton
            icon={Shapes}
            label="Desenho, formas e regiões"
            aria-expanded={more || drawing}
            aria-pressed={drawing}
            onClick={() => {
              if (drawing) ui.setTool('select')
              setMore(!(more || drawing))
            }}
          />
        )}
      </nav>
      {(more || drawing) && (
        <div className="mural-tray" role="group" aria-label="Desenho e formas">
          <div className="mural-tray-row">
            {DRAWINGS.filter(([name]) => can(name)).map(([name, icon, label]) => (
              <ToolButton
                key={name}
                icon={icon}
                label={label}
                aria-pressed={tool.name === name}
                onClick={() => choose(name)}
              />
            ))}
          </div>
          {can('stroke') && (
            <>
              <div className="mural-tray-row">
                {Object.entries(SYMBOLS).map(([name, [icon, label]]) => (
                  <ToolButton
                    key={name}
                    icon={icon}
                    label={'Símbolo: ' + label}
                    aria-pressed={tool.symbol === name}
                    onClick={() => ui.setTool('symbol', {symbol: name})}
                  />
                ))}
              </div>
              <div className="mural-tray-row mural-inks">
                {Object.entries(INK).map(([name, color]) => (
                  <button
                    key={name}
                    aria-label={INK_LABEL[name]}
                    title={INK_LABEL[name]}
                    aria-pressed={(tool.color ?? 'red') === name}
                    style={{'--ink': color}}
                    onClick={() => ink({color: name})}
                  />
                ))}
              </div>
              <label className="mural-width">
                Espessura
                <input
                  type="range"
                  min="2"
                  max="14"
                  value={tool.width ?? 4}
                  onChange={event => ink({width: Number(event.target.value)})}
                />
              </label>
            </>
          )}
        </div>
      )}
    </>
  )
}

const GUIDE = {
  ping: 'Clique no ponto que todos devem olhar.',
  view: 'Arraste para marcar o enquadramento.',
  region: 'Arraste para delimitar a região.',
  area: 'Arraste para selecionar. O botão do meio move o mural.',
}
export function Guide() {
  const {tool} = useMuralContext().ui
  const text = tool.connect
    ? tool.connect.from
      ? 'Agora clique na outra ponta. Esc cancela.'
      : 'Clique no ponto da pista onde o fio começa.'
    : tool.place
      ? 'Clique no pano para colocar.'
      : GUIDE[tool.name]
  return text ? (
    <p className="mural-guide" role="status">
      {text}
    </p>
  ) : null
}

export function ZoomPill() {
  const {store, ui, prefs, setPrefs} = useMuralContext()
  const flow = useReactFlow()
  const zoom = useViewportStore(v => Math.round(v.transform[2] * 100))
  const {canUndo, canRedo} = useMural(s => ({canUndo: s.canUndo, canRedo: s.canRedo}))
  return (
    <div className="mural-zoom" role="group" aria-label="Câmera e histórico">
      <ToolButton icon={Undo2} label="Desfazer (Ctrl+Z)" disabled={!canUndo} onClick={() => store.undo()} />
      <ToolButton icon={Redo2} label="Refazer (Ctrl+Shift+Z)" disabled={!canRedo} onClick={() => store.redo()} />
      <i aria-hidden="true" />
      <ToolButton
        icon={MapIcon}
        label="Minimapa"
        aria-pressed={prefs.minimap}
        onClick={() => setPrefs({minimap: !prefs.minimap})}
      />
      <ToolButton icon={Minus} label="Afastar" onClick={() => flow.zoomOut({duration: 150})} />
      <button className="mural-zoom-value" title="Voltar a 100%" onClick={() => flow.zoomTo(1, {duration: 200})}>
        {zoom}%
      </button>
      <ToolButton icon={Plus} label="Aproximar" onClick={() => flow.zoomIn({duration: 150})} />
      <button onClick={ui.fitAll} title="Mostrar o mural inteiro (0)">
        <Scan aria-hidden="true" /> Ajustar
      </button>
    </div>
  )
}

export function Notices({calls, setCalls, news, setNews}) {
  const {ui} = useMuralContext()
  const {notice, members} = useMural(s => ({notice: s.notice, members: s.members}))
  const following = useChannel(c => c.following)
  const [shown, setShown] = useState(null)
  useEffect(() => {
    if (!notice) return undefined
    setShown(notice)
    const timer = setTimeout(() => setShown(null), notice.tone === 'info' ? 4200 : 7000)
    return () => clearTimeout(timer)
  }, [notice])
  const dropCall = call => setCalls(old => old.filter(c => c !== call))
  const dropNews = entry => setNews(old => old.filter(n => n !== entry))
  return (
    <div className="mural-notices" aria-live="polite">
      {following && (
        <div className="mural-toast">
          <span>Acompanhando {memberName(members, following)}</span>
          <button className="mural-button" onClick={() => ui.follow(null)}>
            Voltar à minha câmera
          </button>
        </div>
      )}
      {calls.map(call => (
        <div className="mural-toast is-call" key={call.key}>
          <span>{memberName(members, call.u)} chama a atenção de todos</span>
          <button
            className="mural-button is-red"
            onClick={() => {
              ui.goTo(call)
              dropCall(call)
            }}
          >
            Ir até lá
          </button>
          <button className="mural-button" onClick={() => dropCall(call)}>
            Agora não
          </button>
        </div>
      ))}
      {news.map(entry =>
        entry.kind === 'delivery' ? (
          <div className="mural-envelope" key={entry.id}>
            <span>
              Nova pista no arquivo
              <b>{entry.title}</b>
            </span>
            <button
              className="mural-button is-red"
              onClick={() => {
                ui.openDelivery(entry.id)
                dropNews(entry)
              }}
            >
              Abrir
            </button>
            <button className="mural-button is-paper" onClick={() => dropNews(entry)}>
              Depois
            </button>
          </div>
        ) : (
          <div className="mural-toast" key={entry.id}>
            <span>
              {memberName(members, entry.comment.author)} citou você: “{entry.comment.body.slice(0, 80)}”
            </span>
            <button
              className="mural-button"
              onClick={() => {
                if (entry.comment.item) {
                  ui.locate(entry.comment.item)
                  ui.select(new Set([entry.comment.item]))
                }
                ui.showDetails('comments')
                dropNews(entry)
              }}
            >
              Ver
            </button>
          </div>
        )
      )}
      {shown && (
        <div className={`mural-toast is-${shown.tone}`}>
          <span>{shown.text}</span>
          <button className="mural-button" onClick={() => setShown(null)}>
            Fechar
          </button>
        </div>
      )}
    </div>
  )
}

// A mesma rede em texto: celular, teclado e leitor de tela.
export function ItemList({openFiles, showMap}) {
  const {ui} = useMuralContext()
  const {items, links, deliveries} = useMural(s => ({items: s.items, links: s.links, deliveries: s.deliveries}))
  const rows = useMemo(
    () =>
      [...items.values()]
        .filter(item => !['stroke', 'shape', 'view', 'region'].includes(item.kind))
        .sort((a, b) => (a.at < b.at ? 1 : -1)),
    [items]
  )
  return (
    <section className="mural-list" aria-label="Pistas e ligações em lista">
      <div className="mural-list-actions">
        <button
          className="mural-button is-red"
          onClick={() => {
            const at = ui.viewInfo() ?? {x: 0, y: 0}
            ui.createItem('hypothesis', {...NEW_ITEM.hypothesis, x: at.x, y: at.y}, {edit: true})
            showMap()
          }}
        >
          Criar hipótese
        </button>
        <button className="mural-button" onClick={openFiles}>
          Arquivo de pistas
        </button>
      </div>
      <ul>
        {rows.map(item => (
          <li key={item.id}>
            <button
              onClick={() => {
                ui.select(new Set([item.id]))
                if (item.delivery) ui.openItem(item.id)
                else {
                  showMap()
                  requestAnimationFrame(() => ui.locate(item.id))
                }
              }}
            >
              <b>{itemTitle(item, deliveries)}</b>
              {[...links.values()]
                .filter(row => row.from === item.id || row.to === item.id)
                .map(row => (
                  <span key={row.id}>
                    {row.title ? `${row.title}: ` : 'Ligada a '}
                    {itemTitle(items.get(row.from === item.id ? row.to : row.from), deliveries)}
                  </span>
                ))}
            </button>
          </li>
        ))}
      </ul>
      {!rows.length && <p className="mural-small">Nenhuma pista no mural ainda.</p>}
    </section>
  )
}
