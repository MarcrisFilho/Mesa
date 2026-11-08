import {createDiceHandler} from '../dice-roll/handler.js'
import {validateDocument} from '../../../src/domain/contracts.js'
import {calculateResource} from '../../../src/domain/rules/character-calculations.js'
import {resolveAttackSkill} from '../../../src/domain/rules/attack-skills.js'
import {collectEffectSources,effectContext} from '../../../src/domain/effects/sources.js'
import {resolveEffects} from '../../../src/domain/effects/engine.js'

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const key=/^[a-z][a-z0-9_:-]{0,79}$/
const digest=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(value)))),x=>x.toString(16).padStart(2,'0')).join('')
const restricted=(body,allowed)=>body&&typeof body==='object'&&!Array.isArray(body)&&Object.keys(body).every(k=>allowed.includes(k))

export function createTabletopCombatHandler({admin,allowedOrigins=[],diceHandler}) {
 const dice=diceHandler??createDiceHandler({admin,allowedOrigins:[]})
 return async function handle(req) {
  const origin=req.headers.get('origin'),headers={'Content-Type':'application/json','Cache-Control':'no-store','Vary':'Origin',
   'Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info','Access-Control-Allow-Methods':'POST, OPTIONS'}
  if(origin&&allowedOrigins.includes(origin))headers['Access-Control-Allow-Origin']=origin
  const reply=(status,payload)=>new Response(JSON.stringify(payload),{status,headers})
  if(origin&&!allowedOrigins.includes(origin))return reply(403,{error:'Origem não autorizada.'})
  if(req.method==='OPTIONS')return new Response(null,{status:204,headers})
  if(req.method!=='POST')return reply(405,{error:'Método inválido.'})
  const authorization=req.headers.get('authorization'),token=authorization?.match(/^Bearer\s+(.+)$/i)?.[1]
  if(!token)return reply(401,{error:'Sessão necessária.'})
  try {
   const {data:auth,error:authError}=await admin.auth.getUser(token)
   if(authError||!auth?.user)return reply(401,{error:'Sessão inválida.'})
   const actor=auth.user.id
   const {data:account,error:accountError}=await admin.from('managed_accounts').select('role,active,must_change_password').eq('user_id',actor).single()
   if(accountError||!account?.active||account.must_change_password)return reply(403,{error:'Conta indisponível.'})
   const raw=await req.text()
   if(raw.length>2048)return reply(400,{error:'Pedido muito grande.'})
   let body;try{body=JSON.parse(raw)}catch{return reply(400,{error:'JSON inválido.'})}
   if(!uuid.test(body?.command_id))return reply(400,{error:'Comando inválido.'})
   const read=async query=>{const {data,error}=await query;if(error||!data)throw new Error('Dados indisponíveis.');return data}
   const roll=async payload=>{
    const response=await dice(new Request(req.url,{method:'POST',headers:{authorization},body:JSON.stringify(payload)}))
    const value=await response.json()
    if(!response.ok)throw new Error(value.error??'Rolagem não confirmada.')
    return value
   }
   if(body.mode==='request') {
    if(!restricted(body,['mode','command_id','attacker_token_id','target_token_id','attack_id','skill_id'])
     || !uuid.test(body.attacker_token_id)||!uuid.test(body.target_token_id)||body.attacker_token_id===body.target_token_id
     || !key.test(body.attack_id)||!key.test(body.skill_id))return reply(400,{error:'Ataque inválido.'})
    const attacker=await read(admin.from('tabletop_tokens').select('*').eq('id',body.attacker_token_id).single())
    const target=await read(admin.from('tabletop_tokens').select('id,scene_id,visibility,narrative_npc_id').eq('id',body.target_token_id).single())
    if(attacker.scene_id!==target.scene_id)return reply(422,{error:'Os tokens devem estar na mesma cena.'})
    const scene=await read(admin.from('tabletop_scenes').select('id,campaign_id,status,visibility').eq('id',attacker.scene_id).single())
    const campaign=await read(admin.from('campaigns').select('owner_id').eq('id',scene.campaign_id).single())
    const master=campaign.owner_id===actor&&['admin','master'].includes(account.role)
    if(scene.status!=='active')return reply(409,{error:'A cena precisa estar ativa.'})
    if(!master){
     const {data:membership}=await admin.from('campaign_members').select('user_id').eq('campaign_id',scene.campaign_id).eq('user_id',actor).maybeSingle()
     if(!membership||scene.visibility==='master'||attacker.visibility!=='campaign'||target.visibility!=='campaign')return reply(403,{error:'Tokens indisponíveis.'})
     if(scene.visibility==='selected'){
      const {data:access}=await admin.from('tabletop_scene_access').select('user_id').eq('scene_id',scene.id).eq('user_id',actor).maybeSingle()
      if(!access)return reply(403,{error:'Cena indisponível.'})
     }
    }
    if(attacker.narrative_npc_id||target.narrative_npc_id)return reply(422,{error:'NPC narrativo não participa de combate automático.'})
    const attackerSheet=await read(admin.from('campaign_characters').select('id,owner_id,sheet_data').eq('id',attacker.campaign_character_id).single())
    if(!master&&attackerSheet.owner_id!==actor)return reply(403,{error:'Atacante indisponível.'})
    if(!validateDocument('sheet',attackerSheet.sheet_data))return reply(422,{error:'Ficha do atacante incompatível.'})
    const attack=attackerSheet.sheet_data.combat.attacks.find(a=>a.id===body.attack_id)
    if(!attack||!attack.damage?.length
     ||!key.test(attack.damage_type??'')||attack.critical?.threshold!=null||attack.critical?.multiplier!=null)
     return reply(422,{error:'Ataque sem dano/tipo verificável ou com crítico configurado. Resolva manualmente na Central.'})
    // O pedido não pode escolher qualquer perícia treinada para obter bônus maiores.
    // A validação é repetida em dice-roll para bloquear chamadas diretas.
    const attackSkill=resolveAttackSkill(attackerSheet.sheet_data,attack,body.skill_id)
    if(!attackSkill.ok)return reply(422,{error:attackSkill.reason})
    const diceRoll=await roll({command_id:body.command_id,type:'attack',campaign_id:scene.campaign_id,
     campaign_character_id:attacker.campaign_character_id,visibility:master&&attacker.visibility==='master'?'master':'campaign',
     attack_id:body.attack_id,skill_id:body.skill_id})
    const saved=await read(admin.rpc('request_tabletop_attack',{p_actor:actor,p_command:body.command_id,
     p_attacker:attacker.id,p_target:target.id,p_attack:body.attack_id,p_roll:diceRoll.id}))
    return reply(200,{request:saved,attack_roll:diceRoll})
   }
   if(body.mode==='resolve') {
    if(!restricted(body,['mode','command_id','request_id','hit'])||!uuid.test(body.request_id)||typeof body.hit!=='boolean')
     return reply(400,{error:'Resolução inválida.'})
    if(!['admin','master'].includes(account.role))return reply(403,{error:'Confirmação reservada ao mestre.'})
    const intent=await read(admin.from('tabletop_attack_requests').select('*').eq('id',body.request_id).single())
    const scene=await read(admin.from('tabletop_scenes').select('id,campaign_id').eq('id',intent.scene_id).single())
    const campaign=await read(admin.from('campaigns').select('owner_id').eq('id',scene.campaign_id).single())
    if(campaign.owner_id!==actor)return reply(403,{error:'Campanha indisponível.'})
    if(intent.status!=='pending') {
     if(intent.resolved_by!==actor||intent.resolution_command!==body.command_id||((intent.status==='hit')!==body.hit))
      return reply(409,{error:'Pedido já resolvido com outro comando.'})
     return reply(200,{request:intent})
    }
    const hash=await digest({request:body.request_id,command:body.command_id,hit:body.hit})
    if(!body.hit){
     const saved=await read(admin.rpc('resolve_tabletop_attack',{p_actor:actor,p_request:intent.id,p_command:body.command_id,
      p_hit:false,p_damage_roll:null,p_raw:null,p_resistance:null,p_max:null,p_defender_revision:null,p_hash:hash}))
     return reply(200,{request:saved})
    }
    const attacker=await read(admin.from('tabletop_tokens').select('id,scene_id,campaign_character_id,visibility').eq('id',intent.attacker_token_id).single())
    const target=await read(admin.from('tabletop_tokens').select('id,scene_id,campaign_character_id,narrative_npc_id').eq('id',intent.target_token_id).single())
    if(attacker.campaign_character_id===null||target.narrative_npc_id||target.campaign_character_id===null)
     return reply(422,{error:'NPC narrativo não participa de combate automático.'})
    if(attacker.scene_id!==scene.id||target.scene_id!==scene.id)return reply(409,{error:'Combatentes mudaram de cena.'})
    const defender=await read(admin.from('campaign_characters').select('id,revision,sheet_data').eq('id',target.campaign_character_id).single())
    if(!validateDocument('sheet',defender.sheet_data))return reply(422,{error:'Ficha do defensor incompatível.'})
    if(defender.sheet_data.combat.protections?.length)return reply(422,{error:'Proteções do defensor exigem resolução manual.'})
    const instances=await read(admin.from('content_instances').select('id,data,revision').eq('campaign_character_id',defender.id).limit(501))
    if(instances.length>500)return reply(422,{error:'Inventário do defensor excede o limite seguro.'})
    const maximum=calculateResource(defender.sheet_data,'pv',instances).effective
    if(!Number.isFinite(maximum)||maximum<0)return reply(422,{error:'PV máximo do defensor indisponível.'})
    const damageRoll=await roll({command_id:body.command_id,type:'damage',campaign_id:scene.campaign_id,
     campaign_character_id:attacker.campaign_character_id,visibility:attacker.visibility==='master'?'master':'campaign',attack_id:intent.attack_id})
    const damageType=damageRoll.result?.details?.damageType,rawDamage=damageRoll.result?.total
    if(!key.test(damageType??'')||!Number.isInteger(rawDamage)||rawDamage<0||rawDamage>1000000)
     return reply(422,{error:'Dano ou tipo não verificável. Resolva manualmente na Central.'})
    const configured=defender.sheet_data.combat.resistances??{}
    if(Object.keys(configured).some(name=>name!==damageType&&name.toLocaleLowerCase('pt-BR')===damageType))
     return reply(422,{error:'Tipo de resistência ambíguo; confirme manualmente.'})
    const base=configured[damageType]??0
    if(!Number.isInteger(base)||base<0)return reply(422,{error:'Resistência exige resolução manual.'})
    const resistance=resolveEffects({base,target:{kind:'resistance',key:damageType},rules:defender.sheet_data.rules,
     sources:collectEffectSources(defender.sheet_data,instances),context:effectContext(defender.sheet_data)}).value
    if(!Number.isInteger(resistance)||resistance<0||resistance>1000000)
     return reply(422,{error:'Resistência exige resolução manual.'})
    const saved=await read(admin.rpc('resolve_tabletop_attack',{p_actor:actor,p_request:intent.id,p_command:body.command_id,
     p_hit:true,p_damage_roll:damageRoll.id,p_raw:rawDamage,p_resistance:resistance,p_max:maximum,
     p_defender_revision:defender.revision,p_hash:hash}))
    return reply(200,{request:saved,damage_roll:damageRoll})
   }
   return reply(400,{error:'Modo inválido.'})
  } catch {
   return reply(409,{error:'Ação não confirmada. Recarregue a cena e consulte o histórico antes de repetir.'})
  }
 }
}
