import {lazy, Suspense, useMemo, useState} from 'react'
import {Crosshair, GripVertical, Search, Swords} from 'lucide-react'
import {Spinner} from '../UI'
import {usePrivateAssets} from '../usePrivateAssets.js'
import {campaignMediaScope} from '../../lib/private-image-cache.js'
import {creatureDocument} from '../../domain/rules/creature-sheet.js'
import {linkedSheetRow, offBoard} from '../../lib/table-board.js'
import {carryProps} from '../tabletop/useTokenCarry.js'
import SheetFolders, {useSheetFolders} from '../tabletop/SheetFolders.jsx'
import {EncounterPortrait, ParticipantCard} from './EncounterUI'
import HealthControl from './HealthControl.jsx'
import {useCharacterHealth, useCreatureHealth, useInstanceHealth} from './useHealth.js'
import './table-board.css'

const CharacterSheet = lazy(() => import('../character/CharacterSheet.jsx'))
const CreatureSheet = lazy(() => import('../creatures/CreatureSheet.jsx'))
const searchKey = value =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
const portraitOf = (record, member) =>
  member?.portrait_asset_id ??
  record.sheet_data?.modules?.creature_v1?.portraitId ??
  record.sheet_data?.modules?.mesa_editor_v1?.portrait_asset_id ??
  record.sheet_data?.modules?.creature_v1?.tokenId ??
  null
const conditionsOf = (record, member) =>
  member?.conditions ?? (Array.isArray(record.sheet_data?.conditions) ? record.sheet_data.conditions : [])

// Defesa, ataques e habilidades sem sair do combate.
function QuickSheet({record, client, campaignId, onOpenSheet}) {
  const creature = record.kind === 'creature' ? creatureDocument(record) : null
  const resistances = creature ? Object.entries(creature.resistances).filter(([, value]) => value) : []
  return (
    <div className="board-quick">
      {creature && (
        <p>
          <strong>Defesa {creature.defense ?? '—'}</strong>
          {creature.movement != null && <> · Deslocamento {creature.movement} m</>}
          {resistances.length > 0 && (
            <> · Resistências: {resistances.map(([key, value]) => `${key} ${value}`).join(', ')}</>
          )}
          {creature.vulnerabilities && <> · Vulnerável a {creature.vulnerabilities}</>}
        </p>
      )}
      <Suspense fallback={<Spinner />}>
        {creature ? (
          <CreatureSheet row={record} client={client} campaignId={campaignId} editable compactSection="combat" />
        ) : (
          <CharacterSheet
            row={linkedSheetRow(record)}
            client={client}
            campaignId={campaignId}
            table={linkedSheetRow(record).liveLink ? 'characters' : 'campaign_characters'}
            editable
            campaignMaster
            compactSection="combat"
            onReload={() => onOpenSheet(record.id)}
          />
        )}
      </Suspense>
    </div>
  )
}

function CardShell({participant, record, health, desk, onOpenSheet, token, picked, ...card}) {
  const [open, setOpen] = useState(false)
  const {name} = participant.card
  const shown = {...participant, card: {...participant.card, pv_current: health.current, pv_max: health.max}}
  return (
    <ParticipantCard
      {...card}
      participant={shown}
      master
      onOpenSheet={onOpenSheet}
      picked={picked}
      actions={
        <>
          {record && (
            <button
              type="button"
              className="encounter-icon"
              title="Ataques e habilidades"
              aria-label={`Ataques e habilidades de ${name}`}
              aria-expanded={open}
              onClick={() => setOpen(value => !value)}
            >
              <Swords size={15} aria-hidden="true" />
            </button>
          )}
          {token && (
            <button
              type="button"
              className="encounter-icon"
              title="Mostrar no mapa"
              aria-label={`Mostrar ${name} no mapa`}
              onClick={() => desk.onLocate(token)}
            >
              <Crosshair size={15} aria-hidden="true" />
            </button>
          )}
        </>
      }
    >
      <HealthControl name={name} health={desk.archived ? {...health, change: undefined} : health} />
      {open && record && !desk.sheetOpen && (
        <QuickSheet record={record} client={desk.client} campaignId={desk.campaignId} onOpenSheet={desk.onOpenRecord} />
      )}
    </ParticipantCard>
  )
}
const CreatureCard = props => (
  <CardShell {...props} health={useCreatureHealth({client: props.desk.client, record: props.record})} />
)
const CharacterCard = props => (
  <CardShell
    {...props}
    health={useCharacterHealth({
      client: props.desk.client,
      record: props.record,
      member: props.desk.members.get(props.record.id),
      campaignId: props.desk.campaignId,
    })}
  />
)
const InstanceCard = props => (
  <CardShell
    {...props}
    health={useInstanceHealth({
      instance: {...props.participant.card, participant_id: props.participant.id},
      onSave: props.desk.onSaveInstance,
    })}
  />
)

