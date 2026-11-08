const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const digest=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('')
const missing=e=>String(e?.statusCode??e?.status??'')==='404'||e?.code==='NoSuchKey'||/object not found/i.test(e?.message??'')

export function createCampaignDeletionHandler({admin,allowedOrigins=[]}){
 return async function handle(req){
  const origin=req.headers.get('origin')
  const headers={'Content-Type':'application/json','Cache-Control':'no-store','Vary':'Origin',
   'Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info',
   'Access-Control-Allow-Methods':'POST, OPTIONS'}
  if(origin&&allowedOrigins.includes(origin))headers['Access-Control-Allow-Origin']=origin
  const reply=(status,data)=>new Response(JSON.stringify(data),{status,headers})
  if(origin&&!allowedOrigins.includes(origin))return reply(403,{error:'Origem não autorizada.'})
  if(req.method==='OPTIONS')return new Response(null,{status:204,headers})
  if(req.method!=='POST')return reply(405,{error:'Método inválido.'})
  try{
   const token=req.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1]
   if(!token)return reply(401,{error:'Sessão necessária.'})
   const {data:auth,error:authError}=await admin.auth.getUser(token)
   if(authError||!auth?.user)return reply(401,{error:'Sessão inválida.'})
   const actor=auth.user.id
   const {data:account,error:accountError}=await admin.from('managed_accounts').select('role,active,must_change_password').eq('user_id',actor).single()
   if(accountError||!account?.active||account.must_change_password||!['master','admin'].includes(account.role))
    return reply(403,{error:'Somente um mestre ativo pode excluir a campanha.'})
   const raw=await req.text()
   if(raw.length>1024)return reply(400,{error:'Pedido muito grande.'})
   let body
   try{body=JSON.parse(raw)}catch{return reply(400,{error:'JSON inválido.'})}
   const allowed=new Set(['mode','campaign_id','name','revision','command_id'])
   if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).some(k=>!allowed.has(k))
    ||!['pending','status','start','continue','cancel'].includes(body.mode)
    ||(body.mode!=='pending'&&(typeof body.campaign_id!=='string'||!uuid.test(body.campaign_id))))
    return reply(400,{error:'Pedido inválido.'})
   if(body.mode==='pending'){
    const {data,error}=await admin.from('campaign_deletion_jobs').select('campaign_id,campaign_name,status').eq('owner_id',actor).in('status',['copying','aborting','cleanup'])
    if(error)throw error
    return reply(200,{pending:data??[]})
   }
   const call=async(name,args)=>{const {data,error}=await admin.rpc(name,args);if(error)throw error;return data}
   const getJob=async()=>{const {data,error}=await admin.from('campaign_deletion_jobs').select('*').eq('campaign_id',body.campaign_id).maybeSingle();if(error)throw error;return data}
   let job=await getJob()
   if(job&&job.owner_id!==actor)return reply(403,{error:'Campanha indisponível.'})
   if(body.mode==='start'){
    if(typeof body.name!=='string'||body.name.length>90||!Number.isSafeInteger(body.revision)||body.revision<1
     ||typeof body.command_id!=='string'||!uuid.test(body.command_id))return reply(400,{error:'Confirmação inválida.'})
    job=await call('begin_campaign_deletion',{p_actor:actor,p_campaign:body.campaign_id,p_name:body.name,p_revision:body.revision,p_command:body.command_id})
   }
   if(!job){
    if(body.mode!=='status')return reply(404,{error:'Exclusão não iniciada.'})
    const {data:campaign,error}=await admin.from('campaigns').select('id,owner_id,name,revision').eq('id',body.campaign_id).maybeSingle()
    if(error)throw error
    if(!campaign||campaign.owner_id!==actor)return reply(404,{error:'Campanha indisponível.'})
    return reply(200,{status:'ready',campaign})
   }
   const storage=admin.storage.from('mesa-images')
   if(body.mode==='cancel'&&job.status==='copying')job=await call('abort_campaign_deletion',{p_actor:actor,p_job:job.id})
   if(body.mode==='continue'||body.mode==='cancel'){
    if(job.status==='copying'){
     const lease=crypto.randomUUID()
     const file=await call('claim_campaign_file_copy',{p_actor:actor,p_job:job.id,p_lease:lease})
     if(file){
      try{
       const source=await storage.download(file.source_path)
       if(source.error)throw new Error(`Imagem de origem indisponível: ${source.error.message}`)
       const bytes=await source.data.arrayBuffer()
       if(bytes.byteLength!==file.byte_size)throw new Error('Tamanho da imagem de origem mudou; operação interrompida.')
       const sourceHash=await digest(bytes)
       const uploaded=await storage.upload(file.target_path,new Blob([bytes],{type:file.mime_type}),{contentType:file.mime_type,upsert:false})
       if(uploaded.error){
        const existing=await storage.download(file.target_path)
        if(existing.error)throw new Error(`Cópia da imagem falhou: ${uploaded.error.message}`)
       }
       const target=await storage.download(file.target_path)
       if(target.error||await digest(await target.data.arrayBuffer())!==sourceHash)throw new Error('Cópia da imagem não pôde ser verificada.')
       await call('mark_campaign_file_copied',{p_actor:actor,p_job:job.id,p_file:file.id,p_lease:lease,p_sha256:sourceHash})
      }catch(e){
       try{await call('release_campaign_file_copy',{p_actor:actor,p_job:job.id,p_lease:lease})}catch{/* a reserva expira e a cópia pode ser retomada */}
       throw e
      }
      return reply(200,{status:'copying',preserved_count:job.preserved_count,file_count:job.file_count,step:'file_copied'})
     }
     job=await call('finalize_campaign_deletion',{p_actor:actor,p_job:job.id})
    }
    if(job.status==='aborting'){
     const {data:file,error}=await admin.from('campaign_deletion_files').select('*').eq('job_id',job.id).not('target_asset_id','is',null).is('deleted_at',null).order('id').limit(1).maybeSingle()
     if(error)throw error
     if(file){
      const removed=await storage.remove([file.target_path]);if(removed.error)throw removed.error
      const check=await storage.download(file.target_path)
      if(!check.error||!missing(check.error))throw new Error('Remoção da cópia não confirmada.')
      await call('mark_campaign_copy_removed',{p_actor:actor,p_job:job.id,p_file:file.id})
      return reply(200,{status:'aborting',step:'copy_removed'})
     }
     await call('complete_campaign_deletion_abort',{p_actor:actor,p_job:job.id})
     return reply(200,{status:'ready',step:'aborted'})
    }
    if(job.status==='cleanup'){
     const {data:file,error}=await admin.from('campaign_deletion_files').select('*').eq('job_id',job.id).is('target_asset_id',null).is('deleted_at',null).order('id').limit(1).maybeSingle()
     if(error)throw error
     if(file){
      const removed=await storage.remove([file.source_path]);if(removed.error)throw removed.error
      const check=await storage.download(file.source_path)
      if(!check.error||!missing(check.error))throw new Error('Remoção da imagem original não confirmada.')
      await call('mark_campaign_file_removed',{p_actor:actor,p_job:job.id,p_file:file.id})
      return reply(200,{status:'cleanup',preserved_count:job.preserved_count,file_count:job.file_count,step:'file_removed'})
     }
     job=await call('complete_campaign_deletion',{p_actor:actor,p_job:job.id})
    }
   }
   return reply(200,{status:job.status,preserved_count:job.preserved_count,file_count:job.file_count,campaign_name:job.campaign_name})
  }catch(e){
   const message=String(e?.message??e)
   const conflict=/changed|conflict|alterad|revision/i.test(message)
   return reply(conflict?409:500,{error:message})
  }
 }
}
