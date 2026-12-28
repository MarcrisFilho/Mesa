import {useState} from 'react'
import {Link, useNavigate} from 'react-router-dom'
import {BookOpen, Copy, FileJson, FileText, Heart, Plus, Search, Shield, Skull, Trash2} from 'lucide-react'
import {validateCreature} from '../../domain/rules/creature-sheet.js'
import {
  ELEMENT_LABEL,
  blankWizardDraft,
  buildCreature,
  creatureCardSummary,
} from '../../domain/rules/creature-profile.js'
import CreatureWizard from './CreatureWizard'
import CampaignImport from '../npcs/CampaignImport'
import NpcFolders from '../npcs/NpcFolders'
import {useNpcFolders} from '../npcs/useNpcFolders'
import {creatureFoldersEnabled} from '../../lib/npc-folders.js'
import PrivateImage from '../PrivateImage'
import {usePrivateAssets} from '../usePrivateAssets.js'
import {useAuth} from '../../context/AuthContext'
import {supabase} from '../../lib/supabase'
import './creature-roster.css'

/**
 * Aba "Criaturas" da Central do Mestre: lista em cartões e o assistente de criação.
 * `run` é o executor da página (trava, recarga e aviso); `insert` grava uma linha e devolve o id.
 * `onDelete` apaga a criatura; a confirmação acontece aqui, antes de chamar.
 */
