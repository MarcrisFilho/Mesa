import {useCallback, useEffect, useId, useRef, useState} from 'react'
import {CalendarDays, ChevronLeft, ChevronRight, Moon, Sun, Sunrise, Sunset, X} from 'lucide-react'
import {
  MONTHS,
  PERIODS,
  WEEKDAYS,
  changeMoment,
  describeMoment,
  localMoment,
  monthWeeks,
  readMoment,
  shiftMoment,
  shiftMonth,
} from '../../domain/campaign-clock.js'
import './campaign-clock.css'

const PERIOD_ICON = {madrugada: Moon, manha: Sunrise, tarde: Sun, noite: Sunset}
const STEPS = [
  ['−1 dia', {days: -1}, 'Voltar 1 dia'],
  ['−1 h', {minutes: -60}, 'Voltar 1 hora'],
  ['+10 min', {minutes: 10}, 'Avançar 10 minutos'],
  ['+1 h', {minutes: 60}, 'Avançar 1 hora'],
  ['+1 dia', {days: 1}, 'Avançar 1 dia'],
]
const pad = value => String(value).padStart(2, '0')

/** Data e hora da história no topo do Tabletop. Todos abrem e veem; só o mestre muda. */
export default function CampaignClock({clock, master}) {
  const [open, setOpen] = useState(false)
  const root = useRef(null),
    trigger = useRef(null)
  const panelId = useId()
  const flush = clock.flush
  const close = useCallback(() => {
    // Campo de ano ou hora em edição entrega o valor ao perder o foco.
    if (root.current?.contains(document.activeElement)) document.activeElement.blur()
    flush?.()
    setOpen(false)
  }, [flush])
  useEffect(() => {
    if (!open) return
    const outside = event => {
      if (!root.current?.contains(event.target)) close()
    }
    document.addEventListener('pointerdown', outside, true)
    return () => document.removeEventListener('pointerdown', outside, true)
  }, [open, close])

  const now = describeMoment(clock.value?.moment, clock.value?.approximate)
  if (!clock.enabled || !clock.loaded || (!now && !master)) return null
  const Icon = now ? PERIOD_ICON[now.period.id] : CalendarDays
  return (
    <div
      className="tt-clock"
      ref={root}
      onKeyDown={event => {
        // As teclas do mapa (Delete, atalhos) não valem aqui dentro.
        if (open) event.stopPropagation()
        if (open && event.key === 'Escape') {
          close()
          trigger.current?.focus()
        }
      }}
    >
      <button
        type="button"
        ref={trigger}
        className="tt-clock-chip"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-label={now ? `Calendário da campanha: ${now.long}, ${now.clockLong}` : 'Definir a data da campanha'}
        title={now ? `${now.long}, ${now.clockLong}` : undefined}
        onClick={() => (open ? close() : setOpen(true))}
      >
        <Icon size={15} aria-hidden="true" />
        {now ? (
          <>
            <span className="tt-clock-date">{now.short}</span>
            <strong>{now.clock}</strong>
          </>
        ) : (
          <span>Definir data</span>
        )}
      </button>
      {open && <ClockPanel id={panelId} clock={clock} now={now} master={master} onClose={close} />}
    </div>
  )
}

