import {createPrivateImageMemory} from './private-image-memory.js'
import {createPrivateImagePersistence, privateDiskLimits} from './private-image-persistence.js'
import {campaignMediaScope, checkPrivateImagePolicy, privateImagePolicy} from './private-image-policy.js'
export {campaignMediaScope}

// URLs assinadas permanecem exclusivamente em memória.
const metadata = new Map(),
  signed = new Map(),
  libraries = new Map(),
  failedTransforms = new Map(),
  pendingMetadata = new Map(),
  pendingSigned = new Map()
const imageListeners = new Set()
const limitedMemory = (globalThis.navigator?.deviceMemory ?? 8) <= 4
const diskFlag = import.meta.env?.VITE_PERSIST_PRIVATE_IMAGES === 'true'
const expandedFlag = import.meta.env?.VITE_PERSIST_PRIVATE_IMAGES_C2 === 'true'
const diskLimits = privateDiskLimits(globalThis.navigator?.deviceMemory)
const devicePreference = 'mesa-private-images-disabled'
const crossTabEvent = 'mesa-private-image-revocation'
const preferenceListeners = new Set()
const diskListeners = new Set()
const persistentCounts = {sceneChecks: 0, mediaChecks: 0}
let optedOut = false
if (diskFlag) {
  try {
    optedOut = globalThis.localStorage.getItem(devicePreference) === '1'
  } catch {
    /* Storage blocked */
  }
}
let revocations
if (diskFlag) {
  try {
    revocations = new BroadcastChannel(crossTabEvent)
  } catch {
    /* Storage events are the fallback. */
  }
}
const disk = createPrivateImagePersistence({
  ...diskLimits,
  onChange() {
    notifyDisk()
    if (diskFlag) broadcast({diskChanged: true})
  },
})
const memory = createPrivateImageMemory({
  disk,
  maxBytes: (limitedMemory ? 24 : 40) * 1024 * 1024,
  maxObjects: limitedMemory ? 80 : 120,
  onStored(entry) {
    for (const listener of imageListeners) {
      if (listener.user === entry.user && listener.context === entry.context && listener.id === entry.id)
        listener.available?.()
    }
  },
})
const META_TTL = 60_000,
  SIGNED_TTL = 105_000,
  LIBRARY_TTL = 60_000
let scope = '',
  scopeRole = '',
  generation = 0

export const persistentImagesEnabled = () => diskFlag && !optedOut
export const expandedPrivateImagesEnabled = () => diskFlag && expandedFlag
export const subscribeImagePersistence = listener => {
  preferenceListeners.add(listener)
  return () => preferenceListeners.delete(listener)
}
export const subscribeImageDisk = listener => {
  diskListeners.add(listener)
  return () => diskListeners.delete(listener)
}
const notifyPreference = () => {
  for (const listener of preferenceListeners) listener()
}
function notifyDisk() {
  for (const listener of diskListeners) listener()
}
const matchesRevocation = (entry, {user, context, campaign, id}) =>
  entry.user === user &&
  (!context || entry.context === context) &&
  (!campaign || entry.context === campaign || entry.context.startsWith(campaign + ':')) &&
  (!id || entry.id === id)
function broadcast(event) {
  if (revocations) {
    revocations.postMessage(event)
    return
  }
  try {
    globalThis.localStorage.setItem(crossTabEvent, JSON.stringify({...event, nonce: crypto.randomUUID()}))
    globalThis.localStorage.removeItem(crossTabEvent)
  } catch {
    /* Storage blocked */
  }
}
function revokeDisk(user, filter = {}) {
  if (!diskFlag || !user) return
  // Incrementa a geração no IndexedDB para impedir restauração por outra aba.
  void disk.purge(user, filter)
  broadcast({user, ...filter})
}
function receiveRevocation(message) {
  if (message?.diskChanged) {
    notifyDisk()
    return
  }
  if (message?.user && message.user === scope) invalidateMedia(entry => matchesRevocation(entry, message))
}
if (revocations) revocations.onmessage = event => receiveRevocation(event.data)
if (diskFlag)
  globalThis.addEventListener?.('storage', event => {
    if (event.key === devicePreference) {
      optedOut = event.newValue === '1'
      notifyPreference()
      return
    }
    if (event.key !== crossTabEvent || !event.newValue) return
    try {
      receiveRevocation(JSON.parse(event.newValue))
    } catch {
      /* Ignore other storage records. */
    }
  })
