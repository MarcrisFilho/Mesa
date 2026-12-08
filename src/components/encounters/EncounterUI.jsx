import {memo, useLayoutEffect, useMemo, useRef, useState} from 'react'
import {
  Box,
  ContactRound,
  Eye,
  EyeOff,
  FileText,
  Hourglass,
  Layers3,
  LockKeyhole,
  LockKeyholeOpen,
  Play,
  Swords,
  UserRound,
  Users,
  X,
} from 'lucide-react'
import {usePrivateAssets} from '../usePrivateAssets.js'
import PrivateImage from '../PrivateImage'
import {isDown} from '../../domain/rules/character-token.js'
import {encounterGridColumns, fitEncounterTeams} from './encounter-layout.js'
import './encounters.css'

export const encounterKinds = {
  player_character: 'Personagem de jogador',
  npc: 'NPC com ficha',
  creature: 'Criatura',
  temporary: 'Participante avulso',
}
export const teamColors = ['#c8a572', '#8e9fb1', '#b2727b', '#8ea785']
const statuses = {
  prepared: ['Preparado', Layers3],
  waiting: ['Aguardando iniciativas', Hourglass],
  active: ['Em andamento', Play],
  completed: ['Encerrado', Swords],
}

export const useEncounterImages = usePrivateAssets

export function EncounterStatus({status}) {
  const [label, Icon] = statuses[status]
  return (
    <span className="encounter-status" data-status={status}>
      <Icon size={13} aria-hidden="true" />
      {label}
    </span>
  )
}

export function EncounterPortrait({asset, kind, small = false, mediaScope}) {
  const fallback = <UserRound size={small ? 16 : 25} aria-hidden="true" />
  return (
    <span className={'encounter-portrait' + (small ? ' encounter-portrait-small' : '')}>
      {asset ? (
        <PrivateImage
          asset={asset}
          compact
          mediaScope={mediaScope}
          alt=""
          variant={kind === 'token' ? 'token' : 'portrait'}
          loading="lazy"
          fallback={fallback}
        />
      ) : (
        fallback
      )}
    </span>
  )
}

export function TeamMark({team}) {
  return (
    <span className="encounter-team-mark" style={{'--team-color': team.color}}>
      <i aria-hidden="true" />
      {team.name}
    </span>
  )
}

export function ConditionMarks({conditions = []}) {
  return (
    conditions.length > 0 && (
      <ul className="encounter-conditions" aria-label="Condições ativas">
        {conditions.map(({id, label}, index) => (
          <li key={`${id}:${index}`}>{label ?? id}</li>
        ))}
      </ul>
    )
  )
}

