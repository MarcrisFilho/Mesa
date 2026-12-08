import {useMemo, useState} from 'react'

const families = [
  ['combatente', 'Combatente'],
  ['especialista', 'Especialista'],
  ['ocultista', 'Ocultista'],
  ['origens', 'Origens'],
  ['paranormal', 'Poderes Paranormais'],
]
const elements = ['Geral', 'Conhecimento', 'Energia', 'Morte', 'Sangue']
const normalize = value =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('pt-BR')

export default function OfficialAbilityCatalog({abilities, origins, sheet, editable, busy, onAdd}) {
  const [family, setFamily] = useState('combatente')
  const [group, setGroup] = useState('poder')
  const [track, setTrack] = useState('')
  const [element, setElement] = useState('Geral')
  const [search, setSearch] = useState('')
  const tracks = useMemo(
    () => [
      ...new Set(abilities.filter(row => row.family === family && row.group_name === 'trilha').map(row => row.track)),
    ],
    [abilities, family]
  )
  const acquired = new Set(sheet.progression.flatMap(event => event.choices?.map(choice => choice.id) ?? []))
  const list =
    family === 'origens'
      ? origins.map(row => ({
          id: row.id,
          name: row.name,
          description: row.description,
          detail: `${row.trained_skills.join(', ')} · ${row.power_name}: ${row.power_description}`,
          data: row,
        }))
      : abilities
          .filter(
            row =>
              row.family === family &&
              (family === 'paranormal'
                ? row.element === element
                : row.group_name === group && (group !== 'trilha' || !track || row.track === track))
          )
          .map(row => ({
            ...row,
            description: row.data.efeito ?? row.data.efeito_resumido,
            detail: [
              row.track,
              row.nex ? `NEX ${row.nex}%` : null,
              row.data.custo,
              row.data.requisitos?.length
                ? `Pré-requisitos: ${typeof row.data.requisitos === 'string' ? row.data.requisitos : row.data.requisitos.map(req => `${req.elemento} ${req.outros_poderes_minimos}`).join(', ')}`
                : null,
            ]
              .filter(Boolean)
              .join(' · '),
          }))
  const visible = list.filter(row => normalize(row.name).includes(normalize(search.trim())))
  return (
    <div className="official-ability-catalog">
      <div className="item-catalog-filters" role="group" aria-label="Grupo de habilidades">
        {families.map(([id, label]) => (
          <button
            type="button"
            key={id}
            aria-pressed={family === id}
            onClick={() => {
              setFamily(id)
              setTrack('')
              setSearch('')
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {family === 'paranormal' ? (
        <div className="item-catalog-filters" role="group" aria-label="Elemento">
          {elements.map(value => (
            <button type="button" key={value} aria-pressed={element === value} onClick={() => setElement(value)}>
              {value}
            </button>
          ))}
        </div>
      ) : (
        family !== 'origens' && (
          <>
            <div className="item-catalog-filters" role="group" aria-label="Tipo de habilidade">
              {[
                ['classe', 'Classe'],
                ['poder', 'Poderes'],
                ['trilha', 'Trilhas'],
              ].map(([id, label]) => (
                <button type="button" key={id} aria-pressed={group === id} onClick={() => setGroup(id)}>
                  {label}
                </button>
              ))}
            </div>
            {group === 'trilha' && (
              <select aria-label="Filtrar trilha" value={track} onChange={event => setTrack(event.target.value)}>
                <option value="">Todas as trilhas</option>
                {tracks.map(value => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
            )}
          </>
        )
      )}
      <input
        type="search"
        aria-label="Buscar habilidade oficial"
        placeholder="Buscar habilidade"
        value={search}
        onChange={event => setSearch(event.target.value)}
      />
      {!visible.length && <p className="hint">Nenhuma habilidade encontrada.</p>}
      <div className="item-catalog-list">
        {visible.map(row => (
          <details className="item-catalog-entry" key={row.id}>
            <summary>
              <strong>{row.name}</strong>
              <small>
                {family === 'origens'
                  ? row.data.power_name
                  : [row.track, row.nex ? `${row.nex}%` : null, acquired.has(row.id) ? 'Escolhido' : null]
                      .filter(Boolean)
                      .join(' · ')}
              </small>
            </summary>
            <p>{row.description}</p>
            {row.detail && <p className="hint">{row.detail}</p>}
            {row.data.afinidade_efeito && (
              <p>Afinidade (exige aquisição adicional válida): {row.data.afinidade_efeito}</p>
            )}
            {row.data.observacoes && <p className="hint">{row.data.observacoes}</p>}
            {editable && (
              <button type="button" className="btn btn-outline" disabled={busy} onClick={() => onAdd(row, family)}>
                Adicionar manualmente
              </button>
            )}
          </details>
        ))}
      </div>
    </div>
  )
}
