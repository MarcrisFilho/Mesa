import {useEffect, useRef, useState} from 'react'
import {flushSync} from 'react-dom'
import {parseDiceExpression} from '../../domain/dice/engine.js'
import {RollDetail} from './RollFeedback.jsx'
import DiceGlyph from './DiceGlyph.jsx'
import {beginRollTrace} from '../../lib/roll-latency.js'
import {useRollHistory} from '../../lib/use-roll-history.js'
import {useDiceVisibility} from '../../lib/use-dice-visibility.js'

function NumberStepper({label, value, min, max, onChange}) {
  const number = Number(value)
  return (
    <div className="tt-stepper-field">
      <label>{label}</label>
      <div className="tt-stepper">
        <button
          type="button"
          aria-label={`Diminuir ${label.toLowerCase()}`}
          disabled={!Number.isFinite(number) || number <= min}
          onClick={() => onChange(String(number - 1))}
        >
          −
        </button>
        <input
          aria-label={label}
          inputMode="numeric"
          type="number"
          min={min}
          max={max}
          step="1"
          value={value}
          onChange={event => onChange(event.target.value)}
        />
        <button
          type="button"
          aria-label={`Aumentar ${label.toLowerCase()}`}
          disabled={!Number.isFinite(number) || number >= max}
          onClick={() => onChange(String(number + 1))}
        >
          +
        </button>
      </div>
    </div>
  )
}