const resources = [
  ['pv', 'PV'],
  ['pe', 'PE'],
  ['san', 'SAN'],
]
const ParticipantCard = memo(function ParticipantCard({
  participant,
  asset,
  mediaScope,
  onOpenSheet,
  onStatusVisibility,
  onIdentityVisibility,
  master,
  pendingStatus,
  pendingIdentity,
}) {
  const {card} = participant
  const privateKind = participant.kind === 'npc' || participant.kind === 'creature'
  const hidden = !master && privateKind && !card.statuses_visible
  const down =
    !hidden &&
    isDown({
      resources: {pv: {current: card.pv_current}, sanidade: {current: card.san_current}},
      conditions: card.conditions,
    })
  const marked = hidden
    ? null
    : card.conditions?.find(({id, label}) =>
        /\b(mort[oa]|morrendo|incapacitad[oa]|inconsciente|ca[ií]d[oa])\b/i.test(`${id} ${label}`)
      )
  const state = marked?.label ?? (down ? 'Caído' : null)
  const KindIcon = participant.kind === 'creature' ? Box : participant.kind === 'npc' ? ContactRound : UserRound
  const StatusIcon = card.statuses_visible ? Eye : EyeOff
  const statusLabel = card.statuses_visible ? 'Ocultar status dos jogadores' : 'Revelar status aos jogadores'
  const sharing = participant.visibility === 'campaign'
  const identityVisible = participant.identity_shared ?? sharing
  const IdentityIcon = identityVisible ? LockKeyholeOpen : LockKeyhole
  const identityLabel = sharing ? 'Ocultar identidade no combate' : 'Compartilhar identidade no combate'
  const identityTitle =
    sharing && !identityVisible ? `${identityLabel} · Identidade bloqueada pelo token ou vínculo` : identityLabel
  return (
    <li className="encounter-card" data-state={state ? 'down' : undefined}>
      <div className="encounter-card-content">
        <div className="encounter-card-identity">
          <div className="encounter-card-photo">
            <EncounterPortrait asset={asset} mediaScope={mediaScope} kind={card.portrait_kind} />
            <span
              className="encounter-card-type"
              title={encounterKinds[participant.kind]}
              aria-label={encounterKinds[participant.kind]}
              role="img"
            >
              <KindIcon size={11} aria-hidden="true" />
            </span>
            {onIdentityVisibility && participant.campaign_character_id ? (
              <button
                className="encounter-icon encounter-card-secret"
                type="button"
                title={identityTitle}
                aria-label={`${identityTitle} · ${card.name}`}
                aria-pressed={sharing}
                disabled={pendingIdentity}
                onClick={() => onIdentityVisibility(participant)}
              >
                <IdentityIcon size={11} aria-hidden="true" />
              </button>
            ) : (
              master &&
              !identityVisible && (
                <span
                  className="encounter-card-secret"
                  title="Identidade visível apenas ao mestre"
                  aria-label="Identidade visível apenas ao mestre"
                  role="img"
                >
                  <LockKeyhole size={11} aria-hidden="true" />
                </span>
              )
            )}
          </div>
          {master && (
            <div className="encounter-card-actions">
              {onOpenSheet && participant.campaign_character_id && (
                <button
                  className="encounter-icon"
                  type="button"
                  title="Abrir ficha"
                  aria-label={`Abrir ficha de ${card.name}`}
                  onClick={() => onOpenSheet(participant)}
                >
                  <FileText size={14} aria-hidden="true" />
                </button>
              )}
              {onStatusVisibility && privateKind && participant.campaign_character_id && (
                <button
                  className="encounter-icon"
                  type="button"
                  title={statusLabel}
                  aria-label={`${statusLabel} · ${card.name}`}
                  aria-pressed={Boolean(card.statuses_visible)}
                  disabled={pendingStatus}
                  onClick={() => onStatusVisibility(participant)}
                >
                  <StatusIcon size={14} aria-hidden="true" />
                </button>
              )}
            </div>
          )}
        </div>
        <div className="encounter-card-info">
          <strong className="encounter-card-name" title={card.name}>
            {card.name}
          </strong>
          {hidden ? (
            <span className="encounter-status-hidden">
              <EyeOff size={16} aria-hidden="true" />
              Status ocultos
            </span>
          ) : (
            <div className="encounter-vitals">
              {resources.map(([key, label]) => {
                const current = card[`${key}_current`],
                  max = card[`${key}_max`]
                if (current == null && max == null) return null
                return (
                  <div className="encounter-vital" data-resource={key} key={key}>
                    <span>{label}</span>
                    <span className="encounter-vital-track" aria-hidden="true">
                      <i style={{width: `${max > 0 ? Math.min(100, Math.max(0, (100 * current) / max)) : 0}%`}} />
                    </span>
                    <span>
                      {current ?? '—'}/{max ?? '—'}
                    </span>
                  </div>
                )
              })}
            </div>
          )}
        </div>
        {!hidden && (Boolean(card.conditions?.length) || state) && (
          <ul className="encounter-card-conditions" aria-label="Condições ativas">
            {state && !marked && <li title={state}>{state}</li>}
            {card.conditions?.map(({id, label}, index) => (
              <li key={`${id}:${index}`} title={label ?? id}>
                {label ?? id}
              </li>
            ))}
          </ul>
        )}
      </div>
    </li>
  )
})

function allocateTeamColumns(groups, columns) {
  const spans = groups.map(() => 1)
  for (let remaining = columns - groups.length; remaining > 0; remaining--) {
    let index = -1
    groups.forEach(({weight}, position) => {
      if (weight <= spans[position]) return
      if (index === -1 || weight / spans[position] > groups[index].weight / spans[index]) index = position
    })
    if (index === -1) break
    spans[index]++
  }
  return spans
}

function compactTeams(width, groups) {
  const preferredWidth = Math.max(155, Math.min(204, width * 0.158))
  const columns = Math.max(1, Math.floor((width + 8) / (preferredWidth + 8)))
  const perRow = columns <= 2 ? 1 : columns >= groups.length * 2 ? groups.length : 2
  const positions = []
  for (let index = 0; index < groups.length; index += perRow) {
    const row = groups.slice(index, index + perRow).map(group => ({weight: group.collapsed ? 1 : group.count}))
    const spans = allocateTeamColumns(row, columns)
    let start = 1
    for (const span of spans) {
      positions.push({row: Math.floor(index / perRow) + 1, start, span, columns: span})
      start += span
    }
  }
  return {columns, positions}
}

