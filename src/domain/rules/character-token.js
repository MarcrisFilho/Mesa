const normalize = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()

export function isDown(sheet) {
 return (sheet?.conditions ?? []).some((condition,index) =>
  sheet.modules?.[`condition_${index}`]?.active !== false &&
  /\b(caido|morrendo)\b/.test(normalize(`${condition?.id ?? ''} ${condition?.label ?? ''}`)))
}

export function tokenVariant(sheet) {
 if (isDown(sheet)) return 'down'
 return sheet?.modules?.token_state_v1?.in_combat === true ? 'armed' : 'normal'
}

export function tokenImageId(sheet, fallback = null) {
 const images = sheet?.modules?.token_state_v1 ?? {}
 const normal = images.normal_asset_id || fallback
 const variant = tokenVariant(sheet)
 return variant === 'normal' ? normal : images[`${variant}_asset_id`] || normal
}

export function isAssetId(value) {
 return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
}
