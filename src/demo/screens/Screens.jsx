import {useEffect, useState} from 'react'
import {Link, useNavigate} from 'react-router-dom'
import {ArrowLeft, Check, SkipForward} from 'lucide-react'
import {CASE_TITLE, MATCH_TIME} from '../case/documents.js'
import {useDemo} from '../context.js'
import {tally} from '../guide/engine.js'
import {SUMMARY} from '../guide/outcome.js'
import {CHAPTERS, TOURS, chapterSteps} from '../guide/steps.js'
import Confirm from './Confirm.jsx'
import {LeaveDialog} from './Leave.jsx'

const two = value => String(value).padStart(2, '0')

function useTitle(text) {
  useEffect(() => {
    document.title = `${text} | Demonstração do MESA`
  }, [text])
}

// Começa ou retoma um percurso e vai para a área da etapa.
export function useStartTour() {
  const {perform, session} = useDemo()
  const navigate = useNavigate()
  return async (mode, options) => {
    await perform('guide.start', {mode, ...options})
    const {guide} = session.state
    const step = TOURS[mode][guide.tours[mode].index]
    if (step.module === 'mural' && session.child.open) session.peer.focus()
    navigate('/demo/' + (step.module === 'mural' && session.child.open ? 'tabletop' : step.module))
  }
}

function Page({children, back = '/', backLabel = 'Voltar ao início', className = ''}) {
  const [leaving, setLeaving] = useState(false)
  const {guide} = useDemo()
  const navigate = useNavigate()
  return (
    <div className={'demo demo-page ' + className}>
      <header className="demo-page-bar">
        <img src="/assets/branding/mesa-logo-header-v1.webp" alt="MESA" width="117" height="60" />
        <button
          type="button"
          className="demo-text-button"
          onClick={() => {
            if (back !== '/') navigate(back)
            else if (guide.mode) setLeaving(true)
            else navigate('/', {state: {fromDemo: true}})
          }}
        >
          <ArrowLeft size={16} aria-hidden="true" /> {backLabel}
        </button>
      </header>
      {children}
      {leaving && <LeaveDialog onClose={() => setLeaving(false)} />}
    </div>
  )
}

export function Start() {
  useTitle('Escolha um percurso')
  const {guide, perform, role, session} = useDemo()
  const start = useStartTour()
  const navigate = useNavigate()
  const [restart, setRestart] = useState(false)
  // A janela do mural só serve ao mural.
  useEffect(() => {
    if (role === 'child' && session.parent) navigate('/demo/mural', {replace: true})
  }, [role, session, navigate])
  const label = (mode, first) => {
    const {done, skipped, open} = tally(guide, mode)
    if (!done.length && !skipped.length) return first
    return open.length ? 'Continuar de onde parei' : 'Refazer o percurso'
  }
  const begin = mode => start(mode, {fresh: !tally(guide, mode).open.length})
  return (
    <Page>
      <main className="demo-start">
        <p className="demo-kicker">Caso 17 / {CASE_TITLE}</p>
        <h1>Como você quer conhecer o MESA?</h1>
        <p className="demo-lead">Um trem chegou à estação vazia. Descubra em qual plataforma ele parou.</p>
        <ul className="demo-choices">
          <li className="is-first">
            <span className="demo-kicker">01 / Comece por aqui</span>
            <h2>Tour simples</h2>
            <p className="demo-meta">Cerca de 3 minutos, 6 ações</p>
            <p>Role os dados, mova sua agente e conecte duas pistas.</p>
            <button type="button" className="btn btn-accent" onClick={() => void begin('simple')}>
              {label('simple', 'Começar tour simples')}
            </button>
          </li>
          <li>
            <span className="demo-kicker">02</span>
            <h2>Tour completo</h2>
            <p className="demo-meta">Cerca de 12 minutos, 18 etapas</p>
            <p>Conheça cada área e experimente os controles de jogador e mestre.</p>
            <button type="button" className="btn btn-outline" onClick={() => void begin('full')}>
              {label('full', 'Começar tour completo')}
            </button>
            <Link className="demo-text-button" to="/demo/indice">
              Ver o índice
            </Link>
          </li>
          <li>
            <span className="demo-kicker">03</span>
            <h2>Explorar livremente</h2>
            <p className="demo-meta">Sem limite de tempo</p>
            <p>Abra qualquer área e use “O que faz?” quando precisar.</p>
            <button type="button" className="btn btn-outline" onClick={() => navigate('/demo/areas')}>
              Escolher uma área
            </button>
          </li>
        </ul>
        <p className="demo-note">
          Você pode mudar de ideia a qualquer momento. Os dados de treino ficam separados da sua conta.
        </p>
        {guide.mode && (
          <button type="button" className="demo-text-button" onClick={() => setRestart(true)}>
            Recomeçar o caso
          </button>
        )}
      </main>
      {restart && <Restart perform={perform} onClose={() => setRestart(false)} />}
    </Page>
  )
}

