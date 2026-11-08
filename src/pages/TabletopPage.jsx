import {useCallback,useEffect,useRef,useState} from 'react'
import {Link,useParams} from 'react-router-dom'
import {ArrowLeft,Focus,Minus,Plus,RotateCcw,Settings2,Dices,Swords,ScrollText,UserRound,Layers3} from 'lucide-react'
import Shell from '../components/Shell'
import {Spinner} from '../components/UI'
import {useAuth} from '../context/AuthContext'
import {supabase} from '../lib/supabase'
import {prepareTabletopMap} from '../lib/tabletop-map'
import ImageUploadEditor from '../components/ImageUploadEditor'
import PrivateImage from '../components/PrivateImage'
import {assetsById,invalidatePrivateAsset,peekAssetById} from '../lib/private-image-cache'
import {createSceneRequestGate,readActiveSceneId,subscribeSceneChanges} from '../lib/tabletop-scene-sync'
import {errorMessage} from '../lib/utils'
import {calculateResource} from '../domain/rules/character-calculations'
import {clampZoom,mapPoint,wheelCamera,zoomCameraAt} from '../lib/tabletop-camera'
import DicePanel from '../components/character/DicePanel'
import './tabletop.css'

const result=async query=>{const {data,error}=await query;if(error)throw error;return data}
const number=value=>typeof value==='number'&&Number.isFinite(value)?value:null
const percent=value=>String(Number(value)*100)+'%'
const tokenAssetId=token=>token.automatic_image_asset_id??token.image_asset_id
const resourceMax=(sheet,key,instances)=>{try{return calculateResource(sheet,key,instances).effective??'—'}catch{return '—'}}
const point=(event,world)=>mapPoint(event.clientX,event.clientY,world.getBoundingClientRect())
const eventLabels={token_moved:'Token movido'}
const ordered=rows=>[...rows].sort((a,b)=>a.sort_order-b.sort_order||new Date(b.created_at)-new Date(a.created_at))

