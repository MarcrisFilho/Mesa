import {Link, useLocation, useNavigate} from 'react-router-dom'
import {useState} from 'react'
import {BookUser, ChevronDown, KeyRound, Library, LogOut, Menu, Shield, Swords, X} from 'lucide-react'
import {supabase} from '../lib/supabase'
import {useAuth} from '../context/AuthContext'
import {Brand} from './UI'
import LocalImageStorage from './LocalImageStorage'
import ConnectionNotice from './ConnectionNotice'
import SoundSettings from './SoundSettings'
import {errorMessage} from '../lib/utils'

export default function Shell({children, mode = 'jogador', sceneSidebar = null, tabletop = false}) {
  const {account, user} = useAuth()
  const canMaster = ['admin', 'master'].includes(account?.role)
  const navigate = useNavigate()
  const {pathname} = useLocation()
  const charactersActive = pathname.startsWith('/personagens') || (pathname === '/app' && mode === 'jogador')
  const campaignsActive = pathname.startsWith('/campanhas') || (pathname === '/app' && mode === 'mestre')
  const creationsActive = pathname.startsWith('/homebrew') || pathname.startsWith('/criacoes')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [menuOpen, setMenuOpen] = useState(false)
  async function signOut() {
    setBusy(true)
    setError('')
    try {
      const {error} = await supabase.auth.signOut()
      if (error) throw error
      navigate('/')
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div
      className={`shell ${tabletop ? 'shell-tabletop' : ''} ${tabletop || pathname.startsWith('/personagens/') || pathname.includes('/fichas/') ? 'shell-plain' : ''}`}
    >
      <a className="skip-link" href="#conteudo">
        Pular para o conteúdo
      </a>
      <div className="workspace">
        <header className="topbar">
          <Brand to="/app?modo=jogador" variant="header" />
          <button
            type="button"
            className="nav-toggle"
            aria-label={menuOpen ? 'Fechar menu' : 'Abrir menu'}
            aria-expanded={menuOpen}
            aria-controls="mesa-main-nav"
            onClick={() => setMenuOpen(value => !value)}
          >
            {menuOpen ? <X size={22} /> : <Menu size={22} />}
          </button>
          <nav id="mesa-main-nav" className={`top-nav ${menuOpen ? 'is-open' : ''}`} aria-label="Navegação principal">
            <Link
              to="/app?modo=jogador"
              className={`side-link ${charactersActive ? 'active' : ''}`}
              aria-current={charactersActive ? 'page' : undefined}
              onClick={() => setMenuOpen(false)}
            >
              <BookUser size={21} />
              <span>Personagens</span>
            </Link>
            {canMaster && (
              <Link
                to="/app?modo=mestre"
                className={`side-link ${campaignsActive ? 'active' : ''}`}
                aria-current={campaignsActive ? 'page' : undefined}
                onClick={() => setMenuOpen(false)}
              >
                <Swords size={21} />
                <span>Campanhas</span>
              </Link>
            )}
            <Link
              to="/homebrew"
              className={`side-link ${creationsActive ? 'active' : ''}`}
              aria-current={creationsActive ? 'page' : undefined}
              onClick={() => setMenuOpen(false)}
            >
              <Library size={21} />
              <span>Homebrew</span>
            </Link>
          </nav>
          <div className="topbar-end">
            <div className="topbar-slot" data-topbar-slot />
            <SoundSettings />
            <details className="account-menu">
              <summary aria-label={`Conta de ${account?.display_name ?? 'usuário'}`}>
                <span className="account-name">{account?.display_name}</span>
                <span className="avatar" aria-hidden="true">
                  {account?.display_name?.slice(0, 1)?.toUpperCase() || '?'}
                </span>
                <ChevronDown size={15} />
              </summary>
              <div className="account-menu-content">
                <span className="side-tip">
                  <Shield size={15} /> Acesso privado
                </span>
                <LocalImageStorage userId={user?.id} />
                {account?.role === 'admin' && (
                  <Link to="/contas" className="side-link">
                    <KeyRound size={17} /> Contas e senhas
                  </Link>
                )}
                <button type="button" className="side-link signout" disabled={busy} onClick={signOut}>
                  <LogOut size={17} /> Sair da conta
                </button>
              </div>
            </details>
          </div>
        </header>
        <ConnectionNotice />
        {sceneSidebar && <aside className="scene-panel">{sceneSidebar}</aside>}
        <main id="conteudo" className="workspace-main">
          {error && (
            <div className="notice notice-error" role="alert">
              {error}
            </div>
          )}
          {children}
        </main>
        <footer className="workspace-footer">
          <span>MESA · ambiente privado</span>
          <span>Personagens e campanhas</span>
        </footer>
      </div>
    </div>
  )
}
