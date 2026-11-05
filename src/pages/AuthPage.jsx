import { useState } from 'react'
import { Navigate, useSearchParams } from 'react-router-dom'
import { ArrowRight, Dices, Eye, EyeOff, ShieldCheck } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { Brand } from '../components/UI'
import { supabase } from '../lib/supabase'
import { accountMode, safeNext } from '../../supabase/functions/_shared/account'

export default function AuthPage() {
  const [params] = useSearchParams()
  const { user, account, accountError, reloadAccount } = useAuth()
  const [username,setUsername] = useState('')
  const [password,setPassword] = useState('')
  const [visible,setVisible] = useState(false)
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const destination = safeNext(params.get('next'), `/app?modo=${accountMode(account)}`)
  if (user && account?.active) return <Navigate to={account.must_change_password ? `/trocar-senha?next=${encodeURIComponent(destination)}` : destination} replace />
  async function submit(e) {
    e.preventDefault(); setBusy(true); setError('')
    try {
      const {data,error} = await supabase.functions.invoke('private-auth',{body:{action:'login',username,password}})
      if (error || !data?.access_token || !data?.refresh_token) throw new Error('Não foi possível entrar. Confira usuário e senha ou tente novamente mais tarde.')
      const {error:sessionError} = await supabase.auth.setSession(data)
      if (sessionError) throw new Error('Não foi possível iniciar a sessão. Tente novamente.')
      setPassword('')
    } catch (err) { setError(err.message) } finally { setBusy(false) }
  }
  return <div className="auth-page">
    <div className="auth-left"><Brand/><div className="auth-left-content"><div className="auth-dice"><Dices size={85} strokeWidth={1.2}/></div><div className="eyebrow">SUA MESA, SEU GRUPO</div><h2>Toda história<br/>começa com uma <em>mesa.</em></h2></div><div className="auth-left-bottom">MESA · ACESSO PRIVADO</div></div>
    <main className="auth-right"><div className="auth-form-wrap"><div className="eyebrow">BEM-VINDO DE VOLTA</div><h1>Vamos continuar?</h1><p className="muted">Entre com a conta fornecida pelo administrador.</p>
    {user ? <><div role="alert" className="notice notice-error">{accountError || 'Acesso indisponível. Consulte o administrador.'}</div><div className="btn-row"><button className="btn btn-outline" onClick={() => reloadAccount()}>Verificar novamente</button><button className="btn btn-outline" onClick={async () => { const {error} = await supabase.auth.signOut(); if(error) setError('Não foi possível sair. Tente novamente.') }}>Sair</button></div></> : <form onSubmit={submit} className="auth-form">
      <label>Nome de usuário<input className="form-control" required maxLength={70} autoComplete="username" autoCapitalize="none" spellCheck={false} value={username} onChange={e=>setUsername(e.target.value)} placeholder="Seu nome de usuário"/></label>
      <label>Senha<div className="password-field"><input className="form-control" required maxLength={256} type={visible ? 'text' : 'password'} autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)}/><button className="icon-button" type="button" onClick={()=>setVisible(v=>!v)} aria-label={visible ? 'Ocultar senha' : 'Mostrar senha'} aria-pressed={visible}>{visible ? <EyeOff size={18}/> : <Eye size={18}/>}</button></div></label>
      <button className="btn btn-accent btn-lg w-100" disabled={busy}>{busy ? 'Entrando...' : 'Entrar na MESA'} <ArrowRight size={17}/></button>
    </form>}{error && <div className="notice notice-error" role="alert">{error}</div>}<p className="secure-note auth-secure"><ShieldCheck size={15}/> Grupo privado · contas administradas pelo proprietário.</p></div></main>
  </div>
}
