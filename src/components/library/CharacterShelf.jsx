import {useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react'
import {Link, useLocation, useNavigate} from 'react-router-dom'
import {ArrowLeft, ArrowUpRight} from 'lucide-react'
import {LazyMotion, MotionConfig} from 'motion/react'
import * as m from 'motion/react-m'
import FolderStage, {FolderThumb} from '../folder3d/FolderStage'
import Glass from '../glass/Glass'
import PrivateImage from '../PrivateImage'
import {shortDate} from '../../lib/utils'
import {CLASS_NAMES, ORDERS, className, groupsOf, nexLabel, recallVisit, rememberVisit, shelve} from './shelf-state.js'

const features = () => import('./motion-features.js').then(module => module.default)
// Acima disso a lista troca direto, sem animar a ordem.
const ANIMATED_ROWS = 24
const wide = () => window.matchMedia('(min-width: 1000px)').matches

export default function CharacterShelf({characters, portraits, visitKey}) {
  const navigate = useNavigate()
  const location = useLocation()
  const [visit, setVisit] = useState(() => recallVisit(visitKey))
  const [live, setLive] = useState(false)
  const back = useRef(null)
  const restoring = useRef(false)
  const {search, group, order, open} = visit
  const rows = useMemo(() => shelve(characters, {search, group, order}), [characters, search, group, order])
  const groups = useMemo(() => groupsOf(characters), [characters])
  const selected = characters.find(row => row.id === visit.selected) ?? rows[0] ?? characters[0]
  // No celular o detalhe é um passo do histórico: o Voltar do aparelho fecha a pasta.
  const detail = Boolean(selected) && location.state?.pasta === selected.id && visit.selected === selected.id

  function change(patch) {
    rememberVisit(visitKey, patch)
    setVisit(value => ({...value, ...patch}))
  }
  useLayoutEffect(() => {
    const {scroll} = recallVisit(visitKey)
    if (!scroll || (detail && !wide())) return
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
    return stop
  }, [visitKey, detail])
  useEffect(() => {
    if (detail && !wide()) return
    const save = () => restoring.current || rememberVisit(visitKey, {scroll: window.scrollY})
    window.addEventListener('scroll', save, {passive: true})
    return () => window.removeEventListener('scroll', save)
  }, [visitKey, detail])
  useEffect(() => {
    if (!detail || wide()) return
    window.scrollTo(0, 0)
    back.current?.focus({preventScroll: true})
  }, [detail])

  function select(row) {
    setLive(true)
    const same = visit.selected === row.id
    change({selected: row.id, open: wide() && same ? !open : true})
    if (!wide()) navigate(location.pathname + location.search, {state: {pasta: row.id}})
  }

  return (
    <LazyMotion features={features} strict>
      <MotionConfig reducedMotion="user" transition={{duration: 0.18, ease: [0.2, 0.7, 0.3, 1]}}>
        <div className="shelf" data-detail={detail}>
          <section className="shelf-list" aria-label="Lista de personagens">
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
            </div>
            <div className="shelf-count">
              <span role="status">
                {rows.length} {rows.length === 1 ? 'personagem' : 'personagens'}
              </span>
              {(search || group) && (
                <button type="button" className="shelf-clear" onClick={() => change({search: '', group: ''})}>
                  Limpar filtros
                </button>
              )}
            </div>
            {!rows.length && <p className="shelf-none">Nenhum personagem com estes filtros.</p>}
            <ul className="shelf-rows" onPointerEnter={() => wide() && setLive(true)}>
              {rows.map((row, index) => (
                <m.li
                  key={row.id}
                  layout={rows.length <= ANIMATED_ROWS ? 'position' : false}
                  className="shelf-row"
                  data-selected={row.id === selected?.id}
                >
                  <button
                    type="button"
                    className="shelf-pick"
                    aria-current={row.id === selected?.id ? 'true' : undefined}
                    onClick={() => select(row)}
                  >
                    <span className="shelf-thumb" aria-hidden="true">
                      <FolderThumb />
                      {portraits[row.portrait_asset_id] && (
                        <PrivateImage
                          asset={portraits[row.portrait_asset_id]}
                          compact
                          mediaScope="personal"
                          variant="portrait"
                          className="shelf-portrait"
                          alt=""
                          loading={index < 6 ? 'eager' : 'lazy'}
                        />
                      )}
                    </span>
                    <span className="shelf-text">
                      <strong>{row.name}</strong>
                      <span>
                        {className(row)} <i aria-hidden="true">/</i> {nexLabel(row)}
                      </span>
                    </span>
                  </button>
                  <Link className="shelf-open" to={`/personagens/${row.id}`} aria-label={`Abrir ficha de ${row.name}`}>
                    <ArrowUpRight size={20} aria-hidden="true" />
                  </Link>
                </m.li>
              ))}
            </ul>
          </section>
          {selected && (
            <section className="shelf-preview" aria-label={`Pasta de ${selected.name}`}>
              <button type="button" ref={back} className="shelf-back" onClick={() => navigate(-1)}>
                <ArrowLeft size={18} aria-hidden="true" /> Todos os personagens
              </button>
              <div className="shelf-stage">
                <FolderStage
                  id={selected.id}
                  name={selected.name}
                  role={`${className(selected)} · ${nexLabel(selected)}`}
                  open={open}
                  live={live}
                />
                <Glass className="shelf-actions">
                  <button
                    type="button"
                    className="glass-action"
                    onClick={() => {
                      setLive(true)
                      change({selected: selected.id, open: !open})
                    }}
                  >
                    {open ? 'Fechar pasta' : 'Abrir pasta'}
                  </button>
                  <Link className="glass-action is-primary" to={`/personagens/${selected.id}`}>
                    Abrir ficha
                  </Link>
                </Glass>
              </div>
              <div className="shelf-summary">
                <h2>{selected.name}</h2>
                <p>
                  {className(selected)} <i aria-hidden="true">/</i> {nexLabel(selected)}
                </p>
                {open && (
                  <dl key={selected.id}>
                    {selected.concept && (
                      <div>
                        <dt>Conceito</dt>
                        <dd>{selected.concept}</dd>
                      </div>
                    )}
                    <div>
                      <dt>Regras</dt>
                      <dd>{selected.ruleset === 'base_survival' ? 'Base + Sobrevivendo ao Horror' : 'Livro básico'}</dd>
                    </div>
                    <div>
                      <dt>Criado em</dt>
                      <dd>{shortDate(selected.created_at)}</dd>
                    </div>
                  </dl>
                )}
              </div>
            </section>
          )}
        </div>
      </MotionConfig>
    </LazyMotion>
  )
}
