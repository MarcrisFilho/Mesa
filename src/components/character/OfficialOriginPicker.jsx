import {useEffect, useState} from 'react'
import {supabase} from '../../lib/supabase.js'
import {currentQueryIdentity, fetchCached} from '../../lib/query-cache.js'
import {catalogQuery} from '../../lib/mesa-queries.js'
import {applyOfficialOrigin, officialOriginId} from '../../domain/rules/official-origin.js'
import {SelectField, TextField} from './Fields.jsx'
import OriginEditor from './OriginEditor.jsx'

export default function OfficialOriginPicker({sheet, change}) {
  const [rows, setRows] = useState([]),
    [loading, setLoading] = useState(true)
  const [error, setError] = useState(''),
    [query, setQuery] = useState('')
  const [custom, setCustom] = useState(sheet.identity.origin?.id === 'custom-origin')
  const [selected, setSelected] = useState(officialOriginId(sheet))
  const [choices, setChoices] = useState(() =>
    [1, 2].map(n => sheet.skills.find(skill => skill.id === sheet.modules.origin_v1?.[`skill_${n}`])?.name ?? '')
  )
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    let active = true
    async function load() {
      setLoading(true)
      setError('')
      if (!supabase) {
        setError('Configure o Supabase para carregar o catálogo oficial.')
        setLoading(false)
        return
      }
      try {
        const data = await fetchCached(catalogQuery(supabase, currentQueryIdentity(), 'official_origins'), {
          fresh: retry > 0,
        })
        if (!active) return
        setRows(data ?? [])
      } catch (cause) {
        if (active) setError(`Catálogo indisponível: ${cause.message}`)
      } finally {
        if (active) setLoading(false)
      }
    }
    load()
    return () => {
      active = false
    }
  }, [retry])
  const chosen = rows.find(row => row.id === selected)
  const filtered = rows.filter(row =>
    `${row.name} ${row.power_name}`.toLocaleLowerCase('pt-BR').includes(query.toLocaleLowerCase('pt-BR'))
  )
  const select = row => {
    setSelected(row.id)
    setError('')
    if (row.id === 'amnesico') {
      setChoices(['', ''])
      change(d => {
        delete d.sheet_data.identity.origin
        d.sheet_data.modules.origin_v1 = {description: '', ability: '', skill_1: '', skill_2: '', effects: '[]'}
      })
      return
    }
    try {
      change(d => applyOfficialOrigin(d.sheet_data, row))
      setCustom(false)
    } catch (cause) {
      setError(cause.message)
    }
  }
  const createCustom = () => {
    setCustom(true)
    if (officialOriginId(sheet))
      change(d => {
        d.sheet_data.identity.origin = {id: 'custom-origin', version: 'mesa-origin-v1', label: ''}
        d.sheet_data.modules.origin_v1 = {description: '', ability: '', skill_1: '', skill_2: '', effects: '[]'}
      })
  }
  return (
    <div className="official-origin-picker">
      <div className="btn-row">
        <button type="button" className="btn btn-outline" onClick={createCustom}>
          Criar origem
        </button>
        {custom && (
          <button type="button" className="btn btn-outline" onClick={() => setCustom(false)}>
            Ver origens oficiais
          </button>
        )}
      </div>
      {custom ? (
        <OriginEditor sheet={sheet} change={change} />
      ) : (
        <>
          <label className="field-label">
            Buscar origem
            <input
              className="form-control"
              type="search"
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder="Nome ou poder"
            />
          </label>
          {loading && <p role="status">Carregando origens oficiais…</p>}
          {error && (
            <p role="alert" className="notice notice-error">
              {error}{' '}
              {!loading && (
                <button type="button" className="btn btn-outline" onClick={() => setRetry(n => n + 1)}>
                  Tentar novamente
                </button>
              )}
            </p>
          )}
          {!loading && !error && !filtered.length && <p>Nenhuma origem encontrada.</p>}
          <div className="official-origin-list" role="group" aria-label="Origens oficiais">
            {filtered.map(row => (
              <button
                type="button"
                className="official-origin-item"
                key={row.id}
                aria-pressed={selected === row.id && officialOriginId(sheet) === row.id}
                onClick={() => select(row)}
              >
                <strong>{row.name}</strong>
                <span>
                  {row.trained_skills.length ? row.trained_skills.join(' · ') : 'Duas perícias à escolha do mestre'}
                </span>
              </button>
            ))}
          </div>
          {chosen && (
            <section className="official-origin-detail" aria-live="polite">
              <h3>{chosen.name}</h3>
              <p>{chosen.description}</p>
              <p>
                <strong>Perícias treinadas:</strong>{' '}
                {chosen.trained_skills.length ? chosen.trained_skills.join(' e ') : 'Duas à escolha do mestre'}
              </p>
              <p>
                <strong>{chosen.power_name}:</strong> {chosen.power_description}
              </p>
              {chosen.id === 'amnesico' && (
                <>
                  <p className="hint">Registre as duas escolhas definidas pelo mestre.</p>
                  <div className="sheet-pair">
                    {[0, 1].map(index => (
                      <SelectField
                        key={index}
                        label={`Perícia escolhida ${index + 1}`}
                        value={choices[index]}
                        onChange={value =>
                          setChoices(current => current.map((item, i) => (i === index ? value : item)))
                        }
                      >
                        <option value="">Selecione</option>
                        {sheet.skills.map(skill => (
                          <option key={skill.id} value={skill.name} disabled={choices[1 - index] === skill.name}>
                            {skill.name}
                          </option>
                        ))}
                      </SelectField>
                    ))}
                  </div>
                  <button
                    type="button"
                    className="btn btn-accent"
                    disabled={!choices[0] || !choices[1] || choices[0] === choices[1]}
                    onClick={() => {
                      try {
                        change(d => applyOfficialOrigin(d.sheet_data, chosen, choices))
                        setError('')
                      } catch (cause) {
                        setError(cause.message)
                      }
                    }}
                  >
                    Confirmar perícias
                  </button>
                </>
              )}
              {chosen.id === 'cultista_arrependido' && officialOriginId(sheet) === chosen.id && (
                <>
                  <TextField
                    label="Poder paranormal escolhido"
                    maxLength={120}
                    value={sheet.modules.origin_v1?.paranormal_power_choice ?? ''}
                    onChange={value =>
                      change(d => {
                        d.sheet_data.modules.origin_v1.paranormal_power_choice = value
                      })
                    }
                  />
                  <p className="hint">
                    Registre o poder escolhido com o mestre. Seus demais efeitos são aplicados manualmente.
                  </p>
                </>
              )}
              {officialOriginId(sheet) === chosen.id && (
                <p className="hint" role="status">
                  Origem selecionada para a ficha.
                </p>
              )}
            </section>
          )}
        </>
      )}
    </div>
  )
}
