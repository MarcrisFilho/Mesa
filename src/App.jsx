import {lazy, Suspense} from 'react'
import {BrowserRouter, Navigate, Route, Routes, useLocation} from 'react-router-dom'
import {Database, ExternalLink} from 'lucide-react'
import {AuthProvider, useAuth} from './context/AuthContext'
import {isConfigured} from './lib/supabase'
import {Brand, Spinner} from './components/UI'
import {cacheScope} from './lib/cache-identity'
import {muralEnabled} from './lib/mural-window.js'
import {TV_PATH, presentationEnabled} from './lib/presentation.js'

const PasswordPage = lazy(() => import('./pages/PasswordPage'))
const AuthPage = lazy(() => import('./pages/AuthPage'))
const Dashboard = lazy(() => import('./pages/Dashboard'))
const CharacterPage = lazy(() => import('./pages/CharacterPage'))
const CampaignPage = lazy(() => import('./pages/CampaignPage'))
const CampaignDeletionPage = lazy(() => import('./pages/CampaignDeletionPage'))
const InvitePage = lazy(() => import('./pages/InvitePage'))
const CreationsPage = lazy(() => import('./pages/CreationsPage'))
const TabletopPage = lazy(() => import('./pages/TabletopPage'))
const MuralPage = lazy(() => import('./pages/MuralPage'))
const TvPage = lazy(() => import('./pages/TvPage'))
const AccountsPage = lazy(() => import('./pages/AccountsPage'))
const PrivateServices = lazy(() => import('./components/PrivateServices'))
const DiceTrayProvider = lazy(() => import('./components/dice-tray/DiceTrayProvider.jsx'))
// Desligar volta à rolagem direta, sem outra mudança: `VITE_BANDEJA_3D=false`.
const trayEnabled = import.meta.env.VITE_BANDEJA_3D !== 'false'
const DemoApp = lazy(() => import('./demo/DemoApp.jsx'))

// Endereços antigos da tela "Criações" continuam funcionando.
function LegacyHomebrewRedirect() {
  const {pathname, search} = useLocation()
  return <Navigate to={pathname.replace(/^\/criacoes/, '/homebrew') + search} replace />
}

