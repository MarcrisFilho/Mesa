import {useEffect, useState} from 'react'
import {createPortal} from 'react-dom'
import DiceGlyph from './DiceGlyph.jsx'
import {rollHighlight} from '../../domain/dice/highlight.js'
import {playCelebration, playDiceRattle} from '../../lib/sounds.js'
import './roll-feedback.css'
import '../../brand/screens/roll.css'

function DieValues({roll, label}) {
  return (
    <div className="mesa-roll-values">
      <strong>{label}</strong>
      <div className="dice-results" aria-label={label}>
        {(roll.dice ?? []).map((die, index) => (
          <span
            className={die.selected ? 'selected-die' : ''}
            title={die.selected ? 'Considerado' : 'Descartado'}
            key={index}
          >
            {die.sign < 0 ? '−' : ''}
            {die.value}
            <small>
              d{die.sides}
              {!die.selected && ' · descartado'}
            </small>
          </span>
        ))}
      </div>
    </div>
  )
}

function expressionText(expression) {
  if (typeof expression === 'string') return expression
  if (!Array.isArray(expression)) return '—'
  return expression
    .map((term, index) => {
      const value = term.kind === 'dice' ? `${term.count}d${term.sides}` : String(Math.abs(term.value))
      const negative = term.kind === 'dice' ? term.sign < 0 : term.value < 0
      return `${index ? (negative ? ' − ' : ' + ') : negative ? '−' : ''}${value}`
    })
    .join('')
}

export function Calculation({result, label}) {
  const details = result.details ?? {}
  const applied = [...(details.resolution?.applied ?? []), ...(details.attackResolution?.applied ?? [])]
  const diceApplied = details.diceEffects?.applied ?? []
  const selection = {highest: 'maior', lowest: 'menor', all: 'todos'}[result.selection] ?? result.selection
  const selected = (result.dice ?? []).filter(die => die.selected).map(die => (die.sign ?? 1) * die.value)
  const terms = [...selected, ...(result.numbers ?? [])]
  return (
    <section className="mesa-roll-calculation">
      <h4>{label}</h4>
      <p className="mesa-roll-expression">
        Dados: {expressionText(result.expression)}
        {selection && ` · ${selection}`}
      </p>
      {Number.isInteger(details.advantage) && details.advantage !== 0 && (
        <p className="mesa-roll-effect">
          Vantagens: {details.advantage > 0 ? `+${details.advantage}` : `−${-details.advantage}`} (atributo{' '}
          {details.baseAttribute ?? '—'} → {details.attribute ?? '—'})
        </p>
      )}
      {details.skill != null && (
        <dl className="mesa-roll-breakdown">
          {details.attribute != null && (
            <div>
              <dt>Atributo (dados d20)</dt>
              <dd>{details.attribute}</dd>
            </div>
          )}
          <div>
            <dt>Treinamento</dt>
            <dd>{details.training ?? 0}</dd>
          </div>
          <div>
            <dt>Bônus da perícia</dt>
            <dd>{details.skillBase ?? 0}</dd>
          </div>
          <div>
            <dt>Ajuste manual</dt>
            <dd>{details.manual ?? 0}</dd>
          </div>
          <div>
            <dt>Penalidade</dt>
            <dd>−{details.penalty ?? 0}</dd>
          </div>
        </dl>
      )}
      {applied.map((effect, index) => (
        <p key={index} className="mesa-roll-effect">
          {effect.sourceName ?? 'Efeito'}: {effect.operation} {effect.value}
        </p>
      ))}
      {diceApplied.map((effect, index) => (
        <p key={index} className="mesa-roll-effect">
          {effect.sourceName ?? 'Efeito'}: dado adicional {effect.dice?.count}d{effect.dice?.sides}
        </p>
      ))}
      <p className="mesa-roll-formula">
        Fórmula: {terms.length ? terms.join(' + ') : '0'} + bônus {result.bonus ?? 0} = <strong>{result.total}</strong>
      </p>
    </section>
  )
}

// O que vale saber além dos números: resistência ignorada, rolagens que dependem do acerto e o crítico.
export function RollRemarks({result}) {
  const damage = result.details?.damageRoll,
    critical = result.details?.critical
  const damageInfo = damage?.details ?? (result.type === 'damage' ? result.details : null)
  return (
    <>
      {damageInfo?.ignoreDamageResistance && (
        <p className="mesa-roll-effect">Dano de Energia · ignora resistência a dano.</p>
      )}
      {result.details?.confirmedHitAuxiliary && (
        <p className="mesa-roll-effect">
          Após confirmar o acerto, role {result.details.confirmedHitAuxiliary} adicional.
        </p>
      )}
      {result.details?.equipmentAction?.condition && (
        <p className="mesa-roll-effect">
          Condição em caso de acerto: {result.details.equipmentAction.condition} por uma rodada.
        </p>
      )}
      {result.details?.equipmentAction?.auxiliary && (
        <p className="mesa-roll-effect">
          Em caso de acerto, role {result.details.equipmentAction.auxiliary} nos próximos dois turnos do alvo.
        </p>
      )}
      {(critical?.isCritical || critical?.automaticCritical) && (
        <p className="mesa-roll-critical">
          Dado natural {critical.natural} · margem {critical.threshold} · multiplicador ×{critical.multiplier}
          {critical.automaticCritical ? ' · dano crítico automático' : ''}
        </p>
      )}
      {result.type === 'damage' && critical?.multiplier && (
        <p className="mesa-roll-critical">Dano crítico · multiplicador ×{critical.multiplier}</p>
      )}
      {damage?.details?.critical && !critical?.automaticCritical && (
        <p className="mesa-roll-critical">Dano crítico · multiplicador ×{damage.details.critical.multiplier}</p>
      )}
    </>
  )
}

