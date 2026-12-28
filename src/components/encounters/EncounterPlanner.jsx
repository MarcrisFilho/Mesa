import {useState} from 'react'
import {useQuery, useQueryClient} from '@tanstack/react-query'
import {Link} from 'react-router-dom'
import {ArrowLeft, ArrowRight, Eye, EyeOff, Pencil, Plus, Swords, Trash2, Users, X} from 'lucide-react'
import {encounterListQuery, encounterRpc, orderInitiatives} from '../../lib/encounters.js'
import {errorMessage, shortDate} from '../../lib/utils'
import {Modal, Spinner} from '../UI'
import {
  EncounterPortrait,
  EncounterStatus,
  EncounterTeams,
  TeamMark,
  encounterKinds,
  teamColors,
  useEncounterImages,
} from './EncounterUI'
import EncounterCatalog from './EncounterCatalog'
import './encounter-mount.css'

const COMBAT_DRAG = 'application/x-mesa-combate'

const steps = ['Identificação', 'Equipes', 'Participantes']
const teamLabel = (team, index) => team.name.trim() || `Equipe ${index + 1}`
const newTeam = index => ({id: crypto.randomUUID(), name: '', color: teamColors[index], participants: []})
const newDraft = () => ({
  id: crypto.randomUUID(),
  title: '',
  revision: null,
  count: 2,
  teams: teamColors.map((_, index) => newTeam(index)),
})
const readDraft = encounter => ({
  id: encounter.id,
  title: encounter.title,
  revision: encounter.revision,
  count: encounter.teams.length,
  teams: teamColors.map((_, index) => {
    const team = encounter.teams[index]
    return team
      ? {...team, participants: encounter.participants.filter(item => item.team_id === team.id)}
      : newTeam(index)
  }),
})

