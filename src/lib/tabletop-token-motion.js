const near = (a, b) => Math.abs(Number(a) - Number(b)) < 0.00001
const clamp = (value, min, max) => Math.max(min, Math.min(max, value))
export const clampTokenSize = value => clamp(value, 0.4, 3)
export const normalizeRotation = value => ((value % 360) + 360) % 360
export const isTokenDrag = (dx, dy) => Math.hypot(dx, dy) >= 5

// Quanto dura o deslize de um token movido por outra pessoa. Distâncias de 0 a 1 do mapa.
export const slideTime = (from, to) => Math.round(Math.min(900, 250 + 1500 * Math.hypot(to.x - from.x, to.y - from.y)))
export const reducedMotion = () => Boolean(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches)

export function tokenTransform(token) {
  return {
    x: Number(token.x),
    y: Number(token.y),
    size: Number(token.size),
    rotation: Number(token.rotation ?? 0),
    flipped: Boolean(token.flipped),
  }
}

export function tabletopTokenAppearance(token, teamMember) {
  const down = Boolean(token.campaign_character_id && (token.automatic_down ?? teamMember?.down))
  return {
    assetId:
      token.manual_image_asset_id ??
      (down || teamMember
        ? (token.automatic_image_asset_id ?? token.image_asset_id)
        : (token.image_asset_id ?? token.automatic_image_asset_id)),
    state: down ? 'down' : token.visual_state,
  }
}

export const tabletopVariantFile = token =>
  token.manual_variant_image_key ?? (token.manual_image_asset_id ? null : token.variant_image_key)

export function tokenGesturePatch(gesture, clientX, clientY) {
  const {mode, startX, startY, origin, bounds, zoom, base, corner} = gesture
  const dx = clientX - startX,
    dy = clientY - startY
  if (mode === 'move')
    return {x: clamp(origin.x + dx / bounds.width, 0, 1), y: clamp(origin.y + dy / bounds.height, 0, 1)}
  if (mode === 'resize') return {size: clampTokenSize(origin.size + (corner[0] * dx + corner[1] * dy) / (zoom * base))}
  const centerX = bounds.left + origin.x * bounds.width,
    centerY = bounds.top + origin.y * bounds.height
  if (Math.hypot(clientX - centerX, clientY - centerY) < 2) return gesture.patch ?? {}
  const startAngle = Math.atan2(startY - centerY, startX - centerX)
  const angle = Math.atan2(clientY - centerY, clientX - centerX)
  return {rotation: normalizeRotation(origin.rotation + ((angle - startAngle) * 180) / Math.PI)}
}

export function sameTokenTransform(row, origin, fields) {
  const current = tokenTransform(row)
  return fields.every(key => (key === 'flipped' ? current[key] === origin[key] : near(current[key], origin[key])))
}

async function persistTransform(client, token, origin, patch, send) {
  const matches = latest =>
    (!token.scene_id || latest.scene_id === token.scene_id) && sameTokenTransform(latest, origin, Object.keys(patch))
  const read = async () => {
    const {data, error} = await client.from('tabletop_tokens').select('*').eq('id', token.id).maybeSingle()
    if (error) throw error
    if (!data) throw new Error('Token indisponível')
    return data
  }
  try {
    return {row: await send(token.revision), conflict: false}
  } catch (error) {
    if (!/Token revision changed/i.test(error.message ?? '')) throw error
    const latest = await read()
    if (!matches(latest)) return {row: latest, conflict: true}
    try {
      return {row: await send(latest.revision), conflict: false}
    } catch (retryError) {
      if (!/Token revision changed/i.test(retryError.message ?? '')) throw retryError
      return {row: await read(), conflict: true}
    }
  }
}

export async function persistTokenMove(client, token, origin, destination, commandId) {
  return persistTransform(client, token, origin, destination, async revision => {
    const {data, error} = await client.rpc('move_tabletop_token', {
      p_token: token.id,
      p_x: destination.x,
      p_y: destination.y,
      p_revision: revision,
      p_command: commandId,
    })
    if (error) throw error
    return data
  })
}

export async function persistTokenTransform(client, token, origin, patch) {
  return persistTransform(client, token, origin, patch, async revision => {
    const {data, error} = await client.rpc('transform_tabletop_token', {
      p_token: token.id,
      p_revision: revision,
      p_size: patch.size ?? null,
      p_rotation: patch.rotation ?? null,
      p_flipped: patch.flipped ?? null,
    })
    if (error) throw error
    return data
  })
}

export function applyTokenChange(rows, id, row) {
  const index = rows.findIndex(item => item.id === id)
  if (!row) return index < 0 ? rows : rows.filter(item => item.id !== id)
  if (index < 0) return [...rows, row]
  if (Number(rows[index].revision) >= Number(row.revision)) return rows
  const next = [...rows]
  next[index] = row
  return next
}

export function mergeTokenSnapshot(snapshot, current, changes) {
  const previous = new Map(current.map(row => [row.id, row]))
  const rows = new Map(
    snapshot.map(row => {
      const prior = previous.get(row.id)
      return [row.id, prior && Number(prior.revision) >= Number(row.revision) ? prior : row]
    })
  )
  for (const [id, row] of changes) {
    if (!row) rows.delete(id)
    else if (!rows.has(id) || Number(row.revision) > Number(rows.get(id).revision)) rows.set(id, row)
  }
  return [...rows.values()]
}
