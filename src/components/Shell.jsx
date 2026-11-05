import { Link, useLocation, useNavigate } from 'react-router-dom'
import { BookUser, DoorOpen, LayoutDashboard, LogOut, Plus, Shield, Swords, UserRound } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { Brand } from './UI'

export default function Shell({ children, mode = 'jogador' }) {
  const { user } = useAuth()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const panel = `/app?modo=${mode}`
  async function signOut() { const { error } = await supabase.auth.signOut(); if (!error) navigate('/') }
  return <div className="shell">
    <aside className="sidebar">
      <Brand />
      <div className="sidebar-kicker">SUA CENTRAL</div>
      <nav className="side-nav" aria-label="Navegação principal">
        <Link to={panel} className={`side-link ${pathname === '/app' ? 'active' : ''}`}><LayoutDashboard size={18}/> Visão geral</Link>
        <Link to="/app?modo=jogador" className="side-link"><BookUser size={18}/> Meus personagens</Link>
        <Link to="/app?modo=mestre" className="side-link"><Swords size={18}/> Minhas campanhas</Link>
      </nav>
      <div className="sidebar-foot"><span className="side-tip"><Shield size={16}/> v0.1 · Fundação</span><button className="side-link signout" onClick={signOut}><LogOut size={18}/> Sair da conta</button></div>
    </aside>
    <div className="workspace">
      <header className="topbar"><div className="topbar-title"><span className="online-dot"/> {mode === 'mestre' ? 'ÁREA DO MESTRE' : 'ÁREA DO JOGADOR'}</div><div className="topbar-actions"><Link to={`/app?modo=${mode === 'mestre' ? 'jogador' : 'mestre'}`} className="switch-mode">{mode === 'mestre' ? <UserRound size={16}/> : <Swords size={16}/>} Trocar para {mode === 'mestre' ? 'jogador' : 'mestre'}</Link><span className="avatar" title={user?.email}>{user?.email?.slice(0, 1)?.toUpperCase() || '?'}</span></div></header>
      <main className="workspace-main">{children}</main>
      <footer className="workspace-footer"><span>MESA · toda história começa com uma mesa</span><span>Primeira etapa de desenvolvimento</span></footer>
    </div>
  </div>
}
