import {useState} from 'react'
import {X} from 'lucide-react'
import {BANDS, blockShort} from '../../../domain/sheet-layout/blocks.js'
import {CONTEXTS, resolveVariant} from '../../../domain/sheet-layout/document.js'
import {byPosition, nodeBlocks} from '../../../domain/sheet-layout/grid.js'
import {ORIGINAL, PRESETS} from '../../../domain/sheet-layout/presets.js'
import {errorMessage} from '../../../lib/utils.js'
import {Modal} from '../../UI.jsx'
import {LayoutConflict} from './useSheetLayout.js'
import './layout-editor.css'

// Miniatura: só retângulos, a partir das posições. Nenhum bloco da ficha é montado.
export function LayoutThumb({layout, band = 'wide', named = false}) {
  const {nodes, cols} = resolveVariant(layout, band)
  const rows = Math.max(6, ...nodes.map(node => node.y + node.h))
  const unit = 12 / cols
  return (
    <svg
      className="layout-thumb"
      viewBox={`0 0 120 ${rows * 6}`}
      preserveAspectRatio="xMidYMin meet"
      aria-hidden="true"
    >
      {[...nodes].sort(byPosition).map(node => {
        const ids = nodeBlocks(node),
          x = node.x * unit * 10 + 0.8,
          y = node.y * 6 + 0.8,
          w = node.w * unit * 10 - 1.6,
          h = node.h * 6 - 1.6
        return (
          <g key={node.id}>
            <rect className="layout-thumb-box" x={x} y={y} width={w} height={h} rx="1.4" />
            {ids.length > 1 &&
              ids.map((id, index) => (
                <rect
                  key={id}
                  className={id === node.initial ? 'layout-thumb-tab is-first' : 'layout-thumb-tab'}
                  x={x + (w / ids.length) * index + 0.6}
                  y={y + 0.8}
                  width={w / ids.length - 1.2}
                  height="1.4"
                />
              ))}
            {named && (
              <text x={x + 1.8} y={y + 6}>
                {ids
                  .map(blockShort)
                  .join(' / ')
                  .slice(0, Math.floor(w / 1.75))}
              </text>
            )}
          </g>
        )
      })}
    </svg>
  )
}

const refOf = {original: 'original', preset: id => `preset:${id}`, layout: id => `layout:${id}`}