function ClockPanel({id, clock, now, master, onClose}) {
  const moment = clock.value?.moment ?? localMoment()
  const approximate = clock.value?.approximate ?? true
  const parts = readMoment(moment)
  const [view, setView] = useState({year: parts.year, month: parts.month})
  // Quando a data muda (aqui ou pelo mestre), o mês aberto acompanha.
  useEffect(() => setView({year: parts.year, month: parts.month}), [parts.year, parts.month])
  const change = next => clock.edit({moment: next, approximate})
  const set = patch => change(changeMoment(moment, patch))

  return (
    <section className="tt-clock-panel" id={id} aria-label="Calendário da campanha">
      <header>
        <div aria-live="polite">
          <p className="tt-clock-long">{now ? now.long : 'Quando a história se passa?'}</p>
          <p className="tt-clock-hour">{now ? now.clockLong : 'Escolha um dia ou uma hora.'}</p>
        </div>
        <button type="button" className="tt-clock-icon" aria-label="Fechar calendário" onClick={onClose}>
          <X size={16} />
        </button>
      </header>

      <div className="tt-clock-month">
        <button
          type="button"
          className="tt-clock-icon"
          aria-label="Mês anterior"
          onClick={() => setView(current => shiftMonth(current, -1))}
        >
          <ChevronLeft size={17} />
        </button>
        {master ? (
          <>
            <select
              aria-label="Mês"
              value={view.month}
              onChange={event => setView({...view, month: Number(event.target.value)})}
            >
              {MONTHS.map((name, index) => (
                <option key={name} value={index + 1}>
                  {name}
                </option>
              ))}
            </select>
            <YearField
              year={view.year}
              onChange={year => {
                setView({...view, year})
                set({year, month: view.month})
              }}
            />
          </>
        ) : (
          <strong>
            {MONTHS[view.month - 1]} de {view.year}
          </strong>
        )}
        <button
          type="button"
          className="tt-clock-icon"
          aria-label="Próximo mês"
          onClick={() => setView(current => shiftMonth(current, 1))}
        >
          <ChevronRight size={17} />
        </button>
      </div>
      <MonthGrid
        view={view}
        chosen={now ? parts : null}
        onPick={master ? day => set({year: view.year, month: view.month, day}) : null}
      />

      {master && (
        <>
          <div className="tt-clock-time">
            <label>
              <span>Hora</span>
              <input
                type="time"
                value={`${pad(parts.hour)}:${pad(parts.minute)}`}
                onChange={event => {
                  const [hour, minute] = event.target.value.split(':').map(Number)
                  if (Number.isInteger(hour) && Number.isInteger(minute)) set({hour, minute})
                }}
              />
            </label>
            <label className="tt-clock-about">
              <input
                type="checkbox"
                checked={approximate}
                onChange={event => clock.edit({moment, approximate: event.target.checked})}
              />
              <span>Mais ou menos</span>
            </label>
          </div>
          <div className="tt-clock-row is-periods" role="group" aria-label="Período do dia">
            {PERIODS.map(period => {
              const Icon = PERIOD_ICON[period.id]
              return (
                <button
                  key={period.id}
                  type="button"
                  aria-pressed={now?.period.id === period.id}
                  onClick={() => set({hour: period.hour, minute: 0})}
                >
                  <Icon size={15} aria-hidden="true" />
                  {period.label}
                </button>
              )
            })}
          </div>
          <div className="tt-clock-row" role="group" aria-label="Passar o tempo">
            {STEPS.map(([label, step, name]) => (
              <button key={label} type="button" aria-label={name} onClick={() => change(shiftMoment(moment, step))}>
                {label}
              </button>
            ))}
          </div>
          <p className={'tt-clock-status' + (clock.issue ? ' is-issue' : '')} role="status">
            {clock.issue || (clock.saving ? 'Salvando…' : 'Os jogadores veem na hora. Só você muda.')}
          </p>
        </>
      )}
    </section>
  )
}

// Digitar "1998" passa por 1, 19 e 199: só vale com quatro algarismos ou ao sair do campo.
function YearField({year, onChange}) {
  const [text, setText] = useState(String(year))
  useEffect(() => setText(String(year)), [year])
  const commit = value => {
    const next = Number(value)
    if (next >= 1 && next <= 9999) {
      if (next !== year) onChange(next)
    } else setText(String(year))
  }
  return (
    <input
      className="tt-clock-year"
      inputMode="numeric"
      aria-label="Ano"
      maxLength={4}
      value={text}
      onFocus={event => event.target.select()}
      onChange={event => {
        const value = event.target.value.replace(/\D/g, '')
        setText(value)
        if (value.length === 4) commit(value)
      }}
      onBlur={() => commit(text)}
      onKeyDown={event => event.key === 'Enter' && commit(text)}
    />
  )
}

function MonthGrid({view, chosen, onPick}) {
  const grid = useRef(null)
  const selected = chosen?.year === view.year && chosen?.month === view.month ? chosen.day : 0
  const move = event => {
    const step = {ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7}[event.key]
    const day = Number(event.target.dataset?.day)
    if (!step || !day) return
    event.preventDefault()
    grid.current.querySelector(`[data-day="${day + step}"]`)?.focus()
  }
  return (
    <table className="tt-clock-grid" ref={grid} onKeyDown={onPick ? move : undefined}>
      <thead>
        <tr>
          {WEEKDAYS.map(name => (
            <th key={name} scope="col" abbr={name}>
              {name.slice(0, 3)}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {monthWeeks(view).map((week, row) => (
          <tr key={row}>
            {week.map((day, column) => (
              <td key={column} aria-current={day && day === selected ? 'date' : undefined}>
                {day &&
                  (onPick ? (
                    <button
                      type="button"
                      data-day={day}
                      tabIndex={day === (selected || 1) ? 0 : -1}
                      aria-label={`${day} de ${MONTHS[view.month - 1]}`}
                      aria-pressed={day === selected}
                      onClick={() => onPick(day)}
                    >
                      {day}
                    </button>
                  ) : (
                    <span>{day}</span>
                  ))}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}
