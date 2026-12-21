import {useCallback, useEffect, useState} from 'react'
import {Navigate} from 'react-router-dom'
import {KeyRound, RefreshCw} from 'lucide-react'
import Shell from '../components/Shell'
import {LoadError, Spinner} from '../components/UI'
import {useAuth} from '../context/AuthContext'
import {supabase} from '../lib/supabase'
import {validPassword} from '../../supabase/functions/_shared/account'
import './accounts.css'

const roles = {admin: 'Admin', master: 'Mestre', player: 'Jogador'}

async function request(body) {
  const {data, error} = await supabase.functions.invoke('private-auth', {body})
  if (error) {
    let message = 'Não foi possível concluir. Tente novamente.'
    try {
      message = (await error.context?.json())?.error || message
    } catch {
      /* resposta indisponível */
    }
    throw new Error(message)
  }
  if (data?.error) throw new Error(data.error)
  return data
}

// Sem letras/dígitos que se confundem (l, 1, O, 0), para ditar a senha ao amigo.
const alphabet = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'
function temporaryPassword(length = 16) {
  const bytes = crypto.getRandomValues(new Uint32Array(length))
  return Array.from(bytes, n => alphabet[n % alphabet.length]).join('')
}

function ResetForm({account, onDone, onCancel}) {
  const [password, setPassword] = useState(() => temporaryPassword())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit(e) {
    e.preventDefault()
    setError('')
    if (!validPassword(password)) {
      setError('A senha temporária precisa ter pelo menos 12 caracteres e até 72 bytes.')
      return
    }
    setBusy(true)
    try {
      await request({action: 'admin-reset-password', user_id: account.user_id, password})
      onDone(password)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <form className="auth-form" onSubmit={submit}>
      <label>
        Senha temporária para {account.display_name}
        <div className="password-field">
          <input
            className="form-control"
            required
            minLength={12}
            maxLength={72}
            autoComplete="off"
            spellCheck={false}
            value={password}
            onChange={e => setPassword(e.target.value)}
          />
          <button
            type="button"
            className="icon-button"
            aria-label="Gerar outra senha"
            onClick={() => setPassword(temporaryPassword())}
          >
            <RefreshCw size={18} />
          </button>
        </div>
      </label>
      {error && (
        <div className="notice notice-error" role="alert">
          {error}
        </div>
      )}
      <div className="btn-row">
        <button className="btn btn-accent" disabled={busy}>
          {busy ? 'Salvando...' : 'Definir senha temporária'}
        </button>
        <button type="button" className="btn btn-outline" disabled={busy} onClick={onCancel}>
          Cancelar
        </button>
      </div>
    </form>
  )
}

export default function AccountsPage() {
  const {account} = useAuth()
  const isAdmin = account?.role === 'admin'
  const [accounts, setAccounts] = useState(null)
  const [self, setSelf] = useState('')
  const [error, setError] = useState('')
  const [editing, setEditing] = useState('')
  const [done, setDone] = useState(null)
  const load = useCallback(async () => {
    setError('')
    try {
      const data = await request({action: 'list-accounts'})
      setAccounts(data.accounts)
      setSelf(data.self)
    } catch (err) {
      setError(err.message)
    }
  }, [])
  useEffect(() => {
    if (isAdmin) void load()
  }, [isAdmin, load])
  if (!isAdmin) return <Navigate to="/app" replace />
  return (
    <Shell mode="mestre">
      <div className="page-heading">
        <div>
          <p className="eyebrow">ADMINISTRAÇÃO</p>
          <h1>Contas do grupo</h1>
          <p className="muted">
            Quem esqueceu a senha recebe uma senha temporária sua. Ao entrar com ela, o MESA pede para criar uma senha
            nova.
          </p>
        </div>
      </div>
      {done && (
        <div className="notice" role="status">
          Senha temporária de <strong>{done.name}</strong>: <code>{done.password}</code>. Envie para a pessoa por
          mensagem privada. Ela só vale até o primeiro login.
        </div>
      )}
      {error ? (
        <LoadError message={error} onRetry={load} />
      ) : !accounts ? (
        <Spinner text="Carregando contas..." />
      ) : (
        <section className="panel-section accounts-list">
          {accounts.map(item => (
            <article key={item.user_id} className="accounts-row">
              <div className="accounts-row-head">
                <div>
                  <strong>{item.display_name}</strong>
                  <div className="muted">
                    {item.username} · {roles[item.role] ?? item.role}
                    {!item.active && ' · bloqueada'}
                    {item.active && item.must_change_password && ' · aguardando nova senha'}
                  </div>
                </div>
                {item.user_id !== self && editing !== item.user_id && (
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => {
                      setDone(null)
                      setEditing(item.user_id)
                    }}
                  >
                    <KeyRound size={16} /> Redefinir senha
                  </button>
                )}
              </div>
              {editing === item.user_id && (
                <ResetForm
                  account={item}
                  onCancel={() => setEditing('')}
                  onDone={password => {
                    setEditing('')
                    setDone({name: item.display_name, password})
                    void load()
                  }}
                />
              )}
            </article>
          ))}
        </section>
      )}
    </Shell>
  )
}
