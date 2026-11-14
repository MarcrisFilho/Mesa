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
