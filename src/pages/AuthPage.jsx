import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Dices, Eye, EyeOff, ShieldCheck, Swords, UserRound } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { Brand } from '../components/UI'
import { supabase } from '../lib/supabase'
import { errorMessage } from '../lib/utils'

export default function AuthPage() {
  const [params] = useSearchParams()
  const mode = params.get('modo') === 'mestre' ? 'mestre' : 'jogador'
  const next = params.get('next')
  let destination = `/app?modo=${mode}`
  try {
    const candidate = new URL(next, window.location.origin)
    if (next?.startsWith('/') && candidate.origin === window.location.origin && candidate.pathname !== '/auth') {
      destination = candidate.pathname + candidate.search + candidate.hash
    }
  } catch { /* Usar o painel se o destino for inválido. */ }
  const { user } = useAuth()
  const navigate = useNavigate()
  const [register, setRegister] = useState(false)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [visible, setVisible] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  useEffect(() => { if (user) navigate(destination, { replace: true }) }, [user, navigate, destination])
  async function submit(e) {
    e.preventDefault(); setError(''); setMessage(''); setBusy(true)
    try {
      if (register) {
        const emailRedirectTo = `${window.location.origin}/auth?modo=${mode}&next=${encodeURIComponent(destination)}`
        const { data, error } = await supabase.auth.signUp({ email, password, options: { data: { display_name: name.trim() }, emailRedirectTo } })
        if (error) throw error
        if (data.session) navigate(destination, { replace: true })
        else setMessage('Conta solicitada! Confira seu e-mail para confirmar o cadastro. Depois, volte e faça login.')
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password })
        if (error) throw error
        navigate(destination, { replace: true })
      }
    } catch (err) { setError(errorMessage(err)) } finally { setBusy(false) }
  }
  return <div className="auth-page">
    <div className="auth-left"><Link to="/" className="return-link"><ArrowLeft size={16}/> Voltar ao início</Link><div className="auth-left-content"><Brand/><div className="auth-dice"><Dices size={85} strokeWidth={1.2}/></div><div className="eyebrow">O PRÓXIMO CAPÍTULO COMEÇA AQUI</div><h2>Todo herói precisa<br/>de uma <em>história.</em></h2><p>E toda história precisa de uma mesa.</p></div><div className="auth-left-bottom">MESA · SUA JORNADA COMEÇA AGORA</div></div>
    <div className="auth-right"><div className="auth-form-wrap"><div className="eyebrow">{register ? 'CRIE SUA CONTA' : 'BEM-VINDO DE VOLTA'}</div><h1>{register ? 'A aventura te espera.' : 'Vamos continuar?'}</h1><p className="muted">{register ? 'Uma conta para acessar os dois modos.' : 'Entre para acessar seus personagens e campanhas.'}</p>
    <div className="mode-chooser"><Link to={`/auth?modo=jogador${next ? `&next=${encodeURIComponent(next)}` : ''}`} className={mode === 'jogador' ? 'selected' : ''}><UserRound size={17}/> Jogador</Link><Link to={`/auth?modo=mestre${next ? `&next=${encodeURIComponent(next)}` : ''}`} className={mode === 'mestre' ? 'selected' : ''}><Swords size={17}/> Mestre</Link></div>
    <form onSubmit={submit} className="auth-form">{register && <label>Como quer ser chamado?<input className="form-control" required maxLength={70} value={name} onChange={e => setName(e.target.value)} placeholder="Seu nome ou apelido"/></label>}
      <label>E-mail<input className="form-control" required type="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="seu@email.com"/></label>
      <label>Senha<div className="password-field"><input className="form-control" required minLength={6} type={visible ? 'text' : 'password'} autoComplete={register ? 'new-password' : 'current-password'} value={password} onChange={e => setPassword(e.target.value)} placeholder="Mínimo de 6 caracteres"/><button className="icon-button" type="button" onClick={() => setVisible(v => !v)} aria-label={visible ? 'Ocultar senha' : 'Mostrar senha'}>{visible ? <EyeOff size={18}/> : <Eye size={18}/>}</button></div></label>
      {error && <div className="notice notice-error" role="alert">{error}</div>}{message && <div className="notice notice-success" role="status">{message}</div>}
      <button type="submit" className="btn btn-accent btn-lg w-100" disabled={busy}>{busy ? 'Aguarde...' : register ? 'Criar minha conta' : 'Entrar na MESA'} <ArrowRight size={17}/></button>
    </form><div className="auth-toggle">{register ? 'Já tem uma conta?' : 'Ainda não tem uma conta?'} <button onClick={() => { setRegister(!register); setError(''); setMessage('') }}>{register ? 'Faça login' : 'Crie uma agora'}</button></div><p className="secure-note auth-secure"><ShieldCheck size={15}/> Uma conta serve para jogador e mestre.</p></div></div>
  </div>
}
