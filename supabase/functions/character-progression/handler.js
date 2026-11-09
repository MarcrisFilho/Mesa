import { validateDocument } from '../../../src/domain/contracts.js'
import { previewNexProgression,isValidNex } from '../../../src/domain/rules/progression.js'
import { applyOfficialAbilitySelection } from '../../../src/domain/rules/official-ability.js'
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export function createProgressionHandler({admin,allowedOrigins=[]}){
 return async function handle(req){
  const origin=req.headers.get('origin'),headers={'Content-Type':'application/json','Cache-Control':'no-store','Vary':'Origin','Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info','Access-Control-Allow-Methods':'POST, OPTIONS'}
  if(origin&&allowedOrigins.includes(origin))headers['Access-Control-Allow-Origin']=origin
  const reply=(status,error,data)=>new Response(JSON.stringify(data??{error}),{status,headers})
  if(origin&&!allowedOrigins.includes(origin))return reply(403,'Origem não autorizada.')
  if(req.method==='OPTIONS')return new Response(null,{status:204,headers})
  if(req.method!=='POST')return reply(405,'Método inválido.')
  try{
   const token=req.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1]
   if(!token)return reply(401,'Sessão necessária.')
   const {data:auth,error:authError}=await admin.auth.getUser(token);if(authError||!auth?.user)return reply(401,'Sessão inválida.')
   const actor=auth.user.id,{data:account,error:accountError}=await admin.from('managed_accounts').select('active,must_change_password,role').eq('user_id',actor).single()
   if(accountError||!account?.active||account.must_change_password)return reply(403,'Conta indisponível.')
   const raw=await req.text();if(raw.length>2048)return reply(400,'Pedido muito grande.')
   const body=JSON.parse(raw)
   if(!body||Object.keys(body).some(k=>!['command_id','character_id','campaign_character_id','target_nex','confirm_manual_99','selection'].includes(k))||!uuid.test(body.command_id)||!isValidNex(body.target_nex))return reply(400,'NEX ou comando inválido.')
   const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(body)))),x=>x.toString(16).padStart(2,'0')).join('')
   const personal=body.character_id??null,campaignCharacter=body.campaign_character_id??null
   if(Boolean(personal)===Boolean(campaignCharacter)||personal&&!uuid.test(personal)||campaignCharacter&&!uuid.test(campaignCharacter))return reply(400,'Ficha inválida.')
   const table=personal?'characters':'campaign_characters',id=personal??campaignCharacter
   const columns=personal?'id,owner_id,revision,sheet_data,name':'id,owner_id,campaign_id,revision,sheet_data,name'
   const {data:row,error}=await admin.from(table).select(columns).eq('id',id).single()
   if(error){
    console.error('character-progression: erro ao consultar ficha',error)
    return reply(error.code==='PGRST116'?404:500,error.code==='PGRST116'?'Ficha indisponível.':'Falha ao consultar ficha.')
   }
   if(!row)return reply(404,'Ficha indisponível.')
   if(personal&&row.owner_id!==actor)return reply(403,'Sem permissão.')
   if(campaignCharacter){const {data:campaign}=await admin.from('campaigns').select('owner_id').eq('id',row.campaign_id).single();if(campaign?.owner_id!==actor||!['admin','master'].includes(account.role))return reply(403,'Apenas o mestre pode evoluir a ficha da campanha.')}
   const {data:prior}=await admin.from('progression_events').select('*').eq('actor_id',actor).eq('command_id',body.command_id).maybeSingle()
   if(prior)return prior.request_hash===hash?reply(200,null,prior):reply(409,'Comando reutilizado com outro pedido.')
   if(!validateDocument('sheet',row.sheet_data))return reply(422,'Ficha incompatível.')
   let preview;try{preview=previewNexProgression(row.sheet_data,body.target_nex)}catch(e){return reply(422,e.message)}
   if(preview.requiresManualAt99&&!body.confirm_manual_99)return reply(422,'Confirme que o máximo automático será preservado em modo manual no NEX 99%.')
   let ability={sheet:preview.sheet,references:[],selection:null,transcended:false}
   if(body.selection){
    const [{data:abilities,error:catalogError},{data:events,error:eventsError},{data:knownRituals,error:ritualError}]=await Promise.all([
     admin.from('official_abilities').select('id,family,group_name,track,element,nex,name,data'),
     admin.from('progression_events').select('snapshot').eq(personal?'character_id':'campaign_character_id',id),
     body.selection.ritual_id?admin.from('content_instances').select('id,data').eq(personal?'character_id':'campaign_character_id',id):Promise.resolve({data:[],error:null}),
    ])
    if(catalogError||eventsError||ritualError||!abilities||!events||!knownRituals)return reply(503,'Catálogo ou histórico de escolhas indisponível.')
    try{ability=applyOfficialAbilitySelection({sheet:row.sheet_data,preview,selection:body.selection,rows:abilities,events,knownRituals})}
    catch(cause){return reply(422,cause.message)}
    preview.sheet=ability.sheet
   }
   const at=new Date().toISOString(),event={id:`progression_${body.command_id.replaceAll('-','')}`,at,kind:'nex_progression',choices:ability.references,resource_changes:Object.fromEntries(Object.entries(preview.resources).map(([k,v])=>[k,v.gain])),notes:`NEX ${preview.before}% → ${preview.target}% · ${preview.path.join(' → ')}. ${ability.transcended?'Transcender: sem ganho de Sanidade neste avanço. ':''}Benefícios não verificados permanecem manuais.`}
   preview.sheet.progression.push(event)
   if(!validateDocument('sheet',preview.sheet))return reply(422,'Histórico da ficha excedeu o contrato.')
   const snapshot={schema_version:1,rule:'mesa-nex-sequence-2026-11',before:preview.before,after:preview.target,path:preview.path,resources:preview.resources,class:row.sheet_data.identity.class??null,choices:ability.references,ability_selection:ability.selection,benefits:[],at}
   const {data:saved,error:saveError}=await admin.rpc('confirm_nex_progression',{p_actor:actor,p_command:body.command_id,p_hash:hash,p_personal:personal,p_campaign_character:campaignCharacter,p_revision:row.revision,p_before:preview.before,p_after:preview.target,p_path:preview.path,p_sheet:preview.sheet,p_snapshot:snapshot})
   if(saveError||!saved)return reply(409,'Evolução não confirmada. Recarregue a ficha e consulte o histórico.')
   return reply(200,null,saved)
  }catch{return reply(400,'Não foi possível confirmar a evolução.')}
 }
}
