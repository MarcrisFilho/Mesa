import {useEffect, useId, useMemo, useRef, useState} from 'react'
import {Clapperboard, Crosshair, FileText, Play, Search, Swords, UserRound, UsersRound, Wrench} from 'lucide-react'
import {finderItems, searchFinder} from '../../lib/master-finder.js'
import './master-finder.css'

const icons = {token: UserRound, sheet: UsersRound, scene: Clapperboard, action: Wrench}

/* Ctrl+K: uma caixa só para chegar a qualquer ficha, token, cena ou ferramenta pelo nome. */
export default function MasterFinder({
  tokens,
  entities,
  npcs,
  scenes,
  actions,
  busy,
  onClose,
  onControl,
  onSheet,
  onLocate,
  onCombat,
  onScene,
  onActivate,
}) {
  const box = useRef(null),
    list = useRef(null)
  const listId = useId()
  const [query, setQuery] = useState(''),
    [cursor, setCursor] = useState(0)
  const items = useMemo(
    () => finderItems({tokens, entities, npcs, scenes, actions}),
    [tokens, entities, npcs, scenes, actions]
  )
  const found = useMemo(() => searchFinder(items, query), [items, query])
  const at = Math.min(cursor, found.length - 1)
  useEffect(() => {
    const dialog = box.current
    dialog.showModal()
    return () => dialog.close()
  }, [])
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({block: 'nearest'})
  }, [at])
  // Fecha antes de agir: a ação pode abrir outra janela e levar o foco.
  const pick = act => {
    box.current.close()
    onClose()
    act()
  }
  const main = item => {
    if (item.type === 'action') pick(item.run)
    else if (item.type === 'scene') pick(() => onScene(item.scene))
    else pick(() => onControl(item))
  }
  const extras = item =>
    [
      item.token && ['Localizar no mapa', Crosshair, () => onLocate(item.token)],
      item.token && item.record && onCombat && ['Abrir no combate', Swords, () => onCombat(item.token)],
      item.record && !item.record.link_error && ['Abrir ficha completa', FileText, () => onSheet(item.record.id)],
      item.scene &&
        item.scene.status !== 'active' && ['Colocar em cena para todos', Play, () => onActivate(item.scene), busy],
    ].filter(Boolean)
  const onKeyDown = event => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (found.length) setCursor((at + (event.key === 'ArrowDown' ? 1 : found.length - 1)) % found.length)
    } else if (event.key === 'Enter' && found[at]) {
      event.preventDefault()
      main(found[at])
    }
  }
  return (
    <dialog
      ref={box}
      className="tt-finder"
      aria-label="Busca rápida do mestre"
      onCancel={event => {
        event.preventDefault()
        onClose()
      }}
      onClick={event => event.target === box.current && onClose()}
    >
      <div className="tt-finder-box">
        <div className="tt-finder-input">
          <Search size={18} aria-hidden="true" />
          <input
            autoFocus
            role="combobox"
            aria-label="Buscar ficha, token, cena ou ferramenta"
            aria-expanded="true"
            aria-controls={listId}
            aria-activedescendant={found[at] ? listId + '-' + at : undefined}
            placeholder="Ficha, token, cena ou ferramenta"
            value={query}
            onChange={event => {
              setQuery(event.target.value)
              setCursor(0)
            }}
            onKeyDown={onKeyDown}
          />
          <kbd>Esc</kbd>
        </div>
        <ul className="tt-finder-list" id={listId} role="listbox" aria-label="Resultados" ref={list}>
          {found.map((item, index) => {
            const Icon = item.icon ?? icons[item.type]
            return (
              <li key={item.key} role="presentation" data-active={index === at || undefined}>
                <button
                  type="button"
                  id={listId + '-' + index}
                  role="option"
                  aria-selected={index === at}
                  className="tt-finder-item"
                  onMouseMove={() => index !== at && setCursor(index)}
                  onClick={() => main(item)}
                >
                  <Icon size={17} aria-hidden="true" />
                  <strong>{item.name}</strong>
                  <small>{item.hint}</small>
                </button>
                {extras(item).map(([label, Extra, act, disabled]) => (
                  <button
                    key={label}
                    type="button"
                    className="tt-finder-extra"
                    title={label}
                    aria-label={label + ': ' + item.name}
                    disabled={disabled}
                    onClick={() => pick(act)}
                  >
                    <Extra size={16} aria-hidden="true" />
                  </button>
                ))}
              </li>
            )
          })}
        </ul>
        {!found.length && <p className="tt-finder-empty">Nada com esse nome nesta campanha.</p>}
      </div>
    </dialog>
  )
}
