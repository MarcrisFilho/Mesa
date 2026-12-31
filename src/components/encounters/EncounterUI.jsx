import {memo, useState} from 'react'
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
  X,
} from 'lucide-react'
import {usePrivateAssets} from '../usePrivateAssets.js'
import PrivateImage from '../PrivateImage'
import {isDown} from '../../domain/rules/character-token.js'
import './encounters.css'
import './encounter-track.css'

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
export const ParticipantCard = memo(function ParticipantCard({
  participant,
  asset,
  mediaScope,
  onOpenSheet,
  onStatusVisibility,
  onIdentityVisibility,
  master,
  pendingStatus,
  pendingIdentity,
  current,
  picked,
  actions,
  children,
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
    <li
      className="encounter-card"
      data-participant={participant.id}
      data-state={state ? 'down' : undefined}
      data-turn={current || undefined}
      data-picked={picked || undefined}
    >
      <div className="encounter-card-photo">
        <EncounterPortrait asset={asset} mediaScope={mediaScope} kind={card.portrait_kind} />
        <span
          className="encounter-card-type"
          title={encounterKinds[participant.kind]}
          aria-label={encounterKinds[participant.kind]}
          role="img"
        >
          <KindIcon size={12} aria-hidden="true" />
        </span>
      </div>
      <div className="encounter-card-info">
        <strong className="encounter-card-name" title={card.name}>
          {card.name}
        </strong>
        {hidden ? (
          <span className="encounter-status-hidden">
            <EyeOff size={15} aria-hidden="true" />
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
                  <span className="encounter-vital-label">{label}</span>
                  <span className="encounter-vital-value">
                    <b>{current ?? '—'}</b>/{max ?? '—'}
                  </span>
                  <span className="encounter-vital-track" aria-hidden="true">
                    <i style={{width: `${max > 0 ? Math.min(100, Math.max(0, (100 * current) / max)) : 0}%`}} />
                  </span>
                </div>
              )
            })}
          </div>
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
              <FileText size={15} aria-hidden="true" />
            </button>
          )}
          {actions}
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
              <StatusIcon size={15} aria-hidden="true" />
            </button>
          )}
          {onIdentityVisibility && participant.campaign_character_id ? (
            <button
              className="encounter-icon"
              type="button"
              title={identityTitle}
              aria-label={`${identityTitle} · ${card.name}`}
              aria-pressed={sharing}
              disabled={pendingIdentity}
              onClick={() => onIdentityVisibility(participant)}
            >
              <IdentityIcon size={15} aria-hidden="true" />
            </button>
          ) : (
            !identityVisible && (
              <span
                className="encounter-card-secret"
                title="Identidade visível apenas ao mestre"
                aria-label="Identidade visível apenas ao mestre"
                role="img"
              >
                <LockKeyhole size={14} aria-hidden="true" />
              </span>
            )
          )}
        </div>
      )}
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
      {children}
    </li>
  )
})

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
  turnId,
  // Só no painel do mestre: `Card` troca o cartão de leitura pelo que edita a vida.
  Card = ParticipantCard,
  cardProps,
  pickedId,
  children,
}) {
  const [collapsed, setCollapsed] = useState({})
  if (!teams.length && !participants.length) return <p className="encounter-empty">Nenhum participante visível.</p>
  const groups = (teams.length ? teams : [{id: null, name: 'Participantes', color: teamColors[0]}]).map(team => ({
    team,
    members: participants.filter(item => item.team_id === team.id),
  }))
  return (
    <div className="encounter-teams">
      {groups.map(({team, members}) => (
        <details
          className="encounter-team"
          key={team.id ?? 'legacy'}
          open={!collapsed[team.id]}
          onToggle={event => {
            const closed = !event.currentTarget.open
            setCollapsed(current => (Boolean(current[team.id]) === closed ? current : {...current, [team.id]: closed}))
          }}
          // Equipe maior ganha mais largura, até o triplo da menor.
          style={{'--team-color': team.color, '--team-weight': Math.min(3, Math.max(1, members.length))}}
        >
          <summary>
            <strong title={team.name}>{team.name}</strong>
            <span aria-label={`${members.length} participantes`} title={`${members.length} participantes`}>
              {members.length}
            </span>
          </summary>
          {members.length ? (
            <ul>
              {members.map(participant => (
                <Card
                  key={participant.id}
                  {...cardProps}
                  picked={pickedId === participant.id}
                  participant={participant}
                  mediaScope={mediaScope}
                  asset={images[participant.card.portrait_asset_id]}
                  onOpenSheet={onOpenSheet}
                  onStatusVisibility={onStatusVisibility}
                  onIdentityVisibility={onIdentityVisibility}
                  pendingIdentity={pendingIdentities?.has(participant.id)}
                  pendingStatus={pendingStatuses?.has(participant.id)}
                  master={master}
                  current={participant.id === turnId}
                />
              ))}
            </ul>
          ) : (
            <p className="encounter-empty">Equipe sem participantes.</p>
          )}
        </details>
      ))}
      {children}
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