export function setImagePersistenceEnabled(enabled) {
  if (!diskFlag) return
  optedOut = !enabled
  if (optedOut && scope) void disk.purge(scope)
  try {
    globalThis.localStorage.setItem(devicePreference, optedOut ? '1' : '0')
  } catch {
    /* Preference still applies in this tab. */
  }
  notifyPreference()
}
export async function privateImageDiskStats(user) {
  const enabled = persistentImagesEnabled()
  const values = ensureScope(user) ? await disk.stats(user) : null
  return ensureScope(user) ? {...diskLimits, ...values, enabled, available: Boolean(values), flag: diskFlag} : null
}
export function clearPrivateImageDisk(user) {
  return ensureScope(user) ? disk.purge(user) : Promise.resolve(false)
}
export function revokePersistedSceneMap(context, id) {
  revokeDisk(scope, {context, id})
}

function bounded(map, key, value, limit) {
  map.delete(key)
  map.set(key, value)
  while (map.size > limit) map.delete(map.keys().next().value)
}
function valid(map, key) {
  const entry = map.get(key)
  if (!entry) return undefined
  if (entry.until <= Date.now()) {
    map.delete(key)
    return undefined
  }
  bounded(map, key, entry, map === signed ? 120 : 250)
  return entry
}
export function setPrivateImageScope(next) {
  if (scope === (next ?? '')) return
  const previous = scope
  scope = next ?? ''
  scopeRole = ''
  clearMemoryCaches()
  revokeDisk(previous)
  if (diskFlag && scope && !expandedFlag) void disk.purge(scope, {expanded: true})
}
export function reconcilePrivateImageRole(user, role) {
  if (!expandedPrivateImagesEnabled() || !ensureScope(user) || !role || scopeRole === role) return
  scopeRole = role
  // A sessão anterior pode ter sido encerrada com o navegador fechado.
  void disk.purge(user, {otherRolesThan: role})
}
export function clearPrivateImageCache() {
  clearMemoryCaches()
  revokeDisk(scope)
}
function clearMemoryCaches() {
  generation++
  metadata.clear()
  signed.clear()
  libraries.clear()
  failedTransforms.clear()
  pendingMetadata.clear()
  pendingSigned.clear()
  invalidateMedia(() => true)
}
function ensureScope(userId) {
  if (!userId || scope !== userId) return false
  return true
}
const metaKey = (column, id, slot, withCreation = false) => `${column}:${id}:${slot}${withCreation ? ':creation' : ''}`
const assetKey = (id, thumbnail = true) => (thumbnail ? 'asset:' + id : 'asset-full:' + id)
export function peekLatestAsset(userId, column, id, slot, {withCreation = false} = {}) {
  if (!ensureScope(userId)) return undefined
  return valid(metadata, metaKey(column, id, slot, withCreation))?.value
}
export function peekAssetById(userId, id, {thumbnail = true} = {}) {
  if (!ensureScope(userId)) return undefined
  const rich = valid(metadata, assetKey(id))
  return (rich ?? (!thumbnail && valid(metadata, assetKey(id, false))))?.value
}
export async function latestAsset(client, userId, column, id, slot, {withCreation = false} = {}) {
  if (!ensureScope(userId)) return null
  const key = metaKey(column, id, slot, withCreation),
    cached = valid(metadata, key)
  if (cached) return cached.value
  const pending = pendingMetadata.get(key)
  if (pending) {
    await pending
    return peekLatestAsset(userId, column, id, slot, {withCreation}) ?? null
  }
  const epoch = generation
  const promise = (async () => {
    const fields = 'id,object_path,mime_type,byte_size,thumbnail_data' + (withCreation ? ',creations(campaign_id)' : '')
    const {data, error} = await client
      .from('media_assets')
      .select(fields)
      .eq(column, id)
      .eq('slot', slot)
      .order('created_at', {ascending: false})
      .order('id', {ascending: false})
      .limit(1)
    if (error) throw error
    const value = data?.[0] ?? null
    if (epoch === generation && pendingMetadata.get(key) === promise)
      bounded(metadata, key, {value, until: Date.now() + META_TTL}, 250)
  })()
  pendingMetadata.set(key, promise)
  try {
    await promise
    return peekLatestAsset(userId, column, id, slot, {withCreation}) ?? null
  } finally {
    if (pendingMetadata.get(key) === promise) pendingMetadata.delete(key)
  }
}
export async function latestAssets(client, userId, column, ids, slot) {
  if (!ensureScope(userId)) return {}
  const unique = [...new Set(ids.filter(Boolean))],
    missing = unique.filter(
      id => peekLatestAsset(userId, column, id, slot) === undefined && !pendingMetadata.has(metaKey(column, id, slot))
    )
  if (missing.length) {
    const epoch = generation
    const promise = (async () => {
      const campaignCovers = column === 'campaign_id' && slot === 'cover'
      const query = campaignCovers
        ? client
            .from('campaigns')
            .select(
              'id,cover:media_assets!media_assets_campaign_id_fkey(id,object_path,mime_type,byte_size,thumbnail_data,created_at,campaign_id)'
            )
            .in('id', missing)
            .eq('cover.slot', 'cover')
            .order('created_at', {ascending: false, referencedTable: 'cover'})
            .order('id', {ascending: false, referencedTable: 'cover'})
            .limit(1, {referencedTable: 'cover'})
        : client
            .from('media_assets')
            .select('id,object_path,mime_type,byte_size,thumbnail_data,created_at,' + column)
            .eq('slot', slot)
            .in(column, missing)
            .order('created_at', {ascending: false})
            .order('id', {ascending: false})
      const {data, error} = await query
      if (error) throw error
      if (epoch === generation) {
        const first = new Map()
        for (const row of data ?? []) {
          const id = campaignCovers ? row.id : row[column]
          if (!first.has(id)) first.set(id, campaignCovers ? (row.cover?.[0] ?? null) : row)
        }
        for (const id of missing) {
          const key = metaKey(column, id, slot)
          if (pendingMetadata.get(key) === promise)
            bounded(metadata, key, {value: first.get(id) ?? null, until: Date.now() + META_TTL}, 250)
        }
      }
    })()
    for (const id of missing) pendingMetadata.set(metaKey(column, id, slot), promise)
    void promise
      .finally(() => {
        for (const id of missing)
          if (pendingMetadata.get(metaKey(column, id, slot)) === promise)
            pendingMetadata.delete(metaKey(column, id, slot))
      })
      .catch(() => {})
  }
  await Promise.all(unique.map(id => pendingMetadata.get(metaKey(column, id, slot))).filter(Boolean))
  return Object.fromEntries(unique.map(id => [id, peekLatestAsset(userId, column, id, slot) ?? null]))
}

