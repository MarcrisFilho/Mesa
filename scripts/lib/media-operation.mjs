import {createHash} from 'node:crypto'
import {appendFile,readFile,writeFile} from 'node:fs/promises'
import {basename,join} from 'node:path'
import {assetFields,objectPath,uuid} from './media-inventory.mjs'
import {maxImageBytes} from './media-admin.mjs'

export const sha256=bytes=>createHash('sha256').update(bytes).digest('hex')
export const planDigest=plan=>sha256(JSON.stringify(plan))
const fieldNames=assetFields.split(',')
const targetNames=['character_id','campaign_character_id','campaign_id','creation_id']
const thumbLimit=64*1024
const view=row=>Object.fromEntries(fieldNames.map(name=>[name,row[name]??null]))
const same=(expected,received)=>fieldNames.every(name=>(expected[name]??null)===(received[name]??null))
const shapeAfter=plan=>({...plan.asset,object_path:plan.replacement.path,mime_type:'image/webp',byte_size:plan.replacement.bytes})

export function checkPlan(plan){
 const {asset,original,replacement,thumbnail,decoded}=plan??{}
 if(plan?.version!==1||!asset||!uuid.test(asset.id)||!uuid.test(asset.uploaded_by)||!targetNames.every(name=>asset[name]===null||uuid.test(asset[name]))
  ||targetNames.filter(name=>asset[name]).length!==1||!['private','target'].includes(asset.visibility)
  ||!['cover','scene_cover','portrait','token','image'].includes(asset.slot)||!Number.isFinite(Date.parse(asset.created_at))
  ||!objectPath.test(asset.object_path)||!Number.isSafeInteger(asset.byte_size)||asset.byte_size<1||asset.byte_size>maxImageBytes
  ||!decoded||typeof plan.hasThumbnail!=='boolean'||!Number.isInteger(decoded.width)||!Number.isInteger(decoded.height)
  ||decoded.width<1||decoded.height<1||decoded.width*decoded.height>24_000_000)throw Error('Plano ou metadado de origem inválido.')
 const ext={'image/png':'png','image/jpeg':'jpg','image/webp':'webp'}[asset.mime_type]
 if(!ext||asset.object_path!==`${asset.uploaded_by}/${asset.id}.${ext}`||original?.bytes!==asset.byte_size||original.file!==`original.${ext}`)
  throw Error('Arquivo original incompatível com o caminho gerado.')
 for(const part of [original,replacement,thumbnail].filter(Boolean))
  if(!/^[a-f0-9]{64}$/.test(part.sha256)||!Number.isSafeInteger(part.bytes)||part.bytes<1||part.bytes>maxImageBytes||basename(part.file)!==part.file)
   throw Error('Manifesto de integridade inválido.')
 if(replacement&&(ext==='webp'||replacement.file!=='optimized.webp'||replacement.path!==`${asset.uploaded_by}/${asset.id}.webp`
  ||replacement.bytes>original.bytes-Math.max(plan.category==='map'?16*1024:8*1024,original.bytes*.15)))throw Error('Substituição incompatível com um caminho novo.')
 if(thumbnail&&(plan.hasThumbnail||thumbnail.file!=='thumbnail.webp'||thumbnail.bytes>thumbLimit))throw Error('Miniatura incompatível com o limite ou com a origem.')
 return plan
}

async function readProof(folder,part){
 const file=await readFile(join(folder,part.file))
 if(file.byteLength!==part.bytes||sha256(file)!==part.sha256)throw Error('Hash divergente no acervo local do plano.')
 return file
}
const matchesProof=(bytes,proof)=>Boolean(bytes&&bytes.length===proof.bytes&&sha256(bytes)===proof.sha256)
const completedFile=(folder)=>join(folder,'metadata-original.json')

