const DB = 'mesa-private-images-v1'
const stores = ['records', 'blobs', 'epochs']
const MIME = new Set(['image/png', 'image/jpeg', 'image/webp'])
const request = result =>
  new Promise((resolve, reject) => {
    result.onsuccess = () => resolve(result.result)
    result.onerror = () => reject(result.error)
  })

export function privateDiskLimits(deviceMemory) {
  return (deviceMemory ?? 4) <= 4 ? {maxBytes: 40_000_000, maxObjects: 80} : {maxBytes: 100_000_000, maxObjects: 200}
}

function browserDatabase() {
  try {
    return globalThis.indexedDB
  } catch {
    return undefined
  }
}

export function createPrivateImagePersistence({
  indexedDB = browserDatabase(),
  subtle = globalThis.crypto?.subtle,
  maxBytes = 100_000_000,
  maxObjects = 200,
  clock = Date.now,
  onChange = () => {},
} = {}) {
  let connection
  function open() {
    if (!indexedDB || !subtle) return Promise.resolve(null)
    if (!connection)
      connection = new Promise((resolve, reject) => {
        const opening = indexedDB.open(DB, 1)
        let abandoned = false
        opening.onupgradeneeded = () => {
          const db = opening.result
          db.createObjectStore('records', {keyPath: 'key'}).createIndex('user', 'user')
          db.createObjectStore('blobs')
          db.createObjectStore('epochs')
        }
        opening.onblocked = () => {
          abandoned = true
          reject(Error('IndexedDB bloqueado.'))
        }
        opening.onerror = () => reject(opening.error)
        opening.onsuccess = () => {
          const db = opening.result
          if (abandoned) {
            db.close()
            return
          }
          db.onversionchange = () => {
            db.close()
            connection = undefined
          }
          resolve(db)
        }
      }).catch(() => null)
    return connection
  }
  async function withDatabase(mode, work) {
    const db = await open().catch(() => null)
    if (!db) return null
    try {
      const tx = db.transaction(stores, mode)
      const done = new Promise((resolve, reject) => {
        tx.oncomplete = resolve
        tx.onabort = () => reject(tx.error)
      })
      // Keep the rejection handled if a request fails before awaiting completion.
      done.catch(() => {})
      const [records, blobs, epochs] = stores.map(name => tx.objectStore(name))
      let value,
        changed = false
      try {
        value = await work({
          records,
          blobs,
          epochs,
          markChanged: () => {
            changed = true
          },
        })
      } catch (error) {
        try {
          tx.abort()
        } catch {
          /* already closed */
        }
        throw error
      }
      await done
      if (changed) onChange()
      return value
    } catch {
      return null
    }
  }
  const epoch = (store, user) => request(store.get(user)).then(value => value ?? 0)
  const account = (records, user) => request(records.index('user').getAll(user))
  const remove = (records, blobs, key) => {
    records.delete(key)
    blobs.delete(key)
  }
  const digest = async blob =>
    Array.from(new Uint8Array(await subtle.digest('SHA-256', await blob.arrayBuffer())), value =>
      value.toString(16).padStart(2, '0')
    ).join('')
  const compatible = (record, current) =>
    Boolean(
      record &&
      record.version === current.version &&
      record.bytes === current.bytes &&
      record.mime === current.mime &&
      record.etag === current.etag
    )
  const validBlob = (blob, current) =>
    Boolean(
      blob instanceof Blob &&
      MIME.has(blob.type) &&
      blob.type === current.mime &&
      blob.size === current.bytes &&
      blob.size > 0 &&
      blob.size <= maxBytes
    )

  function begin(user) {
    return withDatabase('readonly', ({epochs}) => epoch(epochs, user))
  }
  async function get(key, user, generation, current, signal) {
    const result = await withDatabase('readwrite', async ({records, blobs, epochs, markChanged}) => {
      if (signal?.aborted || (await epoch(epochs, user)) !== generation) return null
      const row = await request(records.get(key))
      if (row?.user !== user) return null
      if (!compatible(row, current)) {
        if (row.checkedAt <= current.checkedAt) {
          remove(records, blobs, key)
          markChanged()
        }
        return null
      }
      const blob = await request(blobs.get(key))
      if (!validBlob(blob, current)) {
        remove(records, blobs, key)
        markChanged()
        return null
      }
      records.put({...row, usedAt: clock()})
      return {row, blob}
    })
    if (!result || signal?.aborted) return null
    const matches = await digest(result.blob).then(
      value => value === result.row.digest,
      () => false
    )
    if (!matches) {
      await withDatabase('readwrite', async ({records, blobs, markChanged}) => {
        const currentRow = await request(records.get(key))
        if (currentRow?.digest === result.row.digest && currentRow.version === result.row.version) {
          remove(records, blobs, key)
          markChanged()
        }
      })
      return null
    }
    return (await begin(user)) === generation && !signal?.aborted ? result.blob : null
  }

  async function put(key, identity, generation, current, blob, signal, {protectedKeys = new Set()} = {}) {
    if (!validBlob(blob, current) || signal?.aborted) return false
    const hash = await digest(blob).catch(() => null)
    if (!hash || signal?.aborted) return false
    return Boolean(
      await withDatabase('readwrite', async ({records, blobs, epochs, markChanged}) => {
        if ((await epoch(epochs, identity.user)) !== generation || signal?.aborted) return false
        // IndexedDB é compartilhado por todas as contas da origem. O mesmo teto
        // vale por dispositivo, mesmo se uma aba tiver sido fechada antes do logout.
        const rows = await request(records.getAll())
        const prior = rows.find(row => row.key === key)
        const obsolete = rows.filter(
          row =>
            row.user === identity.user &&
            row.context === identity.context &&
            row.id === identity.id &&
            !compatible(row, current)
        )
        if (signal?.aborted || obsolete.some(row => row.checkedAt > current.checkedAt)) return false
        const obsoleteKeys = new Set(obsolete.map(row => row.key))
        const other = rows
          .filter(row => row.key !== key && !obsoleteKeys.has(row.key))
          .sort((a, b) => a.usedAt - b.usedAt)
        let bytes = other.reduce((sum, row) => sum + row.bytes, 0) + blob.size
        let objects = other.length + 1
        const evicted = []
        for (const row of other) {
          if (bytes <= maxBytes && objects <= maxObjects) break
          if (protectedKeys.has(row.key)) continue
          evicted.push(row.key)
          bytes -= row.bytes
          objects--
        }
        if (bytes > maxBytes || objects > maxObjects) return false
        for (const oldKey of new Set([...obsoleteKeys, ...evicted])) remove(records, blobs, oldKey)
        const row = {
          key,
          ...identity,
          version: current.version,
          etag: current.etag,
          bytes: blob.size,
          mime: blob.type,
          checkedAt: current.checkedAt,
          usedAt: clock(),
          digest: hash,
        }
        if (!compatible(prior, current) || prior.digest !== hash) blobs.put(blob, key)
        records.put(row)
        if (
          evicted.length ||
          obsoleteKeys.size ||
          !prior ||
          prior.bytes !== row.bytes ||
          prior.category !== row.category
        )
          markChanged()
        return true
      })
    )
  }

  function purge(user, {context, campaign, id, expanded, otherRolesThan} = {}) {
    if (!user) return Promise.resolve(false)
    return withDatabase('readwrite', async ({records, blobs, epochs, markChanged}) => {
      const next = (await epoch(epochs, user)) + 1
      const rows = await account(records, user)
      const removed = rows.filter(
        row =>
          (!context || row.context === context) &&
          (!campaign || row.context === campaign || row.context.startsWith(campaign + ':')) &&
          (!id || row.id === id) &&
          (expanded === undefined || Boolean(row.expanded) === expanded) &&
          (otherRolesThan === undefined || (row.role && row.role !== otherRolesThan))
      )
      if (otherRolesThan !== undefined && !removed.length) return true
      epochs.put(next, user)
      for (const row of removed) remove(records, blobs, row.key)
      if (removed.length) markChanged()
      return true
    })
  }
  async function stats(user) {
    if (!user) return null
    const rows = await withDatabase('readonly', ({records}) => account(records, user))
    if (!rows) return null
    const categories = {}
    let bytes = 0
    for (const row of rows) {
      const group = (categories[row.category ?? 'maps'] ??= {bytes: 0, objects: 0})
      group.bytes += row.bytes
      group.objects++
      bytes += row.bytes
    }
    return {bytes, objects: rows.length, categories, maxBytes, maxObjects}
  }

  return {begin, get, put, purge, stats}
}
