import {useMemo, useState} from 'react'
import {filterOfficialItems, officialItemDetails} from '../../domain/rules/official-item.js'
import ContentGlyph, {elementOf} from './ContentGlyph.jsx'
import {ArchiveChips, ArchiveSearch, CatalogGrid} from './ContentArchive.jsx'

const sections = ['Armas', 'Munições', 'Proteções', 'Geral', 'Itens Amaldiçoados']
const subgroups = {
  Geral: ['Acessórios', 'Explosivos', 'Operacionais', 'Paranormais'],
  'Itens Amaldiçoados': ['Sangue', 'Morte', 'Conhecimento', 'Energia', 'Medo', 'Vários'],
}
const choiceLabels = {pericia: 'Perícia', elemento: 'Elemento', circulo: 'Círculo'}

const requiredChoices = item => [
  ...(item.requer_escolha ?? []),
  ...(item.mecanicas?.categoria_por_circulo ? ['circulo'] : []),
]

function quickStats(item) {
  return [
    item.dano,
    item.critico && `Crít. ${item.critico}`,
    item.defesa_bonus != null && `Def. +${item.defesa_bonus}`,
    item.categoria != null && `Cat. ${item.categoria}`,
    item.espacos != null && `${item.espacos} esp.`,
  ]
    .filter(Boolean)
    .join(' · ')
}

// Ícone a partir do registro do catálogo, no mesmo formato do item já na ficha.
function snapshotOf(row) {
  return {
    type: row.section === 'Armas' ? 'weapon' : undefined,
    origin: {id: `official-item:${row.id}`, label: row.name},
    mechanics: {properties: {catalog_id: row.id, catalog_section: row.section, catalog_subgroup: row.subgroup ?? ''}},
  }
}

export default function OfficialItemCatalog({items, skills = [], editable, busy, owned, onAdd}) {
  const [section, setSection] = useState('Armas')
  const [subgroup, setSubgroup] = useState('')
  const [search, setSearch] = useState('')
  const [choices, setChoices] = useState({})
  const visible = useMemo(
    () => filterOfficialItems(items, section, subgroup, search),
    [items, section, subgroup, search]
  )
  const choose = (id, field, value) => setChoices(current => ({...current, [id]: {...current[id], [field]: value}}))
  const entries = visible.map(row => {
    const item = row.data,
      required = requiredChoices(item),
      missing = required.some(field => !choices[row.id]?.[field]?.trim())
    return {
      id: row.id,
      name: row.name,
      meta: quickStats(item),
      tint: elementOf(item.elemento ?? row.subgroup),
      owned: owned?.get(row.id) ?? 0,
      busy,
      glyph: <ContentGlyph section={row.section} subgroup={row.subgroup} snapshot={snapshotOf(row)} size={26} />,
      quickAdd: editable && !required.length ? () => onAdd(row, {}) : null,
      body: () => (
        <>
          {item.descricao_resumida && <p className="archive-lead">{item.descricao_resumida}</p>}
          <ul className="archive-facts">
            {officialItemDetails(item).map(detail => (
              <li key={detail}>{detail}</li>
            ))}
          </ul>
          {item.aparencia && <p className="archive-note">Aparência: {item.aparencia}</p>}
          {item.regras_especiais?.length > 0 && (
            <ul className="archive-rules">
              {item.regras_especiais.map((rule, index) => (
                <li key={index}>{rule}</li>
              ))}
            </ul>
          )}
          {item.informacao_incompleta && <p className="notice">Informação incompleta: {item.pendencia}</p>}
          {required.length > 0 && (
            <div className="archive-choices">
              {required.map(field => (
                <label key={field}>
                  {choiceLabels[field] ?? field}
                  {field === 'pericia' && ['utensilio', 'vestimenta'].includes(row.id) ? (
                    <select
                      value={choices[row.id]?.[field] ?? ''}
                      onChange={event => choose(row.id, field, event.target.value)}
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
                      onChange={event => choose(row.id, field, event.target.value)}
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
                      onChange={event => choose(row.id, field, event.target.value)}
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
                      onChange={event => choose(row.id, field, event.target.value)}
                    />
                  )}
                </label>
              ))}
            </div>
          )}
          {editable && (
            <button
              type="button"
              className="kit-btn kit-btn-primary"
              disabled={busy || missing}
              onClick={() => onAdd(row, choices[row.id] ?? {})}
            >
              Adicionar ao inventário
            </button>
          )}
        </>
      ),
    }
  })
  return (
    <div className="official-item-catalog archive-pane">
      <div className="archive-tools">
        <ArchiveChips
          label="Tipo de item"
          value={section}
          options={sections.map(name => [name, name])}
          onChange={name => {
            setSection(name)
            setSubgroup('')
          }}
        />
        {subgroups[section] && (
          <ArchiveChips
            label="Subgrupo"
            value={subgroup}
            options={[['', 'Todos'], ...subgroups[section].map(name => [name, name])]}
            onChange={setSubgroup}
          />
        )}
        <ArchiveSearch label="Buscar item oficial" placeholder="Buscar item" value={search} onChange={setSearch} />
      </div>
      <CatalogGrid label="Itens do catálogo" entries={entries} empty="Nenhum item encontrado." />
    </div>
  )
}
