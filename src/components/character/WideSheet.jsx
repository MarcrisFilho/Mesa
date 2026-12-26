import {useEffect, useLayoutEffect, useRef, useState} from 'react'
import {createPortal} from 'react-dom'
import {ArrowLeft, ImageOff, RectangleVertical, UserRound} from 'lucide-react'
import {Link} from 'react-router-dom'
import './wide-sheet.css'

/**
 * Ficha para o celular deitado. Só organiza os mesmos blocos da ficha: identidade e recursos sempre à
 * vista, atributos e defesas à esquerda, e uma aba de cada vez à direita. Cada área rola sozinha.
 */
export default function WideSheet({
  affinity,
  characterClass,
  name,
  subtitle,
  backTo,
  onBack,
  onExit,
  tools,
  resources,
  side,
  portrait,
  notices,
  tabs,
  tab,
  tabStrip,
  tabsId,
  renderTab,
  onSubmit,
}) {
  const [photo, setPhoto] = useState(false),
    [visited, setVisited] = useState([tab]),
    [host, setHost] = useState(null)
  const marker = useRef(null)
  // O topo do site e a janela da ficha no Tabletop ficam acima do conteúdo: sai para a raiz de cada um.
  useLayoutEffect(() => setHost(marker.current.closest('dialog') ?? document.body), [])
  useEffect(() => {
    setVisited(known => (known.includes(tab) ? known : [...known, tab]))
  }, [tab])
  // A página por baixo não rola junto com a ficha.
  useEffect(() => {
    const {style} = document.documentElement,
      before = style.overflow
    style.overflow = 'hidden'
    return () => {
      style.overflow = before
    }
  }, [])
  const back = (
    <>
      <ArrowLeft size={20} aria-hidden="true" />
      <span className="visually-hidden">Voltar</span>
    </>
  )
  const sheet = (
    <form id="character-sheet-form" className="sheet-wide" onSubmit={onSubmit}>
      <header className="sheet-wide-bar">
        {onBack ? (
          <button type="button" className="sheet-wide-icon" onClick={onBack}>
            {back}
          </button>
        ) : (
          <Link className="sheet-wide-icon" to={backTo}>
            {back}
          </Link>
        )}
        <div className="sheet-wide-name">
          <strong>{name}</strong>
          {subtitle && <small>{subtitle}</small>}
        </div>
        <div className="sheet-wide-resources">{resources}</div>
        <button type="button" className="sheet-wide-icon" title="Sair do modo horizontal" onClick={onExit}>
          <RectangleVertical size={20} aria-hidden="true" />
          <span className="visually-hidden">Sair do modo horizontal</span>
        </button>
        {tools}
      </header>
      <div className="sheet-wide-body">
        <aside className="sheet-wide-side" aria-label="Atributos e defesas">
          <button
            type="button"
            className="sheet-wide-photo"
            aria-expanded={photo}
            onClick={() => setPhoto(value => !value)}
          >
            {photo ? <ImageOff size={17} aria-hidden="true" /> : <UserRound size={17} aria-hidden="true" />}
            {photo ? 'Esconder foto' : 'Mostrar foto'}
          </button>
          {photo && <div className="sheet-wide-portrait">{portrait()}</div>}
          {side}
        </aside>
        <div className="sheet-wide-main sheet-right">
          {notices}
          {tabStrip}
          <div className="sheet-wide-panel">
            {tabs
              .filter(([key]) => key === tab || visited.includes(key))
              .map(([key]) => (
                <div
                  key={key}
                  className="sheet-tab-panel"
                  role="tabpanel"
                  id={`${tabsId}-panel-${key}`}
                  aria-labelledby={`${tabsId}-tab-${key}`}
                  hidden={tab !== key}
                >
                  {renderTab(key, tab === key)}
                </div>
              ))}
          </div>
        </div>
      </div>
    </form>
  )
  return (
    <span ref={marker} hidden>
      {host &&
        createPortal(
          <div
            className="full-sheet character-sheet-view sheet-dossier sheet-wide-root"
            data-affinity={affinity}
            data-class={characterClass}
          >
            {sheet}
          </div>,
          host
        )}
    </span>
  )
}
