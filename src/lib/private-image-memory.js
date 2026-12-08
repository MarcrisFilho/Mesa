const MAX_IMAGE_BYTES = 5 * 1024 * 1024
const IDLE_AGE = 4 * 60 * 60_000
const MIME = new Set(['image/png', 'image/jpeg', 'image/webp'])
const denied = error => [401, 403, 404].includes(Number(error?.statusCode ?? error?.status))
const description = data =>
  data?.id && data?.version && !data.isDeleteMarker
    ? {
        version: JSON.stringify([data.id, data.version]),
        etag: data.etag ?? '',
        bytes: data.size,
        mime: data.contentType,
      }
    : null

export function createPrivateImageMemory({
  maxBytes = 40 * 1024 * 1024,
  maxObjects = 120,
  concurrency = 4,
  fetchImage = (url, options) => fetch(url, options),
  createUrl = blob => URL.createObjectURL(blob),
  revokeUrl = url => URL.revokeObjectURL(url),
  onStored = () => {},
  disk,
} = {}) {
  const entries = new Map(),
    pending = new Map(),
    queue = []
  let bytes = 0,
    reservedBytes = 0,
    reservedObjects = 0,
    running = 0
  const counts = {hits: 0, downloads: 0, evictions: 0, persistentHits: 0}
  const keyFor = (user, context, asset) => JSON.stringify([user, context, asset.id, asset.object_path, 'full'])

  function discard(key, entry, reason) {
    if (entries.get(key) !== entry) return
    entries.delete(key)
    bytes -= entry.blob.size
    clearTimeout(entry.timer)
    if (entry.url) revokeUrl(entry.url)
    if (reason === 'evict') counts.evictions++
    for (const notify of entry.consumers.values()) notify?.()
    entry.consumers.clear()
  }

  function prune(extra = 0) {
    for (const [key, entry] of entries) {
      if (entry.consumers.size || entry.waiters) continue
      if (
        bytes + reservedBytes + extra > maxBytes ||
        entries.size + reservedObjects + (extra > 0 ? 1 : 0) > maxObjects ||
        Date.now() - entry.lastUsed >= IDLE_AGE
      )
        discard(key, entry, 'evict')
    }
  }

  function schedule() {
    while (running < concurrency && queue.length) {
      const {job, run, resolve, reject} = queue.shift()
      if (job.controller.signal.aborted) {
        resolve(null)
        continue
      }
      running++
      void run()
        .then(resolve, reject)
        .finally(() => {
          running--
          schedule()
        })
    }
  }

  async function load(key, job, storage, asset, sign) {
    const signal = job.controller.signal
    const previous = entries.get(key)
    if (job.loadProtected) {
      const authorized = await job.loadProtected(previous?.version, signal).catch(() => null)
      if (signal.aborted) return null
      if (authorized?.unchanged && previous && entries.get(key) === previous) {
        clearTimeout(previous.timer)
        if (!previous.url) previous.url = createUrl(previous.blob)
        counts.hits++
        return {entry: previous}
      }
      if (previous) discard(key, previous)
      const blob = authorized?.blob
      if (!blob || !authorized.version || !MIME.has(blob.type) || !blob.size || blob.size > MAX_IMAGE_BYTES) return null
      counts.downloads++
      prune(blob.size)
      if (bytes + reservedBytes + blob.size > maxBytes || entries.size + reservedObjects >= maxObjects) return null
      return remember(key, job, {version: authorized.version}, blob)
    }
    const scoped = job.authorize
    const diskEpoch = scoped && disk ? await disk.begin(job.user).catch(() => null) : null
    if (signal.aborted) return null
    if (scoped) {
      const allowed = await scoped(signal).catch(() => null)
      if (signal.aborted) return null
      if (!allowed) {
        if (allowed === false) {
          if (previous) discard(key, previous)
          job.onDenied?.()
        }
        return null
      }
    }
    // A Storage info request is made as the current user. Concurrent consumers share it.
    let current
    if (typeof storage.info === 'function') {
      try {
        const {data, error} = await storage.info(asset.object_path)
        if (signal.aborted) return null
        if (error && denied(error)) {
          if (previous) discard(key, previous)
          job.onDenied?.()
          return null
        }
        if (!error) {
          current = description(data)
          if (!current && data?.isDeleteMarker) job.onDenied?.()
        }
      } catch (error) {
        if (signal.aborted) return null
        if (denied(error)) {
          if (previous) discard(key, previous)
          job.onDenied?.()
          return null
        }
      }
    }
    if (signal.aborted) return null
    if (scoped && !current) return null
    if (
      previous &&
      entries.get(key) === previous &&
      current?.version === previous.version &&
      current.etag === previous.etag
    ) {
      clearTimeout(previous.timer)
      if (!previous.url) previous.url = createUrl(previous.blob)
      counts.hits++
      return {entry: previous}
    }
    if (previous && current) discard(key, previous)
    if (job.cachedOnly) return null

    const expectedBytes = current?.bytes
    const validSize = Number.isSafeInteger(expectedBytes) && expectedBytes >= 1 && expectedBytes <= MAX_IMAGE_BYTES
    if (validSize) prune(expectedBytes)
    const canPool =
      validSize &&
      typeof URL.createObjectURL === 'function' &&
      bytes + reservedBytes + expectedBytes <= maxBytes &&
      entries.size + reservedObjects < maxObjects
    if (!canPool) {
      const url = await sign(current?.version)
      return !signal.aborted && url ? {url} : null
    }
    reservedBytes += expectedBytes
    reservedObjects++
    let url,
      received = false
    try {
      const stamp = {...current, checkedAt: Date.now()}
      const canPersist = diskEpoch != null && job.allowDisk?.()
      if (canPersist) {
        const cached = await disk.get(job.diskKey, job.user, diskEpoch, stamp, signal).catch(() => null)
        if (signal.aborted) return null
        if (cached && job.allowDisk?.()) {
          counts.persistentHits++
          return remember(key, job, current, cached)
        }
      }
      url = await sign(current.version)
      if (signal.aborted || !url) return null
      const transport = AbortSignal.any([signal, AbortSignal.timeout(15_000)])
      const response = await fetchImage(url, {signal: transport, cache: 'no-cache'})
      received = true
      if (signal.aborted) return null
      if (!response.ok) {
        if (scoped) {
          if ([401, 403, 404].includes(response.status)) job.onDenied?.()
          return null
        }
        return {url, retry: [401, 403, 404].includes(response.status)}
      }
      const type = response.headers.get('content-type')?.split(';')[0]?.trim()
      const length = Number(response.headers.get('content-length'))
      if (!MIME.has(type) || length > MAX_IMAGE_BYTES || current.bytes > MAX_IMAGE_BYTES) return scoped ? null : {url}
      const blob = await response.blob()
      counts.downloads++
      if (signal.aborted) return null
      if (!blob.size || blob.size > MAX_IMAGE_BYTES) return scoped ? null : {url}
      if ((current.bytes != null && blob.size !== current.bytes) || (current.mime && type !== current.mime))
        return {url, retry: true}
      const etag = response.headers.get('etag')
      if (etag && current.etag && !etag.startsWith('W/') && !current.etag.startsWith('W/')) {
        const normalize = value => value.replaceAll('"', '')
        if (normalize(etag) !== normalize(current.etag)) return {url, retry: true}
      } else {
        const verified = await storage.info(asset.object_path)
        if (verified.error && denied(verified.error)) {
          job.onDenied?.()
          return null
        }
        if (verified.error || description(verified.data)?.version !== current.version) return {url, retry: true}
      }
      if (signal.aborted) return null
      const result = remember(key, job, current, blob)
      if (canPersist && job.allowDisk?.()) {
        const identity = {user: job.user, context: job.context, id: job.id, ...job.diskCategory}
        void disk
          .put(job.diskKey, identity, diskEpoch, stamp, blob, signal, {
            protectedKeys: new Set(
              [...entries.values()].filter(entry => entry.consumers.size || entry.waiters).map(entry => entry.diskKey)
            ),
          })
          .catch(() => {})
      }
      return result
    } catch (error) {
      if (signal.aborted || denied(error) || (scoped && received)) return null
      return url ? {url} : null
    } finally {
      reservedBytes -= expectedBytes
      reservedObjects--
    }
  }

  function remember(key, job, current, blob) {
    const entry = {
      blob,
      url: createUrl(blob),
      version: current.version,
      etag: current.etag,
      diskKey: job.diskKey,
      lastUsed: Date.now(),
      consumers: new Map(),
      waiters: job.waiters,
      user: job.user,
      context: job.context,
      id: job.id,
    }
    entries.set(key, entry)
    bytes += blob.size
    queueMicrotask(() => {
      if (entries.get(key) === entry) onStored(entry)
    })
    return {entry}
  }

  function releaseEntry(key, entry) {
    if (entry.consumers.size || entry.waiters) return
    if (entries.get(key) !== entry) return
    entry.lastUsed = Date.now()
    clearTimeout(entry.timer)
    entry.timer = setTimeout(() => {
      if (!entry.consumers.size && !entry.waiters) discard(key, entry, 'evict')
    }, IDLE_AGE)
    entry.timer.unref?.()
    prune()
  }

  async function acquire({
    user,
    context,
    asset,
    storage,
    sign,
    cachedOnly = false,
    signal,
    onInvalidated,
    authorize,
    allowDisk,
    onDenied,
    policyKey = '',
    sharedDiskKey = false,
    diskCategory,
    loadProtected,
  }) {
    if (signal?.aborted) return null
    const baseKey = keyFor(user, context, asset)
    const guardedKey = policyKey ? JSON.stringify([baseKey, policyKey]) : baseKey
    const diskKey = sharedDiskKey ? baseKey : guardedKey
    // A request with a scene guard must never join a request made without that guard.
    const key = authorize ? 'guarded:' + guardedKey : guardedKey
    prune()
    let job = pending.get(key)
    if (cachedOnly && !job && !entries.has(key)) return null
    if (!job) {
      job = {
        controller: new AbortController(),
        user,
        context,
        id: asset.id,
        diskKey,
        diskCategory,
        waiters: 0,
        authorize,
        allowDisk,
        onDenied,
        loadProtected,
      }
      pending.set(key, job)
      job.promise = new Promise((resolve, reject) => {
        queue.push({job, resolve, reject, run: () => load(key, job, storage, asset, sign)})
      }).finally(() => {
        if (pending.get(key) === job) pending.delete(key)
      })
      job.cachedOnly = cachedOnly
      schedule()
    } else if (!cachedOnly) job.cachedOnly = false
    job.waiters++
    const ticket = Symbol()
    const cancel = () => {
      if (--job.waiters === 0 && pending.get(key) === job) {
        pending.delete(key)
        job.controller.abort()
      }
    }
    signal?.addEventListener('abort', cancel, {once: true})
    let result
    try {
      result = await job.promise
      const entry = result?.entry
      if (!entry) return !signal?.aborted && !cachedOnly ? result : null
      if (signal?.aborted || job.controller.signal.aborted || entries.get(key) !== entry) return null
      entry.consumers.set(ticket, onInvalidated)
      entry.lastUsed = Date.now()
      clearTimeout(entry.timer)
      entries.delete(key)
      entries.set(key, entry)
      return {
        url: entry.url,
        release() {
          entry.consumers.delete(ticket)
          releaseEntry(key, entry)
        },
      }
    } finally {
      signal?.removeEventListener('abort', cancel)
      if (!signal?.aborted) job.waiters--
      if (result?.entry) {
        result.entry.waiters = job.waiters
        releaseEntry(key, result.entry)
      }
    }
  }

  function invalidate(matches, {retainBytes = false} = {}) {
    for (const [key, job] of pending)
      if (matches(job)) {
        pending.delete(key)
        job.controller.abort()
      }
    for (const [key, entry] of entries)
      if (matches(entry)) {
        if (!retainBytes) {
          discard(key, entry)
          continue
        }
        if (entry.url) revokeUrl(entry.url)
        entry.url = ''
        for (const notify of entry.consumers.values()) notify?.()
        entry.consumers.clear()
        releaseEntry(key, entry)
      }
  }

  return {acquire, invalidate, stats: () => ({...counts, bytes, objects: entries.size, pending: pending.size})}
}
