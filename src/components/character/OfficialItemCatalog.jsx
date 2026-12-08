import {useMemo, useState} from 'react'
import {filterOfficialItems, officialItemDetails} from '../../domain/rules/official-item.js'

const sections = ['Armas', 'Munições', 'Proteções', 'Geral', 'Itens Amaldiçoados']
const subgroups = {
  Geral: ['Acessórios', 'Explosivos', 'Operacionais', 'Paranormais'],
  'Itens Amaldiçoados': ['Sangue', 'Morte', 'Conhecimento', 'Energia', 'Medo', 'Vários'],
}

export default function OfficialItemCatalog({items, skills = [], editable, busy, onAdd}) {
  const [section, setSection] = useState('Armas')
  const [subgroup, setSubgroup] = useState('')
  const [search, setSearch] = useState('')
  const [choices, setChoices] = useState({})
  const visible = useMemo(
    () => filterOfficialItems(items, section, subgroup, search),
    [items, section, subgroup, search]
  )
  return (
    <div className="official-item-catalog">
      <div className="item-catalog-filters" role="group" aria-label="Tipo de item">
        {sections.map(name => (
          <button
            type="button"
            key={name}
            aria-pressed={section === name}
            onClick={() => {
              setSection(name)
              setSubgroup('')
            }}
          >
            {name}
          </button>
        ))}
      </div>
      {subgroups[section] && (
        <div className="item-catalog-filters" role="group" aria-label="Subgrupo">
          <button type="button" aria-pressed={!subgroup} onClick={() => setSubgroup('')}>
            Todos
          </button>
          {subgroups[section].map(name => (
            <button type="button" key={name} aria-pressed={subgroup === name} onClick={() => setSubgroup(name)}>
              {name}
            </button>
          ))}
        </div>
      )}
      <input
        type="search"
        aria-label="Buscar item oficial"
        placeholder="Buscar item"
        value={search}
        onChange={event => setSearch(event.target.value)}
      />
      {!visible.length && <p className="hint">Nenhum item encontrado.</p>}
      <div className="item-catalog-list">
        {visible.map(row => {
          const item = row.data,
            required = [...(item.requer_escolha ?? []), ...(item.mecanicas?.categoria_por_circulo ? ['circulo'] : [])]
          return (
            <details key={row.id} className="item-catalog-entry">
              <summary>
                <strong>{row.name}</strong>
                <small>{officialItemDetails(item).slice(0, 3).join(' · ')}</small>
              </summary>
              <p>{item.descricao_resumida}</p>
              <p className="hint">{officialItemDetails(item).join(' · ')}</p>
              {item.aparencia && <p>Aparência: {item.aparencia}</p>}
              {item.regras_especiais?.length > 0 && (
                <ul>
                  {item.regras_especiais.map((rule, index) => (
                    <li key={index}>{rule}</li>
                  ))}
                </ul>
              )}
              {item.informacao_incompleta && <p className="notice">Informação incompleta: {item.pendencia}</p>}
              {required.map(field => (
                <label key={field}>
                  Escolha: {field}
                  {field === 'pericia' && ['utensilio', 'vestimenta'].includes(row.id) ? (
                    <select
                      value={choices[row.id]?.[field] ?? ''}
                      onChange={event =>
                        setChoices(current => ({
                          ...current,
                          [row.id]: {...current[row.id], [field]: event.target.value},
                        }))
                      }
                    >
                      <option value="">Selecione</option>
                      {skills
                        .filter(skill => !['luta', 'pontaria'].includes(skill.id))
                        .map(skill => (
                          <option key={skill.id} value={skill.id}>
                            {skill.name}
                          </option>
                        ))}
                    </select>
                  ) : field === 'elemento' && item.elementos ? (
                    <select
                      value={choices[row.id]?.[field] ?? ''}
                      onChange={event =>
                        setChoices(current => ({
                          ...current,
                          [row.id]: {...current[row.id], [field]: event.target.value},
                        }))
                      }
                    >
                      <option value="">Selecione</option>
                      {item.elementos.map(value => (
                        <option key={value} value={value}>
                          {value}
                        </option>
                      ))}
                    </select>
                  ) : field === 'circulo' ? (
                    <select
                      value={choices[row.id]?.[field] ?? ''}
                      onChange={event =>
                        setChoices(current => ({
                          ...current,
                          [row.id]: {...current[row.id], [field]: event.target.value},
                        }))
                      }
                    >
                      <option value="">Selecione</option>
                      {Object.entries(item.mecanicas.categoria_por_circulo).map(([value, category]) => (
                        <option key={value} value={value}>
                          {value}º círculo · Categoria {category}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      value={choices[row.id]?.[field] ?? ''}
                      onChange={event =>
                        setChoices(current => ({
                          ...current,
                          [row.id]: {...current[row.id], [field]: event.target.value},
                        }))
                      }
                    />
                  )}
                </label>
              ))}
              {editable && (
                <button
                  type="button"
                  className="btn btn-outline"
                  disabled={busy || required.some(field => !choices[row.id]?.[field]?.trim())}
                  onClick={() => onAdd(row, choices[row.id] ?? {})}
                >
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
