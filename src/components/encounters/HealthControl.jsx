import {useState} from 'react'
import {readAmount} from '../../lib/table-board.js'
import './health-control.css'

// Vida em um toque: −5, −1, +1 e +5, ou digite o valor. Enter tira o que foi digitado; com "+", cura.
export default function HealthControl({name, health}) {
  const [text, setText] = useState(''),
    [problem, setProblem] = useState('')
  const {current, max, change, error, retry} = health
  const ready = Boolean(change) && !error && (Number.isFinite(current) || Number.isFinite(max))
  const typed = readAmount(text)
  function apply(delta) {
    setProblem('')
    try {
      change(delta)
      setText('')
    } catch (cause) {
      setProblem(cause.message)
    }
  }
  const step = delta => (
    <button
      type="button"
      key={delta}
      disabled={!ready}
      aria-label={`${delta < 0 ? 'Tirar' : 'Curar'} ${Math.abs(delta)} PV de ${name}`}
      onClick={() => apply(delta)}
    >
      {delta < 0 ? '−' : '+'}
      {Math.abs(delta)}
    </button>
  )
  return (
    <div className="health-control" data-typed={typed ? true : undefined}>
      {typed ? (
        <button type="button" className="is-damage" disabled={!ready} onClick={() => apply(-typed.amount)}>
          Tirar {typed.amount}
        </button>
      ) : (
        [step(-5), step(-1)]
      )}
      <input
        type="text"
        inputMode="numeric"
        maxLength={8}
        aria-label={`Dano em ${name}: digite o valor e aperte Enter; com + na frente, cura`}
        title="Digite o dano e aperte Enter. Com + na frente, cura."
        placeholder="Dano"
        disabled={!ready}
        value={text}
        onChange={event => setText(event.target.value)}
        onKeyDown={event => {
          if (event.key === 'Enter') {
            event.preventDefault()
            if (typed) apply(typed.heals ? typed.amount : -typed.amount)
          }
          if (event.key === 'Escape' && text) {
            event.preventDefault()
            event.stopPropagation()
            setText('')
          }
        }}
      />
      {typed ? (
        <button type="button" className="is-heal" disabled={!ready} onClick={() => apply(typed.amount)}>
          Curar {typed.amount}
        </button>
      ) : (
        [step(1), step(5)]
      )}
      {!Number.isFinite(current) && !Number.isFinite(max) && !error && (
        <p>Sem vida definida. Abra a ficha para preencher.</p>
      )}
      {(error || problem) && (
        <p role="alert">
          {error || problem}
          {retry && (
            <button type="button" onClick={retry}>
              Tentar de novo
            </button>
          )}
        </p>
      )}
    </div>
  )
}
