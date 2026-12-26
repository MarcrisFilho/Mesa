import {useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore} from 'react'
import {Box, ChevronDown, Dices, GripHorizontal, Minus, Plus, Square, X} from 'lucide-react'
import {hasMesh, TRAY_SIDES} from '../../domain/dice/tray.js'
import {beforeThrow} from '../../lib/dice-tray.js'
import {rollHighlight} from '../../domain/dice/highlight.js'
import DiceGlyph from '../character/DiceGlyph.jsx'
import {VISIBILITY_TEXT} from './context.js'
import ResultCard, {groupText, rangeText, spokenResult} from './ResultCard.jsx'
import TrayStage from './TrayStage.jsx'
import {diceStyle} from './dice-colors.js'
import {prefersLight, readVisual, saveVisual} from './visual-mode.js'
import './dice-tray.css'

const NARROW = 720
const EDGE = 12
// Onde o jogador deixou a janela. Vale enquanto a página estiver aberta.
let remembered = null

function useWindowPlace(host, panel, collapsed) {
  const [size, setSize] = useState(() => ({
    width: host.clientWidth || window.innerWidth,
    height: host.clientHeight || window.innerHeight,
  }))
  const [place, setPlace] = useState(remembered)
  const drag = useRef(null)
  useLayoutEffect(() => {
    const measure = () => host.clientWidth && setSize({width: host.clientWidth, height: host.clientHeight})
    measure()
    const watcher = new ResizeObserver(measure)
    watcher.observe(host)
    return () => watcher.disconnect()
  }, [host])
  const narrow = size.width < NARROW
  const clamp = useCallback(
    ({x, y}) => {
      const box = panel.current?.getBoundingClientRect() ?? {width: 0, height: 0}
      return {
        x: Math.max(EDGE, Math.min(size.width - box.width - EDGE, x)),
        y: Math.max(EDGE, Math.min(size.height - box.height - EDGE, y)),
      }
    },
    [panel, size]
  )
  // Janela menor, painel maior: a posição guardada continua dentro da tela.
  useLayoutEffect(() => {
    setPlace(current => {
      if (!current) return current
      const next = clamp(current)
      return next.x === current.x && next.y === current.y ? current : next
    })
  }, [clamp, collapsed])
  const grip = narrow
    ? {}
    : {
        onPointerDown(event) {
          if (event.button !== 0 || drag.current || event.target.closest('button')) return
          const box = panel.current.getBoundingClientRect(),
            layer = host.getBoundingClientRect()
          drag.current = {
            id: event.pointerId,
            dx: event.clientX - box.left + layer.left,
            dy: event.clientY - box.top + layer.top,
          }
          event.currentTarget.setPointerCapture(event.pointerId)
        },
        onPointerMove(event) {
          if (drag.current?.id !== event.pointerId) return
          remembered = clamp({x: event.clientX - drag.current.dx, y: event.clientY - drag.current.dy})
          setPlace(remembered)
        },
        onPointerUp: event => drag.current?.id === event.pointerId && (drag.current = null),
        onPointerCancel: event => drag.current?.id === event.pointerId && (drag.current = null),
      }
  return {
    narrow,
    grip,
    style: narrow || !place ? undefined : {left: place.x, top: place.y, right: 'auto', bottom: 'auto'},
  }
}

function Selectors({tray, counts, locked}) {
  return (
    <div className="dice-tray-picks" role="group" aria-label="Dados da bandeja">
      {TRAY_SIDES.map(sides => {
        const count = counts[sides] ?? 0
        return (
          <div key={sides} className="dice-pick" data-on={count > 0 || undefined}>
            <button
              type="button"
              className="dice-pick-add"
              disabled={locked}
              aria-label={`Adicionar um d${sides}. ${count} na bandeja`}
              onClick={() => tray.addDie(sides)}
            >
              <DiceGlyph sides={sides} size={30} />
              <span>d{sides}</span>
              {count > 0 && <b aria-hidden="true">×{count}</b>}
            </button>
            <button
              type="button"
              className="dice-pick-less"
              disabled={locked || !count}
              aria-label={`Remover um d${sides}`}
              onClick={() => tray.removeDie(sides)}
            >
              <Minus size={14} aria-hidden="true" />
            </button>
          </div>
        )
      })}
    </div>
  )
}

