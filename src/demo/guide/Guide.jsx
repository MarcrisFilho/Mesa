import {useCallback, useEffect, useId, useRef, useState} from 'react'
import {useNavigate} from 'react-router-dom'
import {ChevronDown, ChevronUp, Compass, Crosshair, Pause, Play} from 'lucide-react'
import {ARRIVALS, MATCH_TIME, PLATFORMS, SUGGESTED_HYPOTHESIS} from '../case/documents.js'
import {useDemo} from '../context.js'
import {currentStep, progress, stepStatus} from './engine.js'
import {outcomeText, stepTitle} from './outcome.js'
import {FULL, SIMPLE, TOURS, stepView} from './steps.js'
import Spotlight from './Spotlight.jsx'
import {TARGETS, findTarget} from './targets.js'

const PLACE = {ficha: 'a Ficha de Lia', tabletop: 'o Tabletop', mural: 'o Mural'}
const two = value => String(value).padStart(2, '0')

export default function Guide({module}) {
  const demo = useDemo()
  const {guide, case: state, perform, role, child, session} = demo
  const navigate = useNavigate()
  const id = useId()
  const [closed, setClosed] = useState(false),
    [seen, setSeen] = useState(true),
    [problem, setProblem] = useState('')
  const step = currentStep(guide)
  const view = step && stepView(step, guide.phase)
  const done = step && stepStatus(guide, step) === 'done'
  const away = step && step.module !== module
  // Com o mural em outra janela, só ela guia as etapas do mural.
  const elsewhere = role === 'host' && child.open && step?.module === 'mural'
  const active = Boolean(step && !guide.paused && !guide.finished && !away && !done && !elsewhere)
  const names = active ? [view.target, guide.phase ? null : view.destination].filter(Boolean) : []
  const place = step ? `${step.id}:${guide.phase}` : ''
  const heading = useRef(null)
  const latest = useRef(state)
  useEffect(() => {
    latest.current = state
  })

  // Ao entrar na etapa, abre a aba certa e traz o alvo para a tela.
  const show = useCallback((name, smooth) => {
    TARGETS[name]?.prepare?.()
    let tries = 0
    const reveal = () => {
      const [element] = findTarget(name, latest.current)
      if (!element && tries++ < 20) return setTimeout(reveal, 80)
      if (element && !element.closest('.mural, .tt-viewport'))
        element.scrollIntoView({block: 'center', inline: 'nearest', behavior: smooth ? 'smooth' : 'auto'})
    }
    return setTimeout(reveal, 120)
  }, [])
  const target = active ? view.target : ''
  useEffect(() => {
    setProblem('')
    if (!target) return
    const timer = show(target)
    // O resultado da etapa anterior muda a altura do guia: confere a posição depois que ele assenta.
    const again = setTimeout(() => show(target), 500)
    return () => {
      clearTimeout(timer)
      clearTimeout(again)
    }
  }, [place, target, show])

  const command = async (name, args) => {
    setProblem('')
    await perform('guide.' + name, args)
    const next = currentStep(session.state.guide)
    if (!next || session.state.guide.finished || next.module === module) return
    if (role === 'child') return
    if (next.module === 'mural' && session.child.open) session.peer.focus()
    else navigate('/demo/' + next.module)
  }
  const act = async () => {
    setProblem('')
    const chosen = TARGETS[view.target]
    const ready = () => findTarget(view.target, latest.current).find(element => !element.disabled)
    // Com o alvo na tela, age dentro do próprio clique: é o que deixa abrir a janela do mural.
    let element = ready()
    if (!element) {
      show(view.target)
      for (let n = 0; n < 40 && !element; n++) {
        await new Promise(resolve => setTimeout(resolve, 75))
        element = ready()
      }
    }
    if (!element) {
      setProblem('O alvo não está disponível agora. Tente outra vez ou pule a etapa: o caso continua.')
      return
    }
    try {
      if (chosen.run) await chosen.run({element, perform, suggestion: SUGGESTED_HYPOTHESIS})
      else element.click()
    } catch (error) {
      setProblem(error.message)
    }
  }

  if (guide.finished) return null
  if (!step) {
    return (
      <aside className={'demo-guide is-free' + (closed ? ' is-closed' : '')} aria-label="Guia">
        <Handle closed={closed} setClosed={setClosed} label="Exploração livre" />
        <div className="demo-guide-body">
          <p>Use o que quiser, na ordem que quiser. “O que faz?” explica qualquer controle.</p>
          <div className="demo-guide-foot">
            <button
              type="button"
              className="btn btn-outline"
              data-demo="iniciar-guia"
              onClick={() => void command('start', {mode: 'full', step: FIRST[module]})}
            >
              <Compass size={16} aria-hidden="true" /> Iniciar guia aqui
            </button>
            {role === 'host' && (
              <button type="button" className="demo-text-button" onClick={() => navigate('/demo/areas')}>
                Outras áreas
              </button>
            )}
          </div>
        </div>
      </aside>
    )
  }

  const {at, total} = progress(guide)
  const result = guide.outcome && outcomeText(guide.outcome)
  return (
    <>
      {names.length > 0 && <Spotlight names={names} state={state} onShown={setSeen} />}
      <aside className={'demo-guide' + (closed ? ' is-closed' : '')} aria-labelledby={id}>
        <Handle
          closed={closed}
          setClosed={setClosed}
          label={`${guide.mode === 'simple' ? 'Tour simples' : 'Tour completo'} ${two(at)} / ${two(total)}`}
        />
        <ol className="demo-progress" aria-label={`Etapa ${at} de ${total}`}>
          {TOURS[guide.mode].map((item, index) => (
            <li key={item.id} data-state={index === at - 1 ? 'now' : stepStatus(guide, item) || undefined} />
          ))}
        </ol>
        <div className="demo-guide-body">
          <div role="status" aria-live="polite" className="demo-guide-live">
            {result && (
              <p className="demo-outcome" data-demo-ui="resultado">
                <b>{stepTitle(guide.outcome.step)}</b> {result}
              </p>
            )}
            {guide.hint && <p className="demo-hint">{guide.hint}</p>}
            {problem && <p className="demo-hint">{problem}</p>}
          </div>
          <h2 id={id} ref={heading}>
            {step.title}
          </h2>
          {guide.paused ? (
            <>
              <p>Guia em pausa. Explore à vontade: nada do que você fez se perde.</p>
              <button type="button" className="btn btn-accent demo-main" onClick={() => void command('resume')}>
                <Play size={16} aria-hidden="true" /> Retomar
              </button>
            </>
          ) : elsewhere ? (
            <>
              <p>O guia continua na janela do mural.</p>
              <button type="button" className="btn btn-accent demo-main" onClick={() => session.peer.focus()}>
                Ir para a janela
              </button>
              <button
                type="button"
                className="demo-text-button"
                onClick={() => {
                  session.peer.dismiss()
                  navigate('/demo/mural')
                }}
              >
                Continuar nesta aba
              </button>
            </>
          ) : away ? (
            <Away step={step} role={role} session={session} navigate={navigate} />
          ) : (
            <>
              <p>{view.text}</p>
              {done ? (
                <button type="button" className="btn btn-accent demo-main" onClick={() => void command('next')}>
                  Avançar
                </button>
              ) : view.choice ? (
                <Platforms perform={perform} hint={guide.hint} />
              ) : (
                <button
                  type="button"
                  className="btn btn-accent demo-main"
                  data-demo="acao-guia"
                  onClick={() => void act()}
                >
                  {view.action}
                </button>
              )}
              {!seen && !done && (
                <button type="button" className="demo-text-button" onClick={() => show(view.target, true)}>
                  <Crosshair size={15} aria-hidden="true" /> Mostrar onde fica
                </button>
              )}
              {child.blocked && view.target === 'botao-mural' && <Blocked navigate={navigate} />}
            </>
          )}
          <div className="demo-guide-foot">
            <button type="button" className="btn btn-outline" disabled={at === 1} onClick={() => void command('back')}>
              Voltar
            </button>
            {!done && (
              <button type="button" className="btn btn-outline" onClick={() => void command('skip')}>
                Pular etapa
              </button>
            )}
            {!guide.paused && (
              <button
                type="button"
                className="demo-icon-button"
                aria-label="Pausar guia"
                title="Pausar guia"
                onClick={() => void command('pause')}
              >
                <Pause size={17} aria-hidden="true" />
              </button>
            )}
            {guide.mode === 'full' && role === 'host' && (
              <button type="button" className="demo-text-button" onClick={() => navigate('/demo/indice')}>
                Índice
              </button>
            )}
          </div>
        </div>
      </aside>
    </>
  )
}
const FIRST = Object.fromEntries(
  ['ficha', 'tabletop', 'mural'].map(module => [module, FULL.find(step => step.module === module).id])
)
export const firstStep = FIRST
export const isSimple = id => SIMPLE.some(step => step.id === id)

