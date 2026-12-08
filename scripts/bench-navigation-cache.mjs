import {performance} from 'node:perf_hooks'
import {cacheScope, fetchCached, queryClient, setQueryIdentity} from '../src/lib/query-cache.js'
import {libraryQuery, sheetQuery} from '../src/lib/mesa-queries.js'
import {createCharacterRepository} from '../src/lib/character-repository.js'
import {emptySheet} from '../src/domain/character-sheet.js'

// Cinco navegações biblioteca → ficha com 25 ms simulados por requisição.
const latencyMs = 25,
  user = {id: 'user-a'},
  account = {role: 'player', active: true, must_change_password: false}
const scope = cacheScope(user, account),
  sheet = {id: 'character-a', owner_id: user.id, revision: 1, name: 'Agente', sheet_data: emptySheet()}
const makeClient = () => {
  const counts = {}
  const from = table => {
    const request = {
      select() {
        return request
      },
      eq() {
        return request
      },
      order() {
        return request
      },
      abortSignal() {
        return request
      },
      single() {
        return execute()
      },
      then(resolve, reject) {
        return execute().then(resolve, reject)
      },
    }
    const execute = async () => {
      counts[table] = (counts[table] ?? 0) + 1
      await new Promise(resolve => setTimeout(resolve, latencyMs))
      return {
        data:
          table === 'characters'
            ? request.singleCalled
              ? sheet
              : [sheet]
            : table === 'campaign_members' || table === 'content_instances'
              ? []
              : null,
        error: null,
      }
    }
    request.single = () => {
      request.singleCalled = true
      return execute()
    }
    return request
  }
  return {client: {from}, counts}
}
const timed = async fn => {
  const start = performance.now()
  await fn()
  return +(performance.now() - start).toFixed(2)
}
const before = makeClient()
const oldVisit = async () => {
  await Promise.all([
    before.client.from('characters').select('*').eq('owner_id', user.id).order('created_at'),
    before.client.from('campaign_members').select('*').eq('user_id', user.id),
  ])
  await before.client.from('characters').select('*').eq('id', sheet.id).single()
  await before.client.from('content_instances').select('*').eq('character_id', sheet.id).order('created_at')
}
const beforeMs = []
for (let visit = 0; visit < 5; visit++) beforeMs.push(await timed(oldVisit))
setQueryIdentity(scope)
const after = makeClient()
const newVisit = async () => {
  await fetchCached(libraryQuery(after.client, scope, user.id, 'jogador'))
  await fetchCached(sheetQuery(after.client, scope, 'characters', sheet.id))
  await createCharacterRepository(after.client).list('content_instances', 'character_id', sheet.id)
}
const afterMs = []
for (let visit = 0; visit < 5; visit++) afterMs.push(await timed(newVisit))
console.log(
  JSON.stringify(
    {
      latencyMs,
      before: {visitMs: beforeMs, requests: before.counts},
      after: {visitMs: afterMs, requests: after.counts},
    },
    null,
    2
  )
)
queryClient.clear()
