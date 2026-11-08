import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useState } from 'react'
import { BookUser, LogOut, Shield, Swords, Library } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { Brand } from './UI'
import { errorMessage } from '../lib/utils'

export default function Shell({ children, mode = 'jogador', sceneSidebar = null, tabletop = false }) {
  const { account } = useAuth()
  const canMaster = ['admin','master'].includes(account?.role)
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const charactersActive = pathname.startsWith('/personagens') || (pathname === '/app' && mode === 'jogador')
  const campaignsActive = pathname.startsWith('/campanhas') || (pathname === '/app' && mode === 'mestre')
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
  return <div className={`shell ${tabletop ? 'shell-tabletop' : ''}`}><a className="skip-link" href="#conteudo">Pular para o conteúdo</a>
    <aside className="sidebar">
      <Brand />
      <div className="sidebar-kicker">BIBLIOTECA</div>
      <nav className="side-nav" aria-label="Navegação principal">
        <Link to="/app?modo=jogador" className={`side-link ${charactersActive ? 'active' : ''}`} aria-current={charactersActive ? 'page' : undefined}><BookUser size={18}/> Personagens</Link>
        {canMaster && <Link to="/app?modo=mestre" className={`side-link ${campaignsActive ? 'active' : ''}`} aria-current={campaignsActive ? 'page' : undefined}><Swords size={18}/> Campanhas</Link>}

        <Link to="/criacoes" className={`side-link ${pathname.startsWith('/criacoes') ? 'active' : ''}`} aria-current={pathname.startsWith('/criacoes') ? 'page' : undefined}><Library size={18}/> Criações</Link>
      </nav>
      {sceneSidebar}
      <div className="sidebar-foot"><span className="side-tip"><Shield size={16}/> Acesso privado</span><button className="side-link signout" aria-label="Sair da conta" disabled={busy} onClick={signOut}><LogOut size={18}/> Sair da conta</button></div>
    </aside>
    <div className="workspace">
      <header className="topbar"><div className="topbar-title"><span className="online-dot"/> {mode === 'mestre' ? 'ÁREA DO MESTRE' : 'ÁREA DO JOGADOR'}</div><div className="topbar-actions"><span className="switch-mode">{account?.display_name}</span><span className="avatar" title={account?.display_name}>{account?.display_name?.slice(0, 1)?.toUpperCase() || '?'}</span></div></header>
      <main id="conteudo" className="workspace-main">{error && <div className="notice notice-error" role="alert">{error}</div>}{children}</main>
      <footer className="workspace-footer"><span>MESA · ambiente privado</span><span>Personagens e campanhas</span></footer>
    </div>
  </div>
}
