import {createPrivateImageMemory} from './private-image-memory.js'

// Cache apenas em memória. URLs assinadas permanecem válidas por no máximo 120 s.
const metadata=new Map(),signed=new Map(),libraries=new Map(),failedTransforms=new Map(),pendingMetadata=new Map(),pendingSigned=new Map()
const imageListeners=new Set()
const limitedMemory=(globalThis.navigator?.deviceMemory??8)<=4
const memory=createPrivateImageMemory({maxBytes:(limitedMemory?24:40)*1024*1024,maxObjects:limitedMemory?80:120,onStored(entry){
 for(const listener of imageListeners){
  if(listener.user===entry.user&&listener.context===entry.context&&listener.id===entry.id)
   listener.available?.()
 }
}})
const META_TTL=60_000,SIGNED_TTL=105_000,LIBRARY_TTL=60_000
let scope='',generation=0

function bounded(map,key,value,limit){
 map.delete(key);map.set(key,value)
 while(map.size>limit)map.delete(map.keys().next().value)
}
function valid(map,key){const entry=map.get(key);if(!entry)return undefined
 if(entry.until<=Date.now()){map.delete(key);return undefined}
 bounded(map,key,entry,map===signed?120:250)
 return entry
}
export function setPrivateImageScope(next){
 if(scope===next)return
 scope=next??''
 clearPrivateImageCache()
}
export function clearPrivateImageCache(){
 generation++
 metadata.clear();signed.clear();libraries.clear();failedTransforms.clear();pendingMetadata.clear();pendingSigned.clear()
 invalidateMedia(()=>true)
}
function ensureScope(userId){if(!userId||scope!==userId)return false;return true}
const metaKey=(column,id,slot)=>`${column}:${id}:${slot}`
const assetKey=(id,thumbnail=true)=>thumbnail?'asset:'+id:'asset-full:'+id
export function peekLatestAsset(userId,column,id,slot){
 if(!ensureScope(userId))return undefined
 return valid(metadata,metaKey(column,id,slot))?.value
}
export function peekAssetById(userId,id,{thumbnail=true}={}){
 if(!ensureScope(userId))return undefined
 const rich=valid(metadata,assetKey(id))
 return (rich??(!thumbnail&&valid(metadata,assetKey(id,false))))?.value
}
export async function latestAsset(client,userId,column,id,slot){
 if(!ensureScope(userId))return null
 const key=metaKey(column,id,slot),cached=valid(metadata,key)
 if(cached)return cached.value
 const pending=pendingMetadata.get(key)
 if(pending){await pending;return peekLatestAsset(userId,column,id,slot)??null}
 const epoch=generation
 const promise=(async()=>{
  const {data,error}=await client.from('media_assets').select('id,object_path,mime_type,byte_size,thumbnail_data').eq(column,id).eq('slot',slot).order('created_at',{ascending:false}).order('id',{ascending:false}).limit(1)
  if(error)throw error
  const value=data?.[0]??null
  if(epoch===generation&&pendingMetadata.get(key)===promise)bounded(metadata,key,{value,until:Date.now()+META_TTL},250)
 })()
 pendingMetadata.set(key,promise)
 try{await promise;return peekLatestAsset(userId,column,id,slot)??null}
 finally{if(pendingMetadata.get(key)===promise)pendingMetadata.delete(key)}
}
export async function latestAssets(client,userId,column,ids,slot){
 if(!ensureScope(userId))return {}
 const unique=[...new Set(ids.filter(Boolean))],missing=unique.filter(id=>peekLatestAsset(userId,column,id,slot)===undefined&&!pendingMetadata.has(metaKey(column,id,slot)))
 if(missing.length){
  const epoch=generation
  const promise=(async()=>{
   const campaignCovers=column==='campaign_id'&&slot==='cover'
   const query=campaignCovers
    ?client.from('campaigns').select('id,cover:media_assets!media_assets_campaign_id_fkey(id,object_path,mime_type,byte_size,thumbnail_data,created_at,campaign_id)').in('id',missing)
     .eq('cover.slot','cover').order('created_at',{ascending:false,referencedTable:'cover'}).order('id',{ascending:false,referencedTable:'cover'}).limit(1,{referencedTable:'cover'})
    :client.from('media_assets').select('id,object_path,mime_type,byte_size,thumbnail_data,created_at,'+column).eq('slot',slot).in(column,missing).order('created_at',{ascending:false}).order('id',{ascending:false})
   const {data,error}=await query
   if(error)throw error
   if(epoch===generation){const first=new Map()
    for(const row of data??[]){
     const id=campaignCovers?row.id:row[column]
     if(!first.has(id))first.set(id,campaignCovers?row.cover?.[0]??null:row)
    }
    for(const id of missing){const key=metaKey(column,id,slot);if(pendingMetadata.get(key)===promise)bounded(metadata,key,{value:first.get(id)??null,until:Date.now()+META_TTL},250)}}
  })()
  for(const id of missing)pendingMetadata.set(metaKey(column,id,slot),promise)
  void promise.finally(()=>{for(const id of missing)if(pendingMetadata.get(metaKey(column,id,slot))===promise)pendingMetadata.delete(metaKey(column,id,slot))}).catch(()=>{})
 }
 await Promise.all(unique.map(id=>pendingMetadata.get(metaKey(column,id,slot))).filter(Boolean))
 return Object.fromEntries(unique.map(id=>[id,peekLatestAsset(userId,column,id,slot)??null]))
}

