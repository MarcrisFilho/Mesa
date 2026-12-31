import {lazy, Suspense, useEffect, useMemo, useState} from 'react'
import {
  ArrowDownToLine,
  ArrowLeft,
  ArrowUpToLine,
  Box,
  ChevronDown,
  ChevronUp,
  ContactRound,
  Crosshair,
  FileText,
  GripVertical,
  Layers,
  Plus,
  Search,
  Trash2,
  UserRound,
  Users,
} from 'lucide-react'
import {Spinner} from '../UI'
import PrivateImage from '../PrivateImage'
import {usePrivateAssets} from '../usePrivateAssets.js'
import CharacterTokenVariants from '../character/CharacterTokenVariants.jsx'
import {listTabletopMasterCharacters} from '../../lib/character-token-variants.js'
import {campaignMediaScope} from '../../lib/private-image-cache.js'
import {cacheKey, currentQueryIdentity, fetchCached, guardedQuery} from '../../lib/query-cache.js'
import {isDown} from '../../domain/rules/character-token.js'
import {creatureDocument} from '../../domain/rules/creature-sheet.js'
import {TOKEN_DRAG_TYPE, byLayer, placeId} from '../../lib/tabletop-layers.js'

const CharacterSheet = lazy(() => import('../character/CharacterSheet.jsx'))
const CreatureSheet = lazy(() => import('../creatures/CreatureSheet.jsx'))
const kinds = {
  player: ['Jogadores', 'Jogador', UserRound],
  npc: ['NPCs', 'NPC', ContactRound],
  creature: ['Criaturas', 'Criatura', Users],
  other: ['Outros tokens', 'Token independente', Box],
}
const sections = [
  ['general', 'Geral'],
  ['tokens', 'Tokens'],
  ['combat', 'Combate'],
]
const compare = (a, b) => a.name.localeCompare(b.name, 'pt-BR') || a.key.localeCompare(b.key)
const searchKey = value =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
const linkKey = id => 'character:' + id
const category = row => (row.kind === 'player_character' ? 'player' : row.kind === 'creature' ? 'creature' : 'npc')

function makeEntity(record, npc, token, member, player) {
  const sheet = record?.sheet_data,
    creature = record?.kind === 'creature' ? creatureDocument(record) : null
  const kind = record ? category(record) : npc ? 'npc' : 'other'
  const stats = creature
    ? [['PV', creature.hp.current, creature.hp.max]]
    : member
      ? [
          ['PV', member.pv_current, member.pv_max],
          ['PE', member.pe_current, member.pe_max],
          ['SAN', member.san_current, member.san_max],
        ]
      : record
        ? [
            ['PV', 'pv'],
            ['PE', 'pe'],
            ['SAN', 'sanidade'],
          ].map(([label, key]) => [label, sheet?.resources?.[key]?.current, sheet?.resources?.[key]?.max])
        : []
  return {
    key: token?.id ?? (record ? linkKey(record.id) : 'npc:' + npc.id),
    token,
    record,
    npc,
    kind,
    name: record?.name ?? npc?.name ?? token.display_name,
    alias:
      token?.name_visible && token.display_name !== (record?.name ?? npc?.name ?? token.display_name)
        ? token.display_name
        : null,
    portrait:
      member?.portrait_asset_id ??
      sheet?.modules?.mesa_editor_v1?.portrait_asset_id ??
      creature?.portraitId ??
      npc?.portrait_asset_id,
    player: kind === 'player' ? player : null,
    description: creature?.type || sheet?.identity?.class?.label || kinds[kind][1],
    nex: sheet?.progression?.nex ?? sheet?.identity?.nex?.value ?? sheet?.identity?.nex,
    stats: stats.filter(([, current, max]) => current != null || max != null),
    down: Boolean(
      token?.automatic_down || (creature ? creature.hp.current != null && creature.hp.current <= 0 : isDown(sheet))
    ),
  }
}

function Portrait({entry, images, campaign}) {
  const Icon = kinds[entry.kind][2]
  const asset = images[entry.portrait],
    fallback = <Icon size={21} strokeWidth={1.5} />
  return (
    <span className="tt-master-portrait">
      {asset ? (
        <PrivateImage
          asset={asset}
          compact
          mediaScope={campaignMediaScope(campaign, entry.npc ? 'npc:' + entry.npc.id : undefined)}
          variant="portrait"
          loading="lazy"
          alt=""
          fallback={fallback}
        />
      ) : (
        fallback
      )}
    </span>
  )
}