export function EncounterTeams({
  teams,
  participants,
  images,
  mediaScope,
  onOpenSheet,
  onStatusVisibility,
  onIdentityVisibility,
  pendingStatuses,
  pendingIdentities,
  master,
  fitAvailable = false,
}) {
  const grid = useRef(null)
  const [{width, height}, setSpace] = useState({width: 0, height: 0}),
    [collapsed, setCollapsed] = useState({})
  const hasGroups = Boolean(teams.length || participants.length)
  useLayoutEffect(() => {
    const element = grid.current
    if (!element) return
    const container = element.parentElement
    const measure = () => {
      const width = element.clientWidth
      const offset = fitAvailable
        ? element.getBoundingClientRect().top - container.getBoundingClientRect().top + container.scrollTop
        : 0
      const height = fitAvailable
        ? Math.max(
            0,
            Math.floor(container.clientHeight - offset - parseFloat(getComputedStyle(container).paddingBottom))
          )
        : 0
      setSpace(previous => (previous.width === width && previous.height === height ? previous : {width, height}))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    if (fitAvailable) observer.observe(container)
    return () => observer.disconnect()
  }, [fitAvailable, hasGroups])
  const groups = (teams.length ? teams : [{id: null, name: 'Participantes', color: teamColors[0]}]).map(team => ({
    team,
    members: participants.filter(item => item.team_id === team.id),
  }))
  const teamSizes = JSON.stringify(
    groups.map(({team, members}) => ({count: members.length, collapsed: Boolean(collapsed[team.id])}))
  )
  const fit = fitAvailable && width > 0
  const {columns, positions} = useMemo(() => {
    const sizes = JSON.parse(teamSizes)
    return fit
      ? {columns: encounterGridColumns, positions: fitEncounterTeams(width, height, sizes)}
      : compactTeams(width, sizes)
  }, [fit, width, height, teamSizes])
  if (!hasGroups) return <p className="encounter-empty">Nenhum participante visível.</p>
  return (
    <div className="encounter-teams" ref={grid} data-fit={fit || undefined} style={{'--team-columns': columns}}>
      {groups.map(({team, members}, index) => {
        const {row, start, span, columns, cardHeight, cardLimit} = positions[index]
        return (
          <details
            className="encounter-team"
            key={team.id ?? 'legacy'}
            open={!collapsed[team.id]}
            data-compact={cardHeight < 105 || undefined}
            onToggle={event => {
              const closed = !event.currentTarget.open
              setCollapsed(current =>
                Boolean(current[team.id]) === closed ? current : {...current, [team.id]: closed}
              )
            }}
            style={{
              '--team-color': team.color,
              '--team-span': span,
              '--card-columns': columns,
              '--card-height': cardHeight === undefined ? undefined : `${Math.floor(cardHeight)}px`,
              '--card-limit': cardLimit === undefined ? undefined : `${cardLimit}px`,
              gridRow: row,
              gridColumnStart: start,
            }}
          >
            <summary>
              <Users size={16} aria-hidden="true" />
              <strong title={team.name}>{team.name}</strong>
              <span aria-label={`${members.length} participantes`} title={`${members.length} participantes`}>
                {members.length}
              </span>
            </summary>
            {members.length ? (
              <ul>
                {members.map(participant => (
                  <ParticipantCard
                    key={participant.id}
                    participant={participant}
                    mediaScope={mediaScope}
                    asset={images[participant.card.portrait_asset_id]}
                    onOpenSheet={onOpenSheet}
                    onStatusVisibility={onStatusVisibility}
                    onIdentityVisibility={onIdentityVisibility}
                    pendingIdentity={pendingIdentities?.has(participant.id)}
                    pendingStatus={pendingStatuses?.has(participant.id)}
                    master={master}
                  />
                ))}
              </ul>
            ) : (
              <p className="encounter-empty">Equipe sem participantes.</p>
            )}
          </details>
        )
      })}
    </div>
  )
}

export function EncounterWindow({
  title,
  description,
  status,
  icon: Icon = Swords,
  front,
  onFocus,
  onClose,
  actions,
  className = '',
  children,
}) {
  const ref = element => {
    if (element && !element.open) element.show()
  }
  return (
    <dialog
      ref={ref}
      className={`encounter-window ${className}${front ? ' is-front' : ''}`}
      aria-label={title}
      onFocus={onFocus}
      onPointerDown={onFocus}
      onCancel={event => {
        event.preventDefault()
        onClose()
      }}
      onKeyDown={event => {
        if (event.key === 'Escape' && !event.defaultPrevented) {
          event.preventDefault()
          event.stopPropagation()
          onClose()
        }
      }}
    >
      <header className="encounter-window-title">
        <Icon aria-hidden="true" size={24} />
        <div>
          <h2>{title}</h2>
          {description && <p>{description}</p>}
        </div>
        {status && <EncounterStatus status={status} />}
        <span className="encounter-window-controls">
          {actions}
          <button type="button" className="encounter-icon" aria-label={`Fechar ${title}`} onClick={onClose}>
            <X size={18} />
          </button>
        </span>
      </header>
      {children}
    </dialog>
  )
}
