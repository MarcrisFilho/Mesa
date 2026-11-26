import {createClient} from '@supabase/supabase-js'
import {apiKeyFetch,backendKeys} from '../../supabase/functions/_shared/keys.js'
import {assetFields,bucket,objectPath} from './media-inventory.mjs'

export const maxImageBytes=5*1024*1024
const assetColumns=`${assetFields},thumbnail_data`
export function adminFor({maxRequests=55,maxBytes=4*1024*1024,env=process.env}={}){
 const {adminKey}=backendKeys(env)
 let url
 try{url=new URL(env.SUPABASE_URL)}catch{throw Error('Configure SUPABASE_URL no arquivo administrativo local.')}
 const local=['localhost','127.0.0.1','[::1]'].includes(url.hostname)
 if(url.username||url.password||url.search||url.hash||url.pathname!=='/'||!adminKey||
  !(local&&['http:','https:'].includes(url.protocol)||!local&&url.protocol==='https:'&&/^[a-z0-9-]+\.supabase\.co$/.test(url.hostname)))
  throw Error('Use a origem Supabase autorizada ou um servidor local e uma chave administrativa local.')
 const stats={requests:0,responseBytes:0}
 const guardedFetch=apiKeyFetch(adminKey,async(input,init)=>{
  if(stats.requests>=maxRequests||stats.responseBytes>=maxBytes)throw Error('Limite de leitura atingido.')
  const requested=new URL(input instanceof Request?input.url:input)
  if(requested.origin!==url.origin)throw Error('Destino inesperado.')
  stats.requests++
  const deadline=AbortSignal.timeout(15_000)
  const signal=init?.signal?AbortSignal.any([init.signal,deadline]):deadline
  const response=await fetch(input,{...init,redirect:'error',signal})
  if(!response.body)return response
  const metered=response.body.pipeThrough(new TransformStream({transform(chunk,controller){
   stats.responseBytes+=chunk.byteLength
   if(stats.responseBytes>maxBytes){controller.error(Error('Limite de leitura atingido.'));return}
   controller.enqueue(chunk)
  }}))
  return new Response(metered,{status:response.status,statusText:response.statusText,headers:response.headers})
 })
 const client=createClient(url.origin,adminKey,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{fetch:guardedFetch},db:{retry:false}})
 return {client,stats,origin:url.origin,local}
}

function safePath(path){if(!objectPath.test(path))throw Error('Caminho incompatível com o catálogo de mídia.');return path}

export function supabaseMediaAdapter(client){
 const storage=client.storage.from(bucket)
 return {
  async assertPrivate(){
   const {data,error}=await client.storage.getBucket(bucket)
   if(error||data?.public!==false)throw Error('Não foi possível confirmar o bucket privado.')
  },
  async getAsset(id){
   const {data,error}=await client.from('media_assets').select(assetColumns).eq('id',id).maybeSingle()
   if(error||!data)throw Error('Não foi possível confirmar o registro da mídia.')
   return data
  },
  async read(path,{missing=false}={}){
   safePath(path)
   if(missing){
    // O SDK devolve false com o erro NoSuchKey e lança nas outras falhas.
    let data
    try{({data}=await storage.exists(path))}catch{throw Error('Não foi possível conferir o caminho de destino.')}
    if(data===false)return null
    if(data!==true)throw Error('Não foi possível conferir o caminho de destino.')
   }
   const {data,error}=await storage.download(path)
   if(error||!data||data.size>maxImageBytes)throw Error('Objeto indisponível ou acima de 5 MiB.')
   return Buffer.from(await data.arrayBuffer())
  },
  async upload(path,bytes){
   const {error}=await storage.upload(safePath(path),bytes,{contentType:'image/webp',upsert:false,cacheControl:'3600'})
   if(error)throw Error('Envio não confirmado. Retome para verificar se o destino já existe.')
  },
  async compareAndSet(before,patch,destination){
   if(destination){
    const {data,error}=await client.rpc('replace_media_asset_file_v1',{
     p_expected:before,p_destination:safePath(destination),p_mime:patch.mime_type,p_bytes:patch.byte_size
    }).single()
    if(error?.code==='PGRST202')throw Error('RPC de manutenção indisponível. Verifique a migração 20261206120000.')
    if(error||!data)throw Error('RPC não confirmou a atualização do catálogo'+
     (/^[A-Z0-9]{5,8}$/.test(error?.code??'')?` (${error.code})`:'')+'. Consulte status antes de retomar.')
    return data
   }
   let request=client.from('media_assets').update(patch)
   for(const key of Object.keys(before))request=before[key]===null?request.is(key,null):request.eq(key,before[key])
   const {data,error}=await request.select(assetColumns).maybeSingle()
   if(error||!data)throw Error('Atualização não confirmada. Retome para verificar o estado do catálogo.')
   return data
  }
 }
}