export default function TabletopMasterPanel({
  client,
  campaign,
  user,
  scene,
  tokens,
  entities,
  npcs,
  team,
  teamPortraits,
  selection,
  onSelect,
  detail,
  onDetail,
  busy,
  onLocate,
  onRemove,
  onOpenSheet,
  onAdd,
  startAdding = false,
  onStartedAdding,
  layers = false,
  onOrder,
  onShiftLayer,
  sheetOpen,
  tokenSettings,
  freeForm,
  onAppearance,
}) {
  const [mode, setMode] = useState(startAdding ? 'add' : 'scene'),
    [filter, setFilter] = useState('all'),
    [search, setSearch] = useState('')
  const [players, setPlayers] = useState({})
  const [removal, setRemoval] = useState(null)
  const [dragging, setDragging] = useState(''),
    [dropAt, setDropAt] = useState(-1)
  useEffect(() => {
    let active = true
    const scope = currentQueryIdentity()
    void fetchCached({
      queryKey: cacheKey.campaignPart(scope, campaign, 'master-player-names'),
      staleTime: 15_000,
      queryFn: guardedQuery(scope, () => listTabletopMasterCharacters(client, campaign)),
    })
      .then(rows => {
        if (active)
          setPlayers(
            Object.fromEntries(
              (rows ?? [])
                .filter(row => row.player && row.player !== 'Jogador indisponível')
                .map(row => [row.id, row.player])
            )
          )
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [client, campaign])
  // A busca rápida pede a lista de adicionar já aberta.
  useEffect(() => {
    if (!startAdding) return
    setMode('add')
    onStartedAdding?.()
  }, [startAdding, onStartedAdding])
  const sceneEntries = useMemo(() => {
    const records = new Map(entities.map(row => [row.id, row])),
      narrative = new Map(npcs.map(row => [row.id, row])),
      members = new Map(team.map(row => [row.link_id, row]))
    return tokens
      .map(token =>
        makeEntity(
          records.get(token.campaign_character_id),
          narrative.get(token.narrative_npc_id),
          token,
          members.get(token.campaign_character_id),
          players[token.campaign_character_id]
        )
      )
      .sort(compare)
  }, [tokens, entities, npcs, team, players])
  const candidates = useMemo(() => {
    const linked = new Set(
      tokens.flatMap(token => [token.campaign_character_id, token.narrative_npc_id]).filter(Boolean)
    )
    const members = new Map(team.map(row => [row.link_id, row]))
    return [
      ...entities
        .filter(row => !linked.has(row.id))
        .map(row => makeEntity(row, null, null, members.get(row.id), players[row.id])),
      ...npcs.filter(row => !linked.has(row.id)).map(row => makeEntity(null, row)),
    ].sort(compare)
  }, [tokens, entities, npcs, team, players])
  const selected = [...sceneEntries, ...candidates].find(row => row.key === selection)
  const adding = mode === 'add',
    layering = mode === 'layers'
  const stack = useMemo(() => {
    const byToken = new Map(sceneEntries.map(entry => [entry.token?.id, entry]))
    return byLayer(tokens)
      .map(token => byToken.get(token.id))
      .filter(Boolean)
      .reverse()
  }, [tokens, sceneEntries])
  function commitStack(id, index) {
    const front = stack.map(entry => entry.token.id)
    const next = placeId(front, id, index)
    if (next) void onOrder?.([...next].reverse())
  }
  const source = adding ? candidates : sceneEntries
  const kindCount = Object.keys(kinds).map(kind => [kind, source.filter(row => row.kind === kind).length])
  const present = kindCount.filter(([kind, count]) => count > 0 || kind === filter)
  const needle = searchKey(search.trim())
  const visible = source.filter(
    row =>
      (filter === 'all' || row.kind === filter) &&
      searchKey([row.name, row.alias, row.player].filter(Boolean).join(' ')).includes(needle)
  )
  const nameCount = new Map()
  for (const row of visible) {
    const key = searchKey(row.name)
    nameCount.set(key, (nameCount.get(key) ?? 0) + 1)
  }
  const imageIds = useMemo(
    () => [...visible, selected].map(row => row?.portrait).filter(id => id && !teamPortraits[id]),
    [visible, selected, teamPortraits]
  )
  const images = {...usePrivateAssets(client, user, imageIds), ...teamPortraits}

  function changeMode(next) {
    setMode(next)
    setSearch('')
    setFilter('all')
    setRemoval(null)
  }
  function open(entry) {
    changeMode('scene')
    onSelect(entry.key)
    onDetail('general')
  }
  const token = selected?.token,
    record = selected?.record
  const live = record?.kind === 'player_character' && record.link_state === 'live' && !record.link_error
  const linkedRow = live
    ? {
        ...record,
        id: record.source_character_id,
        linkId: record.id,
        liveLink: true,
        sheet_data: {...record.sheet_data, resources: record.confirmed_resources ?? record.sheet_data?.resources},
      }
    : record

  return (
    <div
      className="tt-master-characters"
      data-detail={(selected || removal) && !adding && !layering ? 'open' : undefined}
    >
      <section className="tt-master-roster" aria-label={adding ? 'Adicionar à cena' : 'Entidades da cena'}>
        <div className="tt-master-section-head">
          <h3>{adding ? 'Adicionar à cena' : layering ? 'Camadas da cena' : 'Entidades da cena'}</h3>
          {adding || layering ? (
            <button
              type="button"
              className="tt-master-icon"
              aria-label="Voltar às entidades"
              onClick={() => changeMode('scene')}
            >
              <ArrowLeft size={17} />
            </button>
          ) : (
            <div className="tt-master-head-actions">
              {layers && (
                <button
                  type="button"
                  className="tt-master-icon"
                  disabled={!scene || tokens.length < 2}
                  title="Camadas: quem fica na frente"
                  aria-label="Organizar camadas"
                  onClick={() => changeMode('layers')}
                >
                  <Layers size={16} />
                </button>
              )}
              <button type="button" className="tt-master-accent" disabled={!scene} onClick={() => changeMode('add')}>
                <Plus size={16} />
                Adicionar
              </button>
            </div>
          )}
        </div>
        {adding && scene && (
          <p className="tt-master-drag-tip">Arraste um card para o mapa e solte onde o token deve ficar.</p>
        )}
        {layering ? (
          <ol className="tt-master-layers" aria-label="Camadas, da frente para o fundo">
            {stack.map((entry, index) => (
              <li
                key={entry.key}
                className={
                  'tt-master-layer' +
                  (dragging === entry.key ? ' is-dragging' : '') +
                  (dropAt === index ? ' is-drop-target' : '')
                }
                draggable={!busy}
                onDragStart={event => {
                  event.dataTransfer.setData('text/plain', entry.key)
                  event.dataTransfer.effectAllowed = 'move'
                  setDragging(entry.key)
                }}
                onDragEnd={() => {
                  setDragging('')
                  setDropAt(-1)
                }}
                onDragOver={event => {
                  if (!dragging) return
                  event.preventDefault()
                  if (dropAt !== index) setDropAt(index)
                }}
                onDrop={event => {
                  event.preventDefault()
                  const id = dragging
                  setDragging('')
                  setDropAt(-1)
                  if (id) commitStack(id, index)
                }}
              >
                <GripVertical size={15} className="tt-master-grip" aria-hidden="true" />
                <span className="tt-master-layer-index">{stack.length - index}</span>
                <Portrait entry={entry} images={images} campaign={campaign} />
                <button
                  type="button"
                  className="tt-master-layer-name"
                  onClick={() => onLocate(entry.token)}
                  title="Localizar no mapa"
                >
                  <strong>{entry.name}</strong>
                  <small>
                    {index === 0
                      ? 'Na frente de todos'
                      : index === stack.length - 1
                        ? 'No fundo'
                        : kinds[entry.kind][1]}
                  </small>
                </button>
                <span className="tt-master-layer-tools">
                  <button
                    type="button"
                    className="tt-master-icon"
                    title="Trazer para a frente (Shift + ])"
                    aria-label={'Trazer ' + entry.name + ' para a frente'}
                    disabled={busy || index === 0}
                    onClick={() => onShiftLayer?.(entry.token, 'front')}
                  >
                    <ArrowUpToLine size={14} />
                  </button>
                  <button
                    type="button"
                    className="tt-master-icon"
                    title="Avançar uma camada (])"
                    aria-label={'Avançar ' + entry.name}
                    disabled={busy || index === 0}
                    onClick={() => onShiftLayer?.(entry.token, 'forward')}
                  >
                    <ChevronUp size={14} />
                  </button>
                  <button
                    type="button"
                    className="tt-master-icon"
                    title="Recuar uma camada ([)"
                    aria-label={'Recuar ' + entry.name}
                    disabled={busy || index === stack.length - 1}
                    onClick={() => onShiftLayer?.(entry.token, 'backward')}
                  >
                    <ChevronDown size={14} />
                  </button>
                  <button
                    type="button"
                    className="tt-master-icon"
                    title="Enviar para o fundo (Shift + [)"
                    aria-label={'Enviar ' + entry.name + ' para o fundo'}
                    disabled={busy || index === stack.length - 1}
                    onClick={() => onShiftLayer?.(entry.token, 'back')}
                  >
                    <ArrowDownToLine size={14} />
                  </button>
                </span>
              </li>
            ))}
            <li className="tt-master-layers-tip">Arraste para reordenar. No mapa, selecione um token e use [ e ].</li>
          </ol>
        ) : (
          <>
            <div className="tt-master-search">
              <Search size={16} aria-hidden="true" />
              <input
                aria-label="Buscar por nome"
                value={search}
                onChange={event => setSearch(event.target.value)}
                placeholder="Buscar por nome"
              />
            </div>
            {present.length > 1 && (
              <div className="tt-master-filters" role="group" aria-label="Filtrar por tipo">
                {[['all'], ...present].map(([key, count]) => (
                  <button key={key} type="button" aria-pressed={filter === key} onClick={() => setFilter(key)}>
                    {key === 'all' ? 'Todos' : key === 'other' ? 'Outros' : kinds[key][0]}
                    {count != null && <span>{count}</span>}
                  </button>
                ))}
              </div>
            )}
            {adding && (filter === 'all' || filter === 'other') && 'token independente'.includes(needle) && (
              <details className="tt-master-free">
                <summary>
                  <Box size={16} /> Token independente
                </summary>
                {freeForm(() => changeMode('scene'))}
              </details>
            )}
            <div className="tt-master-roster-scroll">
              {Object.entries(kinds).map(([kind, [title]]) => {
                const group = visible.filter(row => row.kind === kind)
                return (
                  group.length > 0 && (
                    <div className="tt-master-group" key={kind}>
                      <h4>
                        {title} <span>{group.length}</span>
                      </h4>
                      {group.map(entry => (
                        <div
                          className="tt-master-card"
                          key={entry.key}
                          data-selected={(!adding && entry.key === selection) || undefined}
                          draggable={adding && Boolean(scene) && !busy}
                          onDragStart={
                            adding
                              ? event => {
                                  event.dataTransfer.setData(TOKEN_DRAG_TYPE, entry.key)
                                  event.dataTransfer.setData('text/plain', entry.name)
                                  event.dataTransfer.effectAllowed = 'copy'
                                }
                              : undefined
                          }
                        >
                          <button
                            className="tt-master-card-main"
                            type="button"
                            aria-pressed={!adding ? entry.key === selection : undefined}
                            aria-label={(adding ? 'Gerenciar ' : '') + entry.name}
                            onClick={() => open(entry)}
                          >
                            <Portrait entry={entry} images={images} campaign={campaign} />
                            <span className="tt-master-card-text">
                              <strong>{entry.name}</strong>
                              <small>
                                {entry.player ??
                                  entry.alias ??
                                  (entry.kind === 'player' && entry.record?.link_error
                                    ? 'Vínculo da ficha indisponível'
                                    : entry.description)}
                                {nameCount.get(searchKey(entry.name)) > 1 && ' · ' + entry.key.slice(-6)}
                              </small>
                              {!adding && entry.stats.length > 0 && (
                                <span className="tt-master-card-stats">
                                  {entry.stats.map(([label, current, max]) => (
                                    <span key={label}>
                                      {label} <b>{current ?? '—'}</b>/{max ?? '—'}
                                    </span>
                                  ))}
                                </span>
                              )}
                            </span>
                            {entry.down && <span className="tt-master-state">Caído</span>}
                          </button>
                          {adding ? (
                            <button
                              type="button"
                              className="tt-master-icon"
                              disabled={busy}
                              // Continua na lista: na preparação entram vários de uma vez.
                              onClick={() => void onAdd(entry.key)}
                              title="Adicionar à cena"
                              aria-label={'Adicionar ' + entry.name}
                            >
                              <Plus size={17} />
                            </button>
                          ) : (
                            <div className="tt-master-card-actions">
                              {entry.record && !entry.record.link_error && (
                                <button
                                  type="button"
                                  className="tt-master-icon"
                                  title="Abrir ficha completa"
                                  aria-label={'Abrir ficha de ' + entry.name}
                                  onClick={() => onOpenSheet(entry.record.id)}
                                >
                                  <FileText size={15} />
                                </button>
                              )}
                              <button
                                type="button"
                                className="tt-master-icon"
                                title="Localizar no mapa"
                                aria-label={'Localizar ' + entry.name}
                                onClick={() => onLocate(entry.token)}
                              >
                                <Crosshair size={15} />
                              </button>
                              <button
                                type="button"
                                className="tt-master-icon tt-master-danger"
                                title="Remover da cena"
                                aria-label={'Remover ' + entry.name + ' da cena'}
                                disabled={busy}
                                onClick={() => setRemoval(entry)}
                              >
                                <Trash2 size={15} />
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )
                )
              })}
              {!visible.length && (
                <p className="tt-master-empty">
                  {needle
                    ? 'Nenhum resultado para a busca.'
                    : adding
                      ? 'Nenhuma ficha disponível neste filtro.'
                      : scene
                        ? 'Nenhuma entidade neste filtro.'
                        : 'Escolha uma cena para posicionar entidades.'}
                </p>
              )}
            </div>
          </>
        )}
      </section>
      {!adding && !layering && (
        <section className="tt-master-detail" aria-label="Controle individual">
          {removal ? (
            <div className="tt-master-removal">
              <h3>Remover {removal.name} da cena?</h3>
              <p>A ficha e as imagens serão preservadas.</p>
              <div className="btn-row">
                <button type="button" className="btn btn-outline" onClick={() => setRemoval(null)}>
                  Cancelar
                </button>
                <button
                  type="button"
                  className="btn btn-danger-outline"
                  disabled={busy}
                  onClick={async () => {
                    if (await onRemove(removal.token)) setRemoval(null)
                  }}
                >
                  Remover da cena
                </button>
              </div>
            </div>
          ) : selected ? (
            <>
              <header className="tt-master-detail-head">
                <button
                  type="button"
                  className="tt-master-icon"
                  title="Voltar à lista"
                  aria-label="Voltar à lista"
                  onClick={() => onSelect('')}
                >
                  <ArrowLeft size={18} />
                </button>
                <Portrait entry={selected} images={images} campaign={campaign} />
                <div>
                  <h3>{selected.name}</h3>
                  <p>
                    {[
                      selected.player,
                      selected.description,
                      Number.isFinite(selected.nex) ? 'NEX ' + selected.nex + '%' : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                  {selected.down && <span className="tt-master-state">Caído</span>}
                  {!token && <small>Fora da cena</small>}
                </div>
                <div className="tt-master-detail-actions">
                  {record && !record.link_error && (
                    <button type="button" className="tt-master-accent" onClick={() => onOpenSheet(record.id)}>
                      <FileText size={16} />
                      Abrir ficha
                    </button>
                  )}
                </div>
              </header>
              <nav className="tt-master-detail-nav" aria-label="Seções do personagem">
                {sections
                  .filter(([key]) => key !== 'combat' || (record && !record.link_error))
                  .map(([key, label]) => (
                    <button
                      type="button"
                      aria-current={detail === key ? 'page' : undefined}
                      key={key}
                      onClick={() => onDetail(key)}
                    >
                      {label}
                    </button>
                  ))}
              </nav>
              <div className="tt-master-detail-scroll" key={selected.key}>
                {detail === 'tokens' ? (
                  <>
                    {record && !record.link_error && (
                      <CharacterTokenVariants
                        client={client}
                        user={user}
                        link={record.id}
                        token={token?.id}
                        availability={selected.kind === 'player'}
                        onInstanceChange={onAppearance}
                        appearanceKey={JSON.stringify([
                          token?.image_asset_id,
                          token?.manual_image_asset_id,
                          token?.manual_variant_image_key,
                          token?.variant_image_key,
                          token?.automatic_image_asset_id,
                          selected.down,
                        ])}
                      />
                    )}
                    {token && tokenSettings(token)}
                  </>
                ) : record && !record.link_error ? (
                  !sheetOpen && (
                    <Suspense fallback={<Spinner />}>
                      {record.kind === 'creature' ? (
                        <CreatureSheet
                          key={record.id}
                          row={record}
                          client={client}
                          campaignId={campaign}
                          editable
                          compactSection={detail}
                        />
                      ) : (
                        <CharacterSheet
                          key={record.id}
                          row={linkedRow}
                          client={client}
                          campaignId={campaign}
                          table={live ? 'characters' : 'campaign_characters'}
                          editable
                          campaignMaster
                          compactSection={detail}
                          onReload={() => onOpenSheet(record.id)}
                        />
                      )}
                    </Suspense>
                  )
                ) : (
                  <p className="tt-master-empty">
                    {record?.link_error ??
                      (selected.kind === 'npc'
                        ? 'NPC narrativo sem ficha de recursos.'
                        : 'Token independente sem recursos de ficha.')}
                  </p>
                )}
              </div>
            </>
          ) : (
            <div className="tt-master-placeholder">
              <Users size={30} strokeWidth={1.3} />
              <h3>Controle individual</h3>
              <p>Selecione uma entidade da cena.</p>
            </div>
          )}
        </section>
      )}
    </div>
  )
}
