import {useState} from 'react'
import {ChevronDown, Search} from 'lucide-react'
import ContentGlyph from './ContentGlyph.jsx'
import {ElementTag} from '../UI.jsx'
import DiceGlyph from './DiceGlyph.jsx'
import {RITUAL_ELEMENTS} from './ritual-card-data.js'

function DiceChips({dice, version, ritual, roll, reference}) {
  return (
    dice.length > 0 && (
      <span className="ritual-dice">
        {dice.map(die => {
          const selectedVersion = version ?? die.version
          const face = (
            <>
              <DiceGlyph sides={die.sides} size={16} />
              <span>{die.label}</span>
            </>
          )
          if (!roll)
            return (
              <span className="ritual-dice-chip" key={die.label}>
                {face}
              </span>
            )
          const label = `Rolar ${die.label} · ${ritual.name} · ${selectedVersion.name}${roll.visibility === 'master' ? ' · oculta' : ''}`
          return (
            <button
              className="ritual-dice-chip"
              type="button"
              key={die.label}
              disabled={roll.busy}
              aria-label={label}
              title={label}
              onClick={() => roll.start(reference, ritual, selectedVersion, die.label)}
            >
              {face}
            </button>
          )
        })}
      </span>
    )
  )
}

export function RitualFilters({filters, onChange, label, includeReality = false, count}) {
  return (
    <div className="ritual-filters">
      <label className="ritual-search">
        <Search size={16} aria-hidden="true" />
        <input
          type="search"
          placeholder="Buscar pelo nome"
          aria-label={label}
          value={filters.search}
          onChange={event => onChange('search', event.target.value)}
        />
      </label>
      <div className="ritual-filter-options">
        <label>
          Elemento
          <select value={filters.element} onChange={event => onChange('element', event.target.value)}>
            <option value="Todos">Todos</option>
            {[...RITUAL_ELEMENTS, ...(includeReality ? ['Realidade'] : [])].map(value => (
              <option value={value} key={value}>
                {value === 'Varia' ? 'Variável' : value}
              </option>
            ))}
          </select>
        </label>
        <label>
          Círculo
          <select value={filters.circle} onChange={event => onChange('circle', Number(event.target.value))}>
            <option value={0}>Todos</option>
            {[1, 2, 3, 4].map(value => (
              <option key={value} value={value}>
                {value}º
              </option>
            ))}
          </select>
        </label>
      </div>
      <small className="ritual-result-count" aria-live="polite">
        {count} {count === 1 ? 'ritual' : 'rituais'}
      </small>
    </div>
  )
}

export function RitualContent({ritual, roll, reference}) {
  return (
    <>
      {ritual.personalDescription && <p className="ritual-description">{ritual.personalDescription}</p>}
      {ritual.element === 'varia' && ritual.elements.length > 0 && (
        <p className="ritual-element-options">{ritual.elements.join(' · ')}</p>
      )}
      {ritual.details.length > 0 && (
        <dl className="ritual-facts">
          {ritual.details.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      )}
      <div className="ritual-versions">
        {ritual.versions.map(version => (
          <section className="ritual-version" key={version.id}>
            <header className="ritual-version-header">
              <h4>{version.name}</h4>
              {version.cost != null && (
                <span>
                  {version.extra ? '+' : ''}
                  {version.cost} PE
                </span>
              )}
            </header>
            {version.description && <p>{version.description}</p>}
            <DiceChips dice={version.dice} version={version} ritual={ritual} roll={roll} reference={reference} />
            {(version.circle || version.affinity) && (
              <p className="ritual-version-requirements">
                {[version.circle && `Círculo mínimo ${version.circle}º`, version.affinity && 'Requer afinidade']
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            )}
          </section>
        ))}
      </div>
      {ritual.partial && <p className="notice">Descrição parcial no catálogo.</p>}
      {ritual.notes.map((note, index) => (
        <p className="hint" key={index}>
          {note}
        </p>
      ))}
    </>
  )
}

export default function RitualCard({ritual, children, dirty = false, roll, reference}) {
  const [visited, setVisited] = useState(false)
  const preview = new Map()
  for (const version of ritual.versions)
    for (const die of version.dice) {
      if (!preview.has(die.label)) preview.set(die.label, {...die, version})
    }
  const dice = [...preview.values()]
  const label = ritual.elementLabel
  return (
    <article
      className={`ritual-card element-${ritual.element || 'neutral'}${dice.length ? ' has-preview' : ''}`}
      data-unsaved-content={dirty ? 'true' : undefined}
    >
      <details
        className="ritual-card-disclosure"
        onToggle={event => {
          if (event.currentTarget.open && !visited) setVisited(true)
        }}
      >
        <summary className="ritual-card-summary">
          <span className="ritual-card-mark">
            <ContentGlyph snapshot={{type: 'ritual'}} element={ritual.element} size={18} />
          </span>
          <span className="ritual-card-heading">
            <strong>{ritual.name}</strong>
            <span className="ritual-card-meta">
              {label ? (
                <span className="ritual-element-label">{label}</span>
              ) : (
                ritual.element && <ElementTag element={ritual.element} />
              )}
              {ritual.circle > 0 && <span>{ritual.circle}º círculo</span>}
            </span>
          </span>
          <ChevronDown className="ritual-card-chevron" size={17} aria-hidden="true" />
        </summary>
        {visited && (
          <div className="ritual-card-body">
            <RitualContent ritual={ritual} roll={roll} reference={reference} />
            {children}
          </div>
        )}
      </details>
      {dice.length > 0 && (
        <div className="ritual-card-preview">
          <DiceChips dice={dice.slice(0, 3)} ritual={ritual} roll={roll} reference={reference} />
          {dice.length > 3 && <small aria-label={`Mais ${dice.length - 3} expressões`}>+${dice.length - 3}</small>}
        </div>
      )}
    </article>
  )
}
