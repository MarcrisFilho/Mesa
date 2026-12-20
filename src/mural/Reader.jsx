import {useEffect, useMemo, useRef, useState} from 'react'
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Circle,
  Columns2,
  Download,
  Highlighter,
  MapPin,
  Maximize,
  Minus,
  PenLine,
  Pin,
  Plus,
  RotateCcw,
  RotateCw,
  Search,
  Spline,
  Square,
  SquareDashedMousePointer,
  Trash2,
  Waypoints,
  X,
} from 'lucide-react'
import {anchorPoint, freePlace, round} from '../domain/mural-geometry.js'
import {DOC_KIND, itemTitle} from '../domain/mural-state.js'
import {Comments} from './Comments.jsx'
import {Dialog} from './Dialog.jsx'
import {Check, Field, Inks} from './Fields.jsx'
import {PageView, findAll} from './PageView.jsx'
import {memberName, useMural, useMuralContext, when} from './context.js'

const MARK_TOOLS = [
  ['region', SquareDashedMousePointer, 'Selecionar um trecho'],
  ['highlight', Highlighter, 'Realçar'],
  ['rect', Square, 'Retângulo'],
  ['circle', Circle, 'Círculo'],
  ['arrow', ArrowUpRight, 'Seta'],
  ['stroke', PenLine, 'Desenho livre'],
  ['point', Waypoints, 'Ponto de interesse'],
]
const MARK_LABEL = {
  highlight: 'Realce',
  rect: 'Retângulo',
  circle: 'Círculo',
  arrow: 'Seta',
  stroke: 'Desenho',
  point: 'Ponto',
}
const pageName = (page, n) => page.label || `Página ${n + 1}${page.side === 'back' ? ', verso' : ''}`

