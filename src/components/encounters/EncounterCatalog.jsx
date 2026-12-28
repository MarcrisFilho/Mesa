import {useState} from 'react'
import {useQuery} from '@tanstack/react-query'
import {ChevronRight, Folder, FolderOpen, GripVertical, Plus, Search} from 'lucide-react'
import {encounterCatalogQuery} from '../../lib/encounters.js'
import {campaignNpcFoldersQuery} from '../../lib/mesa-queries.js'
import {folderSceneCount} from '../../lib/tabletop-folders.js'
import {catalogFolderPaths, catalogSections} from '../../lib/encounter-catalog.js'
import {errorMessage} from '../../lib/utils'
import {Spinner} from '../UI'
import {EncounterPortrait, TeamMark, encounterKinds, useEncounterImages} from './EncounterUI'

const PAGE = 24
const filters = [
  ['all', 'Todos'],
  ['player_character', 'Personagens dos jogadores'],
  ['npc', 'NPCs com ficha'],
  ['creature', 'Criaturas'],
]
const searchable = value =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('pt-BR')

/** Uma lista de fichas. Só os retratos do que está aberto são buscados. */
function CatalogList({items, paths, shared}) {
  const {client, userId, usedIds, dragging, startDrag, endDrag, onAdd} = shared
  const [limit, setLimit] = useState(PAGE)
  const shown = items.slice(0, limit)
  const images = useEncounterImages(
    client,
    userId,
    shown.map(item => item.portrait_asset_id)
  )
  return (
    <>
      <ul className="encounter-catalog-list">
        {shown.map(item => {
          const used = item.kind !== 'creature' && usedIds.has(item.id)
          const path = paths?.get(item.id)
          return (
            <li
              key={item.id}
              draggable={!used}
              data-used={used || undefined}
              data-dragging={dragging?.item?.id === item.id || undefined}
              onDragStart={event => startDrag(event, {item})}
              onDragEnd={endDrag}
            >
              <GripVertical className="encounter-grip" size={14} aria-hidden="true" />
              <EncounterPortrait small asset={images[item.portrait_asset_id]} kind={item.portrait_kind} />
              <div>
                <strong>{item.name}</strong>
                <small>
                  {encounterKinds[item.kind]}
                  {item.pv_max != null ? ` · PV ${item.pv_max}` : ''}
                  {item.vd != null ? ` · VD ${item.vd}` : ''}
                </small>
                {path && (
                  <small className="encounter-catalog-path">
                    <Folder size={11} aria-hidden="true" /> {path}
                  </small>
                )}
              </div>
              <button
                type="button"
                className="encounter-icon"
                disabled={used}
                title={used ? 'Já está em uma equipe' : 'Adicionar participante'}
                aria-label={`Adicionar ${item.name}`}
                onClick={() => onAdd(item)}
              >
                <Plus size={17} />
              </button>
            </li>
          )
        })}
      </ul>
      {items.length > limit && (
        <button className="btn btn-outline" type="button" onClick={() => setLimit(limit + PAGE)}>
          Ver mais fichas
        </button>
      )}
    </>
  )
}

function CatalogFolder({node, opened, toggle, shared}) {
  const open = opened.has(node.folder.id)
  return (
    <section className="encounter-folder" aria-label={'Pasta ' + node.folder.name}>
      <button
        type="button"
        className="encounter-folder-tab"
        aria-expanded={open}
        onClick={() => toggle(node.folder.id)}
      >
        <ChevronRight className="encounter-folder-arrow" size={14} aria-hidden="true" />
        {open ? <FolderOpen size={16} aria-hidden="true" /> : <Folder size={16} aria-hidden="true" />}
        <strong>{node.folder.name}</strong>
        <span>{folderSceneCount(node)}</span>
      </button>
      {open && (
        <div className="encounter-folder-body">
          {node.children.map(child => (
            <CatalogFolder key={child.folder.id} node={child} opened={opened} toggle={toggle} shared={shared} />
          ))}
          {node.scenes.length > 0 && <CatalogList items={node.scenes} shared={shared} />}
        </div>
      )}
    </section>
  )
}

