import {useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react'
import {Link} from 'react-router-dom'
import {ArrowUpRight} from 'lucide-react'
import PrivateImage from '../PrivateImage'
import {
  CLASS_NAMES,
  ORDERS,
  affinityLabel,
  className,
  groupsOf,
  initialsOf,
  nexLabel,
  recallVisit,
  rememberVisit,
  shelve,
} from './shelf-state.js'

/*
 * Coleção de personagens (V4): uma pasta por ficha, lado a lado.
 * Retrato, nome, classe e NEX ficam impressos na capa desde a primeira pintura,
 * sem clique, espera ou 3D. Um clique (ou Enter) abre a ficha.
 */
export default function CharacterShelf({characters, portraits, visitKey}) {
  const [visit, setVisit] = useState(() => recallVisit(visitKey))
  const restoring = useRef(false)
  const grid = useRef(null)
  const {search, group, order} = visit
  const rows = useMemo(() => shelve(characters, {search, group, order}), [characters, search, group, order])
  const groups = useMemo(() => groupsOf(characters), [characters])

  function change(patch) {
    rememberVisit(visitKey, patch)
    setVisit(value => ({...value, ...patch}))
  }
  // Ao voltar da ficha: mesma rolagem, mesmos filtros e foco na pasta aberta por último.
  useLayoutEffect(() => {
    const {scroll, selected} = recallVisit(visitKey)
    const focus = () => {
      if (!selected) return
      const card = grid.current?.querySelector(`[data-id="${CSS.escape(selected)}"]`)
      card?.focus({preventScroll: true})
    }
    if (!scroll) {
      focus()
      return
    }
    // O resto da página ainda pode crescer (campanhas, fontes): insiste até alcançar ou a pessoa mexer.
    const reach = () => {
      window.scrollTo(0, scroll)
      if (Math.abs(window.scrollY - scroll) < 2) stop()
    }
    const growing = new ResizeObserver(reach)
    const timer = setTimeout(() => stop(), 1500)
    const stop = () => {
      restoring.current = false
      growing.disconnect()
      clearTimeout(timer)
      for (const event of ['wheel', 'touchstart', 'keydown', 'pointerdown']) window.removeEventListener(event, stop)
    }
    for (const event of ['wheel', 'touchstart', 'keydown', 'pointerdown'])
      window.addEventListener(event, stop, {passive: true})
    restoring.current = true
    growing.observe(document.body)
    reach()
    focus()
    return stop
  }, [visitKey])
  useEffect(() => {
    const save = () => restoring.current || rememberVisit(visitKey, {scroll: window.scrollY})
    window.addEventListener('scroll', save, {passive: true})
    return () => window.removeEventListener('scroll', save)
  }, [visitKey])

  return (
    <section className="dossier-shelf" aria-label="Personagens">
      <div className="shelf-tools">
        <label>
          <span>Buscar por nome</span>
          <input
            type="search"
            className="form-control"
            value={search}
            onChange={event => change({search: event.target.value})}
          />
        </label>
        <label>
          <span>Classe</span>
          <select className="form-select" value={group} onChange={event => change({group: event.target.value})}>
            <option value="">Todas</option>
            {groups.map(id => (
              <option key={id} value={id}>
                {CLASS_NAMES[id] ?? 'Sem classe'}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Ordem</span>
          <select className="form-select" value={order} onChange={event => change({order: event.target.value})}>
            {Object.entries(ORDERS).map(([id, {label}]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <div className="shelf-count">
          <span role="status">
            {rows.length} {rows.length === 1 ? 'ficha' : 'fichas'}
          </span>
          {(search || group) && (
            <button type="button" className="shelf-clear" onClick={() => change({search: '', group: ''})}>
              Limpar filtros
            </button>
          )}
        </div>
      </div>
      {!rows.length && <p className="shelf-none">Nenhum personagem com estes filtros.</p>}
      <ul className="dossier-grid" ref={grid}>
        {rows.map((row, index) => (
          <li key={row.id}>
            <DossierCover
              row={row}
              number={characters.indexOf(row) + 1}
              asset={portraits[row.portrait_asset_id]}
              eager={index < 6}
              onOpen={() => change({selected: row.id})}
            />
          </li>
        ))}
      </ul>
    </section>
  )
}

export function DossierCover({row, number, asset, eager, onOpen}) {
  const affinity = affinityLabel(row)
  const initials = initialsOf(row.name)
  const long = row.name.length > 14
  return (
    <Link
      className="dossier-cover"
      to={`/personagens/${row.id}`}
      data-id={row.id}
      data-affinity={affinity ? affinity.id : undefined}
      onClick={onOpen}
    >
      <span className="dossier-code" aria-hidden="true">
        Registro / {String(number).padStart(2, '0')}
      </span>
      <span className="dossier-face" aria-hidden="true">
        <span className="dossier-photo">
          {row.portrait_asset_id ? (
            <PrivateImage
              asset={asset}
              mediaScope="personal"
              persistentMedia={{kind: 'portrait', id: row.id}}
              variant="portrait"
              alt=""
              loading={eager ? 'eager' : 'lazy'}
              decoding="async"
              fallback={
                <span className={asset === undefined ? 'dossier-initials is-loading' : 'dossier-initials'}>
                  {initials}
                </span>
              }
            />
          ) : (
            <span className="dossier-initials">{initials}</span>
          )}
        </span>
      </span>
      <span className="dossier-identity">
        <span className="dossier-label" aria-hidden="true">
          Identificação
        </span>
        <strong className={long ? 'dossier-name is-long' : 'dossier-name'}>{row.name}</strong>
        <span className="dossier-class">{className(row)}</span>
        <span className="dossier-nex">{nexLabel(row)}</span>
      </span>
      <span className="dossier-strip">
        {affinity ? (
          <span className="dossier-affinity">
            <span aria-hidden="true">◆</span> {affinity.label}
          </span>
        ) : (
          <span className="dossier-barcode" aria-hidden="true" />
        )}
        <span className="dossier-open">
          Abrir ficha <ArrowUpRight size={14} aria-hidden="true" />
        </span>
      </span>
    </Link>
  )
}
