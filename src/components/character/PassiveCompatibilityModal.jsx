import {useEffect, useState} from 'react'

export default function PassiveCompatibilityModal({issues, onResolve, onLater}) {
  const [choices, setChoices] = useState({}),
    [busy, setBusy] = useState(''),
    [error, setError] = useState(''),
    [done, setDone] = useState([])
  useEffect(() => {
    document.getElementById('passive-compatibility-title')?.focus()
  }, [])
  async function confirm(issue) {
    const value = choices[issue.id]
    if (!value) return
    setBusy(issue.id)
    setError('')
    try {
      await onResolve(issue, value)
      setDone(current => [...current, issue.id])
    } catch (cause) {
      setError(cause.message)
    } finally {
      setBusy('')
    }
  }
  return (
    <div className="passive-compatibility-backdrop">
      <section
        className="passive-compatibility-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="passive-compatibility-title"
      >
        <header>
          <span className="eyebrow">COMPATIBILIDADE · VERSÃO 1</span>
          <h2 id="passive-compatibility-title" tabIndex={-1}>
            Configurar efeitos da ficha
          </h2>
          <p>Estas escolhas pertencem à ficha atual. Você pode resolver depois sem bloquear a edição.</p>
        </header>
        {error && (
          <p role="alert" className="notice notice-error">
            {error}
          </p>
        )}
        <div className="passive-compatibility-list">
          {issues.map(issue => (
            <div className="passive-compatibility-issue" key={issue.id}>
              <h3>{issue.name}</h3>
              <p>{issue.description}</p>
              {issue.type === 'reconcile' ? (
                <label>
                  Origem do ajuste
                  <select
                    value={choices[issue.id] ?? ''}
                    onChange={e => setChoices(current => ({...current, [issue.id]: e.target.value}))}
                  >
                    <option value="">Selecione</option>
                    <option value="manual">O ajuste já inclui este bônus; não aplicar automaticamente</option>
                    <option value="separate">O ajuste é outro efeito; aplicar bônus automático</option>
                  </select>
                </label>
              ) : (
                <label>
                  {issue.type === 'armor' ? 'Proteção usada' : 'Escolha'}
                  <select
                    value={choices[issue.id] ?? ''}
                    onChange={e => setChoices(current => ({...current, [issue.id]: e.target.value}))}
                  >
                    <option value="">Selecione</option>
                    {issue.options?.map(option => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <div className="passive-compatibility-actions">
                <button
                  type="button"
                  className="btn btn-accent"
                  disabled={!choices[issue.id] || Boolean(busy)}
                  onClick={() => confirm(issue)}
                >
                  Confirmar
                </button>
                {done.includes(issue.id) && <span role="status">Corrigido</span>}
              </div>
            </div>
          ))}
        </div>
        <footer>
          <button type="button" className="btn btn-outline" disabled={Boolean(busy)} onClick={onLater}>
            Resolver depois
          </button>
        </footer>
      </section>
    </div>
  )
}