/** Cartão do mestre com a vida editável. Sem ficha disponível, volta ao cartão de leitura. */
export function DeskCard({participant, desk, ...props}) {
  const record = desk.records.get(participant.campaign_character_id)
  const shared = {...props, participant, desk, record, token: desk.tokenOf.get(participant.id)}
  if (
    participant.kind === 'creature' &&
    participant.card.instance_revision != null &&
    participant.campaign_character_id
  )
    return <InstanceCard {...shared} />
  if (!record || record.link_error) return <ParticipantCard {...props} participant={participant} master />
  return record.kind === 'creature' ? <CreatureCard {...shared} /> : <CharacterCard {...shared} />
}

/** Fichas da campanha fora da cena, prontas para arrastar até o mapa. */
export function TokenTray({client, userId, campaignId, tokens, entities, carry, startOpen}) {
  const [open, setOpen] = useState(startOpen)
  const [search, setSearch] = useState('')
  const shelf = useSheetFolders(client, campaignId)
  const rows = useMemo(() => offBoard(tokens, entities).map(({row, placed}) => ({...row, placed})), [tokens, entities])
  const needle = searchKey(search.trim())
  const found = rows.filter(row => searchKey(row.name).includes(needle))
  const images = usePrivateAssets(client, userId, found.map(row => portraitOf(row)).filter(Boolean))
  const list = items => (
    <ul>
      {items.map(row => (
        <li key={row.id} {...carryProps(carry, {key: 'character:' + row.id, name: row.name})}>
          <GripVertical size={14} aria-hidden="true" />
          <EncounterPortrait small asset={images[portraitOf(row)]} mediaScope={campaignMediaScope(campaignId)} />
          <span>
            {row.name}
            {row.placed > 0 && <small>{row.placed} na mesa</small>}
          </span>
        </li>
      ))}
    </ul>
  )
  return (
    <details className="board-add board-tray" open={open} onToggle={event => setOpen(event.currentTarget.open)}>
      <summary>Colocar na mesa</summary>
      <label className="board-search">
        <Search size={15} aria-hidden="true" />
        <input
          aria-label="Buscar ficha para colocar na mesa"
          placeholder="Buscar ficha"
          value={search}
          onChange={event => setSearch(event.target.value)}
        />
      </label>
      {found.length ? (
        needle ? (
          list(found)
        ) : (
          groups.map(([kind, title]) => {
            const items = found.filter(row => row.kind === kind)
            return (
              items.length > 0 && (
                <section className="board-tray-group" key={kind} aria-label={title + ' para colocar na mesa'}>
                  <h4>{title}</h4>
                  <SheetFolders kind={kind} items={items} shelf={shelf}>
                    {list}
                  </SheetFolders>
                </section>
              )
            )
          })
        )
      ) : (
        <p className="encounter-empty">
          {needle ? 'Nenhuma ficha com esse nome.' : 'Todas as fichas da campanha já estão nesta cena.'}
        </p>
      )}
    </details>
  )
}

const groups = [
  ['creature', 'Criaturas'],
  ['npc', 'NPCs'],
  ['player_character', 'Jogadores'],
]

/** Todos os tokens com ficha da cena, com vida editável. Aparecem sozinhos ao entrar no mapa. */
export default function TableBoard({entries, desk, userId, pickedId, extra = false}) {
  const {client, campaignId, members} = desk
  const cards = useMemo(
    () =>
      entries.map(({token, record}) => {
        const member = members.get(record.id)
        const portrait = portraitOf(record, member)
        return {
          id: token.id,
          kind: record.kind,
          campaign_character_id: record.id,
          token,
          card: {
            name: record.name,
            portrait_asset_id: portrait,
            pe_current: member?.pe_current ?? record.sheet_data?.resources?.pe?.current,
            pe_max: member?.pe_max ?? record.sheet_data?.resources?.pe?.max,
            san_current: member?.san_current ?? record.sheet_data?.resources?.sanidade?.current,
            san_max: member?.san_max ?? record.sheet_data?.resources?.sanidade?.max,
            conditions: conditionsOf(record, member),
          },
        }
      }),
    [entries, members]
  )
  const images = usePrivateAssets(client, userId, cards.map(item => item.card.portrait_asset_id).filter(Boolean))
  return groups.map(([kind, title]) => {
    const list = cards.filter(item => item.kind === kind)
    return (
      list.length > 0 && (
        <section className="encounter-team board-group" key={kind} aria-label={title}>
          <h3>
            {extra ? `${title} fora da iniciativa` : title} <span>{list.length}</span>
          </h3>
          <ul>
            {list.map(item => (
              <DeskCard
                key={item.id + ':' + item.campaign_character_id}
                participant={item}
                desk={desk}
                asset={images[item.card.portrait_asset_id]}
                mediaScope={campaignMediaScope(campaignId)}
                onOpenSheet={() => desk.onOpenRecord(item.campaign_character_id)}
                picked={pickedId === item.id}
              />
            ))}
          </ul>
        </section>
      )
    )
  })
}
