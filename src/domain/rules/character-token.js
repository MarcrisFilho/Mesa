const normalize = value =>
  String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()

export function isDown(sheet) {
  const resource = sheet?.resources ?? {}
  return (
    (resource.pv?.current != null && Number(resource.pv.current) <= 0) ||
    (resource.sanidade?.current != null && Number(resource.sanidade.current) <= 0) ||
    (sheet?.conditions ?? []).some(
      (condition, index) =>
        sheet.modules?.[`condition_${index}`]?.active !== false &&
        /\b(caido|morrendo)\b/.test(normalize(`${condition?.id ?? ''} ${condition?.label ?? ''}`))
    )
  )
}

export const legacyTokenKey = id => (id === 'normal' ? 'base' : id === 'armed' ? 'combat' : `gallery:${id}`)

export function tokenGallery(sheet, availableKeys) {
  const state = sheet?.modules?.token_state_v1 ?? {}
  const gallery = Array.isArray(state.gallery)
    ? state.gallery.filter(
        item => item && typeof item.id === 'string' && typeof item.name === 'string' && isAssetId(item.asset_id)
      )
    : [
        ['normal', 'Normal'],
        ['armed', 'Combate / Armado'],
      ].flatMap(([key, name]) =>
        isAssetId(state[`${key}_asset_id`]) ? [{id: key, name, asset_id: state[`${key}_asset_id`]}] : []
      )
  return availableKeys ? gallery.filter(item => availableKeys.has(legacyTokenKey(item.id))) : gallery
}

export function tokenDefaultId(sheet, availableKeys) {
  const state = sheet?.modules?.token_state_v1 ?? {},
    gallery = tokenGallery(sheet, availableKeys)
  return gallery.some(item => item.id === state.default_id) ? state.default_id : (gallery[0]?.id ?? null)
}

export function tokenVariant(sheet) {
  return isDown(sheet) ? 'down' : sheet?.modules?.token_state_v1?.in_combat === true ? 'armed' : 'normal'
}

export function tokenImageId(sheet, fallback = null, availableKeys) {
  const state = sheet?.modules?.token_state_v1 ?? {}
  if (availableKeys) {
    const gallery = tokenGallery(sheet, availableKeys)
    const base =
      availableKeys.has('base') && (gallery.find(item => item.id === 'normal')?.asset_id ?? state.normal_asset_id)
    const armed =
      availableKeys.has('combat') && (gallery.find(item => item.id === 'armed')?.asset_id ?? state.armed_asset_id)
    const down = availableKeys.has('down') && state.down_asset_id
    const variant = tokenVariant(sheet),
      preferred =
        gallery.find(item => item.id === (state.active_id ?? state.default_id)) ??
        gallery.find(item => item.id === state.default_id) ??
        gallery[0]
    return (
      (variant === 'down' ? down : variant === 'armed' ? armed : null) ||
      preferred?.asset_id ||
      base ||
      armed ||
      fallback
    )
  }
  if (!Array.isArray(state.gallery)) {
    const normal = state.normal_asset_id || fallback
    const variant = tokenVariant(sheet)
    return variant === 'normal' ? normal : state[`${variant}_asset_id`] || normal
  }
  const gallery = tokenGallery(sheet)
  const chosen =
    gallery.find(item => item.id === (state.active_id ?? tokenDefaultId(sheet))) ??
    gallery.find(item => item.id === tokenDefaultId(sheet))
  const variant = tokenVariant(sheet)
  const automatic =
    variant === 'down'
      ? state.down_asset_id
      : variant === 'armed'
        ? (gallery.find(item => item.id === 'armed')?.asset_id ?? state.armed_asset_id)
        : null
  return automatic || chosen?.asset_id || fallback
}

export function isAssetId(value) {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
}

// O mestre não acrescenta tokens à ficha de um jogador: usa os tokens da campanha.
// NPCs com ficha não têm esse catálogo (nem dono), então a galeria da ficha é o único caminho.
export function canAddSheetToken({editable, master, row, userId}) {
  return Boolean(editable && (!master || row.kind === 'npc' || row.owner_id === userId))
}