export function RollDetail({roll, expanded = false}) {
  const result = roll.result,
    damage = result.details?.damageRoll
  return (
    <div className="roll-detail">
      <div className="mesa-roll-detail-head">
        <strong>{result.name}</strong>
        <span>{roll.created_at ? new Date(roll.created_at).toLocaleString('pt-BR') : ''}</span>
      </div>
      {damage ? (
        <div className="mesa-roll-detail-totals">
          <span>
            ATAQUE <b>{result.total}</b>
          </span>
          <span>
            DANO <b>{damage.total}</b>
          </span>
        </div>
      ) : (
        <p className="roll-total">
          <strong>{result.total}</strong>
        </p>
      )}
      <DieValues roll={result} label={damage ? 'Dados de ataque' : 'Dados rolados'} />
      {damage && <DieValues roll={damage} label="Dados de dano" />}
      <RollRemarks result={result} />
      {expanded ? (
        <>
          <Calculation result={result} label={damage ? 'Ataque' : 'Cálculo'} />
          {damage && <Calculation result={damage} label="Dano" />}
        </>
      ) : (
        <details>
          <summary>Ver cálculo</summary>
          <Calculation result={result} label={damage ? 'Ataque' : 'Cálculo'} />
          {damage && <Calculation result={damage} label="Dano" />}
        </details>
      )}
    </div>
  )
}

export const rollDismissDelay = (shownAt, now = Date.now()) => Math.max(0, 10000 - (now - shownAt))

// Cada resultado soa uma vez, mesmo que o aviso seja montado de novo.
const heard = new WeakSet()
function useRollSounds(notice) {
  const pending = Boolean(notice?.pending),
    result = notice?.roll?.result
  useEffect(() => {
    if (pending) playDiceRattle()
  }, [pending])
  useEffect(() => {
    if (!result || heard.has(result)) return
    heard.add(result)
    const highlight = rollHighlight(result)
    if (highlight) playCelebration(highlight)
  }, [result])
}

export function RollToast({notice, affinity = 'neutral', onDismiss}) {
  const [expanded, setExpanded] = useState(false)
  const [leaving, setLeaving] = useState(false)
  useEffect(() => {
    if (!notice?.roll || expanded || leaving) return undefined
    const delay = rollDismissDelay(notice.shownAt ?? Date.now())
    const timer = setTimeout(() => setLeaving(true), delay)
    return () => clearTimeout(timer)
  }, [notice, expanded, leaving])
  useEffect(() => {
    if (!leaving) return undefined
    const timer = setTimeout(() => onDismiss?.(), 240)
    return () => clearTimeout(timer)
  }, [leaving, onDismiss])
  useRollSounds(notice)
  if (!notice) return null
  const result = notice.roll?.result,
    damage = result?.details?.damageRoll,
    highlight = rollHighlight(result),
    critical = highlight === 'critical'
  const name = result?.name ?? notice.name ?? 'Rolagem'
  const content = (
    <div className="mesa-roll-layer" data-affinity={affinity}>
      <aside
        className={`mesa-roll-card${highlight ? ' is-critical' : ''}${expanded ? ' is-expanded' : ''}${notice.error ? ' is-error' : ''}${leaving ? ' is-leaving' : ''}`}
        role="status"
        aria-live="polite"
      >
        <div className="mesa-roll-card-main">
          {notice.error ? (
            <p className="mesa-roll-error">{notice.error}</p>
          ) : notice.pending ? (
            <div className="mesa-roll-pending">
              <DiceGlyph sides={20} size={66} className="mesa-roll-d20" />
              <span>Rolando {name}…</span>
            </div>
          ) : (
            <button
              type="button"
              className="mesa-roll-summary"
              aria-expanded={expanded}
              aria-label={`${name}: ${damage ? `ataque ${result.total}, dano ${damage.total}` : `resultado ${result.total}`}. ${expanded ? 'Ocultar' : 'Mostrar'} detalhes`}
              onClick={() => setExpanded(value => !value)}
            >
              <DiceGlyph sides={20} size={66} value={result.total} className="mesa-roll-d20" />
              <span className="mesa-roll-summary-body">
                <span className="mesa-roll-title">{name}</span>
                <span className="mesa-roll-numbers">
                  {damage ? (
                    <>
                      <span>
                        ATAQUE <b>{result.total}</b>
                      </span>
                      <span className="mesa-roll-damage">
                        DANO <b>{damage.total}</b>
                      </span>
                    </>
                  ) : (
                    <span>
                      RESULTADO <b>{result.total}</b>
                    </span>
                  )}
                </span>
                {affinity !== 'neutral' && <small className="mesa-roll-affinity">Afinidade · {affinity}</small>}
              </span>
            </button>
          )}
          {!notice.pending && (
            <button
              type="button"
              className="mesa-roll-close"
              title="Fechar resultado"
              aria-label="Fechar resultado"
              onClick={() => setLeaving(true)}
            >
              ×
            </button>
          )}
        </div>
        {critical && <div className="mesa-roll-critical-banner">CRÍTICO · ×{result.details.critical.multiplier}</div>}
        {highlight === 'natural' && <div className="mesa-roll-critical-banner">20 NATURAL</div>}
        {expanded && notice.roll && (
          <div className="mesa-roll-expanded">
            <RollDetail roll={notice.roll} expanded />
          </div>
        )}
      </aside>
    </div>
  )
  return typeof document === 'undefined'
    ? content
    : createPortal(content, document.querySelector('dialog.tt-sheet-modal[open]') ?? document.body)
}