function FreeControls({tray, state, locked}) {
  const {modifier, expression, counts, dice} = state
  const [text, setText] = useState(null),
    [typed, setTyped] = useState(null)
  const applyModifier = () => {
    if (typed === null) return
    const value = typed.trim() === '' ? 0 : Number(typed)
    if (Number.isInteger(value)) tray.setModifier(value)
    setTyped(null)
  }
  const applyFormula = () => {
    if (text === null) return
    if (text.trim()) tray.setExpression(text)
    else tray.clear()
    setText(null)
  }
  const onEnter = apply => event => {
    if (event.key !== 'Enter') return
    event.preventDefault()
    apply()
  }
  return (
    <div className="dice-tray-free">
      <div className="dice-tray-modifier" role="group" aria-label="Modificador">
        <span>Modificador</span>
        <button
          type="button"
          disabled={locked}
          aria-label="Diminuir modificador"
          onClick={() => tray.setModifier(modifier - 1)}
        >
          <Minus size={14} aria-hidden="true" />
        </button>
        <input
          type="text"
          inputMode="numeric"
          aria-label="Valor do modificador"
          disabled={locked}
          value={typed ?? modifier}
          onChange={event => /^-?\d{0,7}$/.test(event.target.value) && setTyped(event.target.value)}
          onBlur={applyModifier}
          onKeyDown={onEnter(applyModifier)}
        />
        <button
          type="button"
          disabled={locked}
          aria-label="Aumentar modificador"
          onClick={() => tray.setModifier(modifier + 1)}
        >
          <Plus size={14} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="dice-tray-clear"
          disabled={locked || (!dice.length && !modifier)}
          onClick={tray.clear}
        >
          Limpar
        </button>
      </div>
      <details className="dice-tray-formula">
        <summary>Fórmula e outros dados</summary>
        <div>
          <input
            type="text"
            aria-label="Fórmula"
            placeholder="2d6+1d8+3"
            maxLength={120}
            disabled={locked}
            value={text ?? expression}
            onChange={event => setText(event.target.value)}
            onBlur={applyFormula}
            onKeyDown={onEnter(applyFormula)}
          />
          <button
            type="button"
            disabled={locked}
            aria-label={`Adicionar um d100. ${counts[100] ?? 0} na bandeja`}
            onClick={() => tray.addDie(100)}
          >
            + d100
          </button>
        </div>
      </details>
    </div>
  )
}

