import {ChevronDown, ChevronUp, Trash2} from 'lucide-react'
import {Field} from './Fields.jsx'

export function Timeline({item, disabled, save}) {
  const events = item.data.events ?? []
  const set = next => save({events: next.length ? next : null})
  const edit = (n, patch) => set(events.map((event, i) => (i === n ? {...event, ...patch} : event)))
  const move = (n, by) => {
    const next = [...events]
    next.splice(n + by, 0, next.splice(n, 1)[0])
    set(next)
  }
  return (
    <section className="mural-near">
      <Field
        label="Título da linha"
        value={item.data.title}
        limit={120}
        disabled={disabled}
        onSave={title => save({title: title || null})}
      />
      <h3>Acontecimentos</h3>
      {events.map((event, n) => (
        <div className="mural-event" key={n}>
          <Field label="Quando" value={event.when} limit={40} disabled={disabled} onSave={when => edit(n, {when})} />
          <Field label="O quê" value={event.text} limit={200} disabled={disabled} onSave={text => edit(n, {text})} />
          <div className="mural-row">
            <button
              className="mural-icon"
              aria-label="Mover para antes"
              disabled={disabled || !n}
              onClick={() => move(n, -1)}
            >
              <ChevronUp aria-hidden="true" />
            </button>
            <button
              className="mural-icon"
              aria-label="Mover para depois"
              disabled={disabled || n === events.length - 1}
              onClick={() => move(n, 1)}
            >
              <ChevronDown aria-hidden="true" />
            </button>
            <button
              className="mural-icon"
              aria-label="Apagar acontecimento"
              disabled={disabled}
              onClick={() => set(events.filter((_, i) => i !== n))}
            >
              <Trash2 aria-hidden="true" />
            </button>
          </div>
        </div>
      ))}
      {events.length < 30 && (
        <button className="mural-button" disabled={disabled} onClick={() => set([...events, {when: '', text: ''}])}>
          Acrescentar acontecimento
        </button>
      )}
    </section>
  )
}
