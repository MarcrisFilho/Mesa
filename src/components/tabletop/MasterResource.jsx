import {useState} from 'react'
import {Brain, Flame, Heart} from 'lucide-react'
import {resourcePercent} from '../../domain/rules/resource-bar.js'

const icons = {pv: Heart, pe: Flame, sanidade: Brain}
export default function MasterResource({resource, label, current, max, enabled, onDelta}) {
  const [edit, setEdit] = useState(null)
  const Icon = icons[resource]
  const usable = enabled && Number.isFinite(current) && Number.isFinite(max)
  function submit() {
    if (edit === null) return
    const value = Number(edit)
    setEdit(null)
    if (
      usable &&
      edit.trim() &&
      Number.isInteger(value) &&
      value >= 0 &&
      value <= Math.max(current, max) &&
      Math.abs(value - current) <= 1_000_000 &&
      value !== current
    )
      onDelta(value - current)
  }
  const step = delta => (
    <button
      type="button"
      key={delta}
      disabled={!usable}
      aria-label={`${delta < 0 ? 'Diminuir' : 'Aumentar'} ${Math.abs(delta)} ${label}`}
      onClick={() => onDelta(delta)}
    >
      {delta > 0 ? '+' : ''}
      {delta}
    </button>
  )
  return (
    <div className="tt-master-resource" data-resource={resource}>
      <header>
        <strong>
          <Icon size={16} />
          {label}
        </strong>
        <span>
          {current ?? '—'} <small>/ {max ?? '—'}</small>
        </span>
      </header>
      <div
        className="tt-master-resource-track"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={max ?? undefined}
        aria-valuenow={Number.isFinite(current) ? Math.min(max ?? current, Math.max(0, current)) : undefined}
      >
        <i style={{width: resourcePercent(current, max) + '%'}} />
      </div>
      <div className="tt-master-resource-controls">
        {step(-5)}
        {step(-1)}
        <input
          type="number"
          aria-label={label + ' atual'}
          min="0"
          max={Math.max(max ?? 0, current ?? 0)}
          step="1"
          disabled={!usable}
          value={edit ?? current ?? ''}
          onChange={event => setEdit(event.target.value)}
          onBlur={submit}
          onKeyDown={event => {
            if (event.key === 'Enter') {
              event.preventDefault()
              event.currentTarget.blur()
            }
            if (event.key === 'Escape') {
              event.stopPropagation()
              setEdit(null)
            }
          }}
        />
        {step(1)}
        {step(5)}
      </div>
    </div>
  )
}
