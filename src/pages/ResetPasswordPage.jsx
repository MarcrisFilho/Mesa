import {useState} from 'react'
import {Link, Navigate, useNavigate} from 'react-router-dom'
import {Eye, EyeOff} from 'lucide-react'
import {useAuth} from '../context/AuthContext'
import {recoveryHash, supabase} from '../lib/supabase'
import {Brand} from '../components/UI'
import {validPassword} from '../../supabase/functions/_shared/account'

// Destino do link enviado por "Esqueci minha senha". Quem abre o link define a nova senha da conta.
export default function ResetPasswordPage() {
  const {user, account, reloadAccount} = useAuth()
  const navigate = useNavigate()
  const [password, setPassword] = useState(''),
    [confirm, setConfirm] = useState('')
  const [visible, setVisible] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [done, setDone] = useState(false)
  // Sessão comum (sem vir do link) usa a troca de senha normal.
  if (user && recoveryHash !== 'recovery' && !done) return <Navigate to="/app" replace />
  const invalid = !user || recoveryHash !== 'recovery' || !account?.active
  async function submit(e) {
    e.preventDefault()
    setError('')
    if (!validPassword(password) || password !== confirm) {
      setError('Use pelo menos 12 caracteres e até 72 bytes. As duas entradas devem ser iguais.')
      return
    }
    setBusy(true)
    try {
      const {error} = await supabase.auth.updateUser({password})
      if (error) throw new Error('Não foi possível salvar a nova senha. Peça um novo link e tente de novo.')
      setPassword('')
      setConfirm('')
      setDone(true)
      await reloadAccount({fresh: true})
      navigate('/app', {replace: true})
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
        <div className="eyebrow">RECUPERAR SENHA</div>
        {invalid && !done ? (
          <>
            <h1>Link inválido ou expirado.</h1>
            <p>Peça um novo link em "Esqueci minha senha" na tela de entrada. Cada link vale uma vez.</p>
            <div className="btn-row">
              <Link className="btn btn-accent" to="/auth">
                Voltar para a entrada
              </Link>
            </div>
          </>
        ) : (
          <>
            <h1>Crie a nova senha de {account?.display_name ?? 'sua conta'}.</h1>
            <p>Depois de salvar, você entra direto no MESA com ela.</p>
            <form onSubmit={submit} className="auth-form">
              <label>
                Nova senha
                <input
                  className="form-control"
                  required
                  autoFocus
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
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => setVisible(v => !v)}
                aria-pressed={visible}
              >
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
              </div>
            </form>
          </>
        )}
      </section>
    </main>
  )
}