function Restart({perform, onClose, onDone}) {
  return (
    <Confirm
      title="Recomeçar o caso?"
      text="A ficha, o mapa, o mural e o progresso voltam ao começo. Só a demonstração muda."
      action="Recomeçar"
      onClose={onClose}
      onConfirm={async () => {
        await perform('restart')
        onClose()
        onDone?.()
      }}
    />
  )
}

export function Index() {
  useTitle('Índice do tour completo')
  const {guide} = useDemo()
  const start = useStartTour()
  const {status} = guide.tours.full
  return (
    <Page back="/demo" backLabel="Trocar tour">
      <main className="demo-start">
        <p className="demo-kicker">Tour completo / 18 etapas</p>
        <h1>Vá direto ao que interessa.</h1>
        <p className="demo-lead">Cada etapa já abre com o que ela precisa.</p>
        <div className="demo-chapters">
          {CHAPTERS.map((chapter, index) => (
            <section key={chapter.id} aria-labelledby={'capitulo-' + chapter.id}>
              <span className="demo-kicker">Capítulo {index + 1}</span>
              <h2 id={'capitulo-' + chapter.id}>{chapter.name}</h2>
              <p>{chapter.text}</p>
              <ol>
                {chapterSteps(chapter.id).map(step => (
                  <li key={step.id}>
                    <button type="button" onClick={() => void start('full', {step: step.id})}>
                      <span aria-hidden="true">{two(TOURS.full.indexOf(step) + 1)}</span>
                      {step.title}
                      <Mark status={status[step.id]} />
                    </button>
                  </li>
                ))}
              </ol>
            </section>
          ))}
        </div>
      </main>
    </Page>
  )
}
function Mark({status}) {
  if (!status) return null
  return (
    <span className="demo-mark" data-state={status}>
      {status === 'done' ? <Check size={14} aria-hidden="true" /> : <SkipForward size={14} aria-hidden="true" />}
      {status === 'done' ? 'Feita' : 'Pulada'}
    </span>
  )
}

const AREAS = [
  ['ficha', 'Ficha de Lia', 'Perícias, recursos e inventário'],
  ['tabletop', 'Tabletop', 'Estação Norte e movimentação'],
  ['mural', 'Mural de investigação', 'Dois documentos para conectar'],
]
export function Areas() {
  useTitle('Explorar livremente')
  const {perform, guide} = useDemo()
  const start = useStartTour()
  const navigate = useNavigate()
  return (
    <Page back="/demo" backLabel="Trocar tour">
      <main className="demo-start">
        <p className="demo-kicker">Explorar livremente</p>
        <h1>Por onde você quer começar?</h1>
        <p className="demo-lead">Cada área abre pronta para uso. Nenhuma dica aparece sozinha.</p>
        <ul className="demo-choices demo-areas">
          {AREAS.map(([id, name, text]) => (
            <li key={id}>
              <span className={'demo-area-art is-' + id} aria-hidden="true" />
              <h2>{name}</h2>
              <p>{text}</p>
              <button
                type="button"
                className="btn btn-accent"
                onClick={async () => {
                  await perform('free.ready')
                  await perform('guide.free')
                  navigate('/demo/' + id)
                }}
              >
                Abrir <span className="visually-hidden">{name}</span>
              </button>
              <button type="button" className="demo-text-button" onClick={() => void start('full', {step: FIRST[id]})}>
                Iniciar guia aqui
              </button>
            </li>
          ))}
        </ul>
        {TOURS[guide.mode] && (
          <button type="button" className="demo-text-button" onClick={() => void start(guide.mode)}>
            Voltar ao percurso
          </button>
        )}
      </main>
    </Page>
  )
}
const FIRST = {ficha: 'ficha-pasta', tabletop: 'mesa-mapa', mural: 'mural-documento'}