export default function DiceTray({tray, host}) {
  const state = useSyncExternalStore(tray.subscribe, () => tray.state)
  const {phase, mode, action, groups, dice, collapsed, notice, incoming, uncertain, waiting, recovered, roll} = state
  const panel = useRef(null)
  const inside = useRef(false) // o foco está ou estava na bandeja
  const [visual, setVisual] = useState(readVisual),
    [broken, setBroken] = useState(false),
    [slow, setSlow] = useState(false)
  const flying = phase === 'sent' || phase === 'moving'
  const wanted = broken || prefersLight(visual) || (slow && visual === 'auto')
  // Não troca o desenho com os dados no ar, a não ser que o 3D tenha caído.
  const drawn = useRef(wanted)
  if (!flying || broken) drawn.current = wanted
  const light = drawn.current
  const {narrow, grip, style} = useWindowPlace(host, panel, collapsed)
  const onNoScene = useCallback(() => setBroken(true), []),
    onSlow = useCallback(() => setSlow(true), [])

  // Quem abriu recebe o foco de volta. O painel recebe o foco, nunca o botão: a tecla que abriu não lança.
  useEffect(() => {
    const origin = document.activeElement
    if (!tray.state.action?.quiet) panel.current?.focus({preventScroll: true})
    return () => {
      const inside = document.activeElement === document.body || host.contains(document.activeElement)
      if (inside && origin?.isConnected && origin !== document.body) origin.focus({preventScroll: true})
    }
  }, [tray, host])

  // O botão usado pode sumir ou ficar indisponível: o foco continua no painel, e o Escape segue valendo.
  const waitingFor = incoming?.key
  useEffect(() => {
    const current = document.activeElement
    if (panel.current?.contains(current) && current.matches(':disabled')) panel.current.focus({preventScroll: true})
    else if (current === document.body && inside.current) panel.current?.focus({preventScroll: true})
  }, [phase, waitingFor, collapsed])

  const onKeyDown = event => {
    if (event.key !== 'Escape') return
    // Sem isto o navegador fecharia também a ficha flutuante.
    event.preventDefault()
    if (phase === 'held') tray.drop()
    else tray.close()
  }

  const locked = phase !== 'empty' && phase !== 'ready'
  const visibility = VISIBILITY_TEXT[action?.visibility]
  const summary = groups.map(group => ({...group, text: groupText(group), range: rangeText(group)}))
  const thrown = summary.filter(group => !group.later),
    damage = phase === 'result' ? tray.damage() : null
  const spoken =
    phase === 'result'
      ? spokenResult(action.title, roll.result, rollHighlight(roll.result, action.critical))
      : phase === 'moving'
        ? 'Dados em movimento.'
        : phase === 'sent'
          ? uncertain
            ? 'Sem resposta clara do servidor. Confirmando o mesmo lançamento.'
            : 'Dados lançados. Aguardando resultado.'
          : phase === 'empty'
            ? 'Bandeja vazia.'
            : summary.map(group => `${group.label}: ${group.text}, ${group.range}`).join('. ')
  const closeLabel = beforeThrow(phase)
    ? 'Cancelar sem lançar'
    : phase === 'result'
      ? 'Fechar resultado'
      : 'Esconder bandeja'

  return (
    <section
      className="dice-tray"
      role="dialog"
      aria-label="Bandeja de dados"
      tabIndex={-1}
      ref={panel}
      data-theme={action?.theme ?? 'neutral'}
      data-critical={action?.critical || undefined}
      style={{...style, ...diceStyle(action?.theme)}}
      data-narrow={narrow || undefined}
      data-collapsed={collapsed || undefined}
      data-phase={phase}
      data-mode={mode}
      onKeyDown={onKeyDown}
      onFocus={() => (inside.current = true)}
      onBlur={event => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) inside.current = false
      }}
    >
      <p className="visually-hidden" role="status">
        {spoken}
      </p>
      <header className="dice-tray-head" {...grip}>
        {!narrow && <GripHorizontal size={16} aria-hidden="true" className="dice-tray-grip" />}
        <Dices size={17} aria-hidden="true" />
        <strong>{collapsed ? action?.title : 'Bandeja de dados'}</strong>
        {!collapsed && (
          <button
            type="button"
            className="dice-tray-visual"
            disabled={flying || phase === 'held'}
            aria-pressed={light}
            title={light ? 'Usar dados em 3D' : 'Usar visual leve'}
            aria-label="Visual leve, sem 3D"
            onClick={() => {
              const next = light ? '3d' : 'leve'
              saveVisual(next)
              setVisual(next)
              setBroken(false)
            }}
          >
            {light ? <Square size={16} aria-hidden="true" /> : <Box size={16} aria-hidden="true" />}
          </button>
        )}
        <button
          type="button"
          aria-expanded={!collapsed}
          aria-label={collapsed ? 'Reabrir bandeja' : 'Recolher bandeja'}
          title={collapsed ? 'Reabrir' : 'Recolher'}
          onClick={() => (collapsed ? tray.expand() : tray.collapse())}
        >
          <ChevronDown size={18} aria-hidden="true" />
        </button>
        <button type="button" aria-label={closeLabel} title={closeLabel} onClick={tray.close}>
          <X size={18} aria-hidden="true" />
        </button>
      </header>
      <div className="dice-tray-content" hidden={collapsed}>
        <div className="dice-tray-action">
          <h2>{action?.title}</h2>
          {action?.critical && phase !== 'result' && (
            <p className="dice-crit-tag">
              Crítico <b>×{action.multiplier}</b>
            </p>
          )}
          <p>{[action?.subtitle, visibility].filter(Boolean).join(' • ')}</p>
          {mode === 'linked' &&
            summary.map(group => (
              <p key={group.label} className="dice-tray-group" data-group={group.later ? 'damage' : group.key}>
                {summary.length > 1 && <span>{group.label}</span>}
                <b>{group.text}</b>
              </p>
            ))}
          {(action?.plan?.notes ?? []).map(note => (
            <p key={note} className="dice-tray-note">
              {note}
            </p>
          ))}
        </div>
        <div className="dice-tray-main">
          {mode === 'free' && <Selectors tray={tray} counts={state.counts} locked={locked} />}
          <TrayStage tray={tray} state={state} light={light} onNoScene={onNoScene} onSlow={onSlow} />
          {phase === 'result' && <ResultCard state={state} />}
        </div>
        {broken && <p className="dice-tray-note">O 3D não abriu neste aparelho. Os dados funcionam no visual leve.</p>}
        {incoming && phase !== 'result' && (
          <div className="dice-tray-choice" role="alert">
            {beforeThrow(phase) ? (
              <>
                <p>
                  <b>{incoming.title}</b> também foi pedido. Trocar os dados que estão na bandeja?
                </p>
                <div className="btn-row">
                  <button type="button" className="btn btn-accent" onClick={tray.replaceWithIncoming}>
                    Substituir
                  </button>
                  <button type="button" className="btn btn-outline" onClick={tray.keepCurrent}>
                    Manter {action?.title}
                  </button>
                </div>
              </>
            ) : (
              <p>
                <b>{incoming.title}</b> será preparado depois deste resultado.
              </p>
            )}
          </div>
        )}
        {uncertain ? (
          <div className="dice-tray-choice" role="alert">
            <p>
              {waiting
                ? 'Ainda sem confirmação do servidor. Seu lançamento está guardado e não será rolado de novo.'
                : 'Sem resposta clara. Confirmando o mesmo lançamento…'}
            </p>
            {waiting && (
              <button type="button" className="btn btn-accent" onClick={tray.retry}>
                Consultar de novo
              </button>
            )}
          </div>
        ) : (
          notice && (
            <p className="dice-tray-notice" role="alert">
              {notice}
            </p>
          )
        )}
        {recovered && phase === 'sent' && (
          <p className="dice-tray-note">Recuperando o lançamento feito antes de recarregar a página.</p>
        )}
        {mode === 'free' && <FreeControls tray={tray} state={state} locked={locked} />}
        <footer className="dice-tray-foot">
          <div className="dice-tray-range">
            {phase === 'result' ? (
              damage && (
                <p>
                  <b>{damage.critical ? 'Dano crítico' : 'Dano'}</b>
                  <span>{groupText(damage.plan.groups[0])}</span>
                </p>
              )
            ) : summary.length ? (
              thrown.map(group => (
                <p key={group.key}>
                  {(mode === 'free' || thrown.length > 1) && <b>{mode === 'free' ? group.text : group.label}</b>}
                  <span>{group.range}</span>
                </p>
              ))
            ) : (
              <p>
                <span>Nenhum dado na bandeja</span>
              </p>
            )}
            {beforeThrow(phase) && dice.length > 0 && (
              <small>
                {dice.some(die => hasMesh(die.sides)) ? 'Pegue um dado, agite e solte.' : 'Use o botão para lançar.'}
              </small>
            )}
          </div>
          {phase === 'result' ? (
            <>
              {mode === 'free' && !incoming && !recovered && (
                <button type="button" className="btn btn-outline" onClick={tray.prepareAgain}>
                  Preparar novamente
                </button>
              )}
              <button
                type="button"
                className={damage ? 'btn btn-outline' : 'btn btn-accent dice-tray-throw'}
                onClick={tray.close}
              >
                {incoming ? `Preparar ${incoming.title}` : 'Concluir'}
              </button>
              {damage && (
                <button
                  type="button"
                  className={`btn btn-accent dice-tray-throw${damage.critical ? ' is-critical' : ''}`}
                  onClick={tray.prepareDamage}
                >
                  {damage.critical ? 'Rolar dano crítico' : 'Rolar dano'}
                </button>
              )}
            </>
          ) : (
            <button
              type="button"
              className="btn btn-accent dice-tray-throw"
              disabled={phase !== 'ready' || Boolean(incoming)}
              onClick={() => tray.throw()}
            >
              Lançar
            </button>
          )}
        </footer>
      </div>
    </section>
  )
}