export default function TabletopPage(){
 const {id}=useParams(),{user,account}=useAuth()
 const [campaign,setCampaign]=useState(null),[scenes,setScenes]=useState([]),[sceneId,setSceneId]=useState(''),[scene,setScene]=useState(null)
 const [tokens,setTokens]=useState([]),[entities,setEntities]=useState([]),[npcs,setNpcs]=useState([]),[npcPhoto,setNpcPhoto]=useState(null),[instances,setInstances]=useState(null)
 const [encounters,setEncounters]=useState([]),[participants,setParticipants]=useState([]),[attacks,setAttacks]=useState([]),[attackRolls,setAttackRolls]=useState({}),[tabletopEvents,setTabletopEvents]=useState([])
 const [selected,setSelected]=useState(''),[targetId,setTargetId]=useState(''),[attackId,setAttackId]=useState(''),[skillId,setSkillId]=useState('')
 const [draft,setDraft]=useState({name:'',description:'',initial_zoom:1}),[newName,setNewName]=useState(''),[newMap,setNewMap]=useState(null),[newToken,setNewToken]=useState('')
 const [mapAsset,setMapAsset]=useState(null),[mapPreview,setMapPreview]=useState(null),[tokenImages,setTokenImages]=useState({}),[tokenPreview,setTokenPreview]=useState(null),[preview,setPreview]=useState(null),[camera,setCamera]=useState({zoom:1,x:0,y:0}),[viewportSize,setViewportSize]=useState({width:0,height:0})
 const [sizePreview,setSizePreview]=useState(null)
 const [busy,setBusy]=useState(false),[loading,setLoading]=useState(true),[error,setError]=useState(''),[notice,setNotice]=useState(''),[panel,setPanel]=useState(''),[modal,setModal]=useState('')
 const [syncPending,setSyncPending]=useState(false)
 const world=useRef(null),viewport=useRef(null),drag=useRef(null),pan=useRef(null),lock=useRef(false),generation=useRef(0),sceneGeneration=useRef(createSceneRequestGate()),activeCheck=useRef(createSceneRequestGate()),activeSceneRef=useRef(''),currentSceneRef=useRef(sceneId)
 const sizeDraft=useRef(null),sizeTimer=useRef(null),sizeDragging=useRef(false)
 useEffect(()=>()=>clearTimeout(sizeTimer.current),[])
 const sceneAssetsRef=useRef([])
 currentSceneRef.current=sceneId
 sceneAssetsRef.current=[mapAsset,...Object.values(tokenImages)].filter(Boolean)
 const attackCommand=useRef(null),resolutionCommands=useRef(new Map())
 const master=campaign?.owner_id===user.id&&['admin','master'].includes(account?.role)
 const activeScene=scenes.find(item=>item.status==='active')
 const currentToken=tokens.find(item=>item.id===selected),entity=entities.find(item=>item.id===currentToken?.campaign_character_id),currentNpc=npcs.find(item=>item.id===currentToken?.narrative_npc_id)
 const eligibleAttacker=Boolean(currentToken&&entity&&(master||entity.owner_id===user.id&&currentToken.visibility==='campaign'))
 const canMove=token=>master||(token.visibility==='campaign'&&entities.some(item=>item.id===token.campaign_character_id&&item.owner_id===user.id))

 const load=useCallback(async()=>{
  const request=++generation.current
  try{
   const current=await result(supabase.from('campaigns').select('id,name,owner_id,status').eq('id',id).single())
   const owns=current.owner_id===user.id&&['admin','master'].includes(account?.role)
   const [sceneRows,characters]=await Promise.all([
    result(owns?supabase.from('tabletop_scenes').select('*').eq('campaign_id',id).order('sort_order'):supabase.from('tabletop_scenes').select('*').eq('campaign_id',id).eq('status','active')),
    result(supabase.from('campaign_characters').select('id,campaign_id,owner_id,kind,name,sheet_data,revision').eq('campaign_id',id))
   ])
   if(request!==generation.current)return true
   const list=ordered(sceneRows??[]),active=list.find(item=>item.status==='active')
   const priorActive=activeSceneRef.current
   setCampaign(current);setScenes(list);setEntities(characters??[])
   setSceneId(previous=>owns&&previous&&previous!==priorActive&&list.some(item=>item.id===previous)
    ?previous:active?.id??(owns?list[0]?.id:'')??'')
   activeSceneRef.current=active?.id??''
   setError('')
   return true
  }catch(cause){if(request===generation.current)setError(errorMessage(cause));return false}
  finally{if(request===generation.current)setLoading(false)}
 },[id,user.id,account?.role])
 useEffect(()=>{void load();return()=>{generation.current++}},[load])

 const checkActive=useCallback(async()=>{
  const serial=activeCheck.current.next(),request=generation.current
  try{
   const next=await readActiveSceneId(supabase,id)
   if(!activeCheck.current.isCurrent(serial)||request!==generation.current)return
   if(next!==currentSceneRef.current){generation.current++;for(const asset of sceneAssetsRef.current)invalidatePrivateAsset(asset);setScene(null);setTokens([]);setSceneId(next);void load()}
  }catch(cause){if(activeCheck.current.isCurrent(serial)){setSyncPending(true);setError(errorMessage(cause))}}
 },[id,load])

 // Eventos são somente avisos; cada cliente consulta novamente as linhas autorizadas.
 useEffect(()=>{
  if(loading)return
  let timer,alive=true
  const changed=()=>{if(!alive)return;clearTimeout(timer);timer=setTimeout(()=>{if(master)void load();else void checkActive()},100)}
  const unsubscribe=subscribeSceneChanges(supabase,{campaignId:id,userId:user.id,master,onChange:changed,onStatus:status=>{if(!alive)return;if(status==='SUBSCRIBED'){setSyncPending(false);changed()}else if(['CHANNEL_ERROR','TIMED_OUT','CLOSED'].includes(status))setSyncPending(true)}})
  window.addEventListener('focus',changed);window.addEventListener('online',changed)
  const fallback=setInterval(changed,master?15000:10000)
  return()=>{alive=false;activeCheck.current.invalidate();clearTimeout(timer);clearInterval(fallback);window.removeEventListener('focus',changed);window.removeEventListener('online',changed);void unsubscribe()}
 },[id,user.id,load,checkActive,master,loading])

 const refreshScene=useCallback(async()=>{
  if(!sceneId)return
  const request=sceneGeneration.current.next()
  try{
  const [current,sceneTokens,characters,narrativeNpcs,activeEncounters,turns,requests,events]=await Promise.all([
   result(supabase.from('tabletop_scenes').select('*').eq('id',sceneId).maybeSingle()),
   result(supabase.from('tabletop_tokens').select('*').eq('scene_id',sceneId)),
   result(supabase.from('campaign_characters').select('id,campaign_id,owner_id,kind,name,sheet_data,revision').eq('campaign_id',id)),
   result(supabase.from('narrative_npcs').select('id,campaign_id,name,portrait_asset_id,token_asset_id,revision').eq('campaign_id',id)),
   result(supabase.from('campaign_encounters').select('id,title,status,round_number,turn_index,revision,visibility').eq('campaign_id',id).eq('status','active')),
   result(supabase.from('encounter_participants').select('id,encounter_id,campaign_character_id,display_name,turn_order,initiative_total').order('turn_order')),
   result(supabase.from('tabletop_attack_requests').select('*').eq('scene_id',sceneId).order('created_at',{ascending:false}).limit(30)),
   result(supabase.from('tabletop_events').select('id,event_type,created_at').eq('scene_id',sceneId).eq('event_type','token_moved').order('created_at',{ascending:false}).limit(30))
  ])
  if(!current)throw new Error('Cena indisponível.')
  if(!sceneGeneration.current.isCurrent(request)||drag.current||currentSceneRef.current!==sceneId)return
  setScene(current);setTokens(sceneTokens??[]);setEntities(characters??[]);setNpcs(narrativeNpcs??[]);setEncounters(activeEncounters??[]);setParticipants(turns??[]);setAttacks(requests??[]);setTabletopEvents(events??[])
  setSelected(old=>sceneTokens?.some(item=>item.id===old)?old:'')
  if(requests?.length){
   const rolls=await result(supabase.from('dice_rolls').select('id,result').in('id',requests.map(item=>item.attack_roll_id)))
   if(sceneGeneration.current.isCurrent(request)&&currentSceneRef.current===sceneId)setAttackRolls(Object.fromEntries(rolls.map(item=>[item.id,item.result])))
  }else setAttackRolls({})
  }catch(cause){if(sceneGeneration.current.isCurrent(request))throw cause}
 },[sceneId,id])
 useEffect(()=>{
  sceneGeneration.current.invalidate();setScene(null);setTokens([]);setNpcs([]);setMapAsset(null);setMapPreview(null);setTokenPreview(null);setSelected('');setPanel('');setSizePreview(null);sizeDraft.current=null;sizeDragging.current=false;clearTimeout(sizeTimer.current)
  if(!sceneId)return
  let alive=true,timer
  const changed=()=>{clearTimeout(timer);timer=setTimeout(()=>{void refreshScene().catch(cause=>{if(alive){setError(errorMessage(cause));setScene(null);setTokens([]);void load()}})},150)}
  changed()
  const channel=supabase.channel('mesa-tabletop-'+sceneId+'-'+user.id,{config:{postgres_changes_options:{wait:true}}})
  for(const table of ['tabletop_tokens','tabletop_events','tabletop_attack_requests'])
   channel.on('postgres_changes',{event:'*',schema:'public',table,filter:'scene_id=eq.'+sceneId},changed)
  channel.on('postgres_changes',{event:'UPDATE',schema:'public',table:'tabletop_scenes',filter:'id=eq.'+sceneId},changed)
  for(const table of ['campaign_characters','campaign_encounters'])
   channel.on('postgres_changes',{event:'*',schema:'public',table,filter:'campaign_id=eq.'+id},changed)
  channel.subscribe(status=>{if(!alive)return;if(status==='SUBSCRIBED')changed();else if(['CHANNEL_ERROR','TIMED_OUT','CLOSED'].includes(status))setSyncPending(true)})
  window.addEventListener('focus',changed);window.addEventListener('online',changed)
  const fallback=setInterval(changed,15000)
  return()=>{alive=false;sceneGeneration.current.invalidate();clearTimeout(timer);clearInterval(fallback);window.removeEventListener('focus',changed);window.removeEventListener('online',changed);void supabase.removeChannel(channel)}
 },[sceneId,id,user.id,refreshScene,load])
 useEffect(()=>{setDraft({name:scene?.name??'',description:scene?.description??'',initial_zoom:clampZoom(Number(scene?.initial_zoom??1))})},[scene?.id,scene?.revision])
 useEffect(()=>{setCamera({zoom:clampZoom(Number(scene?.initial_zoom??1)),x:0,y:0})},[scene?.id])
 useEffect(()=>{const element=viewport.current;if(!element||!scene?.id)return
  const onWheel=event=>{event.preventDefault();if(drag.current||pan.current)return;const bounds=element.getBoundingClientRect();setCamera(value=>wheelCamera(value,event,bounds))}
  element.addEventListener('wheel',onWheel,{passive:false})
  return()=>element.removeEventListener('wheel',onWheel)
 },[scene?.id,loading])
 useEffect(()=>{setTargetId('');setAttackId('');setSkillId('');attackCommand.current=null;setInstances(null)
  if(!entity?.id)return
  let alive=true
  result(supabase.from('content_instances').select('id,data,revision').eq('campaign_character_id',entity.id).limit(501))
   .then(rows=>{if(alive){if(rows.length>500)throw new Error('Inventário muito grande para calcular o máximo.');setInstances(rows)}})
   .catch(cause=>{if(alive)setError(errorMessage(cause))})
  return()=>{alive=false}
 },[entity?.id,entity?.revision])
 useEffect(()=>{if(!currentNpc?.portrait_asset_id){setNpcPhoto(null);return}let alive=true
  setNpcPhoto(peekAssetById(user.id,currentNpc.portrait_asset_id)??null)
  void assetsById(supabase,user.id,[currentNpc.portrait_asset_id]).then(rows=>{if(alive)setNpcPhoto(rows[currentNpc.portrait_asset_id])}).catch(()=>{if(alive)setNpcPhoto(null)})
  return()=>{alive=false}
 },[currentNpc?.portrait_asset_id,user.id])
 useEffect(()=>{if(!scene?.map_asset_id){setMapAsset(null);return}let alive=true
  setMapAsset(peekAssetById(user.id,scene.map_asset_id)??null)
  void assetsById(supabase,user.id,[scene.map_asset_id]).then(rows=>{if(alive)setMapAsset(rows[scene.map_asset_id])}).catch(cause=>{if(alive){setMapAsset(null);setError(errorMessage(cause))}})
  return()=>{alive=false}
 },[scene?.map_asset_id,user.id])
 const imageIds=tokens.map(tokenAssetId).filter(Boolean).sort().join(',')
 useEffect(()=>{if(!imageIds){setTokenImages({});return}let alive=true
  const ids=imageIds.split(',')
  setTokenImages(Object.fromEntries(ids.map(assetId=>[assetId,peekAssetById(user.id,assetId)??null])))
  void assetsById(supabase,user.id,ids).then(rows=>{if(alive)setTokenImages(rows)}).catch(()=>{if(alive)setTokenImages({})})
  return()=>{alive=false}
 },[imageIds,user.id])
 useEffect(()=>{if(!viewport.current)return;const observer=new ResizeObserver(entries=>{const box=entries[0]?.contentRect;if(box)setViewportSize({width:box.width,height:box.height})});observer.observe(viewport.current);return()=>observer.disconnect()},[loading])
 const fit=scene&&viewportSize.width&&viewportSize.height?Math.min((viewportSize.width-24)/scene.width,(viewportSize.height-24)/scene.height):0
 const tokenBase=scene&&fit?Math.max(30,Math.min(scene.width,scene.height)*fit*.09):52

 async function run(operation,message){if(lock.current)return false;lock.current=true;setBusy(true);setError('');setNotice('')
  try{await operation();if(!await load())throw new Error('A operação pode ter sido concluída, mas a atualização falhou. Recarregue antes de repetir.');setNotice(message);return true}
  catch(cause){setError(errorMessage(cause));return false}
  finally{lock.current=false;setBusy(false)}
 }
 const save=async(table,row,patch)=>{const updated=await result(supabase.from(table).update(patch).eq('id',row.id).eq('revision',row.revision).select('*').maybeSingle());if(!updated)throw new Error('O registro mudou em outra sessão. Recarregue e tente novamente.');return updated}
 async function commitTokenSize(token){clearTimeout(sizeTimer.current)
  const pending=sizeDraft.current
  if(!pending||pending.id!==token.id)return
  sizeDraft.current=null
  if(pending.size===Number(token.size)){setSizePreview(null);return}
  if(lock.current){setSizePreview(null);setError('Outra operação está em andamento. O tamanho será conferido no servidor.');await refreshScene().catch(()=>{});return}
  lock.current=true;setBusy(true);setError('')
  try{const updated=await save('tabletop_tokens',token,{size:pending.size});setTokens(rows=>rows.map(row=>row.id===updated.id?updated:row));setSizePreview(null);setNotice('Tamanho do token salvo.');await refreshScene()}
  catch(cause){setSizePreview(null);setError(errorMessage(cause)+' O tamanho foi recarregado do servidor.');await refreshScene().catch(()=>{})}
  finally{lock.current=false;setBusy(false)}
 }
 function changeTokenSize(token,value){const size=Number(value);sizeDraft.current={id:token.id,size};setSizePreview({id:token.id,size});clearTimeout(sizeTimer.current)
  if(!sizeDragging.current)sizeTimer.current=setTimeout(()=>void commitTokenSize(token),450)
 }
 async function addToken(){if(!master||!scene||!newToken)return
  const [kind,entityId]=newToken.split(':')
  const selectedEntity=kind==='npc'?npcs.find(item=>item.id===entityId):entities.find(item=>item.id===entityId)
  if(!selectedEntity){setError('Entidade indisponível. Recarregue a cena.');return}
  const payload=kind==='npc'?{scene_id:scene.id,narrative_npc_id:selectedEntity.id,display_name:selectedEntity.name,image_asset_id:selectedEntity.token_asset_id??selectedEntity.portrait_asset_id}:{scene_id:scene.id,campaign_character_id:selectedEntity.id,display_name:selectedEntity.name}
  const ok=await run(async()=>{const added=await result(supabase.from('tabletop_tokens').insert(payload).select('id').single());setSelected(added.id);await refreshScene()},'Token adicionado à cena.')
  if(ok){setNewToken('');setPanel('')}
 }
 async function removeToken(token){if(!master)return
  await run(async()=>{const deleted=await result(supabase.from('tabletop_tokens').delete().eq('id',token.id).eq('revision',token.revision).select('id').maybeSingle());if(!deleted)throw new Error('O token mudou em outra sessão. Recarregue antes de remover.');if(selected===token.id)setSelected('');await refreshScene()},'Token removido; a entidade de origem foi preservada.')
 }
 async function storeMap(prepared,target){const {blob,width,height}=await prepareTabletopMap(prepared.blob)
  if(width!==prepared.width||height!==prepared.height)throw new Error('As dimensões do mapa processado não foram confirmadas.')
  const asset=await result(supabase.from('media_assets').insert({campaign_id:id,slot:'image',visibility:'private',mime_type:blob.type,byte_size:blob.size}).select('*').single())
  const uploaded=await supabase.storage.from('mesa-images').upload(asset.object_path,blob,{contentType:blob.type,upsert:false})
  if(uploaded.error)throw new Error('Envio não confirmado; a reserva da imagem foi preservada para conferência.')
  const updated=await save('tabletop_scenes',target,{map_asset_id:asset.id,width,height})
  invalidatePrivateAsset(mapAsset)
  setMapAsset(asset);setMapPreview({assetId:asset.id,blob})
  return updated
 }
 async function createScene(event){event.preventDefault();let created
  const ok=await run(async()=>{created=await result(supabase.from('tabletop_scenes').insert({campaign_id:id,name:newName.trim()}).select('*').single());setSceneId(created.id);if(newMap)await storeMap(newMap,created)},'Cena preparada.')
  if(created){setNewName('');setNewMap(null);setModal('');if(!ok)void load()}
 }
 async function activate(item){if(item.status==='active')return;const ok=await run(async()=>{await result(supabase.rpc('activate_tabletop_scene',{p_scene:item.id,p_revision:item.revision}));setSceneId(item.id)},'Cena ativa para todos os participantes.')
  if(ok)setModal('')
 }
 async function reorder(item,neighbor){await run(async()=>{await result(supabase.rpc('order_tabletop_scene',{p_scene:item.id,p_neighbor:neighbor.id}))},'Ordem das cenas atualizada.')}
 async function uploadMap(prepared){if(!scene)throw new Error('A cena não está disponível. Recarregue antes de enviar o mapa.')
  if(tokens.length&&Math.abs(prepared.width/prepared.height-scene.width/scene.height)>0.001
   &&!window.confirm('A proporção do novo mapa é diferente. Os tokens manterão suas coordenadas relativas e poderão aparecer em outros pontos do cenário. Substituir mesmo assim?'))
   throw new Error('Substituição do mapa cancelada; o mapa anterior foi preservado.')
  const ok=await run(async()=>{setScene(await storeMap(prepared,scene))},'Mapa privado enviado.')
  if(ok)setModal('');else throw new Error('O mapa não foi atualizado. Confira o erro na página.')
 }
 async function uploadTokenImage({blob}){const token=currentToken;if(!token)return
  const ok=await run(async()=>{const asset=await result(supabase.from('media_assets').insert({campaign_id:id,slot:'token',visibility:'private',mime_type:blob.type,byte_size:blob.size}).select('*').single());const uploaded=await supabase.storage.from('mesa-images').upload(asset.object_path,blob,{contentType:blob.type,upsert:false});if(uploaded.error)throw new Error('Envio não confirmado; a reserva da imagem foi preservada para conferência.');await save('tabletop_tokens',token,{image_asset_id:asset.id});invalidatePrivateAsset(tokenImages[token.image_asset_id]);setTokenImages(previous=>({...previous,[asset.id]:asset}));setTokenPreview({assetId:asset.id,blob});await refreshScene()},'Imagem privada do token enviada.')
  if(!ok)throw new Error('A imagem do token não foi atualizada. Confira o erro na página.')
 }
 async function removeScene(){if(!scene||scene.status==='active')return
  if(!window.confirm('Excluir a cena vazia “'+scene.name+'”? O servidor bloqueará se houver mapa, tokens, vínculos ou histórico.'))return
  const ok=await run(async()=>{await result(supabase.rpc('delete_empty_tabletop_scene',{p_scene:scene.id,p_revision:scene.revision}));setSceneId('');setScene(null)},'Cena vazia excluída.')
  if(ok)setModal('')
 }
 async function move(token,position){setPreview({id:token.id,...position})
  try{const updated=await result(supabase.rpc('move_tabletop_token',{p_token:token.id,p_x:position.x,p_y:position.y,p_revision:token.revision,p_command:crypto.randomUUID()}));setTokens(rows=>rows.map(row=>row.id===updated.id?updated:row));setPreview(null)}
  catch(cause){setPreview(null);setError(errorMessage(cause)+' A posição foi recarregada do servidor; confira antes de tentar novamente.');await refreshScene().catch(()=>{})}
 }
 function startToken(event,token){event.stopPropagation();setSelected(token.id);setPanel('');if(!canMove(token)||busy)return;event.currentTarget.setPointerCapture(event.pointerId);drag.current={token,pointer:event.pointerId,origin:{x:Number(token.x),y:Number(token.y)}}}
 function tokenMove(event){if(drag.current?.pointer===event.pointerId&&world.current)setPreview({id:drag.current.token.id,...point(event,world.current)})}
 function endToken(event){if(drag.current?.pointer!==event.pointerId)return;const {token,origin}=drag.current;drag.current=null;const next=point(event,world.current);if(Math.hypot(next.x-origin.x,next.y-origin.y)>0.002)void move(token,next);else setPreview(null)}
 function startPan(event){if(event.target.closest('button'))return;event.currentTarget.setPointerCapture(event.pointerId);pan.current={pointer:event.pointerId,x:event.clientX,y:event.clientY,start:camera}}
 function movePan(event){if(pan.current?.pointer===event.pointerId)setCamera({...pan.current.start,x:pan.current.start.x+event.clientX-pan.current.x,y:pan.current.start.y+event.clientY-pan.current.y})}
 function endPan(event){if(pan.current?.pointer===event.pointerId)pan.current=null}
 function zoomBy(step){const bounds=viewport.current?.getBoundingClientRect();if(!bounds)return
  setCamera(value=>zoomCameraAt(value,value.zoom+step,bounds.left+bounds.width/2,bounds.top+bounds.height/2,bounds))
 }
 const position=row=>preview?.id===row.id?preview:row
 async function invokeCombat(body){const {data,error:invokeError}=await supabase.functions.invoke('tabletop-combat',{body});if(invokeError){let detail;try{detail=(await invokeError.context?.json())?.error}catch{}throw new Error(detail??errorMessage(invokeError))}if(!data?.request)throw new Error('Resposta de combate não confirmada.');return data}
 async function requestAttack(){if(!eligibleAttacker||!targetId||!attackId||!skillId)return;const signature=[currentToken.id,targetId,attackId,skillId].join(':');if(attackCommand.current?.signature!==signature)attackCommand.current={signature,id:crypto.randomUUID()};const command=attackCommand.current.id
  const ok=await run(async()=>{await invokeCombat({mode:'request',command_id:command,attacker_token_id:currentToken.id,target_token_id:targetId,attack_id:attackId,skill_id:skillId});await refreshScene()},'Ataque registrado com rolagem oficial. Aguarde a confirmação do mestre.');if(ok)attackCommand.current=null
 }
 async function resolveAttack(request,hit){const existing=resolutionCommands.current.get(request.id),command=existing?.hit===hit?existing.id:crypto.randomUUID();resolutionCommands.current.set(request.id,{hit,id:command})
  const ok=await run(async()=>{await invokeCombat({mode:'resolve',command_id:command,request_id:request.id,hit});await refreshScene()},hit?'Acerto e dano confirmados.':'Falha confirmada.');if(ok)resolutionCommands.current.delete(request.id)
 }
 const activeEncounter=encounters[0],turn=participants.find(item=>item.encounter_id===activeEncounter?.id&&item.turn_order===activeEncounter?.turn_index)
 const sidebar=<section className="tt-sidebar-scenes" aria-label="Cenas da campanha"><div className="sidebar-kicker">CENAS</div>
  {master?<><div className="tt-scene-list">{scenes.map((item,index)=><div key={item.id} className={'tt-scene-row '+(item.id===sceneId?'viewing':'')}>
   <button type="button" className="tt-scene-name" onClick={()=>setSceneId(item.id)} title={item.name}>{item.status==='active'&&<span className="tt-live-dot"/>}{item.name}</button>
   {item.status==='active'?<small>Ativa</small>:<button type="button" className="tt-activate" disabled={busy} onClick={()=>void activate(item)}>Ativar cena</button>}
   <div className="tt-order"><button type="button" aria-label={'Subir '+item.name} disabled={busy||index===0} onClick={()=>void reorder(item,scenes[index-1])}>↑</button><button type="button" aria-label={'Descer '+item.name} disabled={busy||index===scenes.length-1} onClick={()=>void reorder(item,scenes[index+1])}>↓</button></div>
  </div>)}</div><button type="button" className="tt-new-scene" disabled={busy} onClick={()=>setModal('create')}>+ Nova cena</button></>
   :<p className="tt-player-scene">{activeScene?.name??'Nenhuma cena ativa'}</p>}
 </section>
 return <Shell mode={master?'mestre':'jogador'} sceneSidebar={sidebar} tabletop><div className="tt-page">
  <header className="tt-header"><Link to={'/campanhas/'+id} className="back-link"><ArrowLeft size={16}/> Campanha</Link><span className="eyebrow">{campaign?.name??'TABLETOP'}</span></header>
  {loading?<Spinner/>:<>{error&&<p role="alert" className="notice notice-error">{error}</p>}{syncPending&&<p role="status" className="notice">Conexão em recuperação; a cena será conferida periodicamente.</p>}{busy&&<p role="status" className="notice">Aguardando confirmação do servidor…</p>}{notice&&<p role="status" className="notice notice-success">{notice}</p>}
   <main className="tt-main"><div className="tt-toolbar"><strong>{scene?.name??'Mesa virtual'}</strong>{scene&&scene.status!=='active'&&<span className="tt-prepared">Em preparação</span>}
    {scene&&<div className="tt-tools"><button type="button" onClick={()=>zoomBy(-.2)} aria-label="Reduzir zoom"><Minus size={17}/></button><span>{Math.round(camera.zoom*100)}%</span><button type="button" onClick={()=>zoomBy(.2)} aria-label="Aumentar zoom"><Plus size={17}/></button><button type="button" onClick={()=>setCamera({zoom:1,x:0,y:0})} aria-label="Ajustar mapa à tela"><Focus size={17}/></button><button type="button" onClick={()=>{void load();void refreshScene().catch(cause=>setError(errorMessage(cause)))}} aria-label="Atualizar cena"><RotateCcw size={17}/></button>
    <button type="button" className={panel==='tokens'?'pressed':''} onClick={()=>setPanel(panel==='tokens'?'':'tokens')} aria-label="Tokens" title="Tokens"><Layers3 size={17}/></button>
    <button type="button" className={panel==='dice'?'pressed':''} onClick={()=>setPanel(panel==='dice'?'':'dice')} aria-label="Dados"><Dices size={17}/></button>
    {(attacks.length>0||activeEncounter)&&<button type="button" className={panel==='combat'?'pressed':''} onClick={()=>setPanel(panel==='combat'?'':'combat')} aria-label="Combate"><Swords size={17}/></button>}
    {tabletopEvents.length>0&&<button type="button" className={panel==='history'?'pressed':''} onClick={()=>setPanel(panel==='history'?'':'history')} aria-label="Histórico"><ScrollText size={17}/></button>}
    {master&&<button type="button" onClick={()=>setModal('edit')} aria-label="Configurar cena"><Settings2 size={17}/></button>}</div>}</div>
    <div className="tt-stage"><div className="tt-viewport" ref={viewport} onPointerDown={startPan} onPointerMove={movePan} onPointerUp={endPan} onPointerCancel={endPan}>
     {scene?<div className="tt-world" ref={world} style={{width:fit?scene.width*fit:0,height:fit?scene.height*fit:0,transform:'translate('+camera.x+'px,'+camera.y+'px) scale('+camera.zoom+')'}} onClick={event=>{if(event.target===event.currentTarget)setSelected('')}}>
      {scene.map_asset_id?<PrivateImage asset={mapAsset?.id===scene.map_asset_id?mapAsset:null} pendingBlob={mapPreview?.assetId===scene.map_asset_id?mapPreview.blob:null} onPreviewLoaded={()=>setMapPreview(null)} className="tt-map" alt={'Mapa da cena '+scene.name} draggable="false" fallback={<div className="tt-fallback">{scene.name}<small>Carregando mapa…</small></div>}/>:<div className="tt-fallback">{scene.name}<small>Mapa ainda não definido</small></div>}
      {tokens.map(token=>{const p=position(token),assetId=tokenAssetId(token);const fallback=token.narrative_npc_id?<UserRound aria-hidden="true"/>:<span>{(token.name_visible?token.display_name:'?').slice(0,1).toUpperCase()}</span>;return <button type="button" key={token.id} className={'tt-token tt-'+token.visual_state+' '+(selected===token.id?'selected ':'')+(canMove(token)?'movable':'')} style={{left:percent(p.x),top:percent(p.y),width:Math.round(tokenBase*(sizePreview?.id===token.id?sizePreview.size:Number(token.size))),height:Math.round(tokenBase*(sizePreview?.id===token.id?sizePreview.size:Number(token.size)))}} onPointerDown={event=>startToken(event,token)} onPointerMove={tokenMove} onPointerUp={endToken} onPointerCancel={endToken} aria-label={token.name_visible?token.display_name:'Token desconhecido'} title={token.name_visible?token.display_name:'Desconhecido'}>{tokenImages[assetId]?<PrivateImage asset={tokenImages[assetId]} variant="token" pendingBlob={tokenPreview?.assetId===assetId?tokenPreview.blob:null} onPreviewLoaded={()=>setTokenPreview(null)} alt="" draggable="false" fallback={fallback}/>:fallback}</button>})}
     </div>:<div className="tt-empty">{master?'Crie uma cena na barra lateral para começar.':'O mestre ainda não iniciou uma cena.'}</div>}
    </div>
    {currentToken&&!panel&&<aside className="tt-context" aria-label="Ações do token"><button className="tt-close" type="button" onClick={()=>setSelected('')} aria-label="Fechar ações do token">×</button><h2>{master&&entity?.name?entity.name:currentToken.name_visible?currentToken.display_name:'Token desconhecido'}</h2>
     <p>{currentToken.narrative_npc_id?'NPC narrativo':entity?.kind==='creature'?'Criatura':entity?.kind==='npc'?'NPC':'Personagem'} · {canMove(currentToken)?'Movimento autorizado':'Somente consulta'}</p>
     {master&&<label className="tt-size-control">Tamanho do token <output>{Math.round((sizePreview?.id===currentToken.id?sizePreview.size:Number(currentToken.size))*100)}%</output><input type="range" min="0.4" max="3" step="0.05" value={sizePreview?.id===currentToken.id?sizePreview.size:Number(currentToken.size)} disabled={busy} onPointerDown={()=>{sizeDragging.current=true;clearTimeout(sizeTimer.current)}} onChange={event=>changeTokenSize(currentToken,event.target.value)} onPointerUp={()=>{sizeDragging.current=false;void commitTokenSize(currentToken)}} onPointerCancel={()=>{sizeDragging.current=false;void commitTokenSize(currentToken)}} onBlur={()=>void commitTokenSize(currentToken)} aria-label="Tamanho do token"/></label>}
     {currentNpc?.portrait_asset_id&&<PrivateImage asset={npcPhoto?.id===currentNpc.portrait_asset_id?npcPhoto:null} variant="portrait" className="tt-npc-photo" alt={'Foto de '+currentNpc.name}/>}
     {entity&&<><div className="tt-resources">{[['pv','PV'],['pe','PE'],['sanidade','SAN']].map(([key,label])=><span key={key}>{label} <strong>{number(entity.sheet_data?.resources?.[key]?.current)??'—'}</strong>/{instances?resourceMax(entity.sheet_data,key,instances):'—'}</span>)}</div><Link to={'/campanhas/'+id+'/fichas/'+entity.id}>Abrir ficha</Link><p>Condições: {entity.sheet_data?.conditions?.map(condition=>condition.label??condition.id).join(', ')||'Nenhuma'}</p></>}
     {eligibleAttacker&&<details className="tt-panel"><summary>Ataque com alvo</summary><label>Alvo<select value={targetId} onChange={event=>setTargetId(event.target.value)}><option value="">Selecione</option>{tokens.filter(token=>token.id!==currentToken.id&&!token.narrative_npc_id).map(token=><option key={token.id} value={token.id}>{token.name_visible?token.display_name:'Token desconhecido'}</option>)}</select></label><label>Ataque<select value={attackId} onChange={event=>setAttackId(event.target.value)}><option value="">Selecione</option>{entity.sheet_data?.combat?.attacks?.map(attack=><option key={attack.id} value={attack.id}>{attack.name}</option>)}</select></label><label>Perícia<select value={skillId} onChange={event=>setSkillId(event.target.value)}><option value="">Selecione</option>{entity.sheet_data?.skills?.map(skill=><option key={skill.id} value={skill.id}>{skill.name}</option>)}</select></label><button type="button" className="btn btn-accent" disabled={busy||!targetId||!attackId||!skillId} onClick={requestAttack}>Rolar ataque</button></details>}
     {master&&<details className="tt-panel"><summary>Configurar token</summary><label className="tt-check"><input type="checkbox" checked={currentToken.visibility==='campaign'} onChange={()=>void run(async()=>{await save('tabletop_tokens',currentToken,{visibility:currentToken.visibility==='campaign'?'master':'campaign'});await refreshScene()},'Visibilidade do token atualizada.')}/>Visível aos jogadores</label><label className="tt-check"><input type="checkbox" checked={currentToken.name_visible} onChange={()=>void run(async()=>{await save('tabletop_tokens',currentToken,{name_visible:!currentToken.name_visible,display_name:currentToken.name_visible?'Desconhecido':currentNpc?.name??entity?.name??currentToken.display_name});await refreshScene()},'Nome atualizado.')}/>Mostrar nome</label><label>Estado visual<select value={currentToken.visual_state} onChange={event=>void run(async()=>{await save('tabletop_tokens',currentToken,{visual_state:event.target.value});await refreshScene()},'Estado atualizado.')}><option value="normal">Normal</option><option value="wounded">Ferido</option><option value="down">Caído</option><option value="marked">Marcado</option></select></label>{currentNpc?<p>Foto e token são editados na área Personagens da campanha.</p>:<><ImageUploadEditor profile="token" label="Enviar imagem" disabled={busy} onConfirm={uploadTokenImage}/>{currentToken.image_asset_id&&<button className="btn btn-outline" disabled={busy} onClick={()=>void run(async()=>{await save('tabletop_tokens',currentToken,{image_asset_id:null});await refreshScene()},'Imagem desvinculada; arquivo preservado.')}>Remover imagem</button>}</>}<button className="btn btn-outline" disabled={busy} onClick={()=>void removeToken(currentToken)}>Remover token</button></details>}
    </aside>}
    {panel&&<aside className="tt-drawer" aria-label={panel==='tokens'?'Tokens':panel==='dice'?'Dados':panel==='combat'?'Combate':'Histórico'}><button type="button" className="tt-close" onClick={()=>setPanel('')} aria-label="Fechar painel">×</button>
     {panel==='tokens'&&<><h2>Tokens da cena</h2>{master&&<div className="tt-token-add"><label>Adicionar token<select value={newToken} onChange={event=>setNewToken(event.target.value)}><option value="">Escolha personagem ou NPC</option>{entities.filter(item=>!tokens.some(token=>token.campaign_character_id===item.id)).map(item=><option key={item.id} value={'character:'+item.id}>{item.name}</option>)}{npcs.filter(item=>!tokens.some(token=>token.narrative_npc_id===item.id)).map(item=><option key={item.id} value={'npc:'+item.id}>{item.name} · NPC narrativo</option>)}</select></label><button type="button" className="btn btn-accent" disabled={busy||!newToken} onClick={()=>void addToken()}>Adicionar token</button></div>}
      {tokens.length?<ul className="tt-token-list">{tokens.map(token=>{const assetId=tokenAssetId(token);return <li key={token.id}><span className="tt-token-thumb">{tokenImages[assetId]?<PrivateImage asset={tokenImages[assetId]} variant="token" alt="" fallback={<UserRound aria-hidden="true"/>}/>:<UserRound aria-hidden="true"/>}</span><span className="tt-token-list-name">{master?npcs.find(item=>item.id===token.narrative_npc_id)?.name??entities.find(item=>item.id===token.campaign_character_id)?.name??token.display_name:token.name_visible?token.display_name:'Token desconhecido'}</span><button type="button" className="btn btn-outline" onClick={()=>{setSelected(token.id);setPanel('')}}>Selecionar</button>{master&&<button type="button" className="btn btn-outline" disabled={busy} onClick={()=>void removeToken(token)} aria-label={'Remover token '+token.display_name}>Remover</button>}</li>})}</ul>:<p>Nenhum token nesta cena.</p>}</>}
     {panel==='dice'&&<DicePanel client={supabase} campaignId={id} master={master}/>}
     {panel==='combat'&&<><h2>Combate</h2>{activeEncounter&&<section className="tt-panel"><h3>{activeEncounter.title}</h3><p>Rodada {activeEncounter.round_number} · {turn?.display_name??'Combatente indisponível'}</p>{participants.filter(item=>item.encounter_id===activeEncounter.id).map(item=><p key={item.id}>{item.turn_order===activeEncounter.turn_index?'▶ ':''}{item.display_name} · iniciativa {item.initiative_total??'—'}</p>)}{master&&<button className="btn btn-accent" disabled={busy} onClick={()=>void run(async()=>{await result(supabase.rpc('command_encounter',{p_encounter:activeEncounter.id,p_action:'next',p_revision:activeEncounter.revision,p_command:crypto.randomUUID()}));await refreshScene()},'Turno avançado.')}>Próximo turno</button>}<Link to={'/campanhas/'+id}>Controlar encontro na Central</Link></section>}
      {attacks.map(attack=>{const attacker=tokens.find(token=>token.id===attack.attacker_token_id),target=tokens.find(token=>token.id===attack.target_token_id),defender=entities.find(item=>item.id===target?.campaign_character_id),roll=attackRolls[attack.attack_roll_id];return <div className="tt-attack" key={attack.id}><strong>{attacker?.display_name??'Atacante removido'} → {target?.display_name??'Alvo removido'}</strong><p>{roll?.name??attack.attack_id} · rolagem oficial: {roll?.total??'consultar histórico'}</p>{attack.status==='pending'?master?<><p>Confirme após verificar as regras. {defender&&<Link to={'/campanhas/'+id+'/fichas/'+defender.id}>Abrir defensor</Link>}</p><button className="btn btn-accent" disabled={busy} onClick={()=>void resolveAttack(attack,true)}>Confirmar acerto e dano</button><button className="btn btn-outline" disabled={busy} onClick={()=>void resolveAttack(attack,false)}>Confirmar falha</button></>:<p>Aguardando o mestre.</p>:<p>{attack.status==='missed'?'Falha confirmada.':attack.status==='cancelled'?'Ataque cancelado.':'Acerto confirmado · bruto '+(attack.resolution?.raw??'—')+' · resistência '+(attack.resolution?.resistance??'—')+' · dano '+(attack.resolution?.effective??'—')}</p>}</div>})}</>}
     {panel==='history'&&<><h2>Histórico da cena</h2>{tabletopEvents.map(event=><p key={event.id}>{eventLabels[event.event_type]??event.event_type} · {new Date(event.created_at).toLocaleString('pt-BR')}</p>)}</>}
    </aside>}
   </div>{scene&&<p className="tt-hint">Arraste o mapa para navegar e use a rodinha do mouse para aproximar. Selecione um token para ver suas ações.</p>}</main>
  </>}
  {modal&&master&&<div className="tt-modal-backdrop" onClick={event=>{if(event.target===event.currentTarget)setModal('')}}><section className="tt-modal" role="dialog" aria-modal="true" aria-label={modal==='create'?'Nova cena':'Configurar cena'}><button type="button" className="tt-close" onClick={()=>setModal('')} aria-label="Fechar">×</button>
   {modal==='create'?<form onSubmit={createScene}><h2>Nova cena</h2><label>Nome<input required maxLength={120} value={newName} onChange={event=>setNewName(event.target.value)}/></label><ImageUploadEditor profile="map" label={newMap?'Trocar mapa selecionado':'Selecionar mapa (opcional)'} disabled={busy} onConfirm={prepared=>setNewMap(prepared)}/>{newMap&&<p className="tt-hint">Mapa enquadrado e pronto para envio.</p>}<button className="btn btn-accent" disabled={busy||!newName.trim()}>Criar cena</button></form>
   :scene&&<><h2>Configurar cena</h2><label>Nome<input maxLength={120} value={draft.name} onChange={event=>setDraft({...draft,name:event.target.value})}/></label><label>Descrição<textarea maxLength={5000} value={draft.description} onChange={event=>setDraft({...draft,description:event.target.value})}/></label><label>Zoom inicial<input type="number" min="0.25" max="3" step="0.05" value={draft.initial_zoom} onChange={event=>setDraft({...draft,initial_zoom:event.target.value})}/></label><button className="btn btn-accent" disabled={busy||!draft.name.trim()} onClick={()=>void run(async()=>{setScene(await save('tabletop_scenes',scene,{name:draft.name.trim(),description:draft.description,initial_zoom:Number(draft.initial_zoom)}));await refreshScene()},'Cena salva.')}>Salvar cena</button><ImageUploadEditor profile="map" label={scene.map_asset_id?'Substituir mapa':'Enviar mapa'} disabled={busy} onConfirm={uploadMap}/>{scene.map_asset_id&&<button className="btn btn-outline" disabled={busy} onClick={()=>void run(async()=>{setScene(await save('tabletop_scenes',scene,{map_asset_id:null}));await refreshScene()},'Mapa desvinculado; arquivo preservado.')}>Remover mapa</button>}<button className="btn btn-outline" disabled={busy} onClick={()=>void run(async()=>{const copy=await result(supabase.from('tabletop_scenes').insert({campaign_id:id,name:scene.name+' (cópia)',description:scene.description,map_asset_id:scene.map_asset_id,width:scene.width,height:scene.height,initial_zoom:scene.initial_zoom}).select('*').single());setSceneId(copy.id);setModal('')},'Cena duplicada sem tokens.')}>Duplicar cena</button><button className="btn btn-danger-outline" disabled={busy||scene.status==='active'} onClick={()=>void removeScene()}>Excluir cena vazia</button>{scene.status==='active'&&<p className="tt-hint">A cena ativa não pode ser excluída.</p>}</>}
  </section></div>}
 </div></Shell>
}
