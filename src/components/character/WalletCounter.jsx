import {useEffect, useId, useRef, useState} from 'react'
import {Minus, Plus} from 'lucide-react'

export const WALLET_STEP = 50
const LIMIT = 1000000000
const money = new Intl.NumberFormat('pt-BR', {maximumFractionDigits: 0})

export const clampMoney = value => Math.min(LIMIT, Math.max(0, Math.round(Number(value) || 0)))

/** Lê o que foi digitado. "+120" e "-30" somam ou tiram do valor atual. */
export function parseMoneyInput(text, current) {
  const raw = String(text)
    .trim()
    .replace(/\s|R\$/gi, '')
    .replace(/\./g, '')
    .replace(',', '.')
  if (!raw) return current
  const relative = /^[+-]/.test(raw)
  const amount = Number(raw)
  if (!Number.isFinite(amount)) return null
  return clampMoney(relative ? current + amount : amount)
}

export default function WalletCounter({value, editable, onChange}) {
  const current = clampMoney(value)
  const [draft, setDraft] = useState(null)
  const [pulse, setPulse] = useState(null)
  const previous = useRef(current)
  const cancelled = useRef(false)
  const labelId = useId()

  useEffect(() => {
    if (previous.current === current) return
    setPulse(current > previous.current ? 'up' : 'down')
    previous.current = current
    const timer = setTimeout(() => setPulse(null), 420)
    return () => clearTimeout(timer)
  }, [current])

  const commit = next => {
    if (next === null || next === current) return
    onChange(next)
  }
  const step = delta => commit(clampMoney(current + delta))
  const finish = () => {
    if (draft !== null && !cancelled.current) commit(parseMoneyInput(draft, current))
    cancelled.current = false
    setDraft(null)
  }

  return (
    <div className={`kit-wallet${pulse ? ` is-${pulse}` : ''}`}>
      <span className="kit-wallet-label" id={labelId}>
        Dinheiro
      </span>
      <div className="kit-wallet-control">
        {editable && (
          <button
            type="button"
            className="kit-wallet-step"
            onClick={() => step(-WALLET_STEP)}
            disabled={current <= 0}
            aria-label={`Tirar ${WALLET_STEP}`}
            title={`Tirar ${WALLET_STEP}`}
          >
            <Minus size={13} aria-hidden="true" />
            <span>{WALLET_STEP}</span>
          </button>
        )}
        <label className="kit-wallet-value">
          <span aria-hidden="true">R$</span>
          <input
            type="text"
            inputMode="numeric"
            autoComplete="off"
            aria-labelledby={labelId}
            readOnly={!editable}
            value={draft ?? money.format(current)}
            size={Math.max(3, (draft ?? money.format(current)).length)}
            onFocus={event => {
              if (!editable) return
              setDraft(String(current))
              event.target.select()
            }}
            onChange={event => setDraft(event.target.value)}
            onBlur={finish}
            onKeyDown={event => {
              if (!editable) return
              if (event.key === 'Enter') {
                event.preventDefault()
                event.currentTarget.blur()
              } else if (event.key === 'Escape') {
                event.preventDefault()
                cancelled.current = true
                event.currentTarget.blur()
              } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
                event.preventDefault()
                const base = draft === null ? current : (parseMoneyInput(draft, current) ?? current)
                const next = clampMoney(base + (event.key === 'ArrowUp' ? WALLET_STEP : -WALLET_STEP))
                setDraft(String(next))
              }
            }}
          />
        </label>
        {editable && (
          <button
            type="button"
            className="kit-wallet-step"
            onClick={() => step(WALLET_STEP)}
            aria-label={`Somar ${WALLET_STEP}`}
            title={`Somar ${WALLET_STEP}`}
          >
            <Plus size={13} aria-hidden="true" />
            <span>{WALLET_STEP}</span>
          </button>
        )}
      </div>
    </div>
  )
}
