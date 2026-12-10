import {useId, useState} from 'react'

const normalize = value =>
  String(value ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLocaleLowerCase('pt-BR')

export function formatRequirements(requirements) {
  if (!requirements || (Array.isArray(requirements) && !requirements.length)) return ''
  if (typeof requirements === 'string') return requirements
  if (Array.isArray(requirements))
    return requirements
      .map(req =>
        typeof req === 'string'
          ? req
          : [req.elemento, req.outros_poderes_minimos ? `${req.outros_poderes_minimos} outros poderes` : null]
              .filter(Boolean)
              .join(' · ')
      )
      .join(', ')
  return ''
}

/** Converte uma linha do catálogo de habilidades em opção do seletor. */
export function abilityOption(row, extra = {}) {
  return {
    key: row.id,
    name: row.name,
    meta: [
      row.track,
      row.nex ? `NEX ${row.nex}%` : null,
      row.family === 'paranormal' ? row.element : null,
      row.data?.custo != null ? String(row.data.custo) : null,
    ].filter(Boolean),
    text: row.data?.efeito ?? row.data?.efeito_resumido ?? '',
    requirements: formatRequirements(row.data?.requisitos),
    ...extra,
  }
}

/** Opção de trilha: o nome da trilha vem primeiro, a habilidade de entrada embaixo. */
export function trailOption(row, extra = {}) {
  return abilityOption(row, {name: row.track, subtitle: row.name, meta: [`NEX ${row.nex ?? 10}%`], ...extra})
}

export function ritualOption(row, extra = {}) {
  return {
    key: row.id,
    name: row.name,
    meta: [`${row.circle}º círculo`, row.element === 'Varia' ? 'Elemento variável' : row.element].filter(Boolean),
    text: row.data?.descricao ?? row.data?.resumo ?? '',
    facts: [
      ['Execução', row.data?.execucao],
      ['Alcance', row.data?.alcance],
      ['Alvo ou área', row.data?.alvo_ou_area],
      ['Duração', row.data?.duracao],
      ['Resistência', row.data?.resistencia],
    ].filter(([, value]) => value),
    tint: row.element === 'Varia' ? 'varia' : normalize(row.element),
    ...extra,
  }
}

/**
 * Lista de opções com a ficha de leitura ao lado: passar o mouse (ou focar)
 * mostra a descrição, clicar escolhe. Sem rede, só apresentação.
 */
export function EvolutionPicker({label, items, value, onChange, disabled = false, lockedLabel, empty, children}) {
  const [preview, setPreview] = useState(null),
    [query, setQuery] = useState('')
  const listId = useId()
  const selected = items.find(item => item.key === value) ?? null
  const shown = items.find(item => item.key === preview) ?? selected
  const term = normalize(query.trim())
  const visible = term
    ? items.filter(item => normalize(`${item.name} ${item.subtitle ?? ''} ${item.meta?.join(' ')}`).includes(term))
    : items
  const groups = []
  for (const item of visible) {
    const last = groups.at(-1)
    if (last && last.name === (item.group ?? '')) last.items.push(item)
    else groups.push({name: item.group ?? '', items: [item]})
  }
  const pick = item => {
    if (disabled) return
    onChange(item)
    setPreview(null)
  }
  const isSelected = shown && shown.key === value
  return (
    <div className="nex-pick" data-locked={disabled || undefined}>
      <div className="nex-pick-head">
        <span className="nex-pick-label" id={listId}>
          {label}
        </span>
        <span className="nex-pick-count">
          {selected ? 'Escolhida' : `${items.length} ${items.length === 1 ? 'opção' : 'opções'}`}
        </span>
        {items.length > 8 && !disabled && (
          <input
            type="search"
            className="nex-pick-search"
            placeholder="Buscar pelo nome"
            aria-label={`Buscar em ${label}`}
            value={query}
            onChange={event => setQuery(event.target.value)}
          />
        )}
      </div>
      <div className="nex-pick-body">
        <div className="nex-pick-list" role="group" aria-labelledby={listId} onMouseLeave={() => setPreview(null)}>
          {!items.length && <p className="nex-pick-empty">{empty ?? 'Nenhuma opção disponível.'}</p>}
          {items.length > 0 && !visible.length && <p className="nex-pick-empty">Nada encontrado com “{query}”.</p>}
          {groups.map(group => (
            <div key={group.name || 'all'} className="nex-pick-group">
              {group.name && <span className="nex-pick-group-name">{group.name}</span>}
              {group.items.map(item => (
                <button
                  type="button"
                  key={item.key}
                  aria-pressed={item.key === value}
                  data-tint={item.tint}
                  disabled={disabled && item.key !== value}
                  onMouseEnter={() => setPreview(item.key)}
                  onFocus={() => setPreview(item.key)}
                  onClick={() => pick(item)}
                >
                  <strong>{item.name}</strong>
                  {(item.subtitle || item.meta?.length > 0) && (
                    <small>{[item.subtitle, ...(item.meta ?? [])].filter(Boolean).join(' · ')}</small>
                  )}
                </button>
              ))}
            </div>
          ))}
        </div>
        <article
          className="nex-pick-detail"
          aria-live="polite"
          data-state={shown ? (isSelected ? 'chosen' : 'preview') : 'empty'}
        >
          {shown ? (
            <>
              <span className="nex-pick-clip" aria-hidden="true" />
              <div className="nex-pick-detail-head">
                <small>{[shown.subtitle, ...(shown.meta ?? [])].filter(Boolean).join(' · ') || label}</small>
                <h4>{shown.name}</h4>
              </div>
              {isSelected && (
                <span key={shown.key} className="nex-pick-stamp" aria-hidden="true">
                  {disabled ? (lockedLabel ?? 'Definida') : 'Escolhida'}
                </span>
              )}
              {shown.facts?.length > 0 && (
                <dl className="nex-pick-facts">
                  {shown.facts.map(([term, detail]) => (
                    <div key={term}>
                      <dt>{term}</dt>
                      <dd>{detail}</dd>
                    </div>
                  ))}
                </dl>
              )}
              <p className="nex-pick-text">
                {shown.text || 'Descrição ainda não cadastrada no catálogo. A aplicação do efeito permanece manual.'}
              </p>
              {shown.requirements && <p className="nex-pick-req">Pré-requisitos: {shown.requirements}</p>}
              {!disabled && (
                <div className="nex-pick-actions">
                  {isSelected ? (
                    <button type="button" className="nex-pick-undo" onClick={() => onChange(null)}>
                      Desfazer escolha
                    </button>
                  ) : (
                    <button type="button" className="nex-pick-choose" onClick={() => pick(shown)}>
                      Escolher {shown.name}
                    </button>
                  )}
                </div>
              )}
            </>
          ) : (
            <p className="nex-pick-placeholder">
              Passe o mouse ou toque em uma opção para ler o que ela faz antes de escolher.
            </p>
          )}
        </article>
      </div>
      {children && selected && <div className="nex-pick-extras">{children}</div>}
    </div>
  )
}

/** Escolha curta entre poucas opções (elemento, atributo): botões em vez de select. */
export function ChoiceChips({label, options, value, onChange, optional}) {
  return (
    <fieldset className="nex-chips">
      <legend>{label}</legend>
      <div>
        {optional && (
          <button type="button" aria-pressed={!value} onClick={() => onChange('')}>
            {optional}
          </button>
        )}
        {options.map(option => {
          const entry = typeof option === 'string' ? {value: option, label: option} : option
          return (
            <button
              type="button"
              key={entry.value}
              aria-pressed={value === entry.value}
              disabled={entry.disabled}
              data-tint={normalize(entry.value)}
              onClick={() => onChange(entry.value)}
            >
              <strong>{entry.label}</strong>
              {entry.hint && <small>{entry.hint}</small>}
            </button>
          )
        })}
      </div>
    </fieldset>
  )
}
