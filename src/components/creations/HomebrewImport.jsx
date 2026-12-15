import {useMemo, useRef, useState} from 'react'
import {AlertTriangle, CheckCircle2, FileJson, FileText, Upload, X, XCircle} from 'lucide-react'
import {homebrewSummary, TYPES} from '../../domain/creations'
import {
  assertImportable,
  IMPORT_EXAMPLE_URL,
  IMPORT_GUIDE_URL,
  IMPORT_MAX_BYTES,
  importableDocuments,
  parseHomebrewImport,
} from '../../domain/homebrew-import'
import {SelectField} from '../character/Fields'
import './homebrew-import.css'

// Links do guia em PDF e do arquivo de exemplo, usados aqui e na campanha.
export function HomebrewImportLinks() {
  return (
    <span className="homebrew-import-links">
      <a className="btn btn-outline" href={IMPORT_GUIDE_URL} download="MESA - guia de importacao de homebrew.pdf">
        <FileText size={15} aria-hidden="true" /> Guia do formato (PDF)
      </a>
      <a className="btn btn-outline" href={IMPORT_EXAMPLE_URL} download="mesa-homebrew-exemplo.json">
        <FileJson size={15} aria-hidden="true" /> Exemplo .json
      </a>
    </span>
  )
}

// Importa várias criações de uma vez a partir de um arquivo .json.
// Valida tudo no navegador, mostra a prévia e só então grava num único insert.
export default function HomebrewImport({campaigns, rows, initialScope = 'personal', onClose, onImport}) {
  const fileInput = useRef(null)
  const [scope, setScope] = useState(
    initialScope === 'personal' || campaigns.some(c => c.id === initialScope) ? initialScope : 'personal'
  )
  const [visibility, setVisibility] = useState('private')
  const [text, setText] = useState('')
  const [fileName, setFileName] = useState('')
  const [readError, setReadError] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const existing = useMemo(
    () =>
      rows
        .filter(row => (scope === 'personal' ? !row.campaign_id : row.campaign_id === scope))
        .map(row => row.name ?? ''),
    [rows, scope]
  )
  const result = useMemo(() => (text.trim() ? parseHomebrewImport(text, {existing}) : null), [text, existing])
  const valid = result ? importableDocuments(result) : []
  const failed = result?.entries.filter(entry => !entry.ok).length ?? 0
  const warned = result?.entries.filter(entry => entry.ok && entry.warnings.length).length ?? 0

  async function pick(file) {
    setReadError('')
    setError('')
    if (!file) return
    if (file.size > IMPORT_MAX_BYTES) {
      setReadError('O arquivo passa de 1 MB.')
      return
    }
    try {
      setFileName(file.name)
      setText(await file.text())
    } catch {
      setReadError('Não foi possível ler o arquivo.')
    }
  }

  async function submit() {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const documents = assertImportable(valid)
      await onImport({documents, scope, visibility: scope === 'personal' ? 'private' : visibility})
    } catch (cause) {
      setError(cause?.message ?? 'Não foi possível importar.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="homebrew-picker homebrew-import" aria-label="Importar homebrew de arquivo JSON">
      <header>
        <h2>Importar de arquivo JSON</h2>
        <button type="button" className="icon-action" aria-label="Fechar importação" onClick={onClose}>
          <X size={18} />
        </button>
      </header>
      <p className="homebrew-import-intro">
        Adicione vários itens, habilidades, rituais e maldições de uma vez. Baixe o guia, entregue para uma IA (ou siga
        você mesmo) e envie o arquivo gerado. Nada é salvo antes da sua confirmação.
      </p>
      <HomebrewImportLinks />
      <div className="creation-grid homebrew-import-options">
        <SelectField label="Guardar em" value={scope} onChange={setScope}>
          <option value="personal">Minha biblioteca pessoal</option>
          {campaigns.map(c => (
            <option key={c.id} value={c.id}>
              Campanha: {c.name}
            </option>
          ))}
        </SelectField>
        <SelectField label="Quem vê" value={visibility} disabled={scope === 'personal'} onChange={setVisibility}>
          <option value="private">Só eu (e o mestre)</option>
          <option value="campaign">Todos da campanha</option>
        </SelectField>
      </div>
      <div className="homebrew-import-file">
        <input
          ref={fileInput}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={event => {
            void pick(event.target.files?.[0])
            event.target.value = ''
          }}
        />
        <button type="button" className="btn btn-accent" onClick={() => fileInput.current?.click()}>
          <Upload size={15} aria-hidden="true" /> Escolher arquivo .json
        </button>
        <span>{fileName || 'Nenhum arquivo escolhido'}</span>
      </div>
      <details className="homebrew-import-paste">
        <summary>Ou cole o JSON aqui</summary>
        <textarea
          className="form-control"
          rows={8}
          spellCheck={false}
          aria-label="Conteúdo JSON"
          value={text}
          onChange={event => {
            setFileName('')
            setText(event.target.value)
          }}
          placeholder='{"format": "mesa-homebrew", "version": 1, "entries": [ ... ]}'
        />
      </details>
      {readError && (
        <p role="alert" className="notice notice-error">
          {readError}
        </p>
      )}
      {result?.error && (
        <p role="alert" className="notice notice-error">
          {result.error}
        </p>
      )}
      {result && !result.error && (
        <div className="homebrew-import-preview">
          <p className="homebrew-import-count" role="status">
            <strong>{valid.length}</strong> pronta{valid.length === 1 ? '' : 's'} para importar
            {failed > 0 && (
              <>
                {' · '}
                <strong>{failed}</strong> com erro (fica{failed === 1 ? '' : 'm'} de fora)
              </>
            )}
            {warned > 0 && (
              <>
                {' · '}
                <strong>{warned}</strong> com aviso
              </>
            )}
          </p>
          {result.warnings.map(warning => (
            <p className="homebrew-import-warning" key={warning}>
              {warning}
            </p>
          ))}
          <ol className="homebrew-import-list">
            {result.entries.map(entry => (
              <li key={entry.index} data-state={entry.ok ? (entry.warnings.length ? 'warn' : 'ok') : 'error'}>
                <div className="homebrew-import-entry">
                  {entry.ok ? (
                    entry.warnings.length ? (
                      <AlertTriangle size={16} aria-label="Com aviso" />
                    ) : (
                      <CheckCircle2 size={16} aria-label="Válida" />
                    )
                  ) : (
                    <XCircle size={16} aria-label="Com erro" />
                  )}
                  <strong>{entry.name}</strong>
                  <span className="homebrew-import-type">{TYPES[entry.type] ?? String(entry.type ?? 'sem tipo')}</span>
                  {entry.document && <small>{homebrewSummary(entry.document)}</small>}
                </div>
                {entry.errors.length > 0 && (
                  <ul className="homebrew-import-errors">
                    {entry.errors.map((message, i) => (
                      <li key={i}>{message}</li>
                    ))}
                  </ul>
                )}
                {entry.warnings.length > 0 && (
                  <ul className="homebrew-import-warnings">
                    {entry.warnings.map((message, i) => (
                      <li key={i}>{message}</li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ol>
        </div>
      )}
      {error && (
        <p role="alert" className="notice notice-error">
          {error}
        </p>
      )}
      <div className="homebrew-import-actions">
        <button type="button" className="btn btn-outline" onClick={onClose}>
          Cancelar
        </button>
        <button type="button" className="btn btn-accent" disabled={busy || !valid.length} onClick={submit}>
          {busy
            ? 'Importando…'
            : valid.length
              ? `Importar ${valid.length} criaç${valid.length === 1 ? 'ão' : 'ões'}`
              : 'Importar'}
        </button>
      </div>
    </section>
  )
}