function Handle({closed, setClosed, label}) {
  return (
    <div className="demo-guide-head">
      <span className="demo-kicker">{label}</span>
      <button
        type="button"
        className="demo-icon-button demo-collapse"
        aria-expanded={!closed}
        aria-label={closed ? 'Mostrar guia' : 'Recolher guia'}
        onClick={() => setClosed(!closed)}
      >
        {closed ? <ChevronUp size={18} aria-hidden="true" /> : <ChevronDown size={18} aria-hidden="true" />}
      </button>
    </div>
  )
}

export function Blocked({navigate}) {
  return (
    <div className="demo-hint" role="alert">
      <p>O navegador bloqueou a janela nova. O mural funciona igual aqui.</p>
      <button type="button" className="btn btn-outline" onClick={() => navigate('/demo/mural')}>
        Continuar nesta aba
      </button>
    </div>
  )
}

function Away({step, role, session, navigate}) {
  if (role === 'child')
    return (
      <>
        <p>Esta etapa fica n{PLACE[step.module]}.</p>
        <button type="button" className="btn btn-accent demo-main" onClick={() => session.parent.front()}>
          Voltar ao tabletop
        </button>
      </>
    )
  if (step.module === 'mural')
    return (
      <>
        <p>A próxima etapa é no mural. Seus papéis e ligações continuam lá.</p>
        <button
          type="button"
          className="btn btn-accent demo-main"
          onClick={() => {
            if (session.peer.open() === 'blocked') navigate('/demo/mural')
          }}
        >
          Abrir a janela do mural
        </button>
        <button type="button" className="demo-text-button" onClick={() => navigate('/demo/mural')}>
          Continuar nesta aba
        </button>
      </>
    )
  return (
    <>
      <p>{step.text}</p>
      <button type="button" className="btn btn-accent demo-main" onClick={() => navigate('/demo/' + step.module)}>
        Ir para {PLACE[step.module]}
      </button>
    </>
  )
}

function Platforms({perform, hint}) {
  const [wrong, setWrong] = useState(null)
  return (
    <>
      <div className="demo-platforms" role="group" aria-label="Plataforma em que o trem parou">
        {PLATFORMS.map(platform => (
          <button
            key={platform}
            type="button"
            className="btn btn-outline"
            aria-label={`Plataforma ${platform}`}
            onClick={async () => {
              if ((await perform('conclude', {platform})) === false) setWrong(platform)
            }}
          >
            {platform}
          </button>
        ))}
      </div>
      {wrong && hint && (
        <table className="demo-register">
          <caption>Registro de chegadas</caption>
          <tbody>
            {ARRIVALS.map(row => (
              <tr key={row.time} data-match={row.time === MATCH_TIME || undefined}>
                <td>{row.time}</td>
                <td>Trem {row.train}</td>
                <td>Plataforma {row.platform}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  )
}
