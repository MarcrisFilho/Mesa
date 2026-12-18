import {useEffect, useMemo, useRef, useState} from 'react'
import {AlertTriangle, CheckCircle2, FileJson, FileText, Upload, XCircle} from 'lucide-react'
import {Modal} from '../UI'
import {
  CAMPAIGN_IMPORT_EXAMPLE_URL,
  CAMPAIGN_IMPORT_GUIDE_URL,
  CAMPAIGN_KIND_LABEL,
  campaignEntryDetails,
  campaignEntrySummary,
  campaignImportVersion,
  importablePlan,
  parseCampaignImport,
} from '../../domain/campaign-import'
import {IMPORT_MAX_BYTES} from '../../domain/homebrew-import'
import {saveCampaignImport, importSummaryText} from '../../lib/campaign-import-repository'
import {catalogQuery, homebrewModelsQuery} from '../../lib/mesa-queries'
import {cacheKey, fetchCached, queryClient} from '../../lib/query-cache'
import {supabase} from '../../lib/supabase'
import './campaign-import.css'

// A versão 2 cita itens, poderes, origens e rituais oficiais. Vêm do mesmo cache da
// ficha, uma vez por sessão; arquivo da versão 1 não carrega nada.
async function loadReferences(scope) {
  const names = ['official_items', 'official_abilities', 'official_origins', 'official_rituals']
  const [items, abilities, origins, rituals, models] = await Promise.all([
    ...names.map(name => fetchCached(catalogQuery(supabase, scope, name))),
    fetchCached(homebrewModelsQuery(supabase, scope)),
  ])
  return {catalogs: {items, abilities, origins, rituals}, models}
}

function EntryIcon({entry}) {
  if (!entry.ok) return <XCircle size={16} aria-label="Com erro" />
  if (entry.warnings.length) return <AlertTriangle size={16} aria-label="Com aviso" />
  return <CheckCircle2 size={16} aria-label="Válida" />
}
const entryState = entry => (entry.ok ? (entry.warnings.length ? 'warn' : 'ok') : 'error')

function Messages({entry}) {
  return (
    <>
      {entry.errors.length > 0 && (
        <ul className="campaign-import-errors">
          {entry.errors.map((message, i) => (
            <li key={i}>{message}</li>
          ))}
        </ul>
      )}
      {entry.warnings.length > 0 && (
        <ul className="campaign-import-warnings">
          {entry.warnings.map((message, i) => (
            <li key={i}>{message}</li>
          ))}
        </ul>
      )}
    </>
  )
}

function EntryDetails({entry}) {
  const lines = campaignEntryDetails(entry)
  if (!lines.length) return null
  return (
    <details className="campaign-import-details">
      <summary>O que será importado</summary>
      <dl>
        {lines.map(({label, items}) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{items.join(' · ')}</dd>
          </div>
        ))}
      </dl>
    </details>
  )
}

export function CampaignImportLinks() {
  return (
    <span className="campaign-import-links">
      <a
        className="btn btn-outline btn-sm"
        href={CAMPAIGN_IMPORT_GUIDE_URL}
        download="MESA - guia de importacao de NPCs e criaturas.pdf"
      >
        <FileText size={14} aria-hidden="true" /> Guia (PDF)
      </a>
      <a className="btn btn-outline btn-sm" href={CAMPAIGN_IMPORT_EXAMPLE_URL} download="mesa-campanha-exemplo.json">
        <FileJson size={14} aria-hidden="true" /> Exemplo .json
      </a>
    </span>
  )
}

