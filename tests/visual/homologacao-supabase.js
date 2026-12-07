import {creationDraft,finishCreation} from '../../src/domain/character-creation.js'
import {prepareSurvivorTransition} from '../../src/domain/rules/survivor-transition.js'

const params=new URLSearchParams(location.search),master=params.get('role')!=='player'
const storeKey='mesa-fixture-'+params.get('case')
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`
export const principal={user:{id:master?id(1):id(2)},account:{role:master?'master':'player',active:true,display_name:master?'Mestre da fixture':'Jogador da fixture'}}
export const campaign={id:id(10),owner_id:id(1),name:'Campanha de homologação',status:'active',revision:1}
const link=id(21),original=id(22)
const storageCalls=[],calls=[],channels=new Set()
const initial=()=>{
 const draft=creationDraft('Jogador da fixture'),sheet=draft.sheet_data
 Object.assign(draft,{name:'Sobrevivente de teste'})
 Object.assign(sheet.identity,{class:{id:'sobrevivente',version:'manual-1',label:'Sobrevivente'},origin:{id:'fixture',version:'manual-1',label:'Origem local'}})
 Object.assign(sheet.modules.origin_v1,{description:'Origem.',ability:'Habilidade.',skill_1:'acrobacia',skill_2:'artes'})
 sheet.attributes.agility.base=3;sheet.attributes.vigor.base=3
 sheet.modules.initial_training_v1.free_skills='["sobrevivencia","tatica"]';sheet.modules.survivor_specialization_v1={id:'durao'}
 const prepared=finishCreation(draft).sheet_data
 prepared.modules.token_state_v1={gallery:[{id:'street',name:'Traje da galeria',asset_id:id(90)}]}
 return {sheet:prepared,revision:1,active:id(31),sceneRevisions:{[id(31)]:1,[id(32)]:1},fog:{},legacy:{},variants:{player:true,master:false},
  tokens:[{id:id(41),scene_id:id(31),campaign_character_id:link,visibility:'campaign',display_name:'Sobrevivente de teste',name_visible:true,
   x:.22,y:.45,size:1,rotation:17,flipped:true,visual_state:'normal',revision:1,automatic_down:false}]}
}
if(!localStorage.getItem(storeKey))localStorage.setItem(storeKey,JSON.stringify({db:initial(),events:[]}))
const read=()=>JSON.parse(localStorage.getItem(storeKey)).db
function dispatch(events){
 for(const [table,eventType,row] of events){
  for(const channel of channels)for(const {data,callback} of channel.handlers){
   if(data.table!==table||data.event!=='*'&&data.event!==eventType)continue
   if(data.filter){const [column,value]=data.filter.split('=eq.');if(String(row[column])!==value)continue}
   callback({eventType,new:row,old:{}})
  }
 }
}
window.addEventListener('storage',event=>{if(event.key===storeKey&&event.newValue)dispatch(JSON.parse(event.newValue).events)})
function write(db,events){localStorage.setItem(storeKey,JSON.stringify({db,events}));queueMicrotask(()=>dispatch(events))}
const sceneRows=db=>[['Armazém',id(31)],['Estação',id(32)]].map(([name,key],sort_order)=>({
 id:key,campaign_id:campaign.id,name,sort_order,status:key===db.active?'active':'draft',visibility:'campaign',revision:db.sceneRevisions[key],width:1000,height:620,initial_zoom:1,
}))
const linkRow={id:link,campaign_id:campaign.id,owner_id:id(2),kind:'player_character',source_character_id:original,link_state:'live',revision:1,sheet_data:{},name:'Sobrevivente de teste'}
const character=db=>({id:original,name:'Sobrevivente de teste',owner_id:id(2),ruleset:'base',concept:'Personagem sintético',revision:db.revision,sheet_data:db.sheet})
const abilities=[['combatente','Ataque Especial'],['especialista','Eclético'],['especialista','Perito'],['ocultista','Escolhido pelo Outro Lado']]
 .map(([family,name],index)=>({family,name,group_name:'classe',nex:5,id:`class_ability_${index}`,data:{efeito:'Efeito catalogado para homologação.'}}))
const rituals=['Sangue','Energia','Morte'].map((element,index)=>({id:`ritual_${index}`,name:`Ritual ${index}`,element,circle:1}))
function rows(table){
 const db=read(),r=db.sheet.resources
 const data={campaigns:[campaign],campaign_characters:[linkRow],characters:[character(db)],
  tabletop_scenes:sceneRows(db).filter(row=>master||row.status==='active'),tabletop_tokens:db.tokens,
  tabletop_scene_fog:Object.values(db.fog),tabletop_team_status:[{
   link_id:link,campaign_id:campaign.id,owner_id:id(2),name:linkRow.name,conditions:[],pv_current:r.pv.current,pv_max:r.pv.max,
   san_current:r.sanidade.current,san_max:r.sanidade.max,pe_current:r.pe.current,pe_max:r.pe.max,
  }],official_abilities:abilities,official_rituals:rituals}
 return structuredClone(data[table]??[])
}
function query(table){
 let filter=[],single=false
 const builder={select:()=>builder,order:()=>builder,abortSignal:()=>builder,limit:()=>builder,range:()=>builder,not:()=>builder,
  eq:(column,value)=>{filter.push(row=>row[column]===value);return builder},
  in:(column,values)=>{filter.push(row=>values.includes(row[column]));return builder},
  is:(column,value)=>{filter.push(row=>(row[column]??null)===value);return builder},
  single:()=>{single=true;return builder},maybeSingle:()=>{single=true;return builder},
  then(resolve){calls.push(table);const result=rows(table).filter(row=>filter.every(fn=>fn(row)));return Promise.resolve({data:single?result[0]??null:result}).then(resolve)},
 }
 return builder
}
const notice=()=>[['character_token_notices','UPDATE',{link_id:link,viewer_id:id(1)}],['character_token_notices','UPDATE',{link_id:link,viewer_id:id(2)}]]
function rpc(name,args){
 calls.push(name)
 const db=read()
 if(name==='list_tabletop_master_characters')return {data:master?[{id:link,name:linkRow.name,player:'Jogador da fixture'}]:[]}
 if(name==='list_character_token_variants'){
  const legacy=[['base','Token base'],['combat','Token de combate'],['down','Token caído'],['gallery:street','Traje da galeria']]
   .filter(([key])=>master||db.legacy[key]!==false).map(([key,name])=>({link_id:link,legacy_key:key,kind:key.split(':')[0],name,origin:'sheet',available:db.legacy[key]!==false}))
  const variants=[['player','Traje de campanha',id(51)],['master','Transformação secreta',id(52)]]
   .filter(([key])=>master||db.variants[key]).map(([key,name,variantId])=>({link_id:link,id:variantId,kind:'variant',name,available:db.variants[key],origin:key,editable:master}))
  return {data:[...variants,...legacy]}
 }
 if(name==='set_character_legacy_token_availability'||name==='manage_character_token_variant'){
  if(name==='set_character_legacy_token_availability')db.legacy[args.p_key]=args.p_available
  else db.variants[args.p_variant===id(51)?'player':'master']=args.p_available
  write(db,notice());return {data:null}
 }
 if(name==='save_tabletop_fog_area'){
  const {p_scene_id,p_area_id,p_area,p_revision}=args
  const record=db.fog[p_scene_id]??{scene_id:p_scene_id,areas:{},revision:0}
  if(!master||record.revision!==p_revision)return {error:{message:'Conflito de revisão',code:'40001'}}
  if(p_area)record.areas[p_area_id]=p_area
  else delete record.areas[p_area_id]
  record.revision++;db.fog[p_scene_id]=record
  write(db,[['tabletop_scene_fog','UPDATE',record]]);return {data:record}
 }
 if(name==='move_tabletop_token'){
  const token=db.tokens.find(row=>row.id===args.p_token)
  if(!token||token.revision!==args.p_revision)return {error:{message:'Token revision changed'}}
  Object.assign(token,{x:args.p_x,y:args.p_y,revision:token.revision+1})
  write(db,[['tabletop_tokens','UPDATE',token]]);return {data:token}
 }
 if(name==='activate_tabletop_scene'){
  db.sceneRevisions[db.active]++;db.sceneRevisions[args.p_scene]++
  db.active=args.p_scene;const active=sceneRows(db).find(row=>row.id===db.active)
  write(db,[['tabletop_scenes','UPDATE',active]]);return {data:active}
 }
 return {data:[]}
}
export const supabase={
 from:query,
 rpc(name,args){const response=Promise.resolve(rpc(name,args));response.abortSignal=()=>response;return response},
 channel(){
  const channel={handlers:[],on(_type,data,callback){this.handlers.push({data,callback});return this},
   subscribe(callback){channels.add(this);queueMicrotask(()=>callback?.('SUBSCRIBED'));return this}}
  return channel
 },
 removeChannel(channel){channels.delete(channel);return Promise.resolve()},
 storage:{from(bucket){storageCalls.push(bucket);return {}}},
 functions:{async invoke(name,{body}){
  calls.push(name)
  if(name!=='character-progression')return {data:null}
  const db=read(),result=prepareSurvivorTransition({sheet:db.sheet,choices:body.choices,abilities,rituals,instances:[]})
  db.sheet=result.sheet;db.revision++
  write(db,[['characters','UPDATE',character(db)]]);return {data:{id:crypto.randomUUID()}}
 }},
}
window.mesaFixture={read,calls,storageCalls}
