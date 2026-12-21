import {useState} from 'react'
import {Link, Navigate, useLocation, useSearchParams} from 'react-router-dom'
import {ArrowLeft, Eye, EyeOff} from 'lucide-react'
import {useAuth} from '../context/AuthContext'
import {Brand} from '../components/UI'
import {supabase} from '../lib/supabase'
import {clearRecoveryPassword, saveRecoveryPassword} from '../lib/recovery-password'
import {accountMode, safeNext} from '../../supabase/functions/_shared/account'
import LandingPage from './LandingPage'
import '../brand/screens/login.css'

function ForgotPassword({initial}) {
  const [username, setUsername] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const {data, error} = await supabase.functions.invoke('private-auth', {body: {action: 'recover', username}})
      if (error || !data?.access_token || !data?.temporary_password) {
        let message = 'Não foi possível recuperar agora. Tente mais tarde ou fale com o administrador.'
        try {
          message = (await error?.context?.json())?.error || message
        } catch {
          /* resposta indisponível */
        }
        throw new Error(message)
      }
      saveRecoveryPassword(data.temporary_password)
      const {error: sessionError} = await supabase.auth.setSession({
        access_token: data.access_token,
        refresh_token: data.refresh_token,
      })
      if (sessionError) throw new Error('Não foi possível iniciar a sessão. Tente novamente.')
    } catch (err) {
      clearRecoveryPassword()
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <details className="login-forgot" onToggle={e => e.currentTarget.open && !username && setUsername(initial)}>
      <summary>Esqueci minha senha</summary>
      <form className="auth-form" onSubmit={submit}>
        <p>Digite seu nome de usuário. Você entra na conta e cria uma senha nova na hora.</p>
        <label>
          Nome de usuário da conta
          <input
            className="form-control"
            required
            maxLength={70}
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            value={username}
            onChange={e => setUsername(e.target.value)}
            placeholder="Seu nome de usuário"
          />
        </label>
        <button className="btn btn-outline w-100" disabled={busy}>
          {busy ? 'Entrando...' : 'Criar senha nova'}
        </button>
      </form>
      {error && (
        <div className="notice notice-error" role="alert">
          {error}
        </div>
      )}
    </details>
  )
}

export default function AuthPage() {
  const [params] = useSearchParams()
  const {pathname, search} = useLocation()
  const {user, account, accountError, reloadAccount} = useAuth()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [visible, setVisible] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const destination = safeNext(params.get('next'), `/app?modo=${accountMode(account)}`)
  if (user && account?.active)
    return (
      <Navigate
        to={account.must_change_password ? `/trocar-senha?next=${encodeURIComponent(destination)}` : destination}
        replace
      />
    )
  // Conta bloqueada ou sem perfil precisa ver o aviso, mesmo entrando pela raiz.
  if (pathname === '/' && !user) return <LandingPage signIn={`/auth${search}`} />
  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const {data, error} = await supabase.functions.invoke('private-auth', {
        body: {action: 'login', username, password},
      })
      if (error || !data?.access_token || !data?.refresh_token)
        throw new Error('Não foi possível entrar. Confira usuário e senha ou tente novamente mais tarde.')
      const {error: sessionError} = await supabase.auth.setSession(data)
      if (sessionError) throw new Error('Não foi possível iniciar a sessão. Tente novamente.')
      setPassword('')
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="login-screen">
      <header className="login-top">
        <Brand variant="header" />
        <Link className="login-back" to="/">
          <ArrowLeft size={18} aria-hidden="true" /> Página inicial
        </Link>
      </header>
      <main className="login-panel">
        <div>
          <h1>Entrar no MESA</h1>
          <p className="muted">
            {params.get('next') && !user
              ? 'Você precisa estar conectado. Depois de entrar, voltamos para a página que você abriu.'
              : 'Use o nome de usuário e a senha da sua conta.'}
          </p>
          {user ? (
            <>
              <div role="alert" className="notice notice-error">
                {accountError || 'Acesso indisponível. Consulte o administrador.'}
              </div>
              <div className="btn-row">
                <button className="btn btn-outline" onClick={() => reloadAccount()}>
                  Verificar novamente
                </button>
                <button
                  className="btn btn-outline"
                  onClick={async () => {
                    const {error} = await supabase.auth.signOut()
                    if (error) setError('Não foi possível sair. Tente novamente.')
                  }}
                >
                  Sair
                </button>
              </div>
            </>
          ) : (
            <form onSubmit={submit} className="auth-form">
              <label>
                Nome de usuário
                <input
                  className="form-control"
                  required
                  autoFocus
                  maxLength={70}
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={username}
                  onChange={e => setUsername(e.target.value)}
                  placeholder="Seu nome de usuário"
                />
              </label>
              <label>
                Senha
                <div className="password-field">
                  <input
                    className="form-control"
                    required
                    maxLength={256}
                    type={visible ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={password}
                    onChange={e => setPassword(e.target.value)}
                  />
                  <button
                    className="icon-button"
                    type="button"
                    onClick={() => setVisible(v => !v)}
                    aria-label={visible ? 'Ocultar senha' : 'Mostrar senha'}
                    aria-pressed={visible}
                  >
                    {visible ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              </label>
              <button className="btn btn-accent btn-lg w-100" disabled={busy}>
                {busy ? 'Entrando...' : 'Entrar'}
              </button>
            </form>
          )}
          {error && (
            <div className="notice notice-error" role="alert">
              {error}
            </div>
          )}
          {!user && <ForgotPassword initial={username} />}
          <p className="login-note">Sem conta? Fale com o administrador do grupo.</p>
        </div>
      </main>
    </div>
  )
}