// Importa NPCs (com e sem ficha) e criaturas de um arquivo .json para a campanha.
// Valida no navegador, mostra a prévia e só grava depois da confirmação.
export default function CampaignImport({campaignId, scope, existing = [], onClose, onDone}) {
  const fileInput = useRef(null)
  const [text, setText] = useState(''),
    [fileName, setFileName] = useState(''),
    [readError, setReadError] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const names = useMemo(() => {
    const narrative = queryClient.getQueryData(cacheKey.campaignPart(scope, campaignId, 'narrative-npcs')) ?? []
    return [...existing, ...narrative.map(row => row.name)].filter(Boolean)
  }, [existing, scope, campaignId])
  const [references, setReferences] = useState(null),
    [referenceError, setReferenceError] = useState('')
  const needsReferences = useMemo(() => campaignImportVersion(text) === 2, [text])
  useEffect(() => {
    if (!needsReferences || references) return
    let active = true
    setReferenceError('')
    loadReferences(scope)
      .then(value => active && setReferences(value))
      .catch(cause => active && setReferenceError(cause?.message ?? 'erro desconhecido'))
    return () => {
      active = false
    }
  }, [needsReferences, references, scope, text])
  const waiting = needsReferences && !references
  const result = useMemo(
    () => (text.trim() && !waiting ? parseCampaignImport(text, {existing: names, campaignId, ...references}) : null),
    [text, names, waiting, campaignId, references]
  )
  const plan = useMemo(() => importablePlan(result), [result])
  const total = plan.rows.length + plan.narratives.length
  const pending = total + plan.creations.length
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
    if (busy || !pending) return
    setBusy(true)
    setError('')
    try {
      const summary = await saveCampaignImport(supabase, campaignId, plan)
      if (summary.narratives) {
        queryClient.removeQueries({queryKey: cacheKey.campaignPart(scope, campaignId, 'narrative-npcs'), exact: true})
        queryClient.removeQueries({
          queryKey: cacheKey.campaignPart(scope, campaignId, 'narrative-npc-notes'),
          exact: true,
        })
      }
      if (summary.creations)
        for (const key of ['homebrew', campaignId])
          queryClient.removeQueries({queryKey: cacheKey.models(scope, key), exact: true})
      await onDone(importSummaryText(summary), summary)
    } catch (cause) {
      setError(`Nada foi importado: ${cause?.message ?? 'erro desconhecido'}`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal onClose={() => !busy && onClose()} ariaLabel="Importar NPCs e criaturas" className="campaign-import-modal">
      <div className="edit-dialog campaign-import">
        <header className="campaign-import-head">
          <div>
            <div className="eyebrow">IMPORTAR JSON</div>
            <h2>NPCs e criaturas</h2>
          </div>
          <button type="button" className="btn btn-outline" disabled={busy} onClick={onClose}>
            Fechar
          </button>
        </header>
        <p className="campaign-import-intro">
          Um arquivo pode trazer NPCs com ficha, NPCs sem ficha e criaturas de uma vez. Baixe o guia, entregue para uma
          IA e envie o arquivo gerado. Nada é salvo antes da sua confirmação.
        </p>
        <CampaignImportLinks />
        <div className="campaign-import-file">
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
        <details className="campaign-import-paste">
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
            placeholder='{"format": "mesa-campanha", "version": 2, "entries": [ ... ]}'
          />
        </details>
        {readError && (
          <p role="alert" className="notice notice-error">
            {readError}
          </p>
        )}
        {waiting && (
          <p role={referenceError ? 'alert' : 'status'} className={referenceError ? 'notice notice-error' : undefined}>
            {referenceError
              ? `Não foi possível carregar os catálogos do MESA (${referenceError}). Escolha o arquivo de novo para tentar.`
              : 'Carregando os catálogos do MESA para conferir o arquivo…'}
          </p>
        )}
        {result?.error && (
          <p role="alert" className="notice notice-error">
            {result.error}
          </p>
        )}
        {result && !result.error && (
          <div className="campaign-import-preview">
            <p role="status">
              <strong>{total}</strong> pronta{total === 1 ? '' : 's'} para importar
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
              <p className="campaign-import-warning" key={warning}>
                {warning}
              </p>
            ))}
            {result.definitions.length > 0 && (
              <section className="campaign-import-definitions">
                <h3>Novas criações na biblioteca da campanha</h3>
                <ul className="campaign-import-list">
                  {result.definitions.map(item => (
                    <li key={item.index} data-state={entryState(item)}>
                      <div className="campaign-import-entry">
                        <EntryIcon entry={item} />
                        <strong>{item.name}</strong>
                        <span className="campaign-import-kind">{item.existing ? 'já existe' : 'nova'}</span>
                      </div>
                      <Messages entry={item} />
                    </li>
                  ))}
                </ul>
              </section>
            )}
            <ol className="campaign-import-list">
              {result.entries.map(entry => (
                <li key={entry.index} data-state={entryState(entry)}>
                  <div className="campaign-import-entry">
                    <EntryIcon entry={entry} />
                    <strong>{entry.name}</strong>
                    <span className="campaign-import-kind">{CAMPAIGN_KIND_LABEL[entry.kind] ?? 'sem tipo'}</span>
                    {entry.ok && <small>{campaignEntrySummary(entry)}</small>}
                  </div>
                  <Messages entry={entry} />
                  <EntryDetails entry={entry} />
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
        <div className="campaign-import-actions">
          <button type="button" className="btn btn-outline" disabled={busy} onClick={onClose}>
            Cancelar
          </button>
          <button type="button" className="btn btn-accent" disabled={busy || !pending} onClick={submit}>
            {busy ? 'Importando…' : pending ? `Importar ${pending}` : 'Importar'}
          </button>
        </div>
      </div>
    </Modal>
  )
}
