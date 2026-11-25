// Cache apenas em memória. URLs assinadas permanecem válidas por no máximo 120 s.
const metadata=new Map(),signed=new Map(),libraries=new Map(),failedTransforms=new Map(),pendingMetadata=new Map()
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
 scope=next??'';generation++
 metadata.clear();signed.clear();libraries.clear();failedTransforms.clear();pendingMetadata.clear()
}
export function clearPrivateImageCache(){generation++;metadata.clear();signed.clear();libraries.clear();failedTransforms.clear();pendingMetadata.clear()}
function ensureScope(userId){if(!userId||scope!==userId)return false;return true}
const metaKey=(column,id,slot)=>`${column}:${id}:${slot}`
const assetKey=id=>`asset:${id}`
export function peekLatestAsset(userId,column,id,slot){
 if(!ensureScope(userId))return undefined
 return valid(metadata,metaKey(column,id,slot))?.value
}
export function peekAssetById(userId,id){
 if(!ensureScope(userId))return undefined
 return valid(metadata,assetKey(id))?.value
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
export async function assetsById(client,userId,ids){
 if(!ensureScope(userId))return {}
 const unique=[...new Set(ids.filter(Boolean))],missing=unique.filter(id=>peekAssetById(userId,id)===undefined&&!pendingMetadata.has(assetKey(id)))
 if(missing.length){
  const epoch=generation
  const promise=(async()=>{const {data,error}=await client.from('media_assets').select('id,object_path,mime_type,byte_size,thumbnail_data').in('id',missing)
   if(error)throw error
   if(epoch===generation){const byId=new Map((data??[]).map(asset=>[asset.id,asset]))
    for(const id of missing){const key=assetKey(id);if(pendingMetadata.get(key)===promise)bounded(metadata,key,{value:byId.get(id)??null,until:Date.now()+META_TTL},250)}}
  })()
  for(const id of missing)pendingMetadata.set(assetKey(id),promise)
  void promise.finally(()=>{for(const id of missing)if(pendingMetadata.get(assetKey(id))===promise)pendingMetadata.delete(assetKey(id))}).catch(()=>{})
 }
 await Promise.all(unique.map(id=>pendingMetadata.get(assetKey(id))).filter(Boolean))
 return Object.fromEntries(unique.map(id=>[id,peekAssetById(userId,id)??null]))
}
const signedKey=(asset,variant)=>`${asset.id}:${asset.object_path}:${variant}`
const thumbnailUrl=asset=>asset?.thumbnail_data&&asset.thumbnail_data.length<=90000&&/^[A-Za-z0-9+/]+={0,2}$/.test(asset.thumbnail_data)
 ?`data:image/webp;base64,${asset.thumbnail_data}`:''
export function peekSignedImage(userId,asset,variant='full'){
 if(!ensureScope(userId)||!asset)return ''
 if(variant!=='full'&&valid(failedTransforms,signedKey(asset,variant)))return peekSignedImage(userId,asset,'full')
 if(variant!=='full'){const thumbnail=thumbnailUrl(asset);if(thumbnail)return thumbnail;return peekSignedImage(userId,asset,'full')}
 return valid(signed,signedKey(asset,variant))?.url??''
}
export async function signedImage(client,userId,asset,variant='full'){
 if(!ensureScope(userId)||!asset)return ''
 if(variant!=='full'&&valid(failedTransforms,signedKey(asset,variant)))return signedImage(client,userId,asset,'full')
 if(variant!=='full'){const thumbnail=thumbnailUrl(asset);if(thumbnail)return thumbnail;return signedImage(client,userId,asset,'full')}
 const key=signedKey(asset,variant),cached=valid(signed,key)
 if(cached)return cached.promise??cached.url
 const epoch=generation
 const promise=(async()=>{
  const {data,error}=await client.storage.from('mesa-images').createSignedUrl(asset.object_path,120)
  if(error)throw error
  if(epoch===generation&&signed.get(key)?.promise===promise)bounded(signed,key,{url:data.signedUrl,until:Date.now()+SIGNED_TTL},120)
  return epoch===generation?data.signedUrl:''
 })()
 bounded(signed,key,{promise,until:Date.now()+SIGNED_TTL},120)
 try{return await promise}catch(error){if(epoch===generation&&signed.get(key)?.promise===promise)signed.delete(key);throw error}
}
export function renewSignedImage(client,userId,asset,failedUrl){
 if(!ensureScope(userId)||!asset)return Promise.resolve('')
 const key=signedKey(asset,'full')
 if(valid(signed,key)?.url===failedUrl)signed.delete(key)
 return signedImage(client,userId,asset)
}
export function invalidatePrivateAssetMetadata(id){
 if(!id)return
 const key=assetKey(id)
 metadata.delete(key);pendingMetadata.delete(key)
}
export function invalidatePrivateAsset(asset,{column,id,slot}={}){
 invalidatePrivateAssetMetadata(asset?.id)
 if(asset?.id)for(const key of signed.keys())if(key.startsWith(asset.id+':'))signed.delete(key)
 if(column&&id&&slot){metadata.delete(metaKey(column,id,slot));pendingMetadata.delete(metaKey(column,id,slot))}
}
export function markImageVariantFailed(asset,variant){if(asset&&variant!=='full'){const key=signedKey(asset,variant);signed.delete(key);bounded(failedTransforms,key,{until:Date.now()+300_000},120)}}
export function librarySnapshot(userId,mode){if(!ensureScope(userId))return null;return valid(libraries,mode)?.value??null}
export function saveLibrarySnapshot(userId,mode,value){if(ensureScope(userId))bounded(libraries,mode,{value,until:Date.now()+LIBRARY_TTL},2)}
export function invalidateLibrarySnapshot(userId,mode){if(ensureScope(userId))libraries.delete(mode)}