export async function assetsById(client, userId, ids, {thumbnail = true} = {}) {
  if (!ensureScope(userId)) return {}
  const unique = [...new Set(ids.filter(Boolean))]
  const peek = id => peekAssetById(userId, id, {thumbnail})
  const findPending = id =>
    pendingMetadata.get(assetKey(id)) ?? (!thumbnail && pendingMetadata.get(assetKey(id, false)))
  const missing = unique.filter(id => peek(id) === undefined && !findPending(id))
  if (missing.length) {
    const epoch = generation
    const key = id => assetKey(id, thumbnail)
    const fields = 'id,object_path,mime_type,byte_size' + (thumbnail ? ',thumbnail_data' : '')
    const promise = (async () => {
      const {data, error} = await client.from('media_assets').select(fields).in('id', missing)
      if (error) throw error
      if (epoch === generation) {
        const byId = new Map((data ?? []).map(asset => [asset.id, asset]))
        for (const id of missing) {
          const entry = key(id)
          if (pendingMetadata.get(entry) === promise)
            bounded(metadata, entry, {value: byId.get(id) ?? null, until: Date.now() + META_TTL}, 250)
        }
      }
    })()
    for (const id of missing) pendingMetadata.set(key(id), promise)
    void promise
      .finally(() => {
        for (const id of missing) if (pendingMetadata.get(key(id)) === promise) pendingMetadata.delete(key(id))
      })
      .catch(() => {})
  }
  await Promise.all(unique.map(findPending).filter(Boolean))
  return Object.fromEntries(unique.map(id => [id, peek(id) ?? null]))
}

