// Convert only catalog rules with an unambiguous, persisted condition into effects.
// Both the sheet and dice-roll import collectEffectSources, so this stays domain-only.
import { ownedAbilityIds } from './official-ability-effects.js'
const normalize = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')
const PROTECTION_DEFENSE = {protecao_leve:5,protecao_pesada:10,escudo:2}

export function officialItemData(row) {
 const snapshot=row?.data?.snapshot
 const id=snapshot?.mechanics?.properties?.catalog_id
 if (!id || snapshot.origin?.id!==`official-item:${id}`) return null
 try {
  const data=JSON.parse(snapshot.mechanics.extensions?.catalog_json??'null')
  return data?.id===id?data:null
 } catch { return null }
}

export function officialModificationData(model) {
 const id=model?.mechanics?.extensions?.catalog_json
 if (!id || !model.origin?.id?.startsWith('official-modification:')) return null
 try {
  const data=JSON.parse(id)
  return model.origin.id===`official-modification:${data.id}`?data:null
 } catch { return null }
}

export function chosenSkill(sheet,value) {
 const selected=normalize(value)
 if (!selected || ['luta','pontaria'].includes(selected)) return null
 const matches=(sheet.skills??[]).filter(skill=>normalize(skill.id)===selected||normalize(skill.name)===selected)
 return matches.length===1?matches[0]:null
}

const equipped = row => row?.data?.equipped===true && row.data.quantity>0
const isArmor = row => ['protecao_leve','protecao_pesada'].includes(officialItemData(row)?.id)
const reviewed = (sheet,key) => {
 if (sheet.modules?.passive_compatibility_v1?.version!==1) return null
 try { return JSON.parse(sheet.modules?.passive_compatibility_v1?.manual_decisions??'{}')[key] } catch { return null }
}

export function officialItemEffects(sheet,instances=[]) {
 const active=instances.filter(equipped)
 const armor=active.filter(isArmor)
 const validArmor=armor.length===1?armor[0]:null
 const autoDefense=sheet.modules?.combat_config?.automatic_defense===true
 const owned=ownedAbilityIds(sheet,instances)
 const output=[]
 const add=(row,catalogId,kind,key,value,{bonusType='equipment',stacking='stack'}={})=>{
  if (!Number.isFinite(value)||value===0) return
  const effectId=`item_${catalogId}_${kind}_${key}`.slice(0,80)
  output.push({instanceId:`official-item:${row.id}`,type:'item',name:row.data.snapshot.name,rules:sheet.rules,
   equipment:true,equipped:true,effect:{schema_version:1,id:effectId,
    source:{id:`official-item:${catalogId}`,version:'1',label:row.data.snapshot.name},
    target:{kind,key},operation:value<0?'subtract':'add',value:Math.abs(value),bonus_type:bonusType,
    trigger:'equipped',duration:{unit:'until_removed'},conditions:[],priority:0,stacking,active:true}})
 }
 const garments=[]
 for (const row of active) {
  const data=officialItemData(row),id=data?.id,state=row.data.state??{}
  if (!id) continue
  if ((row===validArmor || id==='escudo'&&state.in_hand===true) && autoDefense
   && reviewed(sheet,'defense:base')!=='manual'
   && (!(sheet.modules?.combat_config?.defense_adjustment??0) || reviewed(sheet,'defense:base')==='separate')) {
   add(row,id,'defense','base',PROTECTION_DEFENSE[id])
   if (id==='protecao_pesada' && owned.has('combatente_poder_tanque_de_guerra'))
    add(row,'tanque_de_guerra','defense','base',2)
   if (row===validArmor && row.data.modifications?.some(model=>officialModificationData(model)?.id==='reforcada'))
    add(row,'reforcada','defense','base',2)
  }
  if (row===validArmor && row.data.modifications?.some(model=>officialModificationData(model)?.id==='blindada'))
   add(row,'blindada','resistance','damage',5)
  if (id==='traje_hazmat') add(row,id,'resistance','quimico',10)
  if (id==='utensilio' || id==='vestimenta') {
   const skill=chosenSkill(sheet,state.choice_pericia)
   if (!skill || id==='utensilio'&&state.in_hand!==true || reviewed(sheet,`skill:${skill.id}`)==='manual'
    || (sheet.modules?.skill_adjustments?.[skill.id]??0)!==0 && reviewed(sheet,`skill:${skill.id}`)!=='separate') continue
   if (id==='vestimenta') {
    const enhanced=row.data.modifications?.some(model=>officialModificationData(model)?.id==='aprimorado')
    garments.push({row,skill,value:enhanced?5:2});continue
   }
   const enhanced=row.data.modifications?.some(model=>officialModificationData(model)?.id==='aprimorado')
   add(row,id,'skill',skill.id,enhanced?5:2)
  }
 }
 // Only two worn garments, with different skills, can grant their bonuses.
 const used=new Set()
 for (const {row,skill,value} of garments.sort((a,b)=>b.value-a.value||a.row.id.localeCompare(b.row.id))) {
  if (used.size>=2 || used.has(skill.id)) continue
  used.add(skill.id)
  add(row,'vestimenta','skill',skill.id,value)
 }
 return output
}
