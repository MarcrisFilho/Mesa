import {createCharacterRepository} from './character-repository.js'
import {cacheKey,cacheTime,fetchCached,guardedQuery,queryClient,revisionedQuery} from './query-cache.js'
import {hydrateCampaignCharacters,mergeCampaignEntityRows} from './campaign-character-links.js'

const value=async query=>{const {data,error}=await query;if(error)throw error;return data}
const abort=(query,signal)=>typeof query.abortSignal==='function'?query.abortSignal(signal):query

export const sheetQuery=(client,scope,table,id)=>revisionedQuery(scope,cacheKey.sheet(scope,table,id),cacheTime.sheet,
 signal=>createCharacterRepository(client).load(table,id,signal))

export const campaignQuery=(client,scope,id)=>revisionedQuery(scope,cacheKey.campaign(scope,id),cacheTime.campaign,
 signal=>value(abort(client.from('campaigns').select('*').eq('id',id).single(),signal)))

export const campaignLinksQuery=(client,scope,id)=>({
 queryKey:cacheKey.campaignPart(scope,id,'links'),staleTime:cacheTime.sheet,
 queryFn:guardedQuery(scope,({signal})=>value(abort(client.from('campaign_characters').select('id,campaign_id,owner_id,kind,name,notes,sheet_data,revision,link_state,source_character_id,source_creation_id,created_at,updated_at').eq('campaign_id',id).order('created_at'),signal)))
})

export const campaignRosterSummaryQuery=(client,scope,id)=>({
 queryKey:cacheKey.campaignPart(scope,id,'roster-summary'),staleTime:cacheTime.sheet,
 queryFn:guardedQuery(scope,({signal})=>value(abort(client.from('campaign_characters').select('id,name,kind,owner_id').eq('campaign_id',id).order('created_at'),signal)))
})

export function campaignEntitiesQuery(client,scope,id,freshLinks=false){
 const key=cacheKey.campaignPart(scope,id,'entities')
 return {queryKey:key,staleTime:cacheTime.sheet,queryFn:guardedQuery(scope,async({signal})=>{
  const rows=await fetchCached(campaignLinksQuery(client,scope,id),{fresh:freshLinks})
  const hydrated=await hydrateCampaignCharacters(client,rows??[],signal)
  return mergeCampaignEntityRows(hydrated,queryClient.getQueryData(key)??[])
 })}
}

export const contentModelsQuery=(client,scope,campaignId)=>({
 queryKey:cacheKey.models(scope,campaignId),staleTime:cacheTime.models,
 queryFn:guardedQuery(scope,({signal})=>{
  let request=client.from('creations').select('id,document').order('created_at')
  request=campaignId?request.eq('campaign_id',campaignId):request.is('campaign_id',null)
  return value(abort(request,signal))
 })
})

const characterCardFields='id,name,concept,ruleset,created_at,revision,portrait_asset_id:sheet_data->modules->mesa_editor_v1->>portrait_asset_id'
const campaignCardFields='id,owner_id,name,description,rule_pack,status,created_at,revision'
export const characterCard=row=>({id:row.id,name:row.name,concept:row.concept,ruleset:row.ruleset,created_at:row.created_at,revision:row.revision,
 portrait_asset_id:row.sheet_data?.modules?.mesa_editor_v1?.portrait_asset_id??row.portrait_asset_id??null})
export const campaignCard=row=>({id:row.id,owner_id:row.owner_id,name:row.name,description:row.description,rule_pack:row.rule_pack,
 status:row.status,created_at:row.created_at,revision:row.revision})

export const pendingCampaignDeletionsQuery=(client,scope)=>({
 queryKey:cacheKey.pendingDeletions(scope),staleTime:20_000,
 queryFn:guardedQuery(scope,async({signal})=>{
  const data=await value(client.functions.invoke('campaign-deletion',{body:{mode:'pending'},signal}))
  return data?.pending??[]
 })
})

export function libraryQuery(client,scope,userId,mode){
 return {queryKey:cacheKey.library(scope,mode),staleTime:cacheTime.library,queryFn:guardedQuery(scope,async({signal})=>{
  if(mode==='jogador'){
   const [received,joined]=await Promise.all([
    value(abort(client.from('characters').select(characterCardFields).eq('owner_id',userId).order('created_at',{ascending:false}),signal)),
    value(abort(client.from('campaign_members').select('campaign_id, campaigns(id, name, description, rule_pack, status, created_at)').eq('user_id',userId),signal))
   ])
   const currentLibrary=queryClient.getQueryData(cacheKey.library(scope,mode))
   const characters=received.map(row=>{
    const individual=queryClient.getQueryData(cacheKey.sheet(scope,'characters',row.id))
    const listed=currentLibrary?.characters?.find(item=>item.id===row.id)
    return characterCard([individual,listed].reduce((latest,item)=>item&&Number(item.revision)>Number(latest.revision)?item:latest,row))
   })
   return {characters,joined}
  }
  const received=await value(abort(client.from('campaigns').select(campaignCardFields).eq('owner_id',userId).order('created_at',{ascending:false}),signal))
  const currentLibrary=queryClient.getQueryData(cacheKey.library(scope,mode))
  const campaigns=received.map(row=>{
   const individual=queryClient.getQueryData(cacheKey.campaign(scope,row.id))
   const listed=currentLibrary?.campaigns?.find(item=>item.id===row.id)
   return campaignCard([individual,listed].reduce((latest,item)=>item&&Number(item.revision)>Number(latest.revision)?item:latest,row))
  })
  return {campaigns}
 })}
}

const catalogTables={
 official_items:{table:'official_items',order:'name'},
 official_item_supplements_modification:{table:'official_item_supplements',order:'name',kind:'modification'},
 official_abilities:{table:'official_abilities',order:'name'},
 official_origins:{table:'official_origins',order:'name'},
 official_rituals:{table:'official_rituals',order:'name'}
}
export function catalogQuery(client,scope,name){
 const entry=catalogTables[name]
 if(!entry)throw new Error('Catálogo desconhecido.')
 return {queryKey:cacheKey.catalog(scope,name),staleTime:cacheTime.catalog,queryFn:guardedQuery(scope,({signal})=>{
  let request=client.from(entry.table).select('*')
  if(entry.kind)request=request.eq('kind',entry.kind)
  return value(abort(request.order(entry.order),signal))
 })}
}