const signedKey = (user, context, asset, version) =>
  JSON.stringify([user, context, asset.id, asset.object_path, version ?? ''])
const variantKey = (asset, variant) => JSON.stringify([asset.id, asset.object_path, variant])
export function imageThumbnail(asset, variant) {
  if (!asset || variant === 'full' || !asset.thumbnail_data) return ''
  const failed = valid(failedTransforms, variantKey(asset, variant))
  if (failed?.value === asset.thumbnail_data) return ''
  return asset.thumbnail_data.length <= 90000 && /^[A-Za-z0-9+/]+={0,2}$/.test(asset.thumbnail_data)
    ? 'data:image/webp;base64,' + asset.thumbnail_data
    : ''
}
export function peekSignedImage(userId, asset, variant = 'full') {
  if (!ensureScope(userId) || !asset) return ''
  return imageThumbnail(asset, variant) || valid(signed, signedKey(userId, '', asset))?.url || ''
}
export async function signedImage(client, userId, asset, variant = 'full', context = '', version) {
  if (!ensureScope(userId) || !asset) return ''
  const thumbnail = imageThumbnail(asset, variant)
  if (thumbnail) return thumbnail
  const key = signedKey(userId, context, asset, version),
    cached = valid(signed, key)
  if (cached) return cached.url
  if (pendingSigned.has(key)) return pendingSigned.get(key)
  const epoch = generation
  const promise = (async () => {
    const {data, error} = await client.storage.from('mesa-images').createSignedUrl(asset.object_path, 120)
    if (epoch !== generation || pendingSigned.get(key) !== promise) return ''
    if (error) throw error
    if (data?.signedUrl) bounded(signed, key, {url: data.signedUrl, until: Date.now() + SIGNED_TTL}, 120)
    return data?.signedUrl ?? ''
  })()
  pendingSigned.set(key, promise)
  try {
    return await promise
  } finally {
    if (pendingSigned.get(key) === promise) pendingSigned.delete(key)
  }
}
export function renewSignedImage(client, userId, asset, failedUrl, context = '') {
  if (!ensureScope(userId) || !asset) return Promise.resolve('')
  const directKey = signedKey(userId, context, asset)
  const direct = valid(signed, directKey)
  if (direct?.url && direct.url !== failedUrl) return Promise.resolve(direct.url)
  for (const [key, value] of signed) {
    const [user, area, id, path] = JSON.parse(key)
    if (user === userId && area === context && id === asset.id && path === asset.object_path && value.url === failedUrl)
      signed.delete(key)
  }
  return signedImage(client, userId, asset, 'full', context)
}

export function acquirePrivateImage(client, user, context, asset, options = {}) {
  if (!ensureScope(user) || !client || !asset?.object_path) return Promise.resolve(null)
  const sign = version => signedImage(client, user, asset, 'full', context, version)
  if (!context) return options.cachedOnly ? Promise.resolve(null) : sign().then(url => (url ? {url} : null))
  const policy = persistentImagesEnabled()
    ? imagePersistencePolicy(user, options.role, context, asset, options.persistentScene, options.persistentMedia)
    : null
  const authorize = policy
    ? async signal => {
        if (globalThis.navigator?.onLine === false || !ensureScope(user)) return false
        persistentCounts[options.persistentScene ? 'sceneChecks' : 'mediaChecks']++
        const state = await checkPrivateImagePolicy(policy, client, asset, signal)
        if (signal.aborted || !ensureScope(user)) return false
        return state === 'unavailable' ? null : state === 'allowed'
      }
    : undefined
  return memory.acquire({
    ...options,
    user,
    context,
    asset,
    storage: client.storage.from('mesa-images'),
    sign,
    authorize,
    policyKey: policy?.key,
    sharedDiskKey: policy?.sharedDiskKey,
    diskCategory: policy ? {category: policy.category, expanded: policy.expanded, role: options.role} : undefined,
    allowDisk: () => Boolean(policy && persistentImagesEnabled() && ensureScope(user)),
    onDenied: policy
      ? () => {
          revokeDisk(user, {context, id: asset.id})
          options.onDenied?.()
        }
      : undefined,
  })
}
export function imagePersistencePolicy(user, role, context, asset, scene, media) {
  return privateImagePolicy({user, role, context, asset, scene, media, expanded: expandedPrivateImagesEnabled()})
}
export function privateImageMemoryStats() {
  return {...memory.stats(), ...persistentCounts}
}