/**
 * Fichas da campanha para montar o combate, nas mesmas pastas da Central do Mestre.
 * A busca ignora as pastas e mostra em qual delas cada ficha está.
 */
export default function EncounterCatalog({
  client,
  scope,
  campaignId,
  userId,
  teams,
  teamId,
  onTeam,
  usedIds,
  drag,
  onAdd,
}) {
  const [search, setSearch] = useState(''),
    [kind, setKind] = useState('all'),
    [opened, setOpened] = useState(() => new Set())
  const catalog = useQuery(encounterCatalogQuery(client, scope, campaignId))
  // Leitura em cache, a mesma das abas de NPCs e criaturas. Se falhar, a lista aparece sem pastas.
  const stored = useQuery(campaignNpcFoldersQuery(client, scope, campaignId))
  const folders = stored.data?.folders ?? [],
    links = stored.data?.items ?? []
  const term = searchable(search.trim())
  const available = (catalog.data ?? []).filter(
    item => (kind === 'all' || item.kind === kind) && searchable(item.name).includes(term)
  )
  const shared = {client, userId, usedIds, onAdd, dragging: drag.active, startDrag: drag.start, endDrag: drag.end}
  const toggle = id =>
    setOpened(previous => {
      const next = new Set(previous)
      if (!next.delete(id)) next.add(id)
      return next
    })
  const sections = term ? [] : catalogSections(available, folders, links)
  return (
    <div className="encounter-catalog">
      {/* Fica à vista com a tela rolada: é o alvo do arraste quando as equipes estão longe. */}
      <div className="encounter-targets" data-dragging={drag.active ? '' : undefined}>
        <span>{drag.active ? 'Solte em' : 'Adicionar a'}</span>
        <div role="group" aria-label="Equipe que recebe as fichas">
          {teams.map(team => (
            <button
              type="button"
              key={team.id}
              style={{'--team-color': team.color}}
              aria-pressed={team.id === teamId}
              data-over={drag.over === team.id ? '' : undefined}
              onClick={() => onTeam(team.id)}
              {...drag.zone(team.id)}
            >
              <TeamMark team={team} />
              <small>{team.participants.length}</small>
            </button>
          ))}
        </div>
      </div>
      <div className="encounter-catalog-head">
        <h3>Fichas</h3>
        <label className="encounter-search">
          <Search size={16} />
          <input
            className="form-control"
            type="search"
            placeholder="Buscar por nome"
            aria-label="Buscar participante por nome"
            value={search}
            onChange={event => setSearch(event.target.value)}
            onKeyDown={event => {
              // Enter na busca não pode salvar o combate.
              if (event.key === 'Enter') event.preventDefault()
            }}
          />
        </label>
      </div>
      <div className="encounter-filters" role="group" aria-label="Tipo de participante">
        {filters.map(([key, label]) => (
          <button type="button" key={key} aria-pressed={kind === key} onClick={() => setKind(key)}>
            {label}
          </button>
        ))}
      </div>
      {catalog.isPending || stored.isPending ? (
        <Spinner />
      ) : catalog.error ? (
        <p className="notice notice-error" role="alert">
          {errorMessage(catalog.error)}
        </p>
      ) : !available.length ? (
        <p className="encounter-empty">Nenhuma ficha corresponde à seleção.</p>
      ) : (
        <div className="encounter-catalog-scroll">
          {term ? (
            <CatalogList
              key={kind + term}
              items={available}
              paths={catalogFolderPaths(folders, links)}
              shared={shared}
            />
          ) : (
            sections.map(section => (
              <section key={section.kind} className="encounter-shelf">
                {sections.length > 1 && <h4>{filters.find(([key]) => key === section.kind)?.[1]}</h4>}
                {section.roots.map(node => (
                  <CatalogFolder key={node.folder.id} node={node} opened={opened} toggle={toggle} shared={shared} />
                ))}
                {section.roots.length > 0 && section.loose.length > 0 && <h5>Soltos</h5>}
                {section.loose.length > 0 && <CatalogList items={section.loose} shared={shared} />}
              </section>
            ))
          )}
        </div>
      )}
    </div>
  )
}