async function ensureBackup(folder,row){
 const file=completedFile(folder),formatted=JSON.stringify({...view(row),thumbnail_data:row.thumbnail_data??null},null,2)
 try{await writeFile(file,formatted,{flag:'wx',mode:0o600,flush:true})}
 catch(cause){
  if(cause.code!=='EEXIST'||(await readFile(file,'utf8'))!==formatted)throw Error('Backup de metadados diverge do registro atual.')
 }
 return sha256(formatted)
}

async function records(folder){
 try{return (await readFile(join(folder,'journal.jsonl'),'utf8')).split('\n').filter(Boolean).flatMap(line=>{
  try{return [JSON.parse(line)]}catch{return []} // Um desligamento pode deixar a última linha incompleta.
 })}catch(cause){if(cause.code==='ENOENT')return [];throw cause}
}

async function verifyBackup(folder,plan,history,digest){
 const raw=await readFile(completedFile(folder),'utf8')
 if(!history.some(entry=>entry.digest===digest&&entry.backupMetadataSha256===sha256(raw))||!same(plan.asset,JSON.parse(raw)))
  throw Error('Backup de metadados ausente ou divergente.')
}

export async function executeMaintenance({adapter,plan,folder,change,rollback=false,verifyReferences}){
 checkPlan(plan)
 if(!['full','thumbnail'].includes(change)||rollback&&change!=='full'||!plan[change==='full'?'replacement':'thumbnail'])throw Error('O plano não contém a alteração solicitada.')
 const digest=planDigest(plan),history=await records(folder)
 const note=(step,fields={})=>appendFile(join(folder,'journal.jsonl'),JSON.stringify({at:new Date().toISOString(),digest,change,step,...fields})+'\n',{mode:0o600,flush:true})
 const latestStep=history.findLast(entry=>entry.digest===digest&&entry.change===change)
 if(history.some(entry=>entry.digest&&entry.digest!==digest))throw Error('Este diretório já contém outro plano aprovado.')
 await adapter.assertPrivate()
 const current=await adapter.getAsset(plan.asset.id)
 const before=same(plan.asset,current),after=plan.replacement&&same(shapeAfter(plan),current)
 if(!before&&!after)throw Error('O catálogo mudou desde a simulação. Faça um novo plano.')
 const original=await readProof(folder,plan.original)
 const source=await adapter.read(plan.asset.object_path)
 if(!matchesProof(source,plan.original))throw Error('O objeto original precisa estar disponível e com o hash aprovado.')
 if(!original.equals(source))throw Error('O backup local diverge do objeto original.')
 if(change==='full'){
  const optimized=await readProof(folder,plan.replacement)
  if(rollback&&before){await note('rollback-ja-restaurado');return {status:'original ativo',path:plan.asset.object_path}}
  if(rollback){
   const references=await verifyReferences(current,plan.asset.object_path)
   await verifyBackup(folder,plan,history,digest)
   await note('rollback-iniciado',{references})
   const restored=await adapter.compareAndSet(view(current),{mime_type:plan.asset.mime_type,byte_size:plan.asset.byte_size},plan.asset.object_path)
   if(!same(plan.asset,restored))throw Error('Restauro não confirmado. Execute status ou retome o rollback.')
   await note('rollback-confirmado');return {status:'original restaurado',path:restored.object_path}
  }
  let staged=await adapter.read(plan.replacement.path,{missing:true})
  if(after){
   await verifyBackup(folder,plan,history,digest)
   if(!matchesProof(staged,plan.replacement))throw Error('O destino ativo está divergente. Use rollback para retornar ao original verificado.')
   await note('substituicao-confirmada');return {status:'WebP ativo',path:current.object_path}
  }
  const references=await verifyReferences(current,plan.replacement.path)
  const backupMetadataSha256=await ensureBackup(folder,current)
  await note('backup-verificado',{backupMetadataSha256,references})
  if(staged&&(!latestStep||!history.some(entry=>entry.digest===digest&&entry.step==='upload-iniciado')))
   throw Error('O caminho de destino já existe fora deste plano. Nada será sobrescrito.')
  if(!staged){
   await note('upload-iniciado')
   await adapter.upload(plan.replacement.path,optimized)
   staged=await adapter.read(plan.replacement.path)
  }
  if(!matchesProof(staged,plan.replacement))throw Error('Hash do WebP no Storage diverge. O ponteiro permanece no original.')
  await note('objeto-verificado');await note('catalogo-iniciado')
  const updated=await adapter.compareAndSet(view(current),{mime_type:'image/webp',byte_size:plan.replacement.bytes},plan.replacement.path)
  if(!same(shapeAfter(plan),updated))throw Error('Substituição não confirmada. Retome o mesmo plano.')
  await note('substituicao-confirmada');return {status:'WebP ativo',path:updated.object_path}
 }
 const mini=await readProof(folder,plan.thumbnail),encoded=mini.toString('base64')
 if(!before)throw Error('Faça uma nova simulação para gerar miniatura do caminho ativo.')
 if(current.thumbnail_data===encoded&&history.some(entry=>entry.digest===digest&&entry.step==='catalogo-iniciado')){
  await note('miniatura-confirmada');return {status:'miniatura presente',path:current.object_path}
 }
 if(current.thumbnail_data!==null)throw Error('A ficha já possui miniatura. O valor existente será preservado.')
 const references=await verifyReferences(current,null)
 const backupMetadataSha256=await ensureBackup(folder,current)
 await note('backup-verificado',{backupMetadataSha256,references});await note('catalogo-iniciado')
 const updated=await adapter.compareAndSet({...view(current),thumbnail_data:null},{thumbnail_data:encoded})
 if(!same(plan.asset,updated)||updated.thumbnail_data!==encoded)throw Error('Miniatura não confirmada. Retome o mesmo plano.')
 await note('miniatura-confirmada');return {status:'miniatura aplicada',path:updated.object_path}
}

