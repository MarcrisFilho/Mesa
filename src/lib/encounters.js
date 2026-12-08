import {cacheKey, guardedQuery} from './query-cache.js'

export async function encounterRpc(client, name, parameters, signal) {
  const request = client.rpc(name, parameters)
  const {data, error} = await (signal ? request.abortSignal(signal) : request)
  if (error) throw error
  return data
}

export const encounterListQuery = (client, scope, campaignId) => ({
  queryKey: cacheKey.campaignPart(scope, campaignId, 'encounters'),
  staleTime: 10_000,
  queryFn: guardedQuery(scope, ({signal}) =>
    encounterRpc(client, 'list_encounters_v2', {p_campaign: campaignId}, signal)
  ),
})

export const encounterCatalogQuery = (client, scope, campaignId) => ({
  queryKey: cacheKey.campaignPart(scope, campaignId, 'encounter-catalog'),
  staleTime: 15_000,
  queryFn: guardedQuery(scope, ({signal}) =>
    encounterRpc(client, 'encounter_catalog_v2', {p_campaign: campaignId}, signal)
  ),
})

export function orderInitiatives(participants, values = {}, preferred = []) {
  const priorities = new Map(preferred.map((id, index) => [id, index]))
  const total = item => (Object.hasOwn(values, item.id) ? values[item.id] : item.initiative_total)
  return [...participants].sort((a, b) => {
    const first = total(a),
      second = total(b)
    if (first != null && second == null) return -1
    if (first == null && second != null) return 1
    return (
      (second ?? 0) - (first ?? 0) ||
      (priorities.get(a.id) ?? Infinity) - (priorities.get(b.id) ?? Infinity) ||
      (a.turn_order ?? Infinity) - (b.turn_order ?? Infinity) ||
      a.id.localeCompare(b.id)
    )
  })
}

export function participantCards(encounter, team) {
  const players = new Map(team.map(row => [row.link_id, row]))
  return encounter.participants.map(participant => {
    const player = players.get(participant.player_link_id)
    return player ? {...participant, card: {...participant.card, ...player}} : participant
  })
}

export function patchEncounterCard(encounter, received) {
  if (!encounter || received.encounter_id !== encounter.id) return encounter
  const previous = encounter.participants.find(item => item.id === received.participant_id)
  if (!previous || Number(previous.card_revision) >= Number(received.revision)) return encounter
  return {
    ...encounter,
    participants: encounter.participants.map(item =>
      item === previous ? {...item, card: received.card, card_revision: received.revision} : item
    ),
  }
}
