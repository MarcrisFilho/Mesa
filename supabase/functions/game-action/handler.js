import { validateDocument } from '../../../src/domain/contracts.js'
import { calculateResource } from '../../../src/domain/rules/character-calculations.js'
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export function createGameActionHandler({admin,allowedOrigins=[]}){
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
   const {data:auth,error:authError}=await admin.auth.getUser(token)
   if(authError||!auth?.user)return reply(401,'Sessão inválida.')
   const actor=auth.user.id,{data:account,error:accountError}=await admin.from('managed_accounts').select('active,must_change_password,role').eq('user_id',actor).single()
   if(accountError||!account?.active||account.must_change_password)return reply(403,'Conta indisponível.')
   const raw=await req.text();if(raw.length>2048)return reply(400,'Pedido muito grande.')
   const body=JSON.parse(raw)
   if(!body||typeof body!=='object'||Object.keys(body).some(k=>!['command_id','character_id','campaign_character_id','resource','delta','reason'].includes(k))||!uuid.test(body.command_id)||!['pv','pe','sanidade'].includes(body.resource)||!Number.isInteger(body.delta)||body.delta===0||Math.abs(body.delta)>1000000||typeof body.reason!=='string'||body.reason.length>240)return reply(400,'Pedido inválido.')
   const personal=body.character_id??null,campaignCharacter=body.campaign_character_id??null
   if(Boolean(personal)===Boolean(campaignCharacter)||personal&&!uuid.test(personal)||campaignCharacter&&!uuid.test(campaignCharacter))return reply(400,'Ficha inválida.')
   const table=personal?'characters':'campaign_characters',id=personal??campaignCharacter
   const {data:row,error}=await admin.from(table).select('id,owner_id,campaign_id,revision,sheet_data').eq('id',id).single()
   if(error||!row)return reply(404,'Ficha indisponível.')
   if(personal&&row.owner_id!==actor)return reply(403,'Sem permissão.')
   if(campaignCharacter){
    const {data:campaign}=await admin.from('campaigns').select('owner_id').eq('id',row.campaign_id).single()
    const master=campaign?.owner_id===actor&&['admin','master'].includes(account.role)
    if(!master){if(row.owner_id!==actor)return reply(403,'Sem permissão.');const {data:membership}=await admin.from('campaign_members').select('user_id').eq('campaign_id',row.campaign_id).eq('user_id',actor).maybeSingle();if(!membership)return reply(403,'Sem permissão.')}
   }
   if(!validateDocument('sheet',row.sheet_data))return reply(422,'Ficha incompatível.')
   const column=personal?'character_id':'campaign_character_id'
   const {data:instances,error:instanceError}=await admin.from('content_instances').select('id,data,revision').eq(column,id).limit(500)
   if(instanceError)return reply(503,'Itens indisponíveis.')
   const maximum=calculateResource(row.sheet_data,body.resource,instances??[]).effective
   if(!Number.isFinite(maximum)||maximum<0||!Number.isFinite(row.sheet_data.resources?.[body.resource]?.current))return reply(422,'Recurso sem valores válidos.')
   const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(body)))),x=>x.toString(16).padStart(2,'0')).join('')
   const {data:saved,error:saveError}=await admin.rpc('record_resource_action',{p_actor:actor,p_command:body.command_id,p_hash:hash,p_personal:personal,p_campaign_character:campaignCharacter,p_key:body.resource,p_delta:body.delta,p_max:maximum,p_reason:body.reason,p_revision:row.revision})
   if(saveError||!saved)return reply(409,'Ação não confirmada. Recarregue a ficha e consulte o histórico.')
   return reply(200,null,saved)
  }catch{return reply(400,'Não foi possível executar a ação.')}
 }
}