// Textos da entrega, pedidos só quando alguém abre o documento.
function useBodies(delivery) {
  const {store} = useMuralContext()
  const viewing = useMural(s => s.viewing)
  const [state, setState] = useState({bodies: {}, error: ''})
  const needed = delivery?.pages.some(page => !page.asset || page.text)
  const key = delivery && delivery.id + delivery.pages.map(p => p.id).join()
  useEffect(() => {
    if (!needed) return undefined
    let stale = false
    store.rpc('case_read_delivery', {p_delivery: delivery.id, ...(viewing && {p_as: viewing})}).then(
      bodies => !stale && setState({bodies, error: ''}),
      error => !stale && setState({bodies: {}, error: error.message})
    )
    return () => {
      stale = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, needed, viewing, store])
  return state
}

export default function Reader({delivery: id, page: first, mark, onClose}) {
  const {store, images, ui} = useMuralContext()
  const s = useMural(m => ({
    delivery: m.deliveries.get(id),
    deliveries: m.deliveries,
    marks: m.marks,
    items: m.items,
    members: m.members,
    me: m.me,
    master: m.role === 'master',
    rights: m.rights,
    viewing: m.viewing,
  }))
  const {delivery} = s
  const can = key => !s.viewing && (s.master || Boolean(s.rights[key]))
  const [index, setIndex] = useState(() => Math.max(0, delivery?.pages.findIndex(p => p.id === first) ?? 0))
  const [zoom, setZoom] = useState('fit')
  // Vista local de quem lê: começa reta, ajustada e centralizada. Nada disso vai ao banco ou ao Realtime.
  const [angle, setAngle] = useState(0)
  const [scale, setScale] = useState(1)
  const [view, setView] = useState(0)
  const turnBy = by => setAngle(old => (((old + by) % 360) + 360) % 360)
  const [tool, setTool] = useState(null)
  const [color, setColor] = useState('amber')
  const [region, setRegion] = useState(mark?.rect ? {rect: mark.rect} : null)
  const [picked, setPicked] = useState(null)
  const [search, setSearch] = useState('')
  const [hit, setHit] = useState(0)
  const [other, setOther] = useState(null)
  const [margin, setMargin] = useState(() => window.innerWidth > 900)
  const frame = useRef(null)
  const {bodies, error} = useBodies(delivery)
  const page = delivery?.pages[Math.min(index, delivery.pages.length - 1)]
  const here = useMemo(() => [...s.marks.values()].filter(m => m.page === page?.id), [s.marks, page?.id])
  const found = useMemo(() => {
    if (!delivery || search.trim().length < 2) return []
    return delivery.pages.flatMap((p, n) => findAll(bodies[p.id], search.trim()).map((_, at) => ({page: n, at})))
  }, [delivery, bodies, search])
  const card =
    [...s.items.values()].find(i => i.id === mark?.item) ??
    [...s.items.values()].find(i => i.delivery === id && i.kind === 'evidence')

  const go = n => {
    if (n < 0 || n >= delivery.pages.length) return
    setIndex(n)
    setRegion(null)
    setPicked(null)
  }
  const seek = step => {
    if (!found.length) return
    const next = (hit + step + found.length) % found.length
    setHit(next)
    if (found[next].page !== index) go(found[next].page)
  }
  useEffect(() => {
    setHit(0)
    if (found.length && !delivery.pages[index]?.asset && !found.some(f => f.page === index)) setIndex(found[0].page)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, bodies])
  useEffect(() => {
    const key = event => {
      if (event.target.closest('input,textarea,select')) return
      // Dentro da página, as setas deslocam a vista (rolagem nativa).
      if (event.key.startsWith('Arrow') && event.target.closest('.reader-holder')) return
      const run = {
        ArrowRight: () => go(index + 1),
        PageDown: () => go(index + 1),
        ArrowLeft: () => go(index - 1),
        PageUp: () => go(index - 1),
        '+': () => step(1.2),
        '=': () => step(1.2),
        '-': () => step(1 / 1.2),
        0: () => setZoom('fit'),
        r: () => turnBy(90),
        R: () => turnBy(-90),
        ']': () => turnBy(1),
        '[': () => turnBy(-1),
      }[event.key]
      if (!run || event.ctrlKey || event.metaKey) return
      event.preventDefault()
      run()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  if (!delivery || !page) return null

  function step(by) {
    setZoom(Math.min(6, Math.max(0.1, (typeof zoom === 'number' ? zoom : scale) * by)))
  }
  // Ajustar reenquadra a caixa girada sem mudar o ângulo; Restaurar volta a 0°, inteira e centralizada.
  const restore = () => {
    setAngle(0)
    setZoom('fit')
    setView(v => v + 1)
  }
  const addMark = v => {
    const markId = crypto.randomUUID()
    void store.commit([store.add('mark', {page: page.id, color, ...v}, markId)])
    setRegion(null)
    setPicked(markId)
    setMargin(true)
    if (v.kind !== 'stroke') setTool(null)
  }
  const regionAt = () => (region?.rect ? {page: page.id, rect: region.rect} : undefined)
  // Garante um cartão no mural para servir de ponta do fio.
  const cardHere = () => card?.id ?? ui.pinDelivery(id, page.id)
  const pinCrop = () => {
    const rect = region.rect ?? [0, 0, 1, 1],
      source = card ?? {...(ui.middle() ?? {x: 0, y: 0}), w: 0, h: 0}
    const ratio = page.asset ? (rect[3] * (page.h || 1)) / (rect[2] * (page.w || 1)) : 0.5
    const w = 240,
      h = round(Math.min(420, Math.max(70, w * ratio)) + 44),
      spot = freePlace(
        store.getState().items.values(),
        {w, h},
        {x: source.x + source.w + 50 + w / 2, y: source.y + h / 2}
      )
    const crop = ui.createItem('crop', {
      delivery: id,
      page: page.id,
      ...spot,
      w,
      h,
      data: {rect, ...(region.quote && {quote: region.quote})},
    })
    if (card && can('link'))
      ui.linkItems(card.id, crop, {kind: 'observed', color: 'kraft', width: 1.5, from_at: regionAt()})
    store.notify('Recorte fixado no mural, ligado à página de origem.')
    setRegion(null)
  }
  const linkTo = target => {
    const from = cardHere()
    if (from && target !== from) {
      ui.linkItems(from, target, {from_at: regionAt()})
      store.notify('Fio criado. Feche o leitor para ver no mural.')
      setRegion(null)
    }
  }
  const download = async () => {
    const name = `${delivery.title}${delivery.pages.length > 1 ? ` ${index + 1}` : ''}`.replace(/[\\/:*?"<>|]/g, ' ')
    let url, ending
    if (page.asset) {
      const release = images.hold(page.asset)
      for (let n = 0; n < 200 && !images.url(page.asset); n++) await new Promise(done => setTimeout(done, 50))
      url = images.url(page.asset)
      ending = '.webp'
      setTimeout(release, 4000)
    } else {
      url = URL.createObjectURL(new Blob([bodies[page.id] ?? ''], {type: 'text/plain;charset=utf-8'}))
      ending = '.txt'
      setTimeout(() => URL.revokeObjectURL(url), 4000)
    }
    if (!url) return store.notify('Não foi possível baixar agora.', 'error')
    const a = document.createElement('a')
    a.href = url
    a.download = name + ending
    a.click()
  }
  const button = (Icon, label, onClick, props) => (
    <button className="mural-icon" aria-label={label} title={label} onClick={onClick} {...props}>
      <Icon aria-hidden="true" />
    </button>
  )
  if (other)
    return <Compare left={{delivery, page, bodies}} other={other} onBack={() => setOther(null)} onClose={onClose} />
  const searchable = Object.keys(bodies).length > 0
  return (
    <Dialog title={delivery.title} onClose={onClose} className="mural-reader" bare>
      <header className="reader-top">
        <div className="reader-title">
          <h2>{delivery.title}</h2>
          <small>{DOC_KIND[delivery.kind]}</small>
        </div>
        {delivery.pages.length > 1 && (
          <div className="reader-group">
            {button(ChevronLeft, 'Página anterior', () => go(index - 1), {disabled: !index})}
            <select aria-label="Página" value={index} onChange={event => go(Number(event.target.value))}>
              {delivery.pages.map((p, n) => (
                <option key={p.id} value={n}>
                  {pageName(p, n)} de {delivery.pages.length}
                </option>
              ))}
            </select>
            {button(ChevronRight, 'Próxima página', () => go(index + 1), {
              disabled: index === delivery.pages.length - 1,
            })}
          </div>
        )}
        <div className="reader-group">
          {button(Minus, 'Afastar (−)', () => step(1 / 1.2))}
          {button(Plus, 'Aproximar (+)', () => step(1.2))}
          <output className="reader-readout" aria-label="Zoom">
            {Math.round(scale * 100)}%
          </output>
          <button className="mural-button" aria-pressed={zoom === 'fit'} onClick={() => setZoom('fit')}>
            Ajustar
          </button>
          <button className="mural-button" aria-pressed={zoom === 'width'} onClick={() => setZoom('width')}>
            Largura
          </button>
          {button(Maximize, 'Tela cheia', () =>
            document.fullscreenElement ? document.exitFullscreen() : frame.current?.requestFullscreen?.()
          )}
        </div>
        <div className="reader-group reader-turn" role="group" aria-label="Girar a página">
          {button(RotateCcw, 'Girar −90° (Shift + R)', () => turnBy(-90))}
          {button(RotateCw, 'Girar +90° (R)', () => turnBy(90))}
          <label className="reader-dial">
            <span>Girar</span>
            <input
              type="range"
              min="0"
              max="360"
              step="1"
              value={angle}
              aria-valuetext={`${angle} graus`}
              onChange={event => setAngle(Number(event.target.value))}
            />
          </label>
          <output className="reader-readout" aria-live="polite">
            {angle}°
          </output>
          <button className="mural-button" onClick={restore}>
            Restaurar
          </button>
        </div>
        {searchable && (
          <label className="mural-search">
            <Search aria-hidden="true" />
            <input
              value={search}
              placeholder="Buscar no texto"
              aria-label="Buscar no documento"
              onChange={event => setSearch(event.target.value)}
              onKeyDown={event => {
                if (event.key === 'Enter') seek(event.shiftKey ? -1 : 1)
                if (event.key === 'Escape' && search) {
                  event.preventDefault()
                  setSearch('')
                }
              }}
            />
            {search.trim().length > 1 && (
              <small role="status">{found.length ? `${hit + 1} de ${found.length}` : 'nada'}</small>
            )}
          </label>
        )}
        <span className="reader-space" />
        <button className="mural-button" data-focus onClick={onClose}>
          <MapPin aria-hidden="true" /> Voltar ao mural
        </button>
        {button(X, 'Fechar leitor', onClose)}
      </header>
      <div className="reader-body" ref={frame}>
        {can('mark') && (
          <nav className="reader-tools" aria-label="Marcar a página">
            {MARK_TOOLS.map(([name, Icon, label]) => (
              <span key={name}>
                {button(Icon, label, () => setTool(tool === name ? null : name), {'aria-pressed': tool === name})}
              </span>
            ))}
          </nav>
        )}
        <PageView
          key={page.id + ':' + view}
          page={page}
          title={index === 0 ? delivery.title : ''}
          body={bodies[page.id]}
          label={`${delivery.title}, ${pageName(page, index)}`}
          zoom={zoom}
          turn={angle}
          onZoom={setZoom}
          onScale={setScale}
          marks={here}
          picked={picked}
          onPick={markId => {
            setPicked(markId)
            setMargin(true)
          }}
          search={search.trim()}
          hit={found[hit]?.page === index ? found[hit].at : -1}
          tool={tool}
          color={color}
          region={region}
          onRegion={
            can('mark') || can('create')
              ? value => {
                  setRegion(value)
                  setTool(null)
                  setMargin(true)
                }
              : undefined
          }
          onMark={addMark}
        />
        <button className="mural-button reader-margin-toggle" aria-expanded={margin} onClick={() => setMargin(!margin)}>
          À margem
        </button>
        {margin && (
          <aside className="reader-margin" aria-label="À margem">
            <h3>À margem</h3>
            {error && <p role="alert">{error}</p>}
            {delivery.description && <p>{delivery.description}</p>}
            {region && (
              <section className="reader-region">
                <b>Trecho selecionado</b>
                {region.quote && <q>{region.quote.slice(0, 160)}</q>}
                {can('mark') && (
                  <>
                    <Inks value={color} onChange={setColor} label="Cor da marca" />
                    <button className="mural-button" onClick={() => addMark({kind: 'highlight', shape: region})}>
                      <Highlighter aria-hidden="true" /> Marcar trecho
                    </button>
                  </>
                )}
                {can('create') && (
                  <button className="mural-button" onClick={pinCrop}>
                    <Pin aria-hidden="true" /> Fixar recorte no mural
                  </button>
                )}
                <button className="mural-button" onClick={() => setRegion(null)}>
                  Soltar seleção
                </button>
              </section>
            )}
            {can('link') && <LinkPicker own={card?.id} onPick={linkTo} region={Boolean(region?.rect)} />}
            <div className="mural-row">
              {card ? (
                <button
                  className="mural-button"
                  onClick={() => {
                    onClose()
                    ui.select(new Set([card.id]))
                    ui.locate(card.id)
                  }}
                >
                  <MapPin aria-hidden="true" /> Localizar no mural
                </button>
              ) : (
                can('create') && (
                  <button className="mural-button" onClick={() => ui.pinDelivery(id, page.id)}>
                    <Pin aria-hidden="true" /> Fixar no mural
                  </button>
                )
              )}
              {(delivery.download || s.master) && (
                <button className="mural-button" onClick={download}>
                  <Download aria-hidden="true" /> Baixar página
                </button>
              )}
            </div>
            {s.deliveries.size > 1 && (
              <label className="mural-field">
                <span>
                  <Columns2 size={14} aria-hidden="true" /> Comparar lado a lado com
                </span>
                <select value="" onChange={event => setOther(event.target.value)}>
                  <option value="">Escolha a pista</option>
                  {[...s.deliveries.values()]
                    .filter(d => !d.master?.revoked && (d.id !== id || d.pages.length > 1))
                    .map(d => (
                      <option key={d.id} value={d.id}>
                        {d.title}
                      </option>
                    ))}
                </select>
              </label>
            )}
            <section className="mural-near">
              <h3>Marcas nesta página</h3>
              {here.map(m => (
                <MarkNote
                  key={m.id}
                  mark={m}
                  open={picked === m.id}
                  onOpen={() => setPicked(picked === m.id ? null : m.id)}
                />
              ))}
              {!here.length && (
                <p className="mural-small">
                  {page.asset
                    ? 'Escolha uma ferramenta à esquerda e marque a página.'
                    : 'Selecione um trecho do texto para marcar.'}
                </p>
              )}
            </section>
            {card && (
              <section className="mural-near">
                <h3>Conversa</h3>
                <Comments item={card.id} />
              </section>
            )}
          </aside>
        )}
      </div>
    </Dialog>
  )
}

function MarkNote({mark, open, onOpen}) {
  const {store} = useMuralContext()
  const s = useMural(m => ({
    members: m.members,
    comments: m.comments,
    own: !m.viewing && (m.role === 'master' || mark.author === m.me),
    mine: !m.viewing && mark.author === m.me,
  }))
  const talk = [...s.comments.values()].filter(c => c.mark === mark.id).length
  const save = patch => void store.commit([store.set_('mark', mark.id, patch)])
  return (
    <article className={'reader-note' + (open ? ' is-open' : '')}>
      <button aria-expanded={open} onClick={onOpen}>
        <b>{mark.note || mark.shape.quote?.slice(0, 80) || MARK_LABEL[mark.kind]}</b>
        <small>
          {memberName(s.members, mark.author)}, {when(mark.at)}
          {mark.private && ', só você vê'}
          {talk > 0 && `, ${talk} comentário${talk > 1 ? 's' : ''}`}
        </small>
      </button>
      {open && (
        <>
          {s.own && (
            <>
              <Field label="Anotação" value={mark.note} multiline limit={2000} onSave={note => save({note})} />
              <Inks value={mark.color} onChange={color => save({color})} />
              {s.mine && (
                <Check label="Só eu vejo" checked={Boolean(mark.private)} onChange={value => save({private: value})} />
              )}
              <button
                className="mural-button is-danger"
                onClick={() => store.commit([{t: 'mark', op: 'del', id: mark.id}])}
              >
                <Trash2 aria-hidden="true" /> Apagar marca
              </button>
            </>
          )}
          <Comments mark={mark.id} />
        </>
      )}
    </article>
  )
}

function LinkPicker({own, onPick, region}) {
  const {items, deliveries} = useMural(s => ({items: s.items, deliveries: s.deliveries}))
  const options = [...items.values()]
    .filter(item => item.id !== own && !['view', 'stroke', 'shape', 'region'].includes(item.kind))
    .map(item => [item.id, itemTitle(item, deliveries).slice(0, 70)])
    .sort((a, b) => a[1].localeCompare(b[1], 'pt-BR'))
  if (!options.length) return null
  return (
    <label className="mural-field">
      <span>
        <Spline size={14} aria-hidden="true" /> {region ? 'Ligar este trecho a' : 'Ligar a outra pista'}
      </span>
      <select value="" onChange={event => event.target.value && onPick(event.target.value)}>
        <option value="">Escolha a pista</option>
        {options.map(([id, title]) => (
          <option key={id} value={id}>
            {title}
          </option>
        ))}
      </select>
    </label>
  )
}

// Duas páginas lado a lado, cada uma com seu zoom e sua seleção.
function Compare({left, other, onBack, onClose}) {
  const {store, ui} = useMuralContext()
  const s = useMural(m => ({
    right: m.deliveries.get(other),
    items: m.items,
    create: !m.viewing && (m.role === 'master' || Boolean(m.rights.create)),
    link: !m.viewing && (m.role === 'master' || Boolean(m.rights.link)),
  }))
  const {bodies} = useBodies(s.right)
  const [regions, setRegions] = useState([null, null])
  const sides = [
    {delivery: left.delivery, bodies: left.bodies, start: left.page.id},
    {delivery: s.right, bodies, start: null},
  ]
  const pages = useRef([left.page.id, null]).current
  useEffect(() => {
    if (!s.right) onBack()
  }, [s.right, onBack])
  if (!s.right) return null
  const cards = () =>
    sides.map(
      ({delivery}, n) =>
        [...s.items.values()].find(i => i.delivery === delivery.id && i.kind === 'evidence')?.id ??
        ui.pinDelivery(delivery.id, pages[n] ?? undefined)
    )
  const at = n =>
    regions[n]?.rect ? {page: pages[n] ?? sides[n].delivery.pages[0].id, rect: regions[n].rect} : undefined
  const connect = (v = {}) => {
    const [a, b] = cards()
    if (!a || !b || a === b) return store.notify('As duas pontas precisam de cartões diferentes no mural.', 'warn')
    ui.linkItems(a, b, {from_at: at(0), to_at: at(1), ...v})
    store.notify('Os dois trechos estão ligados no mural.')
  }
  const hypothesis = () => {
    const [a, b] = cards(),
      boxes = [a, b].map(id => store.getState().items.get(id)).filter(Boolean),
      middle = boxes.length
        ? boxes.map(box => anchorPoint(box)).reduce((p, q) => ({x: (p.x + q.x) / 2, y: (p.y + q.y) / 2}))
        : (ui.middle() ?? {x: 0, y: 0})
    const item = ui.createItem(
      'hypothesis',
      {
        ...freePlace(store.getState().items.values(), {w: 270, h: 170}, {x: middle.x, y: middle.y + 225}),
        w: 270,
        h: 170,
        data: {state: 'open', text: `${left.delivery.title} e ${s.right.title}: `},
      },
      {quiet: true}
    )
    if (s.link) for (const id of new Set([a, b])) if (id) ui.linkItems(item, id, {kind: 'hypothesis'})
    onClose()
    ui.select(new Set([item]))
    ui.locate(item)
    setTimeout(() => ui.setEditing(item), 60)
  }
  return (
    <Dialog title="Comparar pistas" onClose={onBack} className="mural-reader" bare>
      <header className="reader-top">
        <div className="reader-title">
          <h2>Comparar pistas</h2>
        </div>
        <span className="reader-space" />
        <button className="mural-button" data-focus onClick={onBack}>
          Voltar ao leitor
        </button>
        <button className="mural-icon" aria-label="Fechar leitor" onClick={onClose}>
          <X aria-hidden="true" />
        </button>
      </header>
      <div className="reader-compare">
        {sides.map((side, n) => (
          <ComparePane
            key={side.delivery.id + n}
            {...side}
            region={regions[n]}
            onRegion={value => setRegions(old => old.map((r, i) => (i === n ? value : r)))}
            onPage={pageId => {
              pages[n] = pageId
            }}
          />
        ))}
      </div>
      <footer className="reader-strip">
        <span>
          {regions[0] && regions[1]
            ? 'Dois trechos selecionados.'
            : 'Arraste em cada página para escolher o trecho que conversa com o outro.'}
        </span>
        {s.create && (
          <button className="mural-button" onClick={hypothesis}>
            Nova hipótese
          </button>
        )}
        {s.link && (
          <button className="mural-button is-red" onClick={() => connect()}>
            {regions[0] && regions[1] ? 'Ligar os dois trechos' : 'Ligar as duas pistas'}
          </button>
        )}
      </footer>
    </Dialog>
  )
}
function ComparePane({delivery, bodies, start, region, onRegion, onPage}) {
  const marks = useMural(s => s.marks)
  const [index, setIndex] = useState(() =>
    Math.max(
      0,
      delivery.pages.findIndex(p => p.id === start)
    )
  )
  const [zoom, setZoom] = useState('width')
  const page = delivery.pages[Math.min(index, delivery.pages.length - 1)]
  const here = useMemo(() => [...marks.values()].filter(m => m.page === page.id), [marks, page.id])
  return (
    <section className="reader-pane" aria-label={delivery.title}>
      <header>
        <b>{delivery.title}</b>
        {delivery.pages.length > 1 && (
          <select
            aria-label={`Página de ${delivery.title}`}
            value={index}
            onChange={event => {
              const n = Number(event.target.value)
              setIndex(n)
              onPage(delivery.pages[n].id)
              onRegion(null)
            }}
          >
            {delivery.pages.map((p, n) => (
              <option key={p.id} value={n}>
                {pageName(p, n)}
              </option>
            ))}
          </select>
        )}
        <button className="mural-button" onClick={() => setZoom(zoom === 'fit' ? 'width' : 'fit')}>
          {zoom === 'fit' ? 'Largura' : 'Inteira'}
        </button>
      </header>
      <PageView
        key={page.id}
        page={page}
        title={index === 0 ? delivery.title : ''}
        body={bodies[page.id]}
        label={`${delivery.title}, ${pageName(page, index)}`}
        zoom={zoom}
        marks={here}
        tool={page.asset ? 'region' : null}
        region={region}
        onRegion={onRegion}
        onMark={() => {}}
      />
    </section>
  )
}
