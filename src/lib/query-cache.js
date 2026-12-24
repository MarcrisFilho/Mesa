import {QueryClient} from '@tanstack/react-query'
import {revokePrivateCampaignImages} from './private-image-cache.js'
import {closeRollHistories, revalidateCampaignRollHistory} from './roll-history.js'
import {sessionSheetWriters} from './session-sheet-writers.js'
import {layoutDrafts} from './sheet-layout-drafts.js'
export {cacheScope} from './cache-identity.js'

export const queryClient = new QueryClient({
  defaultOptions: {queries: {staleTime: 20_000, gcTime: 10 * 60_000, retry: 1, refetchOnWindowFocus: false}},
})
export const cacheTime = {
  sheet: 20_000,
  campaign: 30_000,
  inventory: 15_000,
  library: 30_000,
  models: 30_000,
  catalog: 30 * 60_000,
}
export const cacheKey = {
  sheet: (scope, table, id) => ['mesa', scope, 'sheet', table, id],
  campaign: (scope, id) => ['mesa', scope, 'campaign', id],
  inventory: (scope, column, id) => ['mesa', scope, 'inventory', column, id],
  models: (scope, campaignId) => ['mesa', scope, 'models', campaignId ?? 'personal'],
  catalog: (scope, name) => ['mesa', scope, 'catalog', name],
  library: (scope, mode) => ['mesa', scope, 'library', mode],
  pendingDeletions: scope => ['mesa', scope, 'pending-deletions'],
  team: (scope, id) => ['mesa', scope, 'team', id],
  campaignPart: (scope, id, name) => ['mesa', scope, 'campaign-part', id, name],
}
let identity = ''
export function setQueryIdentity(next) {
  if (identity === next) return
  closeRollHistories(identity)
  sessionSheetWriters.close(identity)
  layoutDrafts.clear()
  identity = next
  queryClient.clear()
}
export function currentQueryIdentity() {
  return identity
}

export function guardedQuery(scope, query) {
  return async context => {
    const value = await query(context)
    if (context.signal.aborted || scope !== identity) throw new Error('Consulta cancelada após mudança de acesso.')
    return value
  }
}
export async function fetchCached(options, {fresh = false} = {}) {
  return queryClient.fetchQuery({...options, staleTime: fresh ? 0 : options.staleTime})
}
export function revisionedQuery(scope, key, staleTime, load) {
  return {
    queryKey: key,
    staleTime,
    queryFn: guardedQuery(scope, async context => {
      const row = await load(context.signal)
      const current = queryClient.getQueryData(key)
      return current && Number(current.revision) > Number(row.revision) ? current : row
    }),
  }
}
export function setRevisionedRow(key, row) {
  if (!row) return
  void queryClient.cancelQueries({queryKey: key, exact: true})
  queryClient.setQueryData(key, current => (current && Number(current.revision) > Number(row.revision) ? current : row))
}
export function dropCampaignAccess(scope, campaignId, userId) {
  revalidateCampaignRollHistory(scope, campaignId)
  revokePrivateCampaignImages(campaignId)
  void queryClient.cancelQueries({queryKey: ['mesa', scope, 'campaign-part', campaignId]})
  void queryClient.cancelQueries({queryKey: cacheKey.campaign(scope, campaignId), exact: true})
  void queryClient.cancelQueries({queryKey: cacheKey.team(scope, campaignId), exact: true})
  void queryClient.cancelQueries({queryKey: cacheKey.models(scope, campaignId), exact: true})
  void queryClient.cancelQueries({queryKey: cacheKey.library(scope, 'jogador'), exact: true})
  void queryClient.cancelQueries({queryKey: cacheKey.library(scope, 'mestre'), exact: true})
  const entities = [
    ...(queryClient.getQueryData(cacheKey.campaignPart(scope, campaignId, 'entities')) ?? []),
    ...queryClient
      .getQueryCache()
      .findAll({queryKey: ['mesa', scope, 'sheet', 'campaign_characters']})
      .map(query => query.state.data)
      .filter(row => row?.campaign_id === campaignId),
  ]
  for (const row of entities) {
    queryClient.removeQueries({queryKey: cacheKey.sheet(scope, 'campaign_characters', row.id), exact: true})
    queryClient.removeQueries({queryKey: cacheKey.inventory(scope, 'campaign_character_id', row.id), exact: true})
    if (row.source_character_id && row.owner_id !== userId) {
      queryClient.removeQueries({queryKey: cacheKey.sheet(scope, 'characters', row.source_character_id), exact: true})
      queryClient.removeQueries({
        queryKey: cacheKey.inventory(scope, 'character_id', row.source_character_id),
        exact: true,
      })
    }
  }
  queryClient.removeQueries({queryKey: cacheKey.campaign(scope, campaignId), exact: true})
  queryClient.removeQueries({queryKey: cacheKey.team(scope, campaignId), exact: true})
  queryClient.removeQueries({queryKey: cacheKey.models(scope, campaignId), exact: true})
  queryClient.removeQueries({queryKey: ['mesa', scope, 'campaign-part', campaignId]})
  queryClient.setQueryData(cacheKey.library(scope, 'jogador'), old =>
    old
      ? {
          ...old,
          joined: old.joined?.filter(row => row.campaign_id !== campaignId),
        }
      : undefined
  )
  queryClient.setQueryData(cacheKey.library(scope, 'mestre'), old =>
    old
      ? {
          ...old,
          campaigns: old.campaigns?.filter(row => row.id !== campaignId),
        }
      : undefined
  )
}
