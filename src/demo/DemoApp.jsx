import {lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState} from 'react'
import {Navigate, Route, Routes, useLocation, useNavigate} from 'react-router-dom'
import {QueryClientProvider} from '@tanstack/react-query'
import {CircleHelp} from 'lucide-react'
import {AuthContext} from '../context/AuthContext.jsx'
import {cacheScope, queryClient, setQueryIdentity} from '../lib/query-cache.js'
import {Spinner} from '../components/UI.jsx'
import {createDemoClient} from './client/client.js'
import {DemoContext, useDemo} from './context.js'
import Guide from './guide/Guide.jsx'
import HelpLayer from './help/Help.jsx'
import {LeaveDialog} from './screens/Leave.jsx'
import {Areas, Ending, Index, Start} from './screens/Screens.jsx'
import {DemoSession} from './state/session.js'
import './demo.css'

const SheetModule = lazy(() => import('./modules/SheetModule.jsx'))
const TabletopModule = lazy(() => import('./modules/TabletopModule.jsx'))
const MuralModule = lazy(() => import('./modules/MuralModule.jsx'))

const MODULES = {
  ficha: ['Ficha', SheetModule],
  tabletop: ['Tabletop', TabletopModule],
  mural: ['Mural de investigação', MuralModule],
}

// A demo fica fora do login: usa um usuário fictício e um cliente local no lugar do Supabase.
export default function DemoApp() {
  const [parts] = useState(() => {
    const session = new DemoSession()
    return {session, client: createDemoClient(session), perform: session.perform}
  })
  const {session} = parts
  const [user, setUser] = useState(session.state.case.ids.user)
  useEffect(() => session.subscribe(() => setUser(session.state.case.ids.user)), [session])
  const auth = useMemo(
    () => ({
      user: {id: user},
      account: {user_id: user, active: true, must_change_password: false, role: 'player', display_name: 'Visitante'},
      session: null,
      loading: false,
    }),
    [user]
  )
  // Acontece antes dos filhos: as consultas deles conferem esta identidade.
  const scope = cacheScope(auth.user, auth.account)
  useMemo(() => setQueryIdentity(scope), [scope])
  useEffect(() => {
    setQueryIdentity(scope)
    return () => setQueryIdentity('')
  }, [scope])
  // As telas só entram depois que a janela sabe seu papel (página principal ou mural).
  const [started, setStarted] = useState(false)
  useEffect(() => {
    const stop = session.start()
    void session.claim()
    setStarted(true)
    return stop
  }, [session])
  if (!started) return <Spinner text="Abrindo demonstração..." />
  return (
    <AuthContext.Provider value={auth}>
      <QueryClientProvider client={queryClient}>
        <DemoContext.Provider value={parts}>
          <Routes>
            <Route index element={<Start />} />
            <Route path="indice" element={<Index />} />
            <Route path="areas" element={<Areas />} />
            <Route path="fim" element={<Ending />} />
            {Object.keys(MODULES).map(name => (
              <Route key={name} path={name} element={<ModuleScreen module={name} />} />
            ))}
            <Route path="*" element={<Navigate to="/demo" replace />} />
          </Routes>
        </DemoContext.Provider>
      </QueryClientProvider>
    </AuthContext.Provider>
  )
}

function ModuleScreen({module}) {
  const {guide, role, perform, session, case: state} = useDemo()
  const navigate = useNavigate()
  const {pathname} = useLocation()
  const [help, setHelp] = useState(false),
    [leaving, setLeaving] = useState(false)
  const helpButton = useRef(null)
  const [name, Module] = MODULES[module]
  useEffect(() => {
    if (module !== 'mural') document.title = `${name} | Demonstração do MESA`
  }, [module, name, pathname])
  // Link direto, sem percurso escolhido: a área abre pronta, em exploração livre.
  const bare = !guide.mode
  useEffect(() => {
    if (!bare || role === 'child') return
    void perform('free.ready').then(() => perform('guide.free'))
  }, [bare, role, perform])
  const finished = guide.finished
  useEffect(() => {
    if (finished && role === 'host') navigate('/demo/fim')
  }, [finished, role, navigate])
  const closeHelp = useCallback(() => {
    setHelp(false)
    helpButton.current?.focus({preventScroll: true})
  }, [])
  if (bare) return <Spinner text="Preparando o caso..." />
  return (
    <div className={'demo demo-shell demo-in-' + module} data-role={state.role}>
      <a className="skip-link" href="#demo-conteudo">
        Pular para o conteúdo
      </a>
      <header className="demo-bar">
        <button
          type="button"
          className="demo-logo"
          aria-label="Ver as áreas da demo"
          onClick={() => role === 'host' && navigate('/demo/areas')}
        >
          <img src="/assets/branding/mesa-logo-header-v1.webp" alt="MESA" width="84" height="43" />
        </button>
        <p className="demo-kicker demo-where">
          <span>Demo /</span> {name}
        </p>
        <div className="demo-bar-actions">
          <button
            type="button"
            ref={helpButton}
            className="demo-bar-button"
            aria-pressed={help}
            data-demo="ajuda"
            onClick={() => setHelp(value => !value)}
          >
            <CircleHelp size={17} aria-hidden="true" /> O que faz?
          </button>
          {role === 'child' ? (
            <button type="button" className="demo-bar-button" onClick={() => session.parent.front()}>
              Voltar ao tabletop
            </button>
          ) : (
            <>
              {module === 'mural' && (
                <button type="button" className="demo-bar-button" onClick={() => navigate('/demo/tabletop')}>
                  Voltar ao tabletop
                </button>
              )}
              <button type="button" className="demo-bar-button" onClick={() => navigate('/demo')}>
                Trocar tour
              </button>
              <button type="button" className="demo-bar-button" onClick={() => setLeaving(true)}>
                Sair
              </button>
            </>
          )}
        </div>
      </header>
      <main id="demo-conteudo" className="demo-main-area" tabIndex={-1}>
        <Suspense fallback={<Spinner text="Abrindo..." />}>
          <Module key={state.ids.character} />
        </Suspense>
      </main>
      <Guide module={module} />
      <HelpLayer module={module} armed={help} onArm={setHelp} onClose={closeHelp} />
      {role === 'child' && finished && <ChildEnding />}
      {leaving && <LeaveDialog onClose={() => setLeaving(false)} />}
    </div>
  )
}

function ChildEnding() {
  const {session} = useDemo()
  return (
    <section className="demo-child-end" role="status">
      <h2>Plataforma 4.</h2>
      <p>O caso está fechado. O resumo do que você fez está na página principal.</p>
      <button type="button" className="btn btn-accent" onClick={() => session.parent.front()}>
        Ver o resumo
      </button>
    </section>
  )
}
