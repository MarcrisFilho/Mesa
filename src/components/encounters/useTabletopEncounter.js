import {useCallback, useEffect, useRef, useState} from 'react'
import {queryClient} from '../../lib/query-cache.js'
import {encounterListQuery, encounterRpc, patchEncounterCard} from '../../lib/encounters.js'
import {errorMessage} from '../../lib/utils'
import {campaignMediaScope, revokePrivateImageContext} from '../../lib/private-image-cache.js'

const empty = {encounter: null, signal_revision: 0}
export function useTabletopEncounter({client, scope, campaignId, userId, master}) {
  const state = useRef(empty),
    notify = useRef(() => {})
  const identity = JSON.stringify([scope, campaignId, userId, master])
  const [shown, setShown] = useState(null),
    [error, setError] = useState(''),
    [loading, setLoading] = useState(true)
  const encounter = shown?.identity === identity ? shown.encounter : null
  const commit = useCallback(
    next => {
      const previous = state.current.encounter
      if (previous && previous.id !== next.encounter?.id) {
        revokePrivateImageContext(campaignMediaScope(campaignId, 'encounter:' + previous.id))
      } else if (!master) {
        const portraits = new Set(next.encounter?.participants.map(item => item.card.portrait_asset_id))
        for (const {card} of previous?.participants ?? []) {
          if (card.portrait_asset_id && !portraits.has(card.portrait_asset_id))
            revokePrivateImageContext(
              campaignMediaScope(campaignId, 'encounter:' + previous.id),
              card.portrait_asset_id
            )
        }
      }
      state.current = next
      setShown({identity, encounter: next.encounter})
    },
    [identity, master, campaignId]
  )
  const patchCard = useCallback(
    row => {
      const current = state.current
      const updated = patchEncounterCard(current.encounter, row)
      if (updated !== current.encounter) commit({...current, encounter: updated})
    },
    [commit]
  )
  const patchEncounter = useCallback(
    patch => {
      const current = state.current
      if (current.encounter) commit({...current, encounter: patch(current.encounter)})
    },
    [commit]
  )
  const refresh = useCallback(() => notify.current(), [])
  useEffect(() => {
    let alive = true,
      joined = false,
      controller,
      timer,
      fallback,
      cardTimer,
      cardRead,
      version = 0,
      lastRead = 0
    const queuedCards = new Set()
    const listKey = encounterListQuery(client, scope, campaignId).queryKey
    commit(empty)
    setLoading(true)
    setError('')
    async function read() {
      clearTimeout(timer)
      controller?.abort()
      controller = new AbortController()
      const currentVersion = ++version
      try {
        const incoming = await encounterRpc(client, 'read_encounter_v2', {p_campaign: campaignId}, controller.signal)
        if (!alive || currentVersion !== version) return null
        lastRead = Date.now()
        const current = state.current
        if (Number(incoming.signal_revision) < Number(current.signal_revision)) return current.encounter
        if (incoming.encounter?.id === current.encounter?.id && incoming.encounter) {
          if (master && Number(incoming.encounter.revision) < Number(current.encounter.revision))
            return current.encounter
          const previous = new Map(current.encounter.participants.map(row => [row.id, row]))
          incoming.encounter.participants = incoming.encounter.participants.map(item => {
            const cached = previous.get(item.id)
            return cached && Number(cached.card_revision) > Number(item.card_revision)
              ? {...item, card: cached.card, card_revision: cached.card_revision}
              : item
          })
        }
        commit(incoming)
        setError('')
        return incoming.encounter
      } catch (cause) {
        if (alive && currentVersion === version) {
          if (cause.code === '42501') commit(empty)
          setError(errorMessage(cause))
        }
        return null
      } finally {
        if (alive && currentVersion === version) setLoading(false)
      }
    }
    function changed() {
      clearTimeout(timer)
      timer = setTimeout(() => {
        if (alive) void read()
      }, 90)
    }
    async function readCards() {
      if (cardRead) return
      const encounterId = state.current.encounter?.id
      const participants = [...queuedCards]
      queuedCards.clear()
      if (!encounterId || !participants.length) return
      const batch = new AbortController()
      cardRead = batch
      try {
        const rows = await encounterRpc(
          client,
          'read_encounter_cards_v21',
          {
            p_campaign: campaignId,
            p_encounter: encounterId,
            p_participants: participants,
          },
          batch.signal
        )
        if (alive && !batch.signal.aborted) rows.forEach(patchCard)
      } catch {
        if (alive && !batch.signal.aborted) changed()
      } finally {
        cardRead = undefined
        if (alive && queuedCards.size) void readCards()
      }
    }
    function playerCard(row) {
      const current = state.current.encounter
      const previous = current?.participants.find(item => item.id === row.participant_id)
      if (current?.id !== row.encounter_id || !previous || Number(previous.card_revision) >= Number(row.revision))
        return
      if (!row.card.statuses_visible) {
        queuedCards.delete(row.participant_id)
        patchCard(row)
        return
      }
      queuedCards.add(row.participant_id)
      clearTimeout(cardTimer)
      cardTimer = setTimeout(() => void readCards(), 35)
    }
    notify.current = read
    const options = {event: '*', schema: 'public', filter: `campaign_id=eq.${campaignId}`}
    const channel = client
      .channel(`mesa-encounter-${campaignId}-${userId}-${crypto.randomUUID()}`, {
        config: {postgres_changes_options: {wait: true}},
      })
      .on('postgres_changes', {...options, table: 'encounter_live_state'}, event => {
        if (!alive) return
        const row = event.new
        if (row?.campaign_id === campaignId && Number(row.revision) > Number(state.current.signal_revision)) {
          if (!row.encounter_id) {
            version++
            controller?.abort()
            commit({encounter: null, signal_revision: row.revision})
            setLoading(false)
          } else changed()
        } else if (!row?.revision) changed()
      })
      .on(
        'postgres_changes',
        {...options, table: master ? 'encounter_live_cards' : 'encounter_player_cards'},
        event => {
          if (!alive) return
          const row = event.new
          if (row?.campaign_id === campaignId && row.card && row.revision) {
            if (master) patchCard(row)
            else playerCard(row)
          }
        }
      )
    if (master)
      channel.on('postgres_changes', {...options, table: 'campaign_encounters'}, event => {
        if (!alive) return
        const current = state.current.encounter,
          row = event.new
        if (current && row?.id === current.id && Number(row.revision) > Number(current.revision)) changed()
        if (!current || row?.status === 'prepared') void queryClient.invalidateQueries({queryKey: listKey})
      })
    channel.subscribe(status => {
      if (!alive) return
      if (status !== 'SUBSCRIBED') {
        const current = state.current
        if (!master && joined && current.encounter) {
          version++
          controller?.abort()
          cardRead?.abort()
          clearTimeout(cardTimer)
          queuedCards.clear()
          commit({
            ...current,
            encounter: {
              ...current.encounter,
              participants: current.encounter.participants.map(item => {
                if (item.kind === 'player_character' || !item.card.statuses_visible) return item
                const {name, portrait_asset_id, portrait_kind} = item.card
                return {...item, card: {name, portrait_asset_id, portrait_kind, statuses_visible: false}}
              }),
            },
          })
        }
        return
      }
      clearTimeout(fallback)
      if (joined || lastRead) changed()
      else void read()
      joined = true
    })
    fallback = setTimeout(() => {
      if (alive && !joined) void read()
    }, 220)
    const focus = () => {
      if (Date.now() - lastRead > 15_000) changed()
    }
    window.addEventListener('focus', focus)
    window.addEventListener('online', changed)
    return () => {
      alive = false
      notify.current = () => {}
      controller?.abort()
      cardRead?.abort()
      clearTimeout(timer)
      clearTimeout(fallback)
      clearTimeout(cardTimer)
      window.removeEventListener('focus', focus)
      window.removeEventListener('online', changed)
      void client.removeChannel(channel)
    }
  }, [client, scope, campaignId, userId, master, commit, patchCard])
  return {encounter, error, loading, refresh, patchCard, patchEncounter}
}
