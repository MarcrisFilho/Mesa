const DB='mesa-private-images-v1'
const stores=['records','blobs','epochs']
const MIME=new Set(['image/png','image/jpeg','image/webp'])
const request=result=>new Promise((resolve,reject)=>{
 result.onsuccess=()=>resolve(result.result)
 result.onerror=()=>reject(result.error)
})

export function privateDiskLimits(deviceMemory){
 return (deviceMemory??4)<=4?{maxBytes:40_000_000,maxObjects:80}:{maxBytes:100_000_000,maxObjects:200}
}

function browserDatabase(){try{return globalThis.indexedDB}catch{return undefined}}

export function createPrivateImagePersistence({indexedDB=browserDatabase(),subtle=globalThis.crypto?.subtle,
 maxBytes=100_000_000,maxObjects=200,clock=Date.now}={}){
 let connection
 function open(){
  if(!indexedDB||!subtle)return Promise.resolve(null)
  if(!connection)connection=new Promise((resolve,reject)=>{
   const opening=indexedDB.open(DB,1)
   let abandoned=false
   opening.onupgradeneeded=()=>{
    const db=opening.result
    db.createObjectStore('records',{keyPath:'key'}).createIndex('user','user')
    db.createObjectStore('blobs')
    db.createObjectStore('epochs')
   }
   opening.onblocked=()=>{abandoned=true;reject(Error('IndexedDB bloqueado.'))}
   opening.onerror=()=>reject(opening.error)
   opening.onsuccess=()=>{
    const db=opening.result
    if(abandoned){db.close();return}
    db.onversionchange=()=>{db.close();connection=undefined}
    resolve(db)
   }
  }).catch(()=>null)
  return connection
 }
 async function use(mode,work){
  const db=await open().catch(()=>null)
  if(!db)return null
  try{
   const tx=db.transaction(stores,mode)
   const done=new Promise((resolve,reject)=>{
    tx.oncomplete=resolve
    tx.onabort=()=>reject(tx.error)
   })
   // Keep the rejection handled if a request fails before awaiting completion.
   done.catch(()=>{})
   const [records,blobs,epochs]=stores.map(name=>tx.objectStore(name))
   let value
   try{value=await work({records,blobs,epochs})}
   catch(error){try{tx.abort()}catch{/* already closed */}throw error}
   await done
   return value
  }catch{return null}
 }
 const epoch=(store,user)=>request(store.get(user)).then(value=>value??0)
 const account=(records,user)=>request(records.index('user').getAll(user))
 const remove=(records,blobs,key)=>{records.delete(key);blobs.delete(key)}
 const digest=async blob=>Array.from(new Uint8Array(await subtle.digest('SHA-256',await blob.arrayBuffer())),
  value=>value.toString(16).padStart(2,'0')).join('')
 const compatible=(record,current)=>Boolean(record&&record.version===current.version&&
  record.bytes===current.bytes&&record.mime===current.mime&&record.etag===current.etag)
 const validBlob=(blob,current)=>Boolean(blob instanceof Blob&&MIME.has(blob.type)&&
  blob.type===current.mime&&blob.size===current.bytes&&blob.size>0&&blob.size<=maxBytes)

 function begin(user){return use('readonly',({epochs})=>epoch(epochs,user))}
 async function get(key,user,generation,current,signal){
  const result=await use('readwrite',async({records,blobs,epochs})=>{
   if(signal?.aborted||await epoch(epochs,user)!==generation)return null
   const row=await request(records.get(key))
   if(row?.user!==user)return null
   if(!compatible(row,current)){
    if(row.checkedAt<=current.checkedAt)remove(records,blobs,key)
    return null
   }
   const blob=await request(blobs.get(key))
   if(!validBlob(blob,current)){remove(records,blobs,key);return null}
   records.put({...row,usedAt:clock()})
   return {row,blob}
  })
  if(!result||signal?.aborted)return null
  const matches=await digest(result.blob).then(value=>value===result.row.digest,()=>false)
  if(!matches){
   await use('readwrite',async({records,blobs})=>{
    const currentRow=await request(records.get(key))
    if(currentRow?.digest===result.row.digest&&currentRow.version===result.row.version)remove(records,blobs,key)
   })
   return null
  }
  return await begin(user)===generation&&!signal?.aborted?result.blob:null
 }

 async function put(key,identity,generation,current,blob,signal){
  if(!validBlob(blob,current)||signal?.aborted)return false
  const hash=await digest(blob).catch(()=>null)
  if(!hash||signal?.aborted)return false
  return Boolean(await use('readwrite',async({records,blobs,epochs})=>{
   if(await epoch(epochs,identity.user)!==generation||signal?.aborted)return false
   const rows=await account(records,identity.user)
   const prior=rows.find(row=>row.key===key)
   if(signal?.aborted||prior&&!compatible(prior,current)&&prior.checkedAt>current.checkedAt)return false
   const other=rows.filter(row=>row.key!==key).sort((a,b)=>a.usedAt-b.usedAt)
   let bytes=other.reduce((sum,row)=>sum+row.bytes,0)+blob.size
   let objects=other.length+1
   for(const row of other){
    if(bytes<=maxBytes&&objects<=maxObjects)break
    remove(records,blobs,row.key);bytes-=row.bytes;objects--
   }
   const row={key,...identity,version:current.version,etag:current.etag,bytes:blob.size,mime:blob.type,
    checkedAt:current.checkedAt,usedAt:clock(),digest:hash}
   if(!compatible(prior,current)||prior.digest!==hash)blobs.put(blob,key)
   records.put(row)
   return true
  }))
 }

 function purge(user,{context,campaign,id}={}){
  if(!user)return Promise.resolve(false)
  return use('readwrite',async({records,blobs,epochs})=>{
   const next=await epoch(epochs,user)+1
   const rows=await account(records,user)
   epochs.put(next,user)
   for(const row of rows){
    if((!context||row.context===context)&&(!campaign||row.context.startsWith(campaign+':'))&&(!id||row.id===id))
     remove(records,blobs,row.key)
   }
   return true
  })
 }
 async function stats(user){
  if(!user)return null
  const rows=await use('readonly',({records})=>account(records,user))
  return rows?{bytes:rows.reduce((sum,row)=>sum+row.bytes,0),objects:rows.length,maxBytes,maxObjects}:null
 }

 return {begin,get,put,purge,stats}
}