export default function LayoutGallery({control}) {
  const {prefs, active, context, width, band} = control
  const [selected, setSelected] = useState(active.ref)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState(null)
  const [renaming, setRenaming] = useState(null)

  const options = [
    {ref: refOf.original, name: 'Ficha original', summary: 'A ficha do MESA como sempre foi.', layout: ORIGINAL},
    ...PRESETS.map(layout => ({ref: refOf.preset(layout.id), name: layout.name, summary: layout.summary, layout})),
    ...prefs.entries.map(entry => ({
      ref: refOf.layout(entry.id),
      name: entry.name,
      own: true,
      id: entry.id,
      layout: entry.layout,
      summary: entry.layout
        ? 'Layout seu, desta ficha.'
        : entry.status === 'future'
          ? 'Salvo por uma versão mais nova do MESA. Continua guardado.'
          : 'Não pôde ser lido. Continua guardado.',
    })),
  ]
  const choice = options.find(option => option.ref === selected) ?? options[0]

  async function run(work, done) {
    if (busy) return
    setBusy(true)
    setMessage(null)
    try {
      await work()
      if (typeof done === 'string') setMessage({text: done})
      else done?.()
    } catch (cause) {
      const conflict = cause instanceof LayoutConflict
      if (conflict) await control.reload().catch(() => {})
      setMessage({
        error: true,
        text: conflict
          ? 'Seus layouts mudaram em outra aba. A lista foi atualizada; confira e tente de novo.'
          : `Não foi salvo. ${errorMessage(cause)}`,
      })
    } finally {
      setBusy(false)
    }
  }
  const card = option => (
    <li key={option.ref}>
      <button
        type="button"
        className="layout-card"
        aria-pressed={choice.ref === option.ref}
        onClick={() => {
          setSelected(option.ref)
          setRenaming(null)
        }}
      >
        {option.layout ? <LayoutThumb layout={option.layout} /> : <span className="layout-thumb is-missing">?</span>}
        <span className="layout-card-name">{option.name}</span>
        {active.ref === option.ref && <span className="layout-badge">Em uso</span>}
      </button>
    </li>
  )

  return (
    <Modal className="layout-gallery-overlay" ariaLabel="Trocar layout da ficha" onClose={control.closeGallery}>
      <div className="layout-gallery" onKeyDown={event => event.stopPropagation()}>
        <header className="layout-gallery-head">
          <div>
            <h2>Trocar layout</h2>
            <p>
              {CONTEXTS[context]} · {width} px, faixa {BANDS[band].label.toLowerCase()}
              {active.inherited && ' · herdando da ficha completa'}
            </p>
          </div>
          <button type="button" className="layout-tool" aria-label="Fechar" onClick={control.closeGallery}>
            <X size={18} />
          </button>
        </header>
        {(message || control.problem || control.unreadable || control.failed) && (
          <p className={`notice ${message && !message.error ? '' : 'notice-error'}`} role="status">
            {message?.text ||
              control.unreadable ||
              control.problem ||
              'Seus layouts não carregaram. Os modelos prontos continuam abertos para ver.'}
            {control.failed && (
              <button type="button" className="btn btn-outline" onClick={control.retry}>
                Tentar novamente
              </button>
            )}
          </p>
        )}
        <div className="layout-gallery-body">
          <div className="layout-gallery-list">
            <h3>Prontos</h3>
            <ul>{options.filter(option => !option.own).map(card)}</ul>
            <h3>Meus layouts</h3>
            {prefs.entries.length ? (
              <ul>{options.filter(option => option.own).map(card)}</ul>
            ) : (
              <p className="hint">Nenhum ainda. Personalize um modelo ou comece do zero.</p>
            )}
          </div>
          <section className="layout-gallery-preview" aria-label={`Prévia de ${choice.name}`}>
            {choice.layout ? (
              <LayoutThumb layout={choice.layout} band={band} named />
            ) : (
              <span className="layout-thumb is-missing">Sem prévia</span>
            )}
            {renaming === null ? (
              <h3>{choice.name}</h3>
            ) : (
              <form
                className="layout-rename"
                onSubmit={event => {
                  event.preventDefault()
                  void run(
                    () => control.rename(choice.id, renaming),
                    () => setRenaming(null)
                  )
                }}
              >
                <label>
                  Nome do layout
                  <input
                    className="form-control"
                    autoFocus
                    maxLength={60}
                    value={renaming}
                    onChange={event => setRenaming(event.target.value)}
                  />
                </label>
                <button type="submit" className="btn btn-outline" disabled={busy || !renaming.trim()}>
                  Salvar nome
                </button>
              </form>
            )}
            <p>{choice.summary}</p>
            <div className="layout-gallery-actions">
              <button
                type="button"
                className="btn btn-accent"
                disabled={busy || !choice.layout || (active.ref === choice.ref && !active.inherited)}
                onClick={() => run(() => control.use(choice.ref), control.closeGallery)}
              >
                {active.ref === choice.ref && !active.inherited ? 'Em uso' : 'Usar layout'}
              </button>
              <button
                type="button"
                className="btn btn-outline"
                disabled={busy || !choice.layout}
                onClick={() => control.edit(choice.layout)}
              >
                Personalizar
              </button>
              {choice.own && choice.layout && (
                <>
                  <button
                    type="button"
                    className="btn btn-outline"
                    disabled={busy}
                    onClick={() => run(() => control.duplicate(choice.id), 'Cópia criada em Meus layouts.')}
                  >
                    Duplicar
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline"
                    disabled={busy}
                    onClick={() => setRenaming(choice.name)}
                  >
                    Renomear
                  </button>
                </>
              )}
              {choice.own && (
                <button
                  type="button"
                  className="btn btn-danger-outline"
                  disabled={busy}
                  onClick={() => {
                    if (!window.confirm(`Excluir o layout "${choice.name}"? Os dados do personagem não mudam.`)) return
                    void run(() => control.remove(choice.id), 'Layout excluído.')
                    setSelected('original')
                  }}
                >
                  Excluir
                </button>
              )}
            </div>
          </section>
        </div>
        <footer className="layout-gallery-foot">
          <button type="button" className="btn btn-outline" onClick={() => control.editActive()}>
            Editar atual
          </button>
          <button type="button" className="btn btn-outline" onClick={control.editBlank}>
            Começar do zero
          </button>
          {context === 'window' && !active.inherited && (
            <button
              type="button"
              className="btn btn-outline"
              disabled={busy}
              onClick={() => run(() => control.use('inherit'), control.closeGallery)}
            >
              Voltar a herdar da ficha completa
            </button>
          )}
        </footer>
      </div>
    </Modal>
  )
}
