import {createCharacterRepository} from './character-repository.js'
import {cacheKey,cacheTime,currentQueryIdentity,guardedQuery,queryClient,revisionedQuery} from './query-cache.js'

const value=async query=>{const {data,error}=await query;if(error)throw error;return data}
const abort=(query,signal)=>typeof query.abortSignal==='function'?query.abortSignal(signal):query

export const sheetQuery=(client,scope,table,id)=>revisionedQuery(scope,cacheKey.sheet(scope,table,id),cacheTime.sheet,
 signal=>createCharacterRepository(client).load(table,id,signal))

export const campaignQuery=(client,scope,id)=>revisionedQuery(scope,cacheKey.campaign(scope,id),cacheTime.campaign,
 signal=>value(abort(client.from('campaigns').select('*').eq('id',id).single(),signal)))

export const contentModelsQuery=(client,scope,campaignId)=>({
 queryKey:cacheKey.models(scope,campaignId),staleTime:cacheTime.models,
 queryFn:guardedQuery(scope,({signal})=>{
  let request=client.from('creations').select('id,document').order('created_at')
  request=campaignId?request.eq('campaign_id',campaignId):request.is('campaign_id',null)
  return value(abort(request,signal))
 })
})

export function libraryQuery(client,scope,userId,mode){
 return {queryKey:cacheKey.library(scope,mode),staleTime:cacheTime.library,queryFn:guardedQuery(scope,async({signal})=>{
  if(mode==='jogador'){
   const [received,joined]=await Promise.all([
    value(abort(client.from('characters').select('*').eq('owner_id',userId).order('created_at',{ascending:false}),signal)),
    value(abort(client.from('campaign_members').select('campaign_id, campaigns(id, name, description, rule_pack, status, created_at)').eq('user_id',userId),signal))
   ])
   const currentLibrary=queryClient.getQueryData(cacheKey.library(scope,mode))
   const characters=received.map(row=>{
    const individual=queryClient.getQueryData(cacheKey.sheet(scope,'characters',row.id))
    const listed=currentLibrary?.characters?.find(item=>item.id===row.id)
    return [individual,listed].reduce((latest,item)=>item&&Number(item.revision)>Number(latest.revision)?item:latest,row)
   })
   if(scope===currentQueryIdentity())for(const row of characters)queryClient.setQueryData(cacheKey.sheet(scope,'characters',row.id),old=>
    old&&Number(old.revision)>Number(row.revision)?old:row)
   return {characters,joined}
  }
  const received=await value(abort(client.from('campaigns').select('*').eq('owner_id',userId).order('created_at',{ascending:false}),signal))
  const currentLibrary=queryClient.getQueryData(cacheKey.library(scope,mode))
  const campaigns=received.map(row=>{
   const individual=queryClient.getQueryData(cacheKey.campaign(scope,row.id))
   const listed=currentLibrary?.campaigns?.find(item=>item.id===row.id)
   return [individual,listed].reduce((latest,item)=>item&&Number(item.revision)>Number(latest.revision)?item:latest,row)
  })
  if(scope===currentQueryIdentity())for(const row of campaigns)queryClient.setQueryData(cacheKey.campaign(scope,row.id),old=>
   old&&Number(old.revision)>Number(row.revision)?old:row)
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
