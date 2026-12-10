import {useMemo, useState} from 'react'
import {filterOfficialRituals, ritualClaimBlockReason, ritualClaimWarning} from '../../domain/rules/official-ritual.js'
import RitualCard, {RitualFilters} from './RitualCard.jsx'
import {ritualCardData} from './ritual-card-data.js'

export default function OfficialRitualCatalog({rows, sheet, instances, editable, busy, roll, onClaim, onManual}) {
  const [filters, setFilters] = useState({element: 'Todos', circle: 0, search: ''}),
    [choices, setChoices] = useState({})
  const visible = useMemo(() => filterOfficialRituals(rows, filters), [rows, filters])
  const cards = useMemo(() => new Map(rows.map(row => [row.id, ritualCardData({...row, record: row.data})])), [rows])
  return (
    <div className="official-ritual-catalog">
      <RitualFilters
        filters={filters}
        onChange={(key, value) => setFilters(current => ({...current, [key]: value}))}
        label="Buscar ritual oficial"
        count={visible.length}
      />
      {!visible.length && <p className="hint">Nenhum ritual encontrado.</p>}
      <div className="ritual-card-list">
        {visible.map(row => {
          const ritual = row.data,
            reason = ritualClaimBlockReason(row, sheet, instances),
            warning = reason ? '' : ritualClaimWarning(row, sheet)
          return (
            <RitualCard ritual={cards.get(row.id)} key={row.id} roll={roll} reference={{ritual_id: row.id}}>
              <div className="ritual-card-actions">
                {row.element === 'Varia' && (
                  <label>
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
                {(reason || warning) && <p className="hint">{reason || `Aviso: ${warning}`}</p>}
                {editable && (
                  <div className="btn-row">
                    <button
                      type="button"
                      className="btn btn-outline"
                      disabled={busy || Boolean(reason) || (row.element === 'Varia' && !choices[row.id])}
                      onClick={() => onClaim(row, row.element === 'Varia' ? choices[row.id] : row.element)}
                    >
                      Aprender ritual
                    </button>
                    <button
                      type="button"
                      className="btn btn-outline"
                      disabled={busy || (row.element === 'Varia' && !choices[row.id])}
                      onClick={() => onManual(row, row.element === 'Varia' ? choices[row.id] : row.element)}
                    >
                      Adicionar manualmente
                    </button>
                  </div>
                )}
              </div>
            </RitualCard>
          )
        })}
      </div>
    </div>
  )
}