export function coverageSql(plan){
 checkPlan(plan)
 if(!plan.replacement)throw Error('A cobertura adicional se aplica à troca de caminho.')
 const escape=value=>`'${String(value).replaceAll("'","''")}'`
 const id=escape(plan.asset.id),original=escape(plan.asset.object_path),destination=escape(plan.replacement.path)
 return `begin read only;
select jsonb_build_object(
 'origin', ${escape(plan.origin)}, 'assetId', ${id}, 'originalPath', ${original}, 'destinationPath', ${destination},
 'observedAt', now(),
 'legacyPathHits', (select count(*) from public.legacy_character_backups b where strpos(to_jsonb(b)::text,${original})>0 or strpos(to_jsonb(b)::text,${destination})>0),
 'queuedPathHits', (select count(*) from private.tabletop_image_cleanup where object_path in (${original},${destination})),
 'teamLinks', coalesce((select jsonb_agg(link_id order by link_id) from public.tabletop_team_status where portrait_asset_id=${id}::uuid),'[]'::jsonb)
) as evidence;
commit;\n`
}

export async function thumbnailRollbackSql(plan,folder){
 checkPlan(plan)
 if(!plan.thumbnail)throw Error('O plano não tem miniatura.')
 const thumb=await readProof(folder,plan.thumbnail),digest=sha256(thumb.toString('base64'))
 const {id,object_path,byte_size,uploaded_by,slot,visibility,mime_type}=plan.asset
 const targets=targetNames.map(name=>`${name} is not distinct from ${plan.asset[name]?`'${plan.asset[name]}'::uuid`:'null'}`).join('\n and ')
 return `begin;
update public.media_assets set thumbnail_data=null
 where id='${id}'::uuid and object_path='${object_path}' and byte_size=${byte_size}
 and uploaded_by='${uploaded_by}'::uuid and slot='${slot}' and visibility='${visibility}' and mime_type='${mime_type}'
 and ${targets}
 and encode(sha256(convert_to(thumbnail_data,'UTF8')),'hex')='${digest}' returning id;
commit;\n`
}
