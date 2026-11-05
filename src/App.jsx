import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { Database, ExternalLink } from 'lucide-react'
import { AuthProvider, useAuth } from './context/AuthContext'
import { isConfigured } from './lib/supabase'
import { Brand, Spinner } from './components/UI'
import Home from './pages/Home'
import AuthPage from './pages/AuthPage'
import Dashboard from './pages/Dashboard'
import CharacterPage from './pages/CharacterPage'
import CampaignPage from './pages/CampaignPage'
import InvitePage from './pages/InvitePage'

function RequireAuth({ children }) {
  const { user, loading } = useAuth()
  const location = useLocation()
  if (loading) return <Spinner text="Verificando sessão..." />
  if (!user) return <Navigate to={`/auth?next=${encodeURIComponent(location.pathname + location.search)}`} replace />
  return children
}
function RoutedApp() {
  const { loading, user } = useAuth()
  const location = useLocation()
  if (loading) return <Spinner text="Iniciando o MESA..." />
  // Descartar rascunhos e respostas da tela anterior ao mudar conta/objeto/modo.
  return <Routes key={`${user?.id ?? 'anon'}:${location.pathname}:${location.search}`}>
    <Route path="/" element={<Home/>} />
    <Route path="/auth" element={<AuthPage/>} />
    <Route path="/app" element={<RequireAuth><Dashboard/></RequireAuth>} />
    <Route path="/personagens/:id" element={<RequireAuth><CharacterPage/></RequireAuth>} />
    <Route path="/campanhas/:id" element={<RequireAuth><CampaignPage/></RequireAuth>} />
    <Route path="/convite/:code" element={<InvitePage/>}/>
    <Route path="*" element={<Navigate to="/" replace/>}/>
  </Routes>
}
function SetupScreen() {
  return <div className="setup-screen"><Brand/><div className="setup-panel"><div className="setup-icon"><Database size={36}/></div><div className="eyebrow">PRIMEIRO PASSO: CONECTAR O BANCO</div><h1>O MESA está quase pronto.</h1><p>O código já pode ser executado, mas falta conectar um projeto Supabase para ativar login, personagens e campanhas.</p><ol><li>Crie um projeto em <a href="https://supabase.com/dashboard" target="_blank" rel="noreferrer">Supabase Dashboard <ExternalLink size={13}/></a>.</li><li>Rode o arquivo <code>supabase/migrations/001_initial.sql</code> no SQL Editor.</li><li>Copie <code>.env.example</code> para <code>.env.local</code> e configure a URL e a chave publicável.</li><li>Reinicie <code>npm run dev</code>.</li></ol><p className="hint">Leia também o README.md. Nunca coloque a service_role/secret key no front-end.</p></div></div>
}
export default function App() {
  if (!isConfigured) return <BrowserRouter><SetupScreen/></BrowserRouter>
  return <AuthProvider><BrowserRouter><RoutedApp/></BrowserRouter></AuthProvider>
}
