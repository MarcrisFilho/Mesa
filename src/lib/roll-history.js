import {markRollRealtime} from './roll-latency.js'

const clients = new WeakMap(),
  active = new Set()
// Rolagens em movimento na bandeja deste aparelho: o histórico só as mostra depois que os dados param.
const held = new Map()
let instance = 0
const fields = 'id,actor_id,command_id,campaign_id,campaign_character_id,visibility,action_type,name,result,created_at'
const fraction = value =>
  String(value)
    .match(/\.(\d+)/)?.[1]
    .padEnd(9, '0') ?? ''
const newest = (a, b) =>
  Date.parse(b.created_at) - Date.parse(a.created_at) ||
  fraction(b.created_at).localeCompare(fraction(a.created_at)) ||
  b.id.localeCompare(a.id)
const complete = row =>
  typeof row?.id === 'string' &&
  typeof row.actor_id === 'string' &&
  typeof row.command_id === 'string' &&
  Number.isFinite(Date.parse(row.created_at)) &&
  typeof row.result?.name === 'string' &&
  Number.isFinite(row.result.total)

export function listenRollHistory(client, access, listener, limit = 5) {
  let stores = clients.get(client)
  if (!stores) {
    stores = new Map()
    clients.set(client, stores)
  }
  const key = JSON.stringify([access.scope, access.campaignId ?? null, access.master === true])
  let store = stores.get(key)
  if (!store) {
    store = createHistory(client, access, () => {
      stores.delete(key)
      active.delete(store)
    })
    stores.set(key, store)
    active.add(store)
  }
  return store.listen(listener, limit)
}

export function closeRollHistories(scope, campaignId) {
  for (const store of active)
    if (store.access.scope === scope && (campaignId === undefined || store.access.campaignId === campaignId))
      store.close(true)
}
export function revalidateCampaignRollHistory(scope, campaignId) {
  for (const store of active)
    if (store.access.scope === scope && store.access.campaignId === campaignId) store.revalidate()
}

export function recordRollInOpenHistories(client, scope, row) {
  for (const store of clients.get(client)?.values() ?? []) if (store.access.scope === scope) store.record(row)
}

export function holdRoll(commandId, onRow = () => {}) {
  held.set(commandId, onRow)
  for (const store of active) store.notify()
}
export function releaseRoll(commandId) {
  if (held.delete(commandId)) for (const store of active) store.notify()
}

