import {useMemo, useState} from 'react'
import {ExternalLink, FlaskConical, RotateCcw} from 'lucide-react'
import {ElementTag} from '../UI'
import {homebrewSummary, TYPES} from '../../domain/creations.js'

const normalize = value =>
  String(value ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLocaleLowerCase('pt-BR')

// Aba "Homebrew" do Adicionar da ficha: lista as criações da pessoa (e as da
// campanha que ela pode ver) do tipo certo, prontas para entrar na ficha.
export default function HomebrewCatalog({models, types, campaignId, editable, busy, loading, onAdd, onRefresh}) {
  const [type, setType] = useState('')
  const [search, setSearch] = useState('')
  const available = useMemo(() => models.filter(model => types.includes(model.document?.type)), [models, types])
  const visible = available.filter(
    model =>
      (!type || model.document.type === type) && normalize(model.document.name).includes(normalize(search.trim()))
  )
  const newType = type || types[0]
  return (
    <div className="homebrew-catalog">
      <div className="homebrew-catalog-head">
        <p className="hint">
          Suas criações do Homebrew. Valem em qualquer ficha que você edita, mesmo fora da campanha onde foram feitas.
        </p>
        <div className="homebrew-catalog-tools">
          <button
            type="button"
            className="icon-action"
            title="Atualizar lista"
            aria-label="Atualizar lista do Homebrew"
            disabled={loading}
            onClick={onRefresh}
          >
            <RotateCcw size={14} />
          </button>
          <a
            className="btn btn-outline homebrew-new"
            href={`/homebrew?nova=1&tipo=${newType}`}
            target="_blank"
            rel="noreferrer"
          >
            <FlaskConical size={14} aria-hidden="true" /> Criar {TYPES[newType]?.toLocaleLowerCase('pt-BR')}
            <ExternalLink size={12} aria-hidden="true" />
          </a>
        </div>
      </div>
      {types.length > 1 && (
        <div className="item-catalog-filters" role="group" aria-label="Tipo de criação">
          <button type="button" aria-pressed={!type} onClick={() => setType('')}>
            Todos
          </button>
          {types.map(value => (
            <button type="button" key={value} aria-pressed={type === value} onClick={() => setType(value)}>
              {TYPES[value]}
            </button>
          ))}
        </div>
      )}
      {available.length > 0 && (
        <input
          type="search"
          aria-label="Buscar no Homebrew"
          placeholder="Buscar no Homebrew"
          value={search}
          onChange={event => setSearch(event.target.value)}
        />
      )}
      {loading ? (
        <p className="hint" role="status">
          Carregando Homebrew…
        </p>
      ) : !available.length ? (
        <p className="homebrew-empty">
          Nada aqui ainda. Crie no Homebrew e volte para esta aba: a criação aparece pronta para adicionar.
        </p>
      ) : (
        !visible.length && <p className="hint">Nenhuma criação encontrada.</p>
      )}
      <div className="item-catalog-list">
        {visible.map(model => {
          const summary = homebrewSummary(model.document)
          const scope = !model.campaign_id
            ? 'Pessoal'
            : model.campaign_id === campaignId
              ? 'Desta campanha'
              : 'De outra campanha'
          return (
            <details className="item-catalog-entry homebrew-entry" key={model.id} data-tint={model.document.element}>
              <summary>
                <strong>{model.document.name}</strong>
                <small>{[TYPES[model.document.type], summary].filter(Boolean).join(' · ')}</small>
              </summary>
              <div className="homebrew-entry-meta">
                {model.document.element && <ElementTag element={model.document.element} />}
                <span>{scope}</span>
              </div>
              {model.document.description && <p>{model.document.description}</p>}
              {model.document.mechanics?.properties?.prerequisites_text && (
                <p className="hint">Pré-requisitos: {model.document.mechanics.properties.prerequisites_text}</p>
              )}
              {editable && (
                <button type="button" className="btn btn-outline" disabled={busy} onClick={() => onAdd(model)}>
                  Adicionar à ficha
                </button>
              )}
            </details>
          )
        })}
      </div>
    </div>
  )
}
