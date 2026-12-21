import {useState} from 'react'
import {Navigate, useSearchParams} from 'react-router-dom'
import {Eye, EyeOff} from 'lucide-react'
import {useAuth} from '../context/AuthContext'
import {supabase} from '../lib/supabase'
import {Brand} from '../components/UI'
import {accountMode, safeNext, validPassword} from '../../supabase/functions/_shared/account'
export default function PasswordPage() {
  const {user, account, reloadAccount} = useAuth()
  const [params] = useSearchParams()
  const [current, setCurrent] = useState(''),
    [password, setPassword] = useState(''),
    [confirm, setConfirm] = useState('')
  const [visible, setVisible] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  if (!user || !account?.active) return <Navigate to="/auth" replace />
  if (!account.must_change_password)
    return <Navigate to={safeNext(params.get('next'), `/app?modo=${accountMode(account)}`)} replace />
  async function submit(e) {
    e.preventDefault()
    setError('')
    if (!validPassword(password) || password !== confirm || password === current) {
      setError(
        'Use uma nova senha diferente da atual, com pelo menos 12 caracteres e até 72 bytes. As duas entradas devem ser iguais.'
      )
      return
    }
    setBusy(true)
    try {
      const {data, error} = await supabase.functions.invoke('private-auth', {
        body: {action: 'change-password', current_password: current, password},
      })
      if (error || !data?.ok)
        throw new Error('Não foi possível trocar a senha. Confira a senha atual e tente novamente.')
      setCurrent('')
      setPassword('')
      setConfirm('')
      await reloadAccount({fresh: true})
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <main className="setup-screen">
      <Brand />
      <section className="setup-panel">
        <div className="eyebrow">SENHA TEMPORÁRIA</div>
        <h1>Defina sua senha pessoal.</h1>
        <p>
          Você entrou com uma senha temporária (primeiro acesso ou redefinida pelo administrador). Troque-a para acessar
          personagens e campanhas.
        </p>
        <form onSubmit={submit} className="auth-form">
          <label>
            Senha atual
            <input
              className="form-control"
              required
              autoComplete="current-password"
              type={visible ? 'text' : 'password'}
              value={current}
              onChange={e => setCurrent(e.target.value)}
            />
          </label>
          <label>
            Nova senha
            <input
              className="form-control"
              required
              minLength={12}
              maxLength={72}
              autoComplete="new-password"
              type={visible ? 'text' : 'password'}
              value={password}
              onChange={e => setPassword(e.target.value)}
            />
          </label>
          <label>
            Confirme a nova senha
            <input
              className="form-control"
              required
              autoComplete="new-password"
              type={visible ? 'text' : 'password'}
              value={confirm}
              onChange={e => setConfirm(e.target.value)}
            />
          </label>
          <button type="button" className="btn btn-outline" onClick={() => setVisible(v => !v)} aria-pressed={visible}>
            {visible ? <EyeOff size={16} /> : <Eye size={16} />} {visible ? 'Ocultar senhas' : 'Mostrar senhas'}
          </button>
          {error && (
            <div className="notice notice-error" role="alert">
              {error}
            </div>
          )}
          <div className="btn-row">
            <button className="btn btn-accent" disabled={busy}>
              {busy ? 'Salvando...' : 'Salvar nova senha'}
            </button>
            <button
              type="button"
              className="btn btn-outline"
              disabled={busy}
              onClick={async () => {
                const {error} = await supabase.auth.signOut()
                if (error) setError('Não foi possível sair. Tente novamente.')
              }}
            >
              Sair
            </button>
          </div>
        </form>
      </section>
    </main>
  )
}
