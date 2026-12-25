let subscription = 0

export function createSceneRequestGate() {
  let latest = 0
  return {
    next: () => ++latest,
    isCurrent: request => request === latest,
    invalidate: () => {
      latest++
    },
  }
}

export async function readActiveScene(client, campaignId) {
  const {data, error} = await client
    .from('tabletop_scenes')
    .select('*')
    .eq('campaign_id', campaignId)
    .eq('status', 'active')
    .maybeSingle()
  if (error) throw error
  return data
}

export async function saveTabletopRow(client, table, row, patch) {
  const {data, error} = await client
    .from(table)
    .update(patch)
    .eq('id', row.id)
    .eq('revision', row.revision)
    .select('*')
    .maybeSingle()
  if (error) throw error
  if (!data) throw new Error('O registro mudou em outra sessão. Recarregue e tente novamente.')
  return data
}

export function sceneImageWasReplaced(before, after) {
  return ['map_asset_id', 'cover_asset_id'].some(key => before[key] && before[key] !== after[key])
}

export function subscribeSceneChanges(
  client,
  {campaignId, userId, master, onChange, onStatus, onLink, onOriginal, onClock}
) {
  const channel = client.channel('mesa-scenes-' + campaignId + '-' + userId + '-' + ++subscription, {
    config: {postgres_changes_options: {wait: true}},
  })
  channel.on(
    'postgres_changes',
    {event: 'UPDATE', schema: 'public', table: 'campaigns', filter: 'id=eq.' + campaignId},
    event => onChange('campaign', event)
  )
  channel.on(
    'postgres_changes',
    {event: 'UPDATE', schema: 'public', table: 'tabletop_scenes', filter: 'campaign_id=eq.' + campaignId},
    event => onChange('scene', event)
  )
  if (master)
    channel.on(
      'postgres_changes',
      {event: 'INSERT', schema: 'public', table: 'tabletop_scenes', filter: 'campaign_id=eq.' + campaignId},
      event => onChange('scene', event)
    )
  if (onLink)
    channel.on(
      'postgres_changes',
      {event: '*', schema: 'public', table: 'campaign_characters', filter: 'campaign_id=eq.' + campaignId},
      onLink
    )
  if (onOriginal)
    channel.on(
      'postgres_changes',
      {event: 'UPDATE', schema: 'public', table: 'characters', filter: 'owner_id=eq.' + userId},
      onOriginal
    )
  if (onClock)
    channel.on(
      'postgres_changes',
      {event: '*', schema: 'public', table: 'campaign_clocks', filter: 'campaign_id=eq.' + campaignId},
      onClock
    )
  channel.subscribe(onStatus)
  return () => client.removeChannel(channel)
}

const revisionOf = row => {
  const revision = Number(row?.revision)
  return Number.isSafeInteger(revision) && revision > 0 ? revision : 0
}

export function createSceneNoticeQueue({campaignId, getScenes, onFlush, clock = globalThis}) {
  const notices = new Map()
  let timer,
    recover = false,
    verifyCampaign = false,
    unknown = false,
    closed = false
  const covered = (id, revision) =>
    getScenes().some(row => row.campaign_id === campaignId && row.id === id && revisionOf(row) >= revision)
  function flush() {
    const needed = recover || verifyCampaign || unknown || [...notices].some(([id, revision]) => !covered(id, revision))
    const flags = {recover, verifyCampaign}
    recover = false
    verifyCampaign = false
    unknown = false
    notices.clear()
    if (needed && !closed) onFlush(flags)
  }
  return {
    notify(source, event) {
      if (closed) return
      if (source === 'scene') {
        const row = event?.new,
          revision = revisionOf(row)
        if (!event?.errors?.length && row?.campaign_id === campaignId && row.id && revision) {
          // Use payloads only as revision hints. Never insert their data into the view.
          if (covered(row.id, revision)) return
          notices.set(row.id, Math.max(notices.get(row.id) ?? 0, revision))
        } else unknown = true
      } else if (source === 'campaign') verifyCampaign = true
      else recover = true
      clock.clearTimeout(timer)
      timer = clock.setTimeout(flush, 100)
    },
    close() {
      closed = true
      clock.clearTimeout(timer)
      notices.clear()
    },
  }
}

export async function cleanupSceneImages(client, isCurrent = () => true) {
  if (!isCurrent()) return
  const {data: files, error} = await client.rpc('pending_tabletop_images').limit(100)
  if (error) throw error
  if (!files?.length || !isCurrent()) return
  const paths = files.map(file => file.object_path)
  const {error: storageError} = await client.storage.from('mesa-images').remove(paths)
  if (storageError) throw storageError
  if (!isCurrent()) return
  const {error: finishError} = await client.rpc('finish_tabletop_image_cleanup', {p_paths: paths})
  if (finishError) throw finishError
}

const cleanupJobs = new WeakMap()
export function requestSceneImageCleanup(client, scope, {isCurrent, rescan = false}) {
  if (!isCurrent()) return Promise.resolve()
  const jobs = cleanupJobs.get(client) ?? new Map()
  cleanupJobs.set(client, jobs)
  const existing = jobs.get(scope)
  if (existing) {
    if (!rescan || !existing.started) return existing.promise
    // A confirmed mutation may have enqueued a new asset after the list snapshot.
    existing.followup ??= existing.promise
      .catch(() => {})
      .then(() => requestSceneImageCleanup(client, scope, {isCurrent}))
    return existing.followup
  }
  const job = {started: false}
  job.promise = Promise.resolve()
    .then(() => {
      job.started = true
      return cleanupSceneImages(client, isCurrent)
    })
    .finally(() => jobs.delete(scope))
  jobs.set(scope, job)
  return job.promise
}
