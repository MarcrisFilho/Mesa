import {useState} from 'react'
import {Navigate, useSearchParams} from 'react-router-dom'
import {ArrowRight, Compass, Eye, EyeOff, Flame, Shield, ShieldCheck, Swords} from 'lucide-react'
import {useAuth} from '../context/AuthContext'
import {Brand} from '../components/UI'
import {supabase} from '../lib/supabase'
import {accountMode, safeNext} from '../../supabase/functions/_shared/account'
import '../brand/screens/auth-hero.css'

// Ficha de agente de cada classe no quadro de investigação da entrada.
const AGENTS = [
  ['combatente', 'Combatente', 'Linha de frente', Swords],
  ['especialista', 'Especialista', 'Perícia e método', Compass],
  ['ocultista', 'Ocultista', 'Rituais e o outro lado', Flame],
  ['sobrevivente', 'Sobrevivente', 'Resistir ao horror', Shield],
]

function AuthHero() {
  return (
    <header className="auth-left auth-hero">
      <p className="auth-hero-file">
        <span>Arquivo nº 0001</span>
        <span aria-hidden="true">·</span>
        <span>Acesso restrito</span>
      </p>
      <div className="auth-hero-brand">
        <Brand />
        <span className="auth-hero-stamp" aria-hidden="true">
          Confidencial
        </span>
      </div>
      <h2 className="auth-hero-title">
        Toda investigação começa <span className="auth-hero-redact">na mesa</span>
      </h2>
      <p className="auth-hero-lead">
        Fichas, rituais, combates e mapas do grupo reunidos num só dossiê. Plataforma privada de RPG.
      </p>
      <div className="auth-hero-board">
        <svg className="auth-hero-string" viewBox="0 0 400 40" preserveAspectRatio="none" aria-hidden="true">
          <path d="M20 22 C 80 36, 120 4, 150 18 S 240 36, 260 16 S 350 4, 380 24" />
        </svg>
        <ol aria-label="Classes de agente">
          {AGENTS.map(([tint, name, role, Icon], index) => (
            <li key={tint} data-tint={tint} style={{'--i': index}}>
              <span className="auth-hero-pin" aria-hidden="true" />
              <Icon size={20} strokeWidth={1.6} aria-hidden="true" />
              <small>Agente · 0{index + 1}</small>
              <strong>{name}</strong>
              <span>{role}</span>
            </li>
          ))}
        </ol>
      </div>
    </header>
  )
}

export default function AuthPage() {
  const [params] = useSearchParams()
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
    <div className="auth-page auth-page-hero">
      <AuthHero />
      <main className="auth-right">
        <div className="auth-form-wrap">
          <div className="eyebrow">ACESSO À MESA</div>
          <h1>Entrar</h1>
          <p className="muted">Use o nome de usuário e a senha da sua conta.</p>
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
                {busy ? 'Entrando...' : 'Entrar na MESA'} <ArrowRight size={17} />
              </button>
            </form>
          )}
          {error && (
            <div className="notice notice-error" role="alert">
              {error}
            </div>
          )}
          <p className="secure-note auth-secure">
            <ShieldCheck size={15} /> Grupo privado · contas administradas pelo proprietário.
          </p>
        </div>
      </main>
    </div>
  )
}