export async function assetsById(client,userId,ids,{thumbnail=true}={}){
 if(!ensureScope(userId))return {}
 const unique=[...new Set(ids.filter(Boolean))]
 const peek=id=>peekAssetById(userId,id,{thumbnail})
 const findPending=id=>pendingMetadata.get(assetKey(id))??(!thumbnail&&pendingMetadata.get(assetKey(id,false)))
 const missing=unique.filter(id=>peek(id)===undefined&&!findPending(id))
 if(missing.length){
  const epoch=generation
  const key=id=>assetKey(id,thumbnail)
  const fields='id,object_path,mime_type,byte_size'+(thumbnail?',thumbnail_data':'')
  const promise=(async()=>{const {data,error}=await client.from('media_assets').select(fields).in('id',missing)
   if(error)throw error
   if(epoch===generation){const byId=new Map((data??[]).map(asset=>[asset.id,asset]))
    for(const id of missing){const entry=key(id);if(pendingMetadata.get(entry)===promise)bounded(metadata,entry,{value:byId.get(id)??null,until:Date.now()+META_TTL},250)}}
  })()
  for(const id of missing)pendingMetadata.set(key(id),promise)
  void promise.finally(()=>{for(const id of missing)if(pendingMetadata.get(key(id))===promise)pendingMetadata.delete(key(id))}).catch(()=>{})
 }
 await Promise.all(unique.map(findPending).filter(Boolean))
 return Object.fromEntries(unique.map(id=>[id,peek(id)??null]))
}

const signedKey=(user,context,asset,version)=>JSON.stringify([user,context,asset.id,asset.object_path,version??''])
const variantKey=(asset,variant)=>JSON.stringify([asset.id,asset.object_path,variant])
export function imageThumbnail(asset,variant){
 if(!asset||variant==='full'||!asset.thumbnail_data)return ''
 const failed=valid(failedTransforms,variantKey(asset,variant))
 if(failed?.value===asset.thumbnail_data)return ''
 return asset.thumbnail_data.length<=90000&&/^[A-Za-z0-9+/]+={0,2}$/.test(asset.thumbnail_data)
  ?'data:image/webp;base64,'+asset.thumbnail_data:''
}
export function peekSignedImage(userId,asset,variant='full'){
 if(!ensureScope(userId)||!asset)return ''
 return imageThumbnail(asset,variant)||valid(signed,signedKey(userId,'',asset))?.url||''
}
export async function signedImage(client,userId,asset,variant='full',context='',version){
 if(!ensureScope(userId)||!asset)return ''
 const thumbnail=imageThumbnail(asset,variant)
 if(thumbnail)return thumbnail
 const key=signedKey(userId,context,asset,version),cached=valid(signed,key)
 if(cached)return cached.url
 if(pendingSigned.has(key))return pendingSigned.get(key)
 const epoch=generation
 const promise=(async()=>{
  const {data,error}=await client.storage.from('mesa-images').createSignedUrl(asset.object_path,120)
  if(epoch!==generation||pendingSigned.get(key)!==promise)return ''
  if(error)throw error
  if(data?.signedUrl)bounded(signed,key,{url:data.signedUrl,until:Date.now()+SIGNED_TTL},120)
  return data?.signedUrl??''
 })()
 pendingSigned.set(key,promise)
 try{return await promise}
 finally{if(pendingSigned.get(key)===promise)pendingSigned.delete(key)}
}
export function renewSignedImage(client,userId,asset,failedUrl,context=''){
 if(!ensureScope(userId)||!asset)return Promise.resolve('')
 const directKey=signedKey(userId,context,asset)
 const direct=valid(signed,directKey)
 if(direct?.url&&direct.url!==failedUrl)return Promise.resolve(direct.url)
 for(const [key,value] of signed){
  const [user,area,id,path]=JSON.parse(key)
  if(user===userId&&area===context&&id===asset.id&&path===asset.object_path&&value.url===failedUrl)signed.delete(key)
 }
 return signedImage(client,userId,asset,'full',context)
}

