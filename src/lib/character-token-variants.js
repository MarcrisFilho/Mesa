import {validateImageFile} from './portrait-storage.js'

const requests = new WeakMap(),
  subscriptions = new WeakMap()
async function result(query) {
  const {data, error} = await query
  if (error) throw error
  return data
}

export function listCharacterTokenVariants(client, user, link, character, masterPanel = false, token = null) {
  let pending = requests.get(client)
  if (!pending) {
    pending = new Map()
    requests.set(client, pending)
  }
  const key = JSON.stringify([user, link, character, masterPanel, token])
  if (!pending.has(key))
    pending.set(
      key,
      result(
        masterPanel
          ? client.rpc('list_tabletop_token_appearances', {p_link: link, p_token: token})
          : client.rpc('list_character_token_variants', {
              p_link: link || null,
              p_character: character || null,
            })
      ).finally(() => pending.delete(key))
    )
  return pending.get(key)
}

export const listTabletopMasterCharacters = (client, campaign) =>
  result(client.rpc('list_tabletop_master_characters', {p_campaign: campaign}))

export const setTabletopInstanceAppearance = (client, token, entry) =>
  result(
    client.rpc('set_tabletop_instance_appearance', {
      p_token: token,
      p_key: entry?.legacy_key ?? null,
      p_variant: entry?.id ?? null,
    })
  )

export function subscribeCharacterTokenVariants(client, user, listener) {
  let byUser = subscriptions.get(client)
  if (!byUser) {
    byUser = new Map()
    subscriptions.set(client, byUser)
  }
  let entry = byUser.get(user)
  if (!entry) {
    const listeners = new Set()
    entry = {listeners, ready: false}
    byUser.set(user, entry)
    entry.channel = client
      .channel(`mesa-appearance-${user}-${crypto.randomUUID()}`)
      .on(
        'postgres_changes',
        {event: 'INSERT', schema: 'public', table: 'character_token_notices', filter: `viewer_id=eq.${user}`},
        relay
      )
      .on(
        'postgres_changes',
        {event: 'UPDATE', schema: 'public', table: 'character_token_notices', filter: `viewer_id=eq.${user}`},
        relay
      )
      .subscribe(status => {
        if (status === 'SUBSCRIBED') {
          entry.ready = true
          for (const consume of listeners) consume(null)
        }
      })
    function relay(event) {
      for (const consume of listeners) consume(event.new?.link_id ?? null)
    }
  }
  entry.listeners.add(listener)
  if (entry.ready) listener(null)
  return () => {
    entry.listeners.delete(listener)
    if (!entry.listeners.size) {
      byUser.delete(user)
      void client.removeChannel(entry.channel)
    }
  }
}

export async function cleanupCharacterTokenFiles(client, abandon = null) {
  try {
    await client.functions.invoke('character-token-image', {body: {action: 'cleanup', abandon}})
  } catch {
    /* A fila permanece disponível para a próxima operação. */
  }
}

export async function uploadCharacterTokenVariant(client, link, entry, prepared, name) {
  const blob = prepared?.blob ?? prepared
  validateImageFile(blob, new Uint8Array(await blob.slice(0, 12).arrayBuffer()))
  let file
  try {
    file = await result(
      client.rpc('reserve_character_token_variant', {p_link: link, p_variant: entry?.id ?? null, p_name: name})
    )
    if (!file) throw Error('Não foi possível reservar o upload.')
    const uploaded = await client.storage
      .from('mesa-token-variants')
      .upload(file, blob, {contentType: blob.type, upsert: false, cacheControl: '0'})
    // A timeout after Storage committed is recoverable through confirmation of the reserved object.
    if (
      uploaded.error &&
      !['0', '409', '500', '502', '503', '504'].includes(
        String(uploaded.error.statusCode ?? uploaded.error.status ?? 0)
      )
    )
      throw uploaded.error
    const confirm = () => result(client.rpc('confirm_character_token_variant', {p_link: link, p_file: file}))
    const saved = await confirm().catch(error => {
      if (!error.code || error.code.startsWith('PGRST')) return confirm()
      throw error
    })
    if (!saved) throw Error('Upload ainda não confirmado.')
    void cleanupCharacterTokenFiles(client)
    return saved
  } catch (cause) {
    void cleanupCharacterTokenFiles(client, file)
    throw cause
  }
}

export async function manageCharacterTokenVariant(client, link, entry, action, value) {
  if (entry?.legacy_key && (action === 'select' || action === 'reset')) {
    await result(
      client.rpc('choose_master_tabletop_legacy_token', {
        p_link: link,
        p_key: action === 'select' ? entry.legacy_key : null,
      })
    )
    return
  }
  if (action === 'availability' && entry?.legacy_key) {
    await result(
      client.rpc('set_character_legacy_token_availability', {p_link: link, p_key: entry.legacy_key, p_available: value})
    )
    return
  }
  await result(
    client.rpc('manage_character_token_variant', {
      p_link: link,
      p_variant: entry?.id ?? null,
      p_action: action,
      p_name: action === 'rename' ? value : null,
      p_available: action === 'availability' ? value : null,
    })
  )
  if (action === 'delete') void cleanupCharacterTokenFiles(client)
}

export function availableLegacyTokenKeys(rows) {
  return new Set((rows ?? []).filter(row => row.origin === 'sheet' && row.available).map(row => row.legacy_key))
}

export async function loadCharacterTokenImage(client, body, known, signal) {
  const {data, error, response} = await client.functions.invoke('character-token-image', {
    body: {...body, known},
    signal,
  })
  if (error) return null
  if (data?.unchanged) return {unchanged: true}
  const version = response?.headers.get('X-Mesa-Image-Version'),
    type = response?.headers.get('X-Mesa-Image-Type')
  return data instanceof Blob && version && type ? {version, blob: data.slice(0, data.size, type)} : null
}
