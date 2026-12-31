import {useState} from 'react'
import {ConditionMarks} from '../encounters/EncounterUI'
import useSessionSheetWriter from '../character/useSessionSheetWriter.js'
import {instanceNumber, instanceWriterOptions} from './creature-writer-options.js'

export default function CreatureInstanceResources({instance, onSave}) {
  const [draft, setDraft] = useState(null),
    [error, setError] = useState('')
  const [writer, view] = useSessionSheetWriter(
    ['encounter_creature', instance.participant_id],
    instanceWriterOptions(instance, onSave)
  )
  const form = draft ?? view.draft
  function save() {
    const current = instanceNumber(form.current),
      max = instanceNumber(form.max)
    const conditions = form.conditions
      .split('\n')
      .map(label => label.trim())
      .filter(Boolean)
    if (
      [current, max].some(value => value !== null && (!Number.isInteger(value) || value < 0 || value > 1000000)) ||
      (current !== null && max !== null && current > max) ||
      conditions.length > 100 ||
      conditions.some(label => label.length > 120)
    ) {
      setError('Confira os limites de PV e use uma linha por condição, com até 120 caracteres.')
      return
    }
    if (draft.revision !== writer.base.revision) {
      setError('Os recursos mudaram em outra sessão. Confira os valores antes de editar novamente.')
      return
    }
    writer.edit(
      next =>
        Object.assign(next, {
          current: current == null ? '' : String(current),
          max: max == null ? '' : String(max),
          conditions: conditions.join('\n'),
        }),
      {immediate: true}
    )
    setDraft(null)
    setError('')
  }
  function change(key, value) {
    setDraft(previous => ({...view.draft, revision: writer.base.revision, ...previous, [key]: value}))
  }
  return (
    <section className="creature-instance" aria-label="Recursos da instância">
      <div className="creature-hp">
        <span>
          PV {view.draft.current || '—'} / {view.draft.max || '—'}
        </span>
        {[-5, -1, 1, 5].map(delta => (
          <button
            type="button"
            key={delta}
            disabled={Boolean(draft) || Boolean(view.error) || view.draft.current === '' || view.draft.max === ''}
            aria-label={`${delta > 0 ? 'Adicionar' : 'Remover'} ${Math.abs(delta)} PV`}
            onClick={() => {
              writer.edit(
                next => {
                  next.current = String(Math.max(0, Math.min(Number(next.max), Number(next.current) + delta)))
                },
                {immediate: true}
              )
            }}
          >
            {delta > 0 ? '+' : ''}
            {delta}
          </button>
        ))}
      </div>
      <ConditionMarks conditions={instance.conditions} />
      <details>
        <summary>Editar PV e condições da instância</summary>
        <div className="creature-form-grid">
          <label>
            PV atual
            <input
              className="form-control"
              type="number"
              min="0"
              max="1000000"
              step="1"
              value={form.current}
              onChange={event => change('current', event.target.value)}
            />
          </label>
          <label>
            PV máximo
            <input
              className="form-control"
              type="number"
              min="0"
              max="1000000"
              step="1"
              value={form.max}
              onChange={event => change('max', event.target.value)}
            />
          </label>
        </div>
        <label>
          Condições ativas (uma por linha)
          <textarea
            className="form-control"
            rows={3}
            value={form.conditions}
            onChange={event => change('conditions', event.target.value)}
          />
        </label>
        <div className="btn-row">
          <button
            type="button"
            className="btn btn-outline"
            disabled={!draft}
            onClick={() => {
              setDraft(null)
              setError('')
            }}
          >
            Descartar alterações
          </button>
          <button type="button" className="btn btn-accent" disabled={!draft || Boolean(view.error)} onClick={save}>
            Salvar recursos
          </button>
        </div>
      </details>
      {(error || view.error) && (
        <p className="notice notice-error" role="alert">
          {view.error || error}
          {view.error && !view.conflict && (
            <button type="button" className="btn btn-outline" onClick={() => writer.retry()}>
              Tentar novamente
            </button>
          )}
        </p>
      )}
    </section>
  )
}