export function acquirePrivateImage(client,user,context,asset,options={}){
 if(!ensureScope(user)||!client||!asset?.object_path)return Promise.resolve(null)
 const sign=version=>signedImage(client,user,asset,'full',context,version)
 if(!context)return options.cachedOnly?Promise.resolve(null):sign().then(url=>url?{url}:null)
 return memory.acquire({...options,user,context,asset,storage:client.storage.from('mesa-images'),sign})
}
export function privateImageMemoryStats(){return memory.stats()}

export function watchPrivateImage(user,context,id,invalidate,available){
 const listener={user,context,id,invalidate,available}
 imageListeners.add(listener)
 return ()=>imageListeners.delete(listener)
}
function invalidateMedia(matches,options){
 for(const [key] of signed){
  const [user,context,id]=JSON.parse(key)
  if(matches({user,context,id}))signed.delete(key)
 }
 for(const [key] of pendingSigned){
  const [user,context,id]=JSON.parse(key)
  if(matches({user,context,id}))pendingSigned.delete(key)
 }
 memory.invalidate(matches,options)
 for(const listener of imageListeners)if(matches(listener))listener.invalidate()
}
export const campaignMediaScope=(id,area='')=>area?'campaign:'+id+':'+area:'campaign:'+id
export function revokePrivateCampaignImages(id){
 const context=campaignMediaScope(id)
 metadata.clear();pendingMetadata.clear()
 invalidateMedia(entry=>entry.context===context||entry.context.startsWith(context+':'))
}
export function revokePrivateImageContext(context,id,{retainBytes=false}={}){
 if(!context)return
 if(id)invalidatePrivateAssetMetadata(id)
 invalidateMedia(entry=>entry.context===context&&(!id||entry.id===id),{retainBytes})
}
export function invalidatePrivateAssetMetadata(id){
 if(!id)return
 for(const thumbnail of [true,false]){
  const key=assetKey(id,thumbnail)
  metadata.delete(key);pendingMetadata.delete(key)
 }
}
export function invalidatePrivateAsset(asset,{column,id,slot}={}){
 invalidatePrivateAssetMetadata(asset?.id)
 if(asset?.id)invalidateMedia(entry=>entry.id===asset.id)
 if(column&&id&&slot){metadata.delete(metaKey(column,id,slot));pendingMetadata.delete(metaKey(column,id,slot))}
}
export function markImageVariantFailed(asset,variant){
 if(asset&&variant!=='full')bounded(failedTransforms,variantKey(asset,variant),{value:asset.thumbnail_data,until:Date.now()+300_000},120)
}
export function librarySnapshot(userId,mode){if(!ensureScope(userId))return null;return valid(libraries,mode)?.value??null}
export function saveLibrarySnapshot(userId,mode,value){if(ensureScope(userId))bounded(libraries,mode,{value,until:Date.now()+LIBRARY_TTL},2)}
export function invalidateLibrarySnapshot(userId,mode){if(ensureScope(userId))libraries.delete(mode)}