export function acquireProtectedTokenImage(user, context, id, loadProtected, options = {}) {
  if (!ensureScope(user)) return null
  return memory.acquire({
    ...options,
    user,
    context,
    asset: {id, object_path: id},
    policyKey: 'character-variant',
    loadProtected,
  })
}

export function invalidateProtectedTokenImage(user, context, id) {
  memory.invalidate(entry => entry.user === user && entry.context === context && entry.id === id)
}

export function watchPrivateImage(user, context, id, invalidate, available) {
  const listener = {user, context, id, invalidate, available}
  imageListeners.add(listener)
  return () => imageListeners.delete(listener)
}
function invalidateMedia(matches, options) {
  for (const [key] of signed) {
    const [user, context, id] = JSON.parse(key)
    if (matches({user, context, id})) signed.delete(key)
  }
  for (const [key] of pendingSigned) {
    const [user, context, id] = JSON.parse(key)
    if (matches({user, context, id})) pendingSigned.delete(key)
  }
  memory.invalidate(matches, options)
  for (const listener of imageListeners) if (matches(listener)) listener.invalidate()
}
export function revokePrivateCampaignImages(id) {
  const context = campaignMediaScope(id)
  metadata.clear()
  pendingMetadata.clear()
  invalidateMedia(entry => entry.context === context || entry.context.startsWith(context + ':'))
  revokeDisk(scope, {campaign: context})
}
export function revokePrivateImageContext(context, id, {retainBytes = false} = {}) {
  if (!context) return
  if (id) invalidatePrivateAssetMetadata(id)
  invalidateMedia(entry => entry.context === context && (!id || entry.id === id), {retainBytes})
  if (!retainBytes && (context.includes(':scene:') || expandedPrivateImagesEnabled())) revokeDisk(scope, {context, id})
}
export function invalidatePrivateAssetMetadata(id) {
  if (!id) return
  for (const thumbnail of [true, false]) {
    const key = assetKey(id, thumbnail)
    metadata.delete(key)
    pendingMetadata.delete(key)
  }
}
export function invalidatePrivateAsset(asset, {column, id, slot} = {}) {
  invalidatePrivateAssetMetadata(asset?.id)
  if (asset?.id) {
    invalidateMedia(entry => entry.id === asset.id)
    revokeDisk(scope, {id: asset.id})
  }
  if (column && id && slot)
    for (const withCreation of [false, true]) {
      const key = metaKey(column, id, slot, withCreation)
      metadata.delete(key)
      pendingMetadata.delete(key)
    }
}
export function markImageVariantFailed(asset, variant) {
  if (asset && variant !== 'full')
    bounded(
      failedTransforms,
      variantKey(asset, variant),
      {value: asset.thumbnail_data, until: Date.now() + 300_000},
      120
    )
}
export function librarySnapshot(userId, mode) {
  if (!ensureScope(userId)) return null
  return valid(libraries, mode)?.value ?? null
}
export function saveLibrarySnapshot(userId, mode, value) {
  if (ensureScope(userId)) bounded(libraries, mode, {value, until: Date.now() + LIBRARY_TTL}, 2)
}
export function invalidateLibrarySnapshot(userId, mode) {
  if (ensureScope(userId)) libraries.delete(mode)
}