export default function CreatureRoster({
  campaignId,
  rows,
  models,
  busy,
  run,
  insert,
  onDuplicate,
  onDelete,
  renderSecret,
  scope,
  onImported,
}) {
  const navigate = useNavigate()
  const {user} = useAuth()
  const [creating, setCreating] = useState(false),
    [wizardKey, setWizardKey] = useState(0),
    [fromModel, setFromModel] = useState(false),
    [modelName, setModelName] = useState(''),
    [modelId, setModelId] = useState(''),
    [query, setQuery] = useState(''),
    [importing, setImporting] = useState(false),
    [importNotice, setImportNotice] = useState(''),
    [folderError, setFolderError] = useState('')
  const folders = useNpcFolders(campaignId, scope, setFolderError)
  const creatureModels = (models ?? []).filter(model => model.type === 'creature')
  const visible = query.trim()
    ? rows.filter(row => row.name.toLocaleLowerCase('pt-BR').includes(query.trim().toLocaleLowerCase('pt-BR')))
    : rows
  const portraits = usePrivateAssets(
    supabase,
    user?.id,
    rows.map(row => creatureCardSummary(row).portraitId)
  )

  async function create(draft) {
    const {creature, profile} = buildCreature(draft)
    let createdId = null
    const ok = await run(async () => {
      validateCreature(creature)
      createdId = await insert({
        campaign_id: campaignId,
        kind: 'creature',
        name: creature.name,
        notes: '',
        sheet_data: {modules: {creature_v1: creature, creature_profile_v1: profile}},
      })
    }, `${creature.name} entrou no bestiário da campanha.`)
    if (ok && createdId) navigate(`/campanhas/${campaignId}/fichas/${createdId}`)
  }
  function confirmDelete(row) {
    if (
      window.confirm(
        `Excluir “${row.name}” permanentemente? A ficha, o segredo do mestre e os tokens dela no Tabletop serão apagados. Isso não pode ser desfeito.`
      )
    )
      void onDelete(row)
  }
  async function createFromModel(event) {
    event.preventDefault()
    const ok = await run(async () => {
      await insert({
        campaign_id: campaignId,
        kind: 'creature',
        name: modelName.trim(),
        notes: '',
        sheet_data: {},
        ...(modelId ? {source_creation_id: modelId} : {}),
      })
    }, 'Criatura criada a partir do modelo.')
    if (ok) {
      setModelName('')
      setModelId('')
      setFromModel(false)
    }
  }

  const renderCard = row => {
    const summary = creatureCardSummary(row)
    return (
      <article key={row.id} className="cr-card" data-element={summary.primary || undefined}>
        <div className="cr-card-photo">
          <PrivateImage
            asset={portraits[summary.portraitId]}
            compact
            mediaScope={'campaign:' + campaignId + ':npc:' + row.id}
            variant="portrait"
            loading="lazy"
            alt={`Retrato de ${row.name}`}
            fallback={<Skull size={44} strokeWidth={1.25} aria-hidden="true" />}
          />
        </div>
        <div className="cr-card-main">
          <span className="cr-card-kind">
            {row.kind === 'creature' ? summary.type || 'Criatura' : 'Outra entidade'}
            {row.source_creation_id ? ' · Homebrew' : ''}
          </span>
          <h3 title={row.name}>{row.name}</h3>
          {summary.configured ? (
            <div className="cr-card-stats">
              {summary.vd != null && <span>VD {summary.vd}</span>}
              {summary.hp != null && (
                <span>
                  <Heart size={12} aria-hidden="true" /> {summary.hp}
                </span>
              )}
              {summary.defense != null && (
                <span>
                  <Shield size={12} aria-hidden="true" /> {summary.defense}
                </span>
              )}
            </div>
          ) : (
            <p className="cr-card-pending">Ficha ainda não configurada</p>
          )}
          {(summary.primary || summary.elements) && (
            <span className="cr-card-element">{summary.elements || ELEMENT_LABEL[summary.primary]}</span>
          )}
        </div>
        <div className="cr-card-actions">
          <Link className="btn btn-accent" to={`/campanhas/${campaignId}/fichas/${row.id}`}>
            <FileText size={14} /> Ficha
          </Link>
          <button type="button" className="btn btn-outline" disabled={busy} onClick={() => onDuplicate(row)}>
            <Copy size={14} /> Duplicar
          </button>
          {onDelete && (
            <button
              type="button"
              className="btn btn-danger-outline cr-card-delete"
              disabled={busy}
              title={`Excluir ${row.name}`}
              aria-label={`Excluir ${row.name}`}
              onClick={() => confirmDelete(row)}
            >
              <Trash2 size={15} aria-hidden="true" />
            </button>
          )}
        </div>
        <div className="cr-card-secret">{renderSecret(row)}</div>
      </article>
    )
  }

  if (creating)
    return (
      <CreatureWizard
        key={wizardKey}
        initial={blankWizardDraft()}
        busy={busy}
        onSubmit={create}
        onCancel={() => setCreating(false)}
      />
    )

  return (
    <section className="panel-section cr" aria-labelledby="cr-title">
      <div className="section-toolbar cr-toolbar">
        <h2 id="cr-title">Criaturas</h2>
        <div className="cr-actions">
          {onImported && (
            <button
              type="button"
              className="btn btn-outline"
              disabled={busy}
              onClick={() => {
                setImportNotice('')
                setImporting(true)
              }}
            >
              <FileJson size={15} /> Importar JSON
            </button>
          )}
          {creatureModels.length > 0 && (
            <button
              type="button"
              className="btn btn-outline"
              aria-expanded={fromModel}
              onClick={() => setFromModel(value => !value)}
            >
              <BookOpen size={15} /> Usar modelo
            </button>
          )}
          <button
            type="button"
            className="btn btn-accent"
            disabled={busy}
            onClick={() => {
              setWizardKey(value => value + 1)
              setCreating(true)
            }}
          >
            <Plus size={17} /> Criar criatura
          </button>
        </div>
      </div>

      {importNotice && (
        <p className="notice notice-success campaign-import-notice" role="status">
          {importNotice}
        </p>
      )}
      {importing && (
        <CampaignImport
          campaignId={campaignId}
          scope={scope}
          existing={rows.map(row => row.name)}
          onClose={() => setImporting(false)}
          onDone={async message => {
            setImporting(false)
            setImportNotice(message)
            await onImported()
          }}
        />
      )}
      {fromModel && (
        <form className="cr-model" onSubmit={createFromModel}>
          <label>
            Nome
            <input
              className="form-control"
              value={modelName}
              required
              maxLength={90}
              onChange={event => setModelName(event.target.value)}
            />
          </label>
          <label>
            Modelo do Homebrew
            <select className="form-select" value={modelId} required onChange={event => setModelId(event.target.value)}>
              <option value="">Escolha um modelo</option>
              {creatureModels.map(model => (
                <option key={model.id} value={model.id}>
                  {model.name}
                </option>
              ))}
            </select>
          </label>
          <button className="btn btn-accent" disabled={busy || !modelName.trim() || !modelId}>
            Criar
          </button>
        </form>
      )}

      {rows.length > 6 && (
        <label className="cr-search">
          <Search size={15} aria-hidden="true" />
          <input
            className="form-control"
            type="search"
            placeholder="Buscar criatura"
            aria-label="Buscar criatura"
            value={query}
            onChange={event => setQuery(event.target.value)}
          />
        </label>
      )}

      {folderError && (
        <p className="notice notice-error" role="alert">
          {folderError}
        </p>
      )}
      {rows.length === 0 ? (
        <div className="cr-empty">
          <Skull size={34} aria-hidden="true" />
          <h3>O bestiário está vazio</h3>
          <p>Crie a primeira ameaça em etapas: atributos, defesas, ataques e poderes. A ficha sai pronta no final.</p>
          <button
            type="button"
            className="btn btn-accent"
            disabled={busy}
            onClick={() => {
              setWizardKey(value => value + 1)
              setCreating(true)
            }}
          >
            <Plus size={17} /> Criar criatura
          </button>
        </div>
      ) : creatureFoldersEnabled && !query.trim() ? (
        <NpcFolders
          kind="creature"
          store={folders}
          entries={rows.map(row => ({kind: 'creature', id: row.id, name: row.name, row}))}
          renderCard={entry => renderCard(entry.row)}
          listClass="cr-grid"
          folderListClass="cr-grid"
          head={button => <div className="cr-folder-tools">{button}</div>}
        />
      ) : (
        <div className="cr-grid">
          {visible.map(renderCard)}
          {visible.length === 0 && <p className="cr-card-none">Nenhuma criatura com esse nome.</p>}
        </div>
      )}
      <p className="cr-hint">
        <Shield size={14} aria-hidden="true" /> Criaturas são privadas do mestre. Cada uma tem estado próprio; duplique
        para ter várias do mesmo tipo.
      </p>
    </section>
  )
}
