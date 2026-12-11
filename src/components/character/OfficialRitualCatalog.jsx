import {useMemo, useState} from 'react'
import {filterOfficialRituals, ritualClaimBlockReason, ritualClaimWarning} from '../../domain/rules/official-ritual.js'
import {RitualContent} from './RitualCard.jsx'
import {RITUAL_ELEMENTS, ritualCardData} from './ritual-card-data.js'
import ContentGlyph, {elementOf} from './ContentGlyph.jsx'
import {ArchiveChips, ArchiveSearch, CatalogGrid} from './ContentArchive.jsx'

export function RitualArchiveFilters({filters, onChange, label, includeReality = false}) {
  return (
    <div className="archive-tools">
      <ArchiveChips
        label="Elemento"
        value={filters.element}
        options={[
          ['Todos', 'Todos'],
          ...[...RITUAL_ELEMENTS, ...(includeReality ? ['Realidade'] : [])].map(value => [
            value,
            value === 'Varia' ? 'Variável' : value,
          ]),
        ]}
        onChange={value => onChange('element', value)}
      />
      <div className="archive-tools-row">
        <ArchiveChips
          label="Círculo"
          value={filters.circle}
          options={[
            [0, 'Todos os círculos'],
            [1, '1º'],
            [2, '2º'],
            [3, '3º'],
            [4, '4º'],
          ]}
          onChange={value => onChange('circle', value)}
        />
        <ArchiveSearch
          label={label}
          placeholder="Buscar ritual"
          value={filters.search}
          onChange={value => onChange('search', value)}
        />
      </div>
    </div>
  )
}

export default function OfficialRitualCatalog({rows, sheet, instances, editable, busy, roll, onClaim, onManual}) {
  const [filters, setFilters] = useState({element: 'Todos', circle: 0, search: ''}),
    [choices, setChoices] = useState({})
  const visible = useMemo(() => filterOfficialRituals(rows, filters), [rows, filters])
  const cards = useMemo(() => new Map(rows.map(row => [row.id, ritualCardData({...row, record: row.data})])), [rows])
  const entries = visible.map(row => {
    const ritual = row.data,
      card = cards.get(row.id),
      reason = ritualClaimBlockReason(row, sheet, instances),
      warning = reason ? '' : ritualClaimWarning(row, sheet),
      variable = row.element === 'Varia',
      element = variable ? choices[row.id] : row.element
    return {
      id: row.id,
      name: row.name,
      meta: [row.circle && `${row.circle}º círculo`, variable ? 'Variável' : row.element].filter(Boolean).join(' · '),
      tint: elementOf(row.element),
      owned: reason === 'Ritual já conhecido nesta ficha.' ? 1 : 0,
      busy,
      glyph: <ContentGlyph snapshot={{type: 'ritual'}} element={row.element} size={24} />,
      quickAdd: editable && !reason && !variable ? () => onClaim(row, row.element) : null,
      body: () => (
        <div className="archive-ritual">
          <RitualContent ritual={card} roll={roll} reference={{ritual_id: row.id}} />
          {variable && (
            <label className="archive-choices">
              Elemento escolhido
              <select
                value={choices[row.id] ?? ''}
                onChange={event => setChoices(current => ({...current, [row.id]: event.target.value}))}
              >
                <option value="">Selecione</option>
                {ritual.elementos.map(value => (
                  <option key={value}>{value}</option>
                ))}
              </select>
            </label>
          )}
          {(reason || warning) && <p className="archive-note">{reason || `Aviso: ${warning}`}</p>}
          {editable && (
            <div className="archive-actions">
              <button
                type="button"
                className="kit-btn kit-btn-primary"
                disabled={busy || Boolean(reason) || !element}
                onClick={() => onClaim(row, element)}
              >
                Aprender ritual
              </button>
              <button
                type="button"
                className="kit-btn"
                disabled={busy || !element}
                onClick={() => onManual(row, element)}
              >
                Adicionar manualmente
              </button>
            </div>
          )}
        </div>
      ),
    }
  })
  return (
    <div className="official-ritual-catalog archive-pane">
      <RitualArchiveFilters
        filters={filters}
        onChange={(key, value) => setFilters(current => ({...current, [key]: value}))}
        label="Buscar ritual oficial"
      />
      <CatalogGrid label="Rituais do catálogo" entries={entries} empty="Nenhum ritual encontrado." />
    </div>
  )
}