export default function DicePanel({
  client,
  campaignId,
  master = false,
  open,
  onClose,
  onRoll,
  tabletop = false,
  inline = false,
}) {
  const [sides, setSides] = useState(20),
    [quantity, setQuantity] = useState(1),
    [modifier, setModifier] = useState('0'),
    [advanced, setAdvanced] = useState(false),
    [advancedExpression, setAdvancedExpression] = useState('1d20')
  const [visibility, setVisibility] = useDiceVisibility(client, campaignId, master)
  const expression = advanced
    ? advancedExpression
    : `${quantity}d${sides}${Number(modifier) > 0 ? `+${modifier}` : Number(modifier) < 0 ? String(modifier) : ''}`
  const [result, setResult] = useState(null),
    [loading, setLoading] = useState(false),
    [rollError, setError] = useState('')
  const {
    rows: history,
    error: historyError,
    refresh,
    record,
  } = useRollHistory(client, {campaignId, master, enabled: open !== false})
  const error = rollError || historyError,
    command = useRef(null)
  useEffect(() => {
    command.current = null
  }, [visibility])
  const valid = (() => {
    try {
      return (
        (advanced ||
          (Number.isInteger(Number(quantity)) &&
            Number(quantity) >= 1 &&
            Number(quantity) <= 100 &&
            Number.isInteger(Number(modifier)) &&
            Math.abs(Number(modifier)) <= 1_000_000)) &&
        parseDiceExpression(expression).length > 0
      )
    } catch {
      return false
    }
  })()
  async function roll() {
    if (!valid || loading) return
    command.current ??= crypto.randomUUID()
    const trace = beginRollTrace(command.current)
    flushSync(() => {
      setLoading(true)
      setError('')
      onRoll?.({pending: true, name: 'Rolagem manual', type: 'manual'})
    })
    trace.visual()
    try {
      trace.request()
      const {
        data,
        error: invokeError,
        response,
      } = await client.functions.invoke('dice-roll', {
        body: {
          command_id: command.current,
          type: 'manual',
          expression,
          visibility,
          campaign_id: campaignId ?? undefined,
        },
      })
      trace.confirmed(response)
      if (invokeError) throw invokeError
      if (!data?.result) throw Error('Resultado não confirmado. Consulte o histórico antes de repetir.')
      command.current = null
      flushSync(() => {
        setResult(data)
        record(data)
        onRoll?.({roll: data})
      })
      trace.rendered()
    } catch (cause) {
      const message = cause.message || 'Resultado não confirmado. Consulte o histórico antes de repetir.'
      setError(message)
      onRoll?.({error: message})
    } finally {
      setLoading(false)
    }
  }
  if (tabletop)
    return (
      <div className="tt-dice-panel">
        <h2>Rolar dados</h2>
        <div className="tt-dice-grid" role="group" aria-label="Tipo de dado">
          {[4, 6, 8, 10, 12, 20, 100].map(value => (
            <button
              type="button"
              key={value}
              className={'tt-die-choice' + (sides === value ? ' is-selected' : '')}
              aria-pressed={sides === value}
              onClick={() => {
                command.current = null
                setSides(value)
              }}
            >
              <DiceGlyph sides={value} selected={sides === value} />
              <span>D{value}</span>
            </button>
          ))}
        </div>
        <div className="tt-stepper-row">
          <NumberStepper
            label="Quantidade"
            value={quantity}
            min={1}
            max={100}
            onChange={value => {
              command.current = null
              setQuantity(value)
            }}
          />
          <NumberStepper
            label="Modificador"
            value={modifier}
            min={-1000000}
            max={1000000}
            onChange={value => {
              command.current = null
              setModifier(value)
            }}
          />
        </div>
        <output className="tt-dice-expression">{expression.replace(/([+-])/g, ' $1 ')}</output>
        <button type="button" className="tt-roll-button" disabled={!valid || loading} onClick={roll}>
          ROLAR DADOS
        </button>
        <details
          className="tt-advanced"
          onToggle={event => {
            command.current = null
            setAdvanced(event.currentTarget.open)
          }}
        >
          <summary>Expressão avançada</summary>
          <label>
            Expressão
            <input
              className="form-control"
              value={advancedExpression}
              maxLength={120}
              onChange={event => {
                command.current = null
                setAdvancedExpression(event.target.value)
              }}
              aria-invalid={advanced && !valid}
            />
          </label>
          {master && (
            <label className="tt-hidden-roll">
              <input
                type="checkbox"
                checked={visibility === 'master'}
                onChange={event => {
                  command.current = null
                  setVisibility(event.target.checked ? 'master' : 'campaign')
                }}
              />{' '}
              Rolagem oculta
            </label>
          )}
        </details>
        {error && (
          <p role="alert" className="notice notice-error">
            {error}
          </p>
        )}
        {result && !onRoll && <RollDetail roll={result} />}
        <section className="tt-roll-history">
          <h3>Últimas rolagens</h3>
          {history.length ? (
            history.map(row => (
              <details key={row.id} className="tt-roll-row">
                <summary>
                  <DiceGlyph sides={20} size={22} />
                  <span>{row.result.name}</span>
                  <strong>
                    {row.result.details?.damageRoll
                      ? `${row.result.total} / ${row.result.details.damageRoll.total}`
                      : row.result.total}
                  </strong>
                </summary>
                <RollDetail roll={row} />
              </details>
            ))
          ) : (
            <p>Nenhuma rolagem recente.</p>
          )}
        </section>
      </div>
    )
  const body = (
    <>
      <button
        type="button"
        className="btn btn-outline"
        onClick={() => {
          command.current = null
          setAdvanced(value => !value)
        }}
      >
        {advanced ? 'Dados rápidos' : 'Expressão avançada'}
      </button>
      {advanced ? (
        <label>
          Expressão
          <input
            className="form-control"
            value={advancedExpression}
            maxLength={120}
            onChange={event => {
              command.current = null
              setAdvancedExpression(event.target.value)
            }}
            aria-invalid={!valid}
          />
        </label>
      ) : (
        <>
          <div className="dice-quick" role="group" aria-label="Tipo de dado">
            {[4, 6, 8, 10, 12, 20, 100].map(value => (
              <button
                type="button"
                key={value}
                className={`dice-face ${sides === value ? 'is-selected' : ''}`}
                aria-pressed={sides === value}
                onClick={() => {
                  command.current = null
                  setSides(value)
                }}
              >
                <DiceGlyph sides={value} size={32} selected={sides === value} />
                <span>D{value}</span>
              </button>
            ))}
          </div>
          <div className="sheet-pair">
            <label>
              Quantidade
              <input
                className="form-control"
                type="number"
                min="1"
                max="100"
                step="1"
                value={quantity}
                onChange={event => {
                  command.current = null
                  setQuantity(event.target.value)
                }}
              />
            </label>
            <label>
              Modificador
              <input
                className="form-control"
                type="number"
                min="-1000000"
                max="1000000"
                step="1"
                value={modifier}
                onChange={event => {
                  command.current = null
                  setModifier(event.target.value)
                }}
              />
            </label>
          </div>
        </>
      )}
      <button type="button" className="btn btn-accent" disabled={!valid || loading} onClick={roll}>
        Rolar
      </button>
      <p className="hint">{expression}</p>
      {master && (
        <label>
          <input
            type="checkbox"
            checked={visibility === 'master'}
            onChange={event => {
              command.current = null
              setVisibility(event.target.checked ? 'master' : 'campaign')
            }}
          />{' '}
          Rolagem oculta do mestre
        </label>
      )}
      {!valid && <p className="hint">Use, por exemplo, 2d6+3 ou 1d12+1d6.</p>}
      {error && (
        <p role="alert" className="notice notice-error">
          {error}
        </p>
      )}
      {result && !onRoll && <RollDetail roll={result} />}
      <button type="button" className="btn btn-outline" disabled={loading} onClick={refresh}>
        Consultar histórico
      </button>
      {history.map(row => (
        <details key={row.id}>
          <summary>
            {row.result.name} ·{' '}
            {row.result.details?.damageRoll
              ? `Ataque ${row.result.total} · Dano ${row.result.details.damageRoll.total}`
              : row.result.total}{' '}
            · {new Date(row.created_at).toLocaleString('pt-BR')}
          </summary>
          <RollDetail roll={row} />
        </details>
      ))}
    </>
  )
  if (open === undefined)
    return (
      <details className="sheet-tools">
        <summary>Dados e histórico</summary>
        {body}
      </details>
    )
  if (!open) return null
  if (inline)
    return (
      <section className="sheet-section dice-tab-panel" aria-label="Dados e histórico">
        <div className="section-heading-inline">
          <h2>Dados e histórico</h2>
        </div>
        {body}
      </section>
    )
  return (
    <aside className="sheet-dice-popover" role="dialog" aria-label="Dados e histórico">
      <div className="section-heading-inline">
        <h2>Dados e histórico</h2>
        <button type="button" className="icon-action" aria-label="Fechar dados e histórico" onClick={onClose}>
          ×
        </button>
      </div>
      {body}
    </aside>
  )
}
