import {useMemo, useState} from 'react'
import {ExternalLink, FlaskConical, RotateCcw} from 'lucide-react'
import {ElementTag} from '../UI'
import {homebrewSummary, TYPES} from '../../domain/creations.js'
import ContentGlyph from './ContentGlyph.jsx'
import {ArchiveChips, ArchiveSearch, CatalogGrid} from './ContentArchive.jsx'

const normalize = value =>
  String(value ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLocaleLowerCase('pt-BR')

// Aba "Homebrew" do Adicionar da ficha: lista as criações da pessoa (e as da
// campanha que ela pode ver) do tipo certo, prontas para entrar na ficha.
export default function HomebrewCatalog({models, types, campaignId, editable, busy, loading, owned, onAdd, onRefresh}) {
  const [type, setType] = useState('')
  const [search, setSearch] = useState('')
  const available = useMemo(() => models.filter(model => types.includes(model.document?.type)), [models, types])
  const visible = available.filter(
    model =>
      (!type || model.document.type === type) && normalize(model.document.name).includes(normalize(search.trim()))
  )
  const newType = type || types[0]
  const entries = visible.map(model => {
    const document = model.document
    const scope = !model.campaign_id
      ? 'Pessoal'
      : model.campaign_id === campaignId
        ? 'Desta campanha'
        : 'De outra campanha'
    return {
      id: model.id,
      name: document.name,
      meta: [TYPES[document.type], homebrewSummary(document)].filter(Boolean).join(' · '),
      tint: document.element,
      owned: owned?.get(model.id) ?? 0,
      busy,
      glyph: <ContentGlyph snapshot={document} homebrew size={24} />,
      quickAdd: editable ? () => onAdd(model) : null,
      body: () => (
        <>
          <div className="homebrew-entry-meta">
            {document.element && <ElementTag element={document.element} />}
            <span>{scope}</span>
          </div>
          {document.description && <p className="archive-lead">{document.description}</p>}
          {document.mechanics?.properties?.prerequisites_text && (
            <p className="archive-note">Pré-requisitos: {document.mechanics.properties.prerequisites_text}</p>
          )}
          {editable && (
            <button type="button" className="kit-btn kit-btn-primary" disabled={busy} onClick={() => onAdd(model)}>
              Adicionar à ficha
            </button>
          )}
        </>
      ),
    }
  })
  return (
    <div className="homebrew-catalog archive-pane">
      <div className="archive-tools">
        <div className="archive-tools-row">
          {types.length > 1 && (
            <ArchiveChips
              label="Tipo de criação"
              value={type}
              options={[['', 'Todos'], ...types.map(value => [value, TYPES[value]])]}
              onChange={setType}
            />
          )}
          <span className="archive-tools-spacer" />
          <button
            type="button"
            className="kit-icon-btn"
            title="Atualizar lista"
            aria-label="Atualizar lista do Homebrew"
            disabled={loading}
            onClick={onRefresh}
          >
            <RotateCcw size={14} />
          </button>
          <a className="kit-btn" href={`/homebrew?nova=1&tipo=${newType}`} target="_blank" rel="noreferrer">
            <FlaskConical size={14} aria-hidden="true" /> Criar no Homebrew
            <ExternalLink size={12} aria-hidden="true" />
          </a>
        </div>
        {available.length > 0 && (
          <ArchiveSearch
            label="Buscar no Homebrew"
            placeholder="Buscar no Homebrew"
            value={search}
            onChange={setSearch}
          />
        )}
      </div>
      {loading ? (
        <p className="archive-empty" role="status">
          Carregando Homebrew…
        </p>
      ) : (
        <CatalogGrid
          label="Criações do Homebrew"
          entries={entries}
          empty={
            available.length
              ? 'Nenhuma criação encontrada.'
              : 'Nada aqui ainda. Crie no Homebrew e volte: a criação aparece pronta para adicionar. Suas criações valem em qualquer ficha que você edita.'
          }
        />
      )}
    </div>
  )
}
