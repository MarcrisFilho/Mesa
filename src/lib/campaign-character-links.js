export async function hydrateCampaignCharacters(client,links) {
 const live=links.filter(row=>row.kind==='player_character'&&row.link_state==='live'&&row.source_character_id)
 if(!live.length)return links
 const ids=[...new Set(live.map(row=>row.source_character_id))]
 const {data,error}=await client.from('characters').select('id,owner_id,name,concept,sheet_data,revision').in('id',ids)
 if(error)throw error
 const originals=new Map((data??[]).map(row=>[row.id,row]))
 return links.map(link=>{
  if(link.link_state!=='live')return link
  const original=originals.get(link.source_character_id)
  return original&&original.owner_id===link.owner_id
   ?{...link,name:original.name,sheet_data:original.sheet_data,revision:original.revision}
   :{...link,link_error:'Ficha original indisponível'}
 })
}
export function patchCampaignTeamVitals(rows,status){
 if(!rows)return rows
 let changed=false
 const next=rows.map(item=>{
  if(item.id!==status.link_id||!item.sheet_data?.resources
   ||item.team_status_updated_at&&item.team_status_updated_at>=status.updated_at)return item
  const resources={...item.sheet_data.resources}
  for(const [key,column] of [['pv','pv_current'],['pe','pe_current'],['sanidade','san_current']])
   if(resources[key]&&Object.hasOwn(status,column))resources[key]={...resources[key],current:status[column]===null?null:Number(status[column])}
  changed=true
  return {...item,sheet_data:{...item.sheet_data,resources},team_status_updated_at:status.updated_at}
 })
 return changed?next:rows
}
export function mergeCampaignEntityRows(rows,cached=[]){
 const previous=new Map(cached.map(row=>[row.id,row]))
 return rows.map(row=>{
  const old=previous.get(row.id)
  if(!old?.team_status_updated_at||old.team_status_updated_at<=row.updated_at||Number(old.revision)<Number(row.revision))return row
  const resources=old.sheet_data?.resources
  if(!resources)return row
  return patchCampaignTeamVitals([row],{
   link_id:row.id,updated_at:old.team_status_updated_at,
   ...Object.fromEntries([['pv','pv_current'],['pe','pe_current'],['sanidade','san_current']]
    .filter(([key])=>resources[key])
    .map(([key,column])=>[column,resources[key].current]))
  })[0]
 })
}
export function patchTeamStatusRow(rows,status){
 if(!rows)return rows
 let changed=false
 const next=rows.map(row=>{
  if(row.link_id!==status.link_id||row.updated_at&&row.updated_at>=status.updated_at)return row
  changed=true;return {...row,...status}
 })
 return changed?next:rows
}
export function mergeTeamStatusRows(rows,cached=[]){
 const previous=new Map(cached.map(row=>[row.link_id,row]))
 return rows.map(row=>{
  const old=previous.get(row.link_id)
  return old?.updated_at>row.updated_at?old:row
 })
}