export function Ending() {
  useTitle('Caso fechado')
  const {guide, perform, case: state} = useDemo()
  const start = useStartTour()
  const navigate = useNavigate()
  const [restart, setRestart] = useState(false),
    [leaving, setLeaving] = useState(false)
  const mode = guide.finished
  useEffect(() => {
    if (!mode) navigate('/demo', {replace: true})
  }, [mode, navigate])
  if (!mode) return null
  const {done, skipped} = tally(guide, mode)
  // Só quem ligou as pistas (ou escolheu a plataforma) lê que resolveu o caso.
  const solved = state.clues.platform !== null || state.mural.links.length > 0
  const modules = ['ficha', 'tabletop', 'mural'].filter(module =>
    done.some(step => (step.id === 'mural-abrir' ? 'mural' : step.module) === module)
  )
  const names = {ficha: 'pela ficha', tabletop: 'pelo tabletop', mural: 'pelo mural'}
  const passed = modules.map(module => names[module])
  return (
    <Page back="/demo" backLabel="Trocar tour">
      <main className="demo-ending">
        <div className="demo-ending-text">
          <p className="demo-kicker">{solved ? 'Caso fechado' : 'Fim do percurso'}</p>
          <h1>Plataforma 4.</h1>
          <p className="demo-lead">O trem das {MATCH_TIME} consta no registro. O bilhete é dessa mesma viagem.</p>
          {passed.length > 0 && (
            <p>Você passou {passed.length > 1 ? passed.slice(0, -1).join(', ') + ' e ' + passed.at(-1) : passed[0]}.</p>
          )}
          <div className="btn-row">
            <button
              type="button"
              className="btn btn-accent"
              onClick={async () => {
                await perform('free.ready')
                await perform('guide.free')
                navigate('/demo/areas')
              }}
            >
              Explorar livremente
            </button>
            <Link className="btn btn-outline" to="/demo">
              Trocar tour
            </Link>
            <button type="button" className="btn btn-outline" onClick={() => setRestart(true)}>
              Recomeçar o caso
            </button>
          </div>
          <div className="btn-row demo-ending-out">
            <button type="button" className="demo-text-button" onClick={() => setLeaving(true)}>
              Voltar ao início
            </button>
            <Link className="demo-text-button" to="/auth">
              Entrar no MESA
            </Link>
          </div>
        </div>
        <div className="demo-ending-list">
          <h2>O que você fez</h2>
          {done.length ? (
            <ul>
              {done.map(step => (
                <li key={step.id}>
                  <Check size={16} aria-hidden="true" /> {SUMMARY[step.id] ?? step.title}
                </li>
              ))}
            </ul>
          ) : (
            <p>Nenhuma etapa feita desta vez.</p>
          )}
          {skipped.length > 0 && (
            <>
              <h2>Etapas puladas</h2>
              <p>Dá para voltar a qualquer uma.</p>
              <ul className="demo-skipped">
                {skipped.map(step => (
                  <li key={step.id}>
                    <button
                      type="button"
                      className="demo-text-button"
                      onClick={() => void start(mode, {step: step.id})}
                    >
                      {step.title}
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </main>
      {restart && <Restart perform={perform} onClose={() => setRestart(false)} onDone={() => navigate('/demo')} />}
      {leaving && <LeaveDialog onClose={() => setLeaving(false)} />}
    </Page>
  )
}
