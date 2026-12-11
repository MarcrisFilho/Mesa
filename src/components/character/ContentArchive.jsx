import {useEffect, useId, useRef, useState} from 'react'
import {Check, Plus, Search, X} from 'lucide-react'

// Janela de adicionar conteúdo: só aparece quando a pessoa clica em Adicionar.
export function KitDialog({title, subtitle, className = '', onClose, children, footer, labelledBy}) {
  const ref = useRef(null),
    fallbackId = useId(),
    titleId = labelledBy ?? fallbackId
  useEffect(() => {
    const dialog = ref.current
    // react-test-renderer não tem DOM: sem showModal, o conteúdo continua renderizado.
    if (dialog?.showModal && !dialog.open) dialog.showModal()
    return () => {
      if (dialog?.open) dialog.close()
    }
  }, [])
  const close = event => {
    event?.preventDefault()
    event?.stopPropagation()
    onClose()
  }
  return (
    <dialog
      ref={ref}
      className={`kit-dialog ${className}`}
      aria-labelledby={titleId}
      onCancel={close}
      onClick={event => {
        // Clique no fundo escurecido fecha a janela.
        if (event.target === event.currentTarget) close(event)
      }}
    >
      <div className="kit-dialog-frame">
        <header className="kit-dialog-head">
          <div>
            <h2 id={titleId}>{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <button type="button" className="kit-icon-btn" aria-label="Fechar" onClick={close}>
            <X size={18} />
          </button>
        </header>
        {children}
        {footer}
      </div>
    </dialog>
  )
}

export function ArchiveSources({sources, value, onChange}) {
  return (
    <div className="archive-sources" role="tablist" aria-label="Origem do conteúdo">
      {sources.map(([id, label, count]) => (
        <button
          type="button"
          role="tab"
          key={id}
          aria-selected={value === id}
          className={value === id ? 'is-active' : undefined}
          onClick={() => onChange(id)}
        >
          {label}
          {Number.isFinite(count) && <small>{count}</small>}
        </button>
      ))}
    </div>
  )
}

export function ArchiveChips({label, options, value, onChange}) {
  return (
    <div className="archive-chips" role="group" aria-label={label}>
      {options.map(([id, text]) => (
        <button type="button" key={id || 'all'} aria-pressed={value === id} onClick={() => onChange(id)}>
          {text}
        </button>
      ))}
    </div>
  )
}

export function ArchiveSearch({label, placeholder, value, onChange}) {
  return (
    <label className="archive-search">
      <Search size={15} aria-hidden="true" />
      <input
        type="search"
        aria-label={label}
        placeholder={placeholder}
        value={value}
        onChange={event => onChange(event.target.value)}
      />
    </label>
  )
}

export function ArchiveToast({toast}) {
  return (
    <div className="archive-toast-slot" aria-live="polite">
      {toast && (
        <p className="archive-toast" key={toast.at}>
          <Check size={15} aria-hidden="true" /> {toast.text}
        </p>
      )}
    </div>
  )
}

// Grade de cartões com ícone. Um clique abre o cartão com os detalhes; o + adiciona direto.
export function CatalogGrid({entries, empty, label}) {
  const [open, setOpen] = useState(null)
  if (!entries.length) return <p className="archive-empty">{empty}</p>
  return (
    <ul className="archive-grid" aria-label={label}>
      {entries.map(entry => {
        const expanded = open === entry.id
        return (
          <li
            key={entry.id}
            className={`archive-card${expanded ? ' is-open' : ''}${entry.owned ? ' is-owned' : ''}`}
            data-tint={entry.tint || undefined}
          >
            <button
              type="button"
              className="archive-card-face"
              aria-expanded={expanded}
              onClick={() => setOpen(expanded ? null : entry.id)}
            >
              <span className="archive-card-glyph">{entry.glyph}</span>
              <span className="archive-card-text">
                <strong>{entry.name}</strong>
                {entry.meta && <small>{entry.meta}</small>}
              </span>
              {entry.owned > 0 && (
                <span className="archive-card-owned" title="Já está na ficha">
                  <Check size={11} aria-hidden="true" />
                  {entry.owned > 1 ? entry.owned : ''}
                </span>
              )}
            </button>
            {entry.quickAdd && (
              <button
                type="button"
                className="archive-card-quick"
                aria-label={`Adicionar ${entry.name}`}
                title="Adicionar à ficha"
                disabled={entry.busy}
                onClick={entry.quickAdd}
              >
                <Plus size={16} aria-hidden="true" />
              </button>
            )}
            {expanded && <div className="archive-card-body">{entry.body()}</div>}
          </li>
        )
      })}
    </ul>
  )
}
