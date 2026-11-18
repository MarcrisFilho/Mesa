const normalize = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()

export function isDown(sheet) {
 const resource=sheet?.resources??{}
 return (resource.pv?.current!=null&&Number(resource.pv.current)<=0) ||
  (resource.sanidade?.current!=null&&Number(resource.sanidade.current)<=0) ||
  (sheet?.conditions ?? []).some((condition,index) =>
   sheet.modules?.[`condition_${index}`]?.active !== false &&
   /\b(caido|morrendo)\b/.test(normalize(`${condition?.id ?? ''} ${condition?.label ?? ''}`)))
}

export function tokenGallery(sheet) {
 const state=sheet?.modules?.token_state_v1??{}
 if(Array.isArray(state.gallery))return state.gallery.filter(item=>item&&typeof item.id==='string'&&typeof item.name==='string'&&isAssetId(item.asset_id))
 return [['normal','Normal'],['armed','Combate / Armado']].flatMap(([key,name])=>isAssetId(state[`${key}_asset_id`])?[{id:key,name,asset_id:state[`${key}_asset_id`]}]:[])
}

export function tokenDefaultId(sheet) {
 const state=sheet?.modules?.token_state_v1??{},gallery=tokenGallery(sheet)
 return gallery.some(item=>item.id===state.default_id)?state.default_id:gallery[0]?.id??null
}

export function tokenVariant(sheet) { return isDown(sheet)?'down':!Array.isArray(sheet?.modules?.token_state_v1?.gallery)&&sheet?.modules?.token_state_v1?.in_combat===true?'armed':'normal' }

export function tokenImageId(sheet, fallback = null) {
 const state=sheet?.modules?.token_state_v1??{}
 if(!Array.isArray(state.gallery)){
  const normal=state.normal_asset_id||fallback
  const variant=tokenVariant(sheet)
  return variant==='normal'?normal:state[`${variant}_asset_id`]||normal
 }
 const gallery=tokenGallery(sheet)
 const chosen=gallery.find(item=>item.id===(state.active_id??tokenDefaultId(sheet)))??gallery.find(item=>item.id===tokenDefaultId(sheet))
 return isDown(sheet)?state.down_asset_id||chosen?.asset_id||fallback:chosen?.asset_id||fallback
}

export function isAssetId(value) {
 return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
}