function RequireAuth({children}) {
  const {user, loading, account} = useAuth()
  const location = useLocation()
  if (loading) return <Spinner text="Verificando sessão..." />
  if (!user) return <Navigate to={`/auth?next=${encodeURIComponent(location.pathname + location.search)}`} replace />
  if (!account?.active) return <Navigate to="/auth" replace />
  if (account.must_change_password)
    return <Navigate to={`/trocar-senha?next=${encodeURIComponent(location.pathname + location.search)}`} replace />
  return children
}
function RoutedApp() {
  const {loading, user, account} = useAuth()
  const location = useLocation()
  if (loading) return <Spinner text="Iniciando o MESA..." />
  // Descartar rascunhos e respostas da tela anterior ao mudar conta/objeto/modo.
  return (
    <Suspense fallback={<Spinner text="Carregando tela..." />}>
      <Routes key={`${cacheScope(user, account)}:${location.pathname}:${location.search}`}>
        <Route path="/" element={<AuthPage />} />
        <Route path="/trocar-senha" element={<PasswordPage />} />
        <Route path="/auth" element={<AuthPage />} />
        <Route
          path="/app"
          element={
            <RequireAuth>
              <Dashboard />
            </RequireAuth>
          }
        />
        <Route
          path="/personagens/:id"
          element={
            <RequireAuth>
              <CharacterPage />
            </RequireAuth>
          }
        />
        <Route
          path="/campanhas/:id"
          element={
            <RequireAuth>
              <CampaignPage />
            </RequireAuth>
          }
        />
        <Route
          path="/campanhas/:id/excluir"
          element={
            <RequireAuth>
              <CampaignDeletionPage />
            </RequireAuth>
          }
        />
        <Route
          path="/campanhas/:id/tabletop"
          element={
            <RequireAuth>
              <TabletopPage />
            </RequireAuth>
          }
        />
        {muralEnabled && (
          <Route
            path="/campanhas/:id/mural"
            element={
              <RequireAuth>
                <MuralPage />
              </RequireAuth>
            }
          />
        )}
        <Route
          path="/campanhas/:campaignId/fichas/:id"
          element={
            <RequireAuth>
              <CharacterPage />
            </RequireAuth>
          }
        />
        <Route path="/criacoes" element={<LegacyHomebrewRedirect />} />
        <Route path="/criacoes/:id" element={<LegacyHomebrewRedirect />} />
        <Route
          path="/homebrew"
          element={
            <RequireAuth>
              <CreationsPage />
            </RequireAuth>
          }
        />
        <Route
          path="/homebrew/:id"
          element={
            <RequireAuth>
              <CreationsPage />
            </RequireAuth>
          }
        />
        <Route
          path="/convite/:code"
          element={
            <RequireAuth>
              <InvitePage />
            </RequireAuth>
          }
        />
        <Route
          path="/contas"
          element={
            <RequireAuth>
              <AccountsPage />
            </RequireAuth>
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  )
}
function SetupScreen() {
  return (
    <div className="setup-screen">
      <Brand />
      <div className="setup-panel">
        <div className="setup-icon">
          <Database size={36} />
        </div>
        <div className="eyebrow">PRIMEIRO PASSO: CONECTAR O BANCO</div>
        <h1>O MESA está quase pronto.</h1>
        <p>
          O código já pode ser executado, mas falta conectar um projeto Supabase para ativar login, personagens e
          campanhas.
        </p>
        <ol>
          <li>
            Crie um projeto em{' '}
            <a href="https://supabase.com/dashboard" target="_blank" rel="noreferrer">
              Supabase Dashboard <ExternalLink size={13} />
            </a>
            .
          </li>
          <li>
            Siga <code>docs/AUTH_PRIVADA.md</code> para configurar a migração incremental e a Edge Function. Não
            reexecute a migração 001 em um banco existente.
          </li>
          <li>
            Copie <code>.env.example</code> para <code>.env.local</code> e configure a URL e a chave publicável.
          </li>
          <li>
            Reinicie <code>npm run dev</code>.
          </li>
        </ol>
        <p className="hint">Leia também o README.md. Nunca coloque a service_role/secret key no front-end.</p>
      </div>
    </div>
  )
}
// A demonstração é pública e fica fora da sessão: não monta login nem serviços privados.
export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route
          path="/demo/*"
          element={
            <Suspense fallback={<Spinner text="Abrindo demonstração..." />}>
              <DemoApp />
            </Suspense>
          }
        />
        <Route path="*" element={<PrivateApp />} />
      </Routes>
    </BrowserRouter>
  )
}
function PrivateApp() {
  if (!isConfigured) return <SetupScreen />
  return (
    <AuthProvider>
      <AppBody />
    </AuthProvider>
  )
}
function AppBody() {
  const {user, account, loading} = useAuth()
  // A TV não monta ficha, dados nem bandeja: só a sessão e a projeção pública.
  const tv = useLocation().pathname.match(TV_PATH)?.[1]
  const authorized = !loading && user && account?.active && !account.must_change_password
  if (tv && presentationEnabled(tv))
    return (
      <Suspense fallback={null}>
        <TvPage campaignId={tv} />
      </Suspense>
    )
  if (!authorized) return <RoutedApp />
  return (
    <Suspense fallback={<Spinner text="Carregando sessão..." />}>
      <PrivateServices key={cacheScope(user, account)} scope={cacheScope(user, account)}>
        {trayEnabled ? (
          <DiceTrayProvider scope={cacheScope(user, account)}>
            <RoutedApp />
          </DiceTrayProvider>
        ) : (
          <RoutedApp />
        )}
      </PrivateServices>
    </Suspense>
  )
}
