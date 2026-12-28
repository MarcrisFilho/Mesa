import {useEffect, useRef, useState} from 'react'
import {ChevronDown, ChevronUp, ListOrdered, Pencil} from 'lucide-react'
import {orderInitiatives} from '../../lib/encounters.js'
import {errorMessage} from '../../lib/utils'
import {ConditionMarks, EncounterPortrait, EncounterWindow, TeamMark} from './EncounterUI'

const valid = value =>
  typeof value === 'string' &&
  value.trim() !== '' &&
  Number.isFinite(Number(value)) &&
  Number(value) >= -1000001 &&
  Number(value) <= 1001000

export default function EncounterInitiatives({
  encounter,
  participants,
  images,
  mediaScope,
  front,
  onFocus,
  onClose,
  onSave,
  startEditing = false,
}) {
  const waiting = encounter.status === 'waiting'
  const [editing, setEditing] = useState(startEditing),
    [inputs, setInputs] = useState({}),
    [preferred, setPreferred] = useState([])
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const pending = useRef(null),
    latest = useRef({}),
    saved = useRef({})
  const allowEdit = waiting || editing
  const values = {}
  for (const item of participants) {
    const raw = inputs[item.id]
    if (raw !== undefined) values[item.id] = valid(raw) ? Number(raw) : null
  }
  const ordered = orderInitiatives(participants, values, preferred)
  const total = item => (Object.hasOwn(values, item.id) ? values[item.id] : item.initiative_total)
  const complete = ordered.every(item => total(item) != null)
  latest.current = {waiting, ordered, values, onSave}

  async function persist(finish = false) {
    while (pending.current) await pending.current
    const {waiting, ordered, values, onSave} = latest.current
    const changes = Object.fromEntries(
      ordered
        .filter(
          item =>
            values[item.id] != null &&
            (item.kind === 'player_character' || !waiting) &&
            values[item.id] !== Number(saved.current[item.id] ?? item.initiative_total ?? NaN)
        )
        .map(item => [item.id, values[item.id]])
    )
    if (!finish && !Object.keys(changes).length) return true
    setBusy(true)
    setError('')
    const request = onSave(changes, finish ? ordered.map(item => item.id) : null, finish)
      .then(() => {
        Object.assign(saved.current, changes)
        setInputs(previous =>
          Object.fromEntries(Object.entries(previous).filter(([id, raw]) => !valid(raw) || changes[id] !== Number(raw)))
        )
        if (finish) {
          setInputs({})
          setPreferred([])
          setEditing(false)
        }
        return true
      })
      .catch(cause => {
        setError(errorMessage(cause))
        return false
      })
      .finally(() => {
        pending.current = null
        setBusy(false)
      })
    pending.current = request
    return request
  }
  const persistRef = useRef(persist)
  persistRef.current = persist
  useEffect(() => {
    if (!waiting || !Object.keys(inputs).length) return
    const timer = setTimeout(() => void persistRef.current(), 450)
    return () => clearTimeout(timer)
  }, [inputs, waiting])
  const close = () => {
    if (!waiting) {
      onClose()
      return
    }
    void persist().then(ok => {
      if (ok) onClose()
    })
  }
  const move = (index, offset) => {
    const target = index + offset
    if (!ordered[target] || total(ordered[target]) == null || total(ordered[index]) !== total(ordered[target])) return
    const ids = ordered.map(item => item.id)
    ;[ids[index], ids[target]] = [ids[target], ids[index]]
    setPreferred(ids)
  }

  return (
    <EncounterWindow
      title="Ordem de iniciativa"
      description={encounter.title}
      status={encounter.status}
      icon={ListOrdered}
      front={front}
      onFocus={onFocus}
      onClose={close}
      className="encounter-order-window"
    >
      <div className="encounter-order-body">
        {waiting && (
          <p className="encounter-help">
            Digite o resultado final de cada personagem. As iniciativas automáticas já estão registradas.
          </p>
        )}
        <ol className="encounter-order-list">
          {ordered.map((item, index) => {
            const team = encounter.teams.find(team => team.id === item.team_id)
            const editValue = allowEdit && (!waiting || item.kind === 'player_character')
            const value = total(item)
            return (
              <li key={item.id}>
                <span className="encounter-order-position">{index + 1}</span>
                <EncounterPortrait
                  small
                  mediaScope={mediaScope}
                  asset={images[item.card.portrait_asset_id]}
                  kind={item.card.portrait_kind}
                />
                <div className="encounter-order-person">
                  <strong>{item.card.name}</strong>
                  {team && <TeamMark team={team} />}
                  <ConditionMarks conditions={item.card.conditions} />
                  {item.automatic_initiative && (
                    <details>
                      <summary>
                        {item.initiative_source === 'manual' ? 'Rolagem original' : 'Rolagem automática'}
                      </summary>
                      <small>
                        {item.automatic_initiative.dice
                          .map(die => (die.selected ? `[${die.value}]` : die.value))
                          .join(' · ')}{' '}
                        {item.automatic_initiative.bonus >= 0 ? '+' : '−'} {Math.abs(item.automatic_initiative.bonus)}
                        {' = '}
                        {item.automatic_initiative.total}
                      </small>
                    </details>
                  )}
                </div>
                {editValue ? (
                  <input
                    className="form-control encounter-initiative-value"
                    type="number"
                    step="any"
                    min="-1000001"
                    max="1001000"
                    inputMode="decimal"
                    aria-label={`Iniciativa de ${item.card.name}`}
                    aria-invalid={inputs[item.id] !== undefined && !valid(inputs[item.id])}
                    value={inputs[item.id] ?? item.initiative_total ?? ''}
                    onChange={event => setInputs({...inputs, [item.id]: event.target.value})}
                  />
                ) : (
                  <strong className="encounter-order-total">{value ?? '—'}</strong>
                )}
                {allowEdit &&
                  value != null &&
                  [ordered[index - 1], ordered[index + 1]].some(other => other && total(other) === value) && (
                    <div className="encounter-tie-controls">
                      <button
                        className="encounter-icon"
                        type="button"
                        title="Subir no empate"
                        aria-label={`Subir ${item.card.name} no empate`}
                        disabled={!ordered[index - 1] || total(ordered[index - 1]) !== value}
                        onClick={() => move(index, -1)}
                      >
                        <ChevronUp size={14} />
                      </button>
                      <button
                        className="encounter-icon"
                        type="button"
                        title="Descer no empate"
                        aria-label={`Descer ${item.card.name} no empate`}
                        disabled={!ordered[index + 1] || total(ordered[index + 1]) !== value}
                        onClick={() => move(index, 1)}
                      >
                        <ChevronDown size={14} />
                      </button>
                    </div>
                  )}
              </li>
            )
          })}
        </ol>
        {error && (
          <p className="notice notice-error" role="alert">
            {error}
          </p>
        )}
      </div>
      <footer className="encounter-planner-actions">
        {busy && <small role="status">Salvando…</small>}
        {waiting ? (
          <button
            className="btn btn-accent"
            type="button"
            disabled={!complete || busy}
            onClick={() => void persist(true)}
          >
            Confirmar iniciativas
          </button>
        ) : editing ? (
          <>
            <button
              type="button"
              className="btn btn-outline"
              disabled={busy}
              onClick={() => {
                setEditing(false)
                setInputs({})
                setPreferred([])
              }}
            >
              Cancelar
            </button>
            <button
              type="button"
              className="btn btn-accent"
              disabled={!complete || busy}
              onClick={() => void persist(true)}
            >
              Salvar ordem
            </button>
          </>
        ) : (
          <button type="button" className="btn btn-outline" onClick={() => setEditing(true)}>
            <Pencil size={15} /> Corrigir iniciativas
          </button>
        )}
      </footer>
    </EncounterWindow>
  )
}
