import {useEffect, useMemo, useState} from 'react'
import {MapPin, Pin, Search} from 'lucide-react'
import {DOC_KIND, fold} from '../domain/mural-state.js'
import {Dialog} from './Dialog.jsx'
import {Picture} from './nodes.jsx'
import {useMural, useMuralContext} from './context.js'

// Arquivo de pistas: só o que o servidor entregou a esta pessoa. A busca no texto longo
// também acontece no servidor, dentro do que ela pode ler.
export function Files({onClose}) {
  const {store, ui, seen} = useMuralContext()
  const {deliveries, items, create, viewing} = useMural(s => ({
    deliveries: s.deliveries,
    items: s.items,
    create: s.role === 'master' || Boolean(s.rights.create),
    viewing: s.viewing,
  }))
  const [text, setText] = useState(''),
    [kind, setKind] = useState(''),
    [only, setOnly] = useState(''),
    [hits, setHits] = useState(null)
  useEffect(() => {
    const query = text.trim()
    setHits(null)
    if (query.length < 3 || viewing) return undefined
    let stale = false
    const timer = setTimeout(
      () =>
        store
          .rpc('case_search', {p_campaign: store.campaignId, p_text: query})
          .then(found => !stale && setHits(found))
          .catch(() => {}),
      350
    )
    return () => {
      stale = true
      clearTimeout(timer)
    }
  }, [text, store, viewing])
  const cards = useMemo(() => {
    const map = new Map()
    for (const item of items.values()) if (item.delivery && item.kind === 'evidence') map.set(item.delivery, item.id)
    return map
  }, [items])
  const kinds = [...new Set([...deliveries.values()].map(d => d.kind))]
  const rows = [...deliveries.values()]
    .filter(d => !d.master?.revoked && (!kind || d.kind === kind))
    .filter(d => (only === 'new' ? !seen[d.id] : only === 'loose' ? !cards.has(d.id) : true))
    .map(d => ({d, hit: hits?.find(h => h.delivery === d.id)}))
    .filter(
      ({d, hit}) => !text.trim() || hit || fold(d.title + ' ' + (d.description ?? '')).includes(fold(text.trim()))
    )
    .sort((a, b) => (a.d.at < b.d.at ? 1 : -1))
  return (
    <Dialog title="Arquivo de pistas" onClose={onClose} className="mural-files">
      <div className="mural-filters">
        <label className="mural-search">
          <Search aria-hidden="true" />
          <input
            data-focus
            value={text}
            placeholder="Buscar no título e no texto"
            aria-label="Buscar pistas"
            onChange={e => setText(e.target.value)}
          />
        </label>
        <select value={kind} aria-label="Tipo de documento" onChange={e => setKind(e.target.value)}>
          <option value="">Todos os tipos</option>
          {kinds.map(k => (
            <option key={k} value={k}>
              {DOC_KIND[k] ?? k}
            </option>
          ))}
        </select>
        <select value={only} aria-label="Situação" onChange={e => setOnly(e.target.value)}>
          <option value="">Todas</option>
          <option value="new">Ainda não lidas</option>
          <option value="loose">Fora do mural</option>
        </select>
      </div>
      <ul className="mural-file-list">
        {rows.map(({d, hit}) => (
          <li key={d.id}>
            <button
              className="mural-file"
              onClick={() => {
                onClose()
                ui.openDelivery(d.id, hit?.page)
              }}
            >
              <span className="mural-file-thumb">
                {d.pages[0]?.asset ? (
                  <Picture page={d.pages[0]} width={80} alt="" />
                ) : (
                  <i>{d.pages[0]?.excerpt?.slice(0, 90)}</i>
                )}
              </span>
              <span>
                <b>
                  {d.title}
                  {!seen[d.id] && <em>Nova</em>}
                </b>
                <small>
                  {DOC_KIND[d.kind]}
                  {d.pages.length > 1 && `, ${d.pages.length} páginas`}
                </small>
                {(hit?.excerpt || d.description) && <small>{hit?.excerpt ?? d.description}</small>}
              </span>
            </button>
            {cards.has(d.id) ? (
              <button
                className="mural-icon"
                aria-label={`Localizar ${d.title} no mural`}
                title="Localizar no mural"
                onClick={() => {
                  onClose()
                  ui.select(new Set([cards.get(d.id)]))
                  ui.locate(cards.get(d.id))
                }}
              >
                <MapPin aria-hidden="true" />
              </button>
            ) : (
              create &&
              !viewing && (
                <button
                  className="mural-icon"
                  aria-label={`Fixar ${d.title} no mural`}
                  title="Fixar no mural"
                  onClick={() => {
                    const id = ui.pinDelivery(d.id)
                    onClose()
                    if (id) requestAnimationFrame(() => ui.locate(id))
                  }}
                >
                  <Pin aria-hidden="true" />
                </button>
              )
            )}
          </li>
        ))}
      </ul>
      {!rows.length && (
        <p className="mural-none">
          {deliveries.size ? 'Nada com esse filtro. Tente outra palavra.' : 'Você ainda não recebeu nenhuma pista.'}
        </p>
      )}
    </Dialog>
  )
}
