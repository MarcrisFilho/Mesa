import {useMemo, useState} from 'react'
import ContentGlyph, {elementOf} from './ContentGlyph.jsx'
import {ArchiveChips, ArchiveSearch, CatalogGrid} from './ContentArchive.jsx'

const families = [
  ['combatente', 'Combatente'],
  ['especialista', 'Especialista'],
  ['ocultista', 'Ocultista'],
  ['origens', 'Origens'],
  ['paranormal', 'Paranormais'],
]
const elements = ['Geral', 'Conhecimento', 'Energia', 'Morte', 'Sangue']
const groups = [
  ['classe', 'Classe'],
  ['poder', 'Poderes'],
  ['trilha', 'Trilhas'],
]
const normalize = value => value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLocaleLowerCase('pt-BR')

export default function OfficialAbilityCatalog({abilities, origins, sheet, editable, busy, owned, onAdd}) {
  const [family, setFamily] = useState(() =>
    families.some(([id]) => id === sheet?.identity?.class?.id) ? sheet.identity.class.id : 'combatente'
  )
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
  const entries = visible.map(row => ({
    id: row.id,
    name: row.name,
    meta:
      family === 'origens'
        ? row.data.power_name
        : [row.track, row.nex ? `NEX ${row.nex}%` : null, row.data.custo !== '—' && row.data.custo]
            .filter(Boolean)
            .join(' · '),
    tint: family === 'paranormal' ? elementOf(row.element) : null,
    owned: (owned?.get(row.id) ?? 0) + (acquired.has(row.id) ? 1 : 0),
    busy,
    glyph: (
      <ContentGlyph
        family={family}
        element={family === 'paranormal' ? row.element : null}
        snapshot={{type: 'ability'}}
        size={24}
      />
    ),
    quickAdd: editable ? () => onAdd(row, family) : null,
    body: () => (
      <>
        {row.description && <p className="archive-lead">{row.description}</p>}
        {row.detail && <p className="archive-note">{row.detail}</p>}
        {row.data.afinidade_efeito && (
          <p className="archive-note">Afinidade (exige aquisição adicional válida): {row.data.afinidade_efeito}</p>
        )}
        {row.data.observacoes && <p className="archive-note">{row.data.observacoes}</p>}
        {editable && (
          <button type="button" className="kit-btn kit-btn-primary" disabled={busy} onClick={() => onAdd(row, family)}>
            Adicionar à ficha
          </button>
        )}
      </>
    ),
  }))
  return (
    <div className="official-ability-catalog archive-pane">
      <div className="archive-tools">
        <ArchiveChips
          label="Grupo de habilidades"
          value={family}
          options={families}
          onChange={id => {
            setFamily(id)
            setTrack('')
            setSearch('')
          }}
        />
        {family === 'paranormal' ? (
          <ArchiveChips
            label="Elemento"
            value={element}
            options={elements.map(value => [value, value])}
            onChange={setElement}
          />
        ) : (
          family !== 'origens' && (
            <div className="archive-tools-row">
              <ArchiveChips label="Tipo de habilidade" value={group} options={groups} onChange={setGroup} />
              {group === 'trilha' && (
                <select
                  className="archive-select"
                  aria-label="Filtrar trilha"
                  value={track}
                  onChange={event => setTrack(event.target.value)}
                >
                  <option value="">Todas as trilhas</option>
                  {tracks.map(value => (
                    <option key={value} value={value}>
                      {value}
                    </option>
                  ))}
                </select>
              )}
            </div>
          )
        )}
        <ArchiveSearch
          label="Buscar habilidade oficial"
          placeholder="Buscar habilidade"
          value={search}
          onChange={setSearch}
        />
      </div>
      <CatalogGrid label="Habilidades do catálogo" entries={entries} empty="Nenhuma habilidade encontrada." />
    </div>
  )
}