function createHistory(client, access, dispose) {
  const {campaignId, userId, master} = access
  const listeners = new Map(),
    removed = new Set()
  let rows = [],
    error = '',
    closed = false,
    channel,
    subscribed = false,
    pending,
    changes,
    timer,
    fillTimer,
    bootstrap,
    requestedLimit = 0,
    controller,
    lastRead = 0,
    lastJoin = 0,
    version = 0,
    checkingAccess = false
  const limit = () => Math.max(5, ...listeners.values())
  const authorized = row =>
    campaignId
      ? row?.campaign_id === campaignId && (row.visibility === 'campaign' || (master && row.visibility === 'master'))
      : row?.campaign_id == null && row?.visibility === 'personal' && row.actor_id === userId
  const shown = size => (held.size ? rows.filter(row => !held.has(row.command_id)) : rows).slice(0, size)
  const notify = () => {
    for (const [fn, size] of listeners) fn({rows: shown(size), error})
  }
  function add(history, row) {
    if (removed.has(row.id)) return history
    return [
      row,
      ...history.filter(
        item => item.id !== row.id && (item.actor_id !== row.actor_id || item.command_id !== row.command_id)
      ),
    ]
      .sort(newest)
      .slice(0, limit())
  }
  function record(row) {
    if (closed || checkingAccess || !authorized(row) || !complete(row) || removed.has(row.id)) return
    changes?.set(row.id, row)
    rows = add(rows, row)
    notify()
  }
  async function refresh() {
    if (closed) return
    if (pending) return pending
    clearTimeout(bootstrap)
    lastRead = Date.now()
    requestedLimit = limit()
    changes = new Map()
    controller = new AbortController()
    const request = version
    pending = (async () => {
      try {
        let query = client
          .from('dice_rolls')
          .select(fields)
          .order('created_at', {ascending: false})
          .order('id', {ascending: false})
          .limit(requestedLimit)
        query = campaignId ? query.eq('campaign_id', campaignId) : query.is('campaign_id', null).eq('actor_id', userId)
        if (campaignId && !master) query = query.eq('visibility', 'campaign')
        if (typeof query.abortSignal === 'function') query = query.abortSignal(controller.signal)
        const {data, error: cause} = await query
        if (closed || request !== version) return
        if (cause) throw cause
        checkingAccess = false
        rows = []
        for (const row of [...(data ?? []), ...changes.values()])
          if (authorized(row) && complete(row)) rows = add(rows, row)
        error = ''
        notify()
      } catch (cause) {
        if (!closed && request === version) {
          rows = []
          error = cause.message
          notify()
        }
      } finally {
        pending = null
        changes = null
        if (!closed && limit() > requestedLimit) void refresh()
      }
    })()
    return pending
  }
  function reconcile(delay = 100) {
    clearTimeout(timer)
    timer = setTimeout(() => {
      if (pending) void pending.then(refresh)
      else void refresh()
    }, delay)
  }
  const focus = () => {
    if (Date.now() - lastRead >= 15_000) reconcile()
  }
  const online = () => {
    if (Date.now() - lastJoin >= 1000) reconcile()
  }
  function eventReceived(event) {
    if (closed || checkingAccess) return
    if (event.eventType === 'DELETE') {
      const id = event.old?.id
      if (!id) {
        reconcile()
        return
      }
      if (!rows.some(row => row.id === id) && !changes?.has(id) && !pending) return
      removed.add(id)
      if (removed.size > 250) removed.delete(removed.values().next().value)
      changes?.delete(id)
      const surviving = rows.filter(row => row.id !== id)
      if (surviving.length !== rows.length) {
        const expected = rows.length
        rows = surviving
        notify()
        clearTimeout(fillTimer)
        fillTimer = setTimeout(() => {
          if (rows.length < expected) reconcile()
        }, 100)
      }
      return
    }
    const row = event.new
    if ((row?.campaign_id !== undefined && row.campaign_id !== campaignId) || (row?.visibility === 'master' && !master))
      return
    if (
      event.eventType !== 'INSERT' ||
      event.errors?.length ||
      !complete(row) ||
      !row.campaign_id ||
      !['campaign', 'master'].includes(row.visibility)
    ) {
      reconcile()
      return
    }
    if (authorized(row)) {
      markRollRealtime(row.command_id)
      record(row)
      // O aviso pode chegar antes da resposta HTTP. Só vale para quem lançou.
      if (row.actor_id === userId) held.get(row.command_id)?.(row)
    }
  }
  function start() {
    if (!campaignId) {
      void refresh()
      return
    }
    bootstrap = setTimeout(() => {
      void refresh()
    }, 500)
    channel = client
      .channel(`mesa-dice-${campaignId}-${++instance}`, {config: {postgres_changes_options: {wait: true}}})
      .on(
        'postgres_changes',
        {event: '*', schema: 'public', table: 'dice_rolls', filter: `campaign_id=eq.${campaignId}`},
        eventReceived
      )
      .subscribe(status => {
        if (closed) return
        if (status === 'SUBSCRIBED') {
          lastJoin = Date.now()
          clearTimeout(timer)
          if (pending) void pending.then(() => reconcile())
          else if (subscribed) reconcile()
          else void refresh()
          subscribed = true
        } else if (['CHANNEL_ERROR', 'TIMED_OUT', 'CLOSED'].includes(status)) reconcile(1_500)
      })
    globalThis.window?.addEventListener('focus', focus)
    globalThis.window?.addEventListener('online', online)
  }
  function close(clear = false) {
    if (closed) return
    closed = true
    controller?.abort()
    clearTimeout(timer)
    clearTimeout(fillTimer)
    clearTimeout(bootstrap)
    if (clear) {
      rows = []
      error = ''
      notify()
    }
    listeners.clear()
    removed.clear()
    dispose()
    globalThis.window?.removeEventListener('focus', focus)
    globalThis.window?.removeEventListener('online', online)
    if (channel) void client.removeChannel(channel)
  }
  return {
    access,
    close,
    notify,
    record,
    revalidate() {
      version++
      checkingAccess = true
      controller?.abort()
      clearTimeout(fillTimer)
      rows = []
      error = ''
      notify()
      reconcile()
    },
    listen(fn, size) {
      listeners.set(fn, size)
      fn({rows: shown(size), error})
      if (listeners.size === 1) start()
      else if (requestedLimit && size > requestedLimit) void refresh()
      return {
        record,
        refresh,
        release: () => {
          listeners.delete(fn)
          if (!listeners.size) close()
        },
      }
    },
  }
}