function EncounterEditor({client, scope, campaignId, userId, initial, busy, onSave, onCancel}) {
  const [draft, setDraft] = useState(initial),
    [step, setStep] = useState(0),
    [teamId, setTeamId] = useState(initial.teams[0].id)
  // O que está sendo arrastado: {item} da lista ou {participant, from} de outra equipe.
  const [dragging, setDragging] = useState(null),
    [over, setOver] = useState(null)
  const teams = draft.teams.slice(0, draft.count),
    members = teams.flatMap(team => team.participants)
  const selectedTeam = teams.find(team => team.id === teamId) ?? teams[0]
  const images = useEncounterImages(client, userId, step === 2 ? members.map(item => item.card.portrait_asset_id) : [])
  const valid = [
    Boolean(draft.title.trim()),
    teams.every(team => team.name.trim()),
    members.every(member => member.campaign_character_id),
  ]

  function changeTeam(id, changes) {
    setDraft(previous => ({
      ...previous,
      teams: previous.teams.map(team => (team.id === id ? {...team, ...changes} : team)),
    }))
  }
  function add(item, target = selectedTeam.id) {
    setDraft(previous => {
      const currentItems = previous.teams
        .slice(0, previous.count)
        .flatMap(team => team.participants)
        .filter(member => member.campaign_character_id === item.id)
      if (item.kind !== 'creature' && currentItems.length) return previous
      const instance =
        item.kind === 'creature' ? Math.max(0, ...currentItems.map(member => member.instance_number ?? 0)) + 1 : null
      const participant = {
        id: crypto.randomUUID(),
        campaign_character_id: item.id,
        kind: item.kind,
        instance_number: instance,
        visibility: 'campaign',
        card: {...item, name: instance ? `${item.name.slice(0, 100)} #${instance}` : item.name},
      }
      return {
        ...previous,
        teams: previous.teams.map(team =>
          team.id === target ? {...team, participants: [...team.participants, participant]} : team
        ),
      }
    })
  }
  function move(participant, from, to) {
    if (from === to) return
    setDraft(previous => ({
      ...previous,
      teams: previous.teams.map(team => {
        if (team.id === from)
          return {...team, participants: team.participants.filter(item => item.id !== participant.id)}
        if (team.id === to) return {...team, participants: [...team.participants, participant]}
        return team
      }),
    }))
  }
  function startDrag(event, payload) {
    event.dataTransfer.setData(COMBAT_DRAG, '1')
    event.dataTransfer.effectAllowed = 'copyMove'
    setDragging(payload)
  }
  function endDrag() {
    setDragging(null)
    setOver(null)
  }
  const dropZone = id => ({
    onDragOver(event) {
      if (!dragging) return
      event.preventDefault()
      event.dataTransfer.dropEffect = dragging.item ? 'copy' : 'move'
      if (over !== id) setOver(id)
    },
    onDragLeave(event) {
      if (!event.currentTarget.contains(event.relatedTarget)) setOver(value => (value === id ? null : value))
    },
    onDrop(event) {
      if (!dragging) return
      event.preventDefault()
      event.stopPropagation()
      if (dragging.item) add(dragging.item, id)
      else move(dragging.participant, dragging.from, id)
      endDrag()
    },
  })
  function advance(event) {
    event.preventDefault()
    if (!valid.slice(0, step + 1).every(Boolean) || busy) return
    if (step < 2) {
      setStep(step + 1)
      return
    }
    void onSave(draft)
  }

  return (
    <form className="encounter-planner-paper" onSubmit={advance}>
      <header className="encounter-planner-heading">
        <Swords size={29} aria-hidden="true" />
        <div>
          <h2>{draft.revision ? 'Editar combate' : 'Novo combate'}</h2>
          <p>Identifique o encontro, organize as equipes e distribua os participantes.</p>
        </div>
      </header>
      <ol className="encounter-steps">
        {steps.map((name, index) => (
          <li key={name}>
            <button
              type="button"
              aria-current={index === step ? 'step' : undefined}
              disabled={busy || (index > step && !valid.slice(0, index).every(Boolean))}
              onClick={() => setStep(index)}
            >
              <span>{index + 1}</span>
              {name}
            </button>
          </li>
        ))}
      </ol>
      <div className="encounter-planner-body">
        {step === 0 && (
          <>
            <label className="encounter-field">
              Título do combate
              <input
                autoFocus
                required
                maxLength={120}
                className="form-control"
                value={draft.title}
                onChange={event => setDraft({...draft, title: event.target.value})}
              />
            </label>
            <fieldset className="encounter-quantity">
              <legend>Quantidade de equipes</legend>
              <div>
                {[2, 3, 4].map(value => (
                  <button
                    type="button"
                    aria-pressed={draft.count === value}
                    key={value}
                    onClick={() => setDraft({...draft, count: value})}
                  >
                    <Users size={22} />
                    <strong>{value} equipes</strong>
                  </button>
                ))}
              </div>
            </fieldset>
            {draft.teams.slice(draft.count).some(team => team.participants.length > 0) && (
              <p className="encounter-help">
                As equipes extras permanecem no rascunho. A composição salva usará {draft.count} equipes.
              </p>
            )}
          </>
        )}
        {step === 1 && (
          <div className="encounter-team-fields">
            {teams.map((team, index) => (
              <div className="encounter-team-field" key={team.id} style={{'--team-color': team.color}}>
                <label className="encounter-field">
                  Nome da equipe {index + 1}
                  <input
                    required
                    className="form-control"
                    maxLength={60}
                    value={team.name}
                    onChange={event => changeTeam(team.id, {name: event.target.value})}
                  />
                </label>
                <label className="encounter-color" title="Cor de identificação">
                  <span>Cor</span>
                  <input
                    type="color"
                    value={team.color}
                    aria-label={`Cor da equipe ${index + 1}`}
                    onChange={event => changeTeam(team.id, {color: event.target.value})}
                  />
                </label>
              </div>
            ))}
          </div>
        )}
        {step === 2 && (
          <div className="encounter-mount-wrap">
            <div className="encounter-mount">
              <div className="encounter-compose" data-dragging={dragging ? '' : undefined}>
                {teams.map((team, index) => (
                  <section
                    className="encounter-compose-team"
                    key={team.id}
                    style={{'--team-color': team.color}}
                    data-over={over === team.id ? '' : undefined}
                    {...dropZone(team.id)}
                  >
                    <button
                      className="encounter-compose-heading"
                      type="button"
                      aria-pressed={selectedTeam.id === team.id}
                      onClick={() => setTeamId(team.id)}
                    >
                      <Users size={17} />
                      <strong>{teamLabel(team, index)}</strong>
                      <span>{team.participants.length}</span>
                    </button>
                    <ul>
                      {team.participants.map(item => (
                        <li
                          key={item.id}
                          draggable
                          data-dragging={dragging?.participant?.id === item.id || undefined}
                          onDragStart={event => startDrag(event, {participant: item, from: team.id})}
                          onDragEnd={endDrag}
                        >
                          <EncounterPortrait
                            small
                            asset={images[item.card.portrait_asset_id]}
                            kind={item.card.portrait_kind}
                          />
                          <div className="encounter-compose-member">
                            <strong>{item.card.name}</strong>
                            <small>
                              {item.campaign_character_id ? encounterKinds[item.kind] : 'Ficha indisponível'}
                            </small>
                            <select
                              className="form-select"
                              value={team.id}
                              aria-label={`Equipe de ${item.card.name}`}
                              onChange={event => move(item, team.id, event.target.value)}
                            >
                              {teams.map((target, i) => (
                                <option key={target.id} value={target.id}>
                                  {teamLabel(target, i)}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="encounter-compose-actions">
                            <button
                              type="button"
                              className="encounter-icon"
                              aria-label={`Compartilhar ${item.card.name} com os jogadores`}
                              aria-pressed={item.visibility === 'campaign'}
                              title={
                                item.visibility === 'campaign'
                                  ? 'Compartilhado, respeitando a visibilidade do token'
                                  : 'Visível apenas ao mestre'
                              }
                              onClick={() =>
                                changeTeam(team.id, {
                                  participants: team.participants.map(member =>
                                    member.id === item.id
                                      ? {
                                          ...member,
                                          visibility: member.visibility === 'campaign' ? 'master' : 'campaign',
                                        }
                                      : member
                                  ),
                                })
                              }
                            >
                              {item.visibility === 'campaign' ? <Eye size={15} /> : <EyeOff size={15} />}
                            </button>
                            <button
                              type="button"
                              className="encounter-icon"
                              title="Remover participante"
                              aria-label={`Remover ${item.card.name}`}
                              onClick={() =>
                                changeTeam(team.id, {
                                  participants: team.participants.filter(member => member.id !== item.id),
                                })
                              }
                            >
                              <X size={15} />
                            </button>
                          </div>
                        </li>
                      ))}
                    </ul>
                    {!team.participants.length && (
                      <p className="encounter-empty">Arraste as fichas para cá, ou use o +.</p>
                    )}
                  </section>
                ))}
              </div>
              <EncounterCatalog
                client={client}
                scope={scope}
                campaignId={campaignId}
                userId={userId}
                teams={teams}
                teamId={selectedTeam.id}
                onTeam={setTeamId}
                usedIds={new Set(members.map(member => member.campaign_character_id))}
                drag={{active: dragging, over, zone: dropZone, start: startDrag, end: endDrag}}
                onAdd={item => add(item)}
              />
            </div>
            {teams.some(team => !team.participants.length) && (
              <p className="encounter-help">Preencha todas as equipes antes de iniciar o encontro no Tabletop.</p>
            )}
          </div>
        )}
      </div>
      <footer className="encounter-planner-actions">
        {step > 0 && (
          <button type="button" className="btn btn-outline" disabled={busy} onClick={() => setStep(step - 1)}>
            <ArrowLeft size={16} /> Voltar
          </button>
        )}
        <button type="button" className="btn btn-outline" disabled={busy} onClick={onCancel}>
          Cancelar
        </button>
        <button className="btn btn-accent" disabled={busy || !valid.slice(0, step + 1).every(Boolean)}>
          {step === 2 ? (
            <>
              <Swords size={16} /> {draft.revision ? 'Salvar combate' : 'Criar combate'}
            </>
          ) : (
            <>
              Continuar <ArrowRight size={16} />
            </>
          )}
        </button>
      </footer>
    </form>
  )
}

function EncounterRecord({client, userId, encounter, campaignId, tabletop}) {
  const images = useEncounterImages(
    client,
    userId,
    encounter.participants.map(item => item.card.portrait_asset_id)
  )
  const order = orderInitiatives(encounter.participants).filter(item => item.initiative_total != null)
  return (
    <article className="encounter-planner-paper">
      <header className="encounter-planner-heading">
        <Swords size={27} />
        <div>
          <h2>{encounter.title}</h2>
          <p>
            {[
              encounter.created_at && `Criado em ${shortDate(encounter.created_at)}`,
              encounter.started_at && `Iniciado em ${shortDate(encounter.started_at)}`,
              encounter.ended_at && `Encerrado em ${shortDate(encounter.ended_at)}`,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
        <EncounterStatus status={encounter.status} />
      </header>
      <div className="encounter-planner-body">
        <EncounterTeams teams={encounter.teams} participants={encounter.participants} images={images} master />
        {order.length > 0 && (
          <section className="encounter-record-order">
            <h3>Ordem de iniciativa</h3>
            <ol>
              {order.map(item => (
                <li key={item.id}>
                  <span>{item.card.name}</span>
                  <strong>{item.initiative_total}</strong>
                </li>
              ))}
            </ol>
          </section>
        )}
        {!tabletop && ['prepared', 'waiting', 'active'].includes(encounter.status) && encounter.combat_v2 && (
          <Link className="btn btn-outline" to={`/campanhas/${campaignId}/tabletop?aba=combate`}>
            Abrir Tabletop
          </Link>
        )}
      </div>
    </article>
  )
}

export default function EncounterPlanner({client, scope, campaignId, userId, archived, tabletop = false}) {
  const queryClient = useQueryClient(),
    query = useQuery(encounterListQuery(client, scope, campaignId))
  const [selection, setSelection] = useState(null),
    [draft, setDraft] = useState(null),
    [confirm, setConfirm] = useState(null)
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const displayError = error || (query.error && errorMessage(query.error))
  async function run(action) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      setBusy(false)
    }
  }
  async function select(row, edit) {
    await run(async () => {
      const {encounter} = await encounterRpc(client, 'read_encounter_v2', {p_campaign: campaignId, p_encounter: row.id})
      if (!encounter) throw Error('Combate indisponível.')
      setSelection(encounter)
      setDraft(edit && encounter.status === 'prepared' ? readDraft(encounter) : null)
    })
  }
  const refresh = () =>
    queryClient.invalidateQueries({queryKey: encounterListQuery(client, scope, campaignId).queryKey})
  async function save(draft) {
    await run(async () => {
      const id = await encounterRpc(client, 'save_encounter_v2', {
        p_campaign: campaignId,
        p_encounter: draft.id,
        p_revision: draft.revision,
        p_title: draft.title,
        p_teams: draft.teams.slice(0, draft.count).map(team => ({
          id: team.id,
          name: team.name,
          color: team.color,
          participants: team.participants.map(({id, campaign_character_id, visibility, instance_number}) => ({
            id,
            campaign_character_id,
            visibility,
            instance_number,
          })),
        })),
      })
      setDraft(null)
      const {encounter} = await encounterRpc(client, 'read_encounter_v2', {p_campaign: campaignId, p_encounter: id})
      setSelection(encounter)
      await refresh()
    })
  }
  return (
    <section className="encounter-planner" aria-label="Planejamento de combate">
      <aside className="encounter-library">
        <header>
          <Swords size={26} />
          <div>
            <h2>Combates</h2>
            <p>Prepare encontros e acompanhe o estado de cada combate da campanha.</p>
          </div>
        </header>
        <button
          className="btn btn-accent"
          type="button"
          disabled={busy || archived}
          onClick={() => {
            setDraft(newDraft())
            setError('')
          }}
        >
          <Plus size={18} /> Novo combate
        </button>
        {query.isPending ? (
          <Spinner />
        ) : query.data?.length ? (
          <ul>
            {query.data.map(row => (
              <li
                key={row.id}
                className="encounter-library-row"
                data-selected={(selection?.id === row.id && !draft) || draft?.id === row.id}
              >
                <button
                  className="encounter-library-select"
                  type="button"
                  disabled={busy}
                  onClick={() => void select(row, false)}
                >
                  <strong>{row.title}</strong>
                  <EncounterStatus status={row.status} />
                  <span>
                    <Users size={14} /> {row.teams.length} equipes · {row.participant_count} participantes
                  </span>
                  {!!row.teams.length && (
                    <span className="encounter-library-teams">
                      {row.teams.map((team, index) => (
                        <TeamMark key={index} team={team} />
                      ))}
                    </span>
                  )}
                </button>
                <div className="encounter-library-actions">
                  {row.status === 'prepared' && row.combat_v2 && !archived && (
                    <button
                      type="button"
                      className="encounter-icon"
                      disabled={busy}
                      title="Editar combate"
                      aria-label={`Editar ${row.title}`}
                      onClick={() => void select(row, true)}
                    >
                      <Pencil size={15} />
                    </button>
                  )}
                  {['prepared', 'completed'].includes(row.status) && (
                    <button
                      type="button"
                      className="encounter-icon"
                      disabled={busy}
                      title="Excluir combate"
                      aria-label={`Excluir ${row.title}`}
                      onClick={() => setConfirm(row)}
                    >
                      <Trash2 size={15} />
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="encounter-empty">{archived ? 'Campanha arquivada.' : 'Nenhum combate preparado.'}</p>
        )}
      </aside>
      <div className="encounter-planner-main">
        {displayError && (
          <p className="notice notice-error" role="alert">
            {displayError}
          </p>
        )}
        {draft ? (
          <EncounterEditor
            key={draft.id}
            client={client}
            scope={scope}
            campaignId={campaignId}
            userId={userId}
            initial={draft}
            busy={busy}
            onSave={save}
            onCancel={() => {
              setDraft(null)
              setError('')
            }}
          />
        ) : selection ? (
          <EncounterRecord
            client={client}
            encounter={selection}
            campaignId={campaignId}
            userId={userId}
            tabletop={tabletop}
          />
        ) : (
          <div className="encounter-planner-idle">
            <Swords size={36} aria-hidden="true" />
            <p>Selecione um combate ou prepare um novo encontro.</p>
          </div>
        )}
      </div>
      {confirm && (
        <Modal
          className="tt-modal encounter-confirm"
          ariaLabel="Excluir combate"
          onClose={() => {
            if (!busy) setConfirm(null)
          }}
        >
          <h2>Excluir combate?</h2>
          <p>
            “{confirm.title}” e seu registro de iniciativas serão excluídos. As fichas da campanha serão preservadas.
          </p>
          {error && (
            <p className="notice notice-error" role="alert">
              {error}
            </p>
          )}
          <div className="encounter-planner-actions">
            <button
              className="btn btn-outline"
              type="button"
              autoFocus
              disabled={busy}
              onClick={() => setConfirm(null)}
            >
              Cancelar
            </button>
            <button
              className="btn btn-danger-outline"
              type="button"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await encounterRpc(client, 'delete_encounter_v2', {
                    p_campaign: campaignId,
                    p_encounter: confirm.id,
                    p_revision: confirm.revision,
                  })
                  if (selection?.id === confirm.id) setSelection(null)
                  if (draft?.id === confirm.id) setDraft(null)
                  setConfirm(null)
                  await refresh()
                })
              }
            >
              Excluir combate
            </button>
          </div>
        </Modal>
      )}
    </section>
  )
}
