import {useEffect, useId, useRef} from 'react'
import {CriticalBurst, CriticalStamp} from './Critical.jsx'
import {groupRange, SELECTION_TEXT, termsText} from '../../domain/dice/tray.js'
import {rollHighlight} from '../../domain/dice/highlight.js'
import {Calculation, RollRemarks} from '../character/RollFeedback.jsx'

const signed = value => (value < 0 ? `−${Math.abs(value)}` : `+${value}`)
export const groupText = ({terms, selection = 'all', bonus = 0}) =>
  [
    termsText(terms),
    ...(terms.reduce((sum, term) => sum + (term.kind === 'dice' ? term.count : 0), 0) > 1 && selection !== 'all'
      ? [SELECTION_TEXT[selection]]
      : []),
    ...(bonus ? [signed(bonus)] : []),
  ].join(' • ')
export const rangeText = group => {
  const {min, max} = groupRange(group)
  return `mínimo ${min} • máximo ${max}`
}

// Cada parte do resultado com a sua fórmula, as faces e o que valeu.
const partsOf = result => {
  const {damageRoll} = result.details ?? {}
  return [
    {
      key: 'test',
      label: damageRoll || result.type === 'attack' ? 'Ataque' : result.type === 'damage' ? 'Dano' : 'Total',
      ...result,
    },
    ...(damageRoll ? [{key: 'damage', label: 'Dano', ...damageRoll}] : []),
  ]
}

const partText = ({expression, selection, bonus}) =>
  Array.isArray(expression) ? groupText({terms: expression, selection, bonus}) : expression

export const spokenResult = (title, result, highlight = rollHighlight(result)) =>
  [
    title,
    ...(highlight === 'critical' ? ['Crítico!'] : highlight === 'natural' ? ['20 natural!'] : []),
    ...partsOf(result).map(part => {
      const kept = part.dice.filter(die => die.selected).map(die => die.value),
        out = part.dice.filter(die => !die.selected).map(die => die.value)
      return `${part.label} ${part.total}. ${out.length ? `Mantido ${kept.join(', ')}. Descartados ${out.join(', ')}` : `Dados ${kept.join(', ')}`}`
    }),
  ].join('. ') + '.'

export default function ResultCard({state}) {
  const {roll, mode, action} = state,
    {result} = roll
  const titleId = useId(),
    card = useRef(null)
  useEffect(() => card.current?.focus({preventScroll: true}), [])
  const highlight = rollHighlight(result, action.critical),
    parts = partsOf(result)
  return (
    <div className="dice-result-scrim">
      <div
        className={`dice-result${highlight ? ' is-critical' : ''}`}
        data-highlight={highlight ?? undefined}
        role="group"
        aria-labelledby={titleId}
        tabIndex={-1}
        ref={card}
      >
        {highlight && <CriticalBurst />}
        <h3 id={titleId}>{mode === 'free' || action.critical ? action.title : (result.name ?? action.title)}</h3>
        {highlight && (
          <CriticalStamp natural={highlight === 'natural'} damage={action.critical || result.type === 'damage'} />
        )}
        <div className="dice-result-parts" data-parts={parts.length}>
          {parts.map(part => {
            const discarding = part.dice.some(die => !die.selected)
            return (
              <section key={part.key} data-part={part.key} aria-label={part.label}>
                {parts.length > 1 && <h4>{part.label}</h4>}
                <output className="dice-result-total">{part.total}</output>
                <p className="dice-result-formula">{partText(part)}</p>
                <ul className="dice-result-faces" data-many={part.dice.length > 12 || undefined}>
                  {part.dice.map((die, index) => (
                    <li key={index} className={discarding ? (die.selected ? 'is-kept' : 'is-out') : undefined}>
                      <b>{die.value}</b>
                      <small>d{die.sides}</small>
                      {discarding && <em>{die.selected ? 'mantido' : 'descartado'}</em>}
                    </li>
                  ))}
                </ul>
              </section>
            )
          })}
        </div>
        <div className="dice-result-notes">
          <RollRemarks result={result} />
          <details>
            <summary>Ver cálculo</summary>
            <Calculation result={result} label={parts[0].label} />
            {parts[1] && <Calculation result={parts[1]} label="Dano" />}
          </details>
        </div>
      </div>
    </div>
  )
}
