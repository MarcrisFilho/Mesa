import {useCallback, useEffect, useRef, useState} from 'react'
import {createPortal} from 'react-dom'
import {useQuery} from '@tanstack/react-query'
import {Link} from 'react-router-dom'
import {ListOrdered, PanelTop, Play, Swords, X} from 'lucide-react'
import {encounterListQuery, encounterRpc, orderInitiatives, participantCards} from '../../lib/encounters.js'
import {queryClient} from '../../lib/query-cache.js'
import {errorMessage} from '../../lib/utils'
import {Modal, Spinner} from '../UI'
import TabletopSheetWindow from '../tabletop/TabletopSheetWindow'
import EncounterInitiatives from './EncounterInitiatives'
import EncounterTurnOrder from './EncounterTurnOrder'
import {EncounterStatus, EncounterTeams, EncounterWindow, TeamMark, useEncounterImages} from './EncounterUI'
import {useTabletopEncounter} from './useTabletopEncounter.js'

export default function TabletopEncounter({
  client,
  scope,
  campaignId,
  userId,
  master,
  archived,
  slot,
  team,
  onActiveChange,
  // Janela de acompanhamento: quem guarda se está aberta é a página, que também a abre pelo topo.
  track,
  onTrack: setTrack,
  onPlan,
}) {
  const {
    encounter,
    error: readError,
    loading,
    refresh,
    patchCard,
    patchEncounter,
  } = useTabletopEncounter({client, scope, campaignId, userId, master})
  const listQuery = encounterListQuery(client, scope, campaignId)
  const list = useQuery({
    ...listQuery,
    enabled: master && Boolean(slot) && !encounter && !loading && !archived,
    refetchOnMount: 'always',
  })
  const [selection, setSelection] = useState(''),
    [order, setOrder] = useState(false),
    [front, setFront] = useState('track')
  const [startTarget, setStartTarget] = useState('')
  const startLock = useRef(false)
  const advanceLock = useRef(false)
  const [busy, setBusy] = useState(''),
    [problem, setProblem] = useState(''),
    [confirm, setConfirm] = useState(false),
    [sheet, setSheet] = useState(null)
  const [pendingCreatures, setPendingCreatures] = useState(new Map())
  const [pendingStatuses, setPendingStatuses] = useState(new Map()),
    [cardError, setCardError] = useState('')
  const [pendingIdentities, setPendingIdentities] = useState(new Set())
  const statusLocks = useRef(new Set())
  const openParticipantSheet = useCallback(item => setSheet(item.id), [])
  // `edit` abre a janela já corrigindo; se ela estiver aberta, só vem para a frente.
  const showOrder = edit => {
    setOrder(current => current || (edit ? 'edit' : 'read'))
    setFront('order')
  }
  const visible = encounter
    ? participantCards(encounter, team).map(item =>
        pendingCreatures.has(item.id) || pendingStatuses.has(item.id)
          ? {
              ...item,
              card: {
                ...item.card,
                ...pendingCreatures.get(item.id),
                ...(pendingStatuses.has(item.id) ? {statuses_visible: pendingStatuses.get(item.id)} : {}),
              },
            }
          : item
      )
    : []
  const openSheet = master && sheet && visible.find(item => item.id === sheet)
  const mediaScope = `campaign:${campaignId}:encounter:${encounter?.id ?? ''}`
  const images = useEncounterImages(
    client,
    userId,
    track || order ? visible.map(item => item.card.portrait_asset_id) : []
  )
  const prepared = (list.data ?? []).filter(row => row.combat_v2 && row.status === 'prepared')
  const selected = prepared.find(row => row.id === selection) ?? prepared[0]
  const active = Boolean(encounter)
  const turn =
    master &&
    encounter?.status === 'active' &&
    orderInitiatives(encounter.participants).filter(item => item.turn_order != null)[encounter.turn_index ?? 0]
  useEffect(() => {
    onActiveChange?.(active)
    return () => onActiveChange?.(false)
  }, [active, onActiveChange])
  useEffect(() => {
    if (track) setFront('track')
  }, [track])
  useEffect(() => {
    if (!startTarget || encounter?.id !== startTarget) return
    setOrder('read')
    setFront('order')
    setStartTarget('')
  }, [encounter?.id, startTarget])
  useEffect(() => {
    if (encounter) return
    setTrack(false)
    setOrder(false)
    setConfirm(false)
    setSheet(null)
  }, [encounter?.id, setTrack])

  async function start() {
    if (!selected || busy || startLock.current) return
    startLock.current = true
    setBusy('start')
    setProblem('')
    try {
      const {data, error} = await client.functions.invoke('dice-roll', {
        body: {
          type: 'encounter_start',
          encounter_id: selected.id,
          expected_revision: Number(selected.revision),
        },
      })
      if (error) {
        const details = await error.context?.json?.().catch(() => null)
        throw Error(details?.error ?? error.message)
      }
      if (!data?.id) throw Error('Não foi possível confirmar o início do combate.')
      setStartTarget(data.id)
      await refresh()
    } catch (cause) {
      setProblem(errorMessage(cause))
      void refresh()
    } finally {
      startLock.current = false
      setBusy('')
    }
  }
  async function saveInitiatives(values, order, finish) {
    try {
      const revision = await encounterRpc(client, 'save_encounter_initiatives_v2', {
        p_campaign: campaignId,
        p_encounter: encounter.id,
        p_revision: encounter.revision,
        p_values: values,
        p_order: order,
        p_finish: finish,
      })
      const positions = new Map((order ?? []).map((id, index) => [id, index + 1]))
      patchEncounter(current =>
        current.id !== encounter.id || Number(current.revision) > Number(revision)
          ? current
          : {
              ...current,
              revision,
              status: finish ? 'active' : current.status,
              participants: current.participants.map(item => ({
                ...item,
                initiative_total: values[item.id] ?? item.initiative_total,
                initiative_source: Object.hasOwn(values, item.id) ? 'manual' : item.initiative_source,
                turn_order: positions.get(item.id) ?? item.turn_order,
              })),
            }
      )
    } catch (cause) {
      await refresh()
      throw cause
    }
  }
  async function end() {
    if (!encounter || busy) return
    setBusy('end')
    setProblem('')
    try {
      await encounterRpc(client, 'end_encounter_v2', {
        p_campaign: campaignId,
        p_encounter: encounter.id,
        p_revision: encounter.revision,
      })
      setTrack(false)
      setOrder(false)
      setConfirm(false)
      setSheet(null)
      await queryClient.invalidateQueries({queryKey: listQuery.queryKey})
      await refresh()
    } catch (cause) {
      setProblem(errorMessage(cause))
      void refresh()
    } finally {
      setBusy('')
    }
  }
  async function advanceTurn() {
    if (!turn || busy || archived || advanceLock.current) return
    advanceLock.current = true
    setBusy('turn')
    setProblem('')
    try {
      const row = await encounterRpc(client, 'advance_tabletop_encounter_turn', {
        p_campaign: campaignId,
        p_encounter: encounter.id,
        p_revision: encounter.revision,
      })
      patchEncounter(current =>
        current.id === encounter.id && Number(row.revision) >= Number(current.revision) ? {...current, ...row} : current
      )
    } catch (cause) {
      setProblem(errorMessage(cause))
      void refresh()
    } finally {
      advanceLock.current = false
      setBusy('')
    }
  }
  async function saveCreature(participantId, {revision, current, max, conditions}) {
    setPendingCreatures(previous =>
      new Map(previous).set(participantId, {
        pv_current: current,
        pv_max: max,
        conditions: conditions.map((label, index) => ({id: String(index), label})),
      })
    )
    try {
      const card = await encounterRpc(client, 'update_encounter_creature_v2', {
        p_campaign: campaignId,
        p_participant: participantId,
        p_revision: revision,
        p_current: current,
        p_max: max,
        p_conditions: conditions,
      })
      patchCard(card)
      return card.card
    } catch (cause) {
      await refresh()
      throw cause
    } finally {
      setPendingCreatures(previous => {
        const next = new Map(previous)
        next.delete(participantId)
        return next
      })
    }
  }

  const toggleStatus = useCallback(
    async participant => {
      const {id} = participant
      if (statusLocks.current.has(id)) return
      const value = !participant.card.statuses_visible
      statusLocks.current.add(id)
      setCardError('')
      setPendingStatuses(current => new Map(current).set(id, value))
      try {
        patchCard(
          await encounterRpc(client, 'set_encounter_status_visibility_v21', {
            p_campaign: campaignId,
            p_participant: id,
            p_visible: value,
          })
        )
      } catch (cause) {
        setCardError(errorMessage(cause))
        void refresh()
      } finally {
        statusLocks.current.delete(id)
        setPendingStatuses(current => {
          const next = new Map(current)
          next.delete(id)
          return next
        })
      }
    },
    [client, campaignId, patchCard, refresh]
  )
  const toggleIdentity = useCallback(
    async participant => {
      const {id, visibility} = participant
      setCardError('')
      setPendingIdentities(current => new Set(current).add(id))
      try {
        await encounterRpc(client, 'set_encounter_identity_visibility_v21', {
          p_campaign: campaignId,
          p_participant: id,
          p_visibility: visibility === 'campaign' ? 'master' : 'campaign',
        })
        await refresh()
      } catch (cause) {
        setCardError(errorMessage(cause))
      } finally {
        setPendingIdentities(current => {
          const next = new Set(current)
          next.delete(id)
          return next
        })
      }
    },
    [client, campaignId, refresh]
  )
  const issue = problem || readError || (master && list.error && errorMessage(list.error))
  const sidebar = (
    <section className="tt-encounter-sidebar" aria-label="Combate">
      <h2>
        <Swords size={20} aria-hidden="true" /> Combate
      </h2>
      {issue && (
        <p className="notice notice-error" role="alert">
          {issue}
        </p>
      )}
      {loading ? (
        <Spinner text="Consultando combate…" />
      ) : encounter ? (
        <div className="tt-encounter-summary">
          <EncounterStatus status={encounter.status} />
          <h3>{encounter.title}</h3>
          {master && (
            <p>
              {encounter.teams.length} equipes · {visible.length} participantes
            </p>
          )}
          {turn && (
            <div className="tt-master-turn">
              <p>
                <strong>Rodada {encounter.round_number ?? 1}</strong> · {turn.card.name}
              </p>
              <button
                type="button"
                className="btn btn-outline"
                disabled={Boolean(busy) || archived}
                onClick={() => void advanceTurn()}
              >
                Próximo turno
              </button>
            </div>
          )}
          <button
            className="btn btn-outline"
            type="button"
            onClick={() => {
              setTrack(true)
              setFront('track')
            }}
          >
            <PanelTop size={16} /> Abrir painel do combate
          </button>
          {master && (
            <>
              <button className="btn btn-outline" type="button" onClick={() => showOrder()}>
                <ListOrdered size={16} />{' '}
                {encounter.status === 'waiting' ? 'Continuar iniciativas' : 'Ordem de iniciativa'}
              </button>
              <button
                className="btn btn-danger-outline"
                type="button"
                disabled={Boolean(busy)}
                onClick={() => {
                  setConfirm(true)
                  setProblem('')
                }}
              >
                <X size={16} /> Encerrar combate
              </button>
            </>
          )}
        </div>
      ) : !master ? (
        <p className="encounter-empty" aria-live="polite">
          Sem combate ativo.
        </p>
      ) : list.isFetching && !list.data && !archived ? (
        <Spinner text="Carregando combates…" />
      ) : selected ? (
        <div className="tt-encounter-summary">
          <label className="encounter-field">
            Combate preparado
            <select
              className="form-select"
              value={selected.id}
              disabled={Boolean(busy)}
              onChange={event => setSelection(event.target.value)}
            >
              {prepared.map(row => (
                <option key={row.id} value={row.id}>
                  {row.title}
                </option>
              ))}
            </select>
          </label>
          <p>
            {selected.teams.length} equipes · {selected.participant_count} participantes
          </p>
          <div className="encounter-library-teams">
            {selected.teams.map((team, index) => (
              <TeamMark key={index} team={team} />
            ))}
          </div>
          <button
            className="btn btn-accent"
            type="button"
            disabled={Boolean(busy) || archived}
            onClick={() => void start()}
          >
            <Play size={15} /> {busy === 'start' ? 'Preparando iniciativas…' : 'Iniciar combate'}
          </button>
        </div>
      ) : (
        <div className="tt-encounter-summary">
          <p className="encounter-empty">Nenhum combate preparado nesta campanha.</p>
          {!onPlan && (
            <Link className="btn btn-outline" to={`/campanhas/${campaignId}?aba=combate`}>
              Abrir Central do Mestre
            </Link>
          )}
        </div>
      )}
      {onPlan && (
        <button type="button" className="btn btn-outline" onClick={onPlan}>
          Planejar combates
        </button>
      )}
    </section>
  )
  return (
    <>
      {slot && createPortal(sidebar, slot)}
      {encounter && track && (
        <EncounterWindow
          title={encounter.title}
          description={
            turn ? `Rodada ${encounter.round_number ?? 1}, vez de ${turn.card.name}` : 'Acompanhamento de combate'
          }
          status={turn ? undefined : encounter.status}
          front={front === 'track'}
          onFocus={() => setFront('track')}
          onClose={() => setTrack(false)}
          className="encounter-track-window"
        >
          <div className="encounter-track-body" data-order={master || undefined}>
            {(cardError || problem) && (
              <p className="notice notice-error" role="alert">
                {cardError || problem}
              </p>
            )}
            {master && (
              <EncounterTurnOrder
                encounter={encounter}
                participants={visible}
                turnId={turn?.id}
                images={images}
                mediaScope={mediaScope}
                busy={Boolean(busy) || archived}
                onAdvance={() => void advanceTurn()}
                onEdit={archived ? undefined : () => showOrder(true)}
              />
            )}
            <EncounterTeams
              mediaScope={mediaScope}
              teams={encounter.teams}
              participants={visible}
              turnId={turn?.id}
              images={images}
              master={master}
              onOpenSheet={master ? openParticipantSheet : undefined}
              onStatusVisibility={master && !archived ? toggleStatus : undefined}
              pendingStatuses={pendingStatuses}
              onIdentityVisibility={master && !archived ? toggleIdentity : undefined}
              pendingIdentities={pendingIdentities}
            />
          </div>
        </EncounterWindow>
      )}
      {encounter && master && order && (
        <EncounterInitiatives
          mediaScope={mediaScope}
          key={encounter.id}
          startEditing={order === 'edit' && encounter.status === 'active'}
          encounter={encounter}
          participants={visible}
          images={images}
          front={front === 'order'}
          onFocus={() => setFront('order')}
          onClose={() => setOrder(false)}
          onSave={saveInitiatives}
        />
      )}
      {openSheet && (
        <TabletopSheetWindow
          key={openSheet.id}
          characterId={openSheet.campaign_character_id}
          campaignId={campaignId}
          instance={openSheet.kind === 'creature' ? {...openSheet.card, participant_id: openSheet.id} : undefined}
          onSaveInstance={saveCreature}
          onClose={() => setSheet(null)}
        />
      )}
      {encounter && master && confirm && (
        <Modal
          className="tt-modal encounter-confirm"
          ariaLabel="Encerrar combate"
          onClose={() => {
            if (!busy) setConfirm(false)
          }}
        >
          <h2>Encerrar combate?</h2>
          <p>O encontro “{encounter.title}” ficará disponível para consulta na Central do Mestre.</p>
          {problem && (
            <p className="notice notice-error" role="alert">
              {problem}
            </p>
          )}
          <div className="encounter-planner-actions">
            <button
              className="btn btn-outline"
              type="button"
              autoFocus
              disabled={Boolean(busy)}
              onClick={() => setConfirm(false)}
            >
              Cancelar
            </button>
            <button
              className="btn btn-danger-outline"
              type="button"
              disabled={Boolean(busy)}
              onClick={() => void end()}
            >
              {busy === 'end' ? 'Encerrando…' : 'Encerrar combate'}
            </button>
          </div>
        </Modal>
      )}
    </>
  )
}
