import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useState } from 'react'
import { BookUser, LayoutDashboard, LogOut, Shield, Swords, UserRound } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { Brand } from './UI'
import { errorMessage } from '../lib/utils'

export default function Shell({ children, mode = 'jogador' }) {
  const { user } = useAuth()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const panel = `/app?modo=${mode}`
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function signOut() {
    setBusy(true); setError('')
    try {
      const { error } = await supabase.auth.signOut()
      if (error) throw error
      navigate('/')
    } catch (err) { setError(errorMessage(err)) } finally { setBusy(false) }
  }
  return <div className="shell">
    <aside className="sidebar">
      <Brand />
      <div className="sidebar-kicker">SUA CENTRAL</div>
      <nav className="side-nav" aria-label="Navegação principal">
        <Link to={panel} className={`side-link ${pathname === '/app' ? 'active' : ''}`} aria-label="Visão geral"><LayoutDashboard size={18}/> Visão geral</Link>
        <Link to="/app?modo=jogador" className="side-link" aria-label="Meus personagens"><BookUser size={18}/> Meus personagens</Link>
        <Link to="/app?modo=mestre" className="side-link" aria-label="Minhas campanhas"><Swords size={18}/> Minhas campanhas</Link>
      </nav>
      <div className="sidebar-foot"><span className="side-tip"><Shield size={16}/> v0.1 · Fundação</span><button className="side-link signout" aria-label="Sair da conta" disabled={busy} onClick={signOut}><LogOut size={18}/> Sair da conta</button></div>
    </aside>
    <div className="workspace">
      <header className="topbar"><div className="topbar-title"><span className="online-dot"/> {mode === 'mestre' ? 'ÁREA DO MESTRE' : 'ÁREA DO JOGADOR'}</div><div className="topbar-actions"><Link to={`/app?modo=${mode === 'mestre' ? 'jogador' : 'mestre'}`} className="switch-mode">{mode === 'mestre' ? <UserRound size={16}/> : <Swords size={16}/>} Trocar para {mode === 'mestre' ? 'jogador' : 'mestre'}</Link><span className="avatar" title={user?.email}>{user?.email?.slice(0, 1)?.toUpperCase() || '?'}</span></div></header>
      <main className="workspace-main">{error && <div className="notice notice-error" role="alert">{error}</div>}{children}</main>
      <footer className="workspace-footer"><span>MESA · toda história começa com uma mesa</span><span>Primeira etapa de desenvolvimento</span></footer>
    </div>
  </div>
}
