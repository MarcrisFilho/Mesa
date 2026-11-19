import {lazy,Suspense,useCallback,useEffect,useMemo,useRef,useState} from 'react'
import {Link,useParams} from 'react-router-dom'
import {ArrowLeft,ChevronLeft,ChevronRight,Focus,Minus,Plus,RotateCcw,Settings2,UserRound,X} from 'lucide-react'
import Shell from '../components/Shell'
import {Modal,Spinner} from '../components/UI'
import {useAuth} from '../context/AuthContext'
import {supabase} from '../lib/supabase'
import {prepareTabletopMap} from '../lib/tabletop-map'
import ImageUploadEditor from '../components/ImageUploadEditor'
import PrivateImage from '../components/PrivateImage'
import {assetsById,invalidatePrivateAsset,peekAssetById} from '../lib/private-image-cache'
import {createSceneRequestGate,readActiveSceneId,subscribeSceneChanges} from '../lib/tabletop-scene-sync'
import {errorMessage} from '../lib/utils'
import {calculateResource} from '../domain/rules/character-calculations'
import {hydrateCampaignCharacters,mergeCampaignEntityRows,mergeTeamStatusRows,patchCampaignTeamVitals,patchTeamStatusRow} from '../lib/campaign-character-links'
import {clampZoom,mapPoint,wheelCamera,zoomCameraAt} from '../lib/tabletop-camera'
import {persistTokenMove} from '../lib/tabletop-token-motion'
import {cacheKey,cacheScope,dropCampaignAccess,fetchCached,guardedQuery,queryClient} from '../lib/query-cache'
import {campaignQuery} from '../lib/mesa-queries'
import {uploadPrivateAsset} from '../lib/image-upload.js'
import {tokenGallery,isDown as isSheetDown} from '../domain/rules/character-token.js'
import DicePanel from '../components/character/DicePanel'
import {TabletopWorld} from '../components/tabletop/TabletopWorld'
import MyCharacterPanel from '../components/tabletop/MyCharacterPanel'
import './tabletop.css'

const FloatingCharacter=lazy(()=>import('./CharacterPage').then(module=>({default:module.CharacterExperience})))

const result=async query=>{const {data,error}=await query;if(error)throw error;return data}
const number=value=>typeof value==='number'&&Number.isFinite(value)?value:null
const percent=value=>String(Number(value)*100)+'%'
const isDown=member=>Boolean(member&&(member.pv_current!=null&&Number(member.pv_current)<=0||member.san_current!=null&&Number(member.san_current)<=0||(member.conditions??[]).some(condition=>/ca[ií]do|morrendo/i.test(`${condition.id??''} ${condition.label??''}`))))
const tokenAssetId=(token,team=new Map())=>{
 const fallen=team.get(token.campaign_character_id)?.down
 return team.has(token.campaign_character_id)?token.automatic_image_asset_id??token.image_asset_id:fallen?token.automatic_image_asset_id??token.image_asset_id:token.image_asset_id??token.automatic_image_asset_id
}
const resourceMax=(sheet,key,instances)=>{try{return calculateResource(sheet,key,instances).effective??'—'}catch{return '—'}}
const point=(event,world)=>mapPoint(event.clientX,event.clientY,world.getBoundingClientRect())
const ordered=rows=>[...rows].sort((a,b)=>a.sort_order-b.sort_order||new Date(b.created_at)-new Date(a.created_at))

export default function TabletopPage(){
 const {id}=useParams(),{user,account}=useAuth()
 const scope=cacheScope(user,account)
 const [campaign,setCampaign]=useState(null),[scenes,setScenes]=useState([]),[sceneId,setSceneId]=useState(''),[scene,setScene]=useState(null)
 const [tokens,setTokens]=useState([]),[entities,setEntities]=useState([]),[npcs,setNpcs]=useState([]),[npcPhoto,setNpcPhoto]=useState(null),[instances,setInstances]=useState(null)
 const [selected,setSelected]=useState('')
 const [draft,setDraft]=useState({name:'',description:'',initial_zoom:1}),[newName,setNewName]=useState(''),[newMap,setNewMap]=useState(null),[newToken,setNewToken]=useState('')
 const [freeTokenName,setFreeTokenName]=useState(''),[freeImageId,setFreeImageId]=useState(''),[freeBlob,setFreeBlob]=useState(null)
 const [availableImages,setAvailableImages]=useState([]),[chosenImage,setChosenImage]=useState(null),[tokenNameDraft,setTokenNameDraft]=useState('')
 const [mapAsset,setMapAsset]=useState(null),[mapPreview,setMapPreview]=useState(null),[tokenImages,setTokenImages]=useState({}),[tokenPreview,setTokenPreview]=useState(null),[preview,setPreview]=useState(null),[camera,setCamera]=useState({zoom:1,x:0,y:0}),[viewportSize,setViewportSize]=useState({width:0,height:0})
 const [sizePreview,setSizePreview]=useState(null)
 const [busy,setBusy]=useState(false),[loading,setLoading]=useState(true),[error,setError]=useState(''),[panel,setPanel]=useState('dice'),[sidebarOpen,setSidebarOpen]=useState(true),[modal,setModal]=useState('')
 const [sheetWindowId,setSheetWindowId]=useState('')
 function closeSheetWindow(){
  const pending=document.querySelector('.tt-sheet-modal .status-saving, .tt-sheet-modal .status-error, .tt-sheet-modal [data-unsaved-content="true"]')
  if(pending&&!window.confirm('Há alterações pendentes na ficha. Fechar mesmo assim?'))return
  setSheetWindowId('')
 }
 const [team,setTeam]=useState([]),[teamPortraits,setTeamPortraits]=useState({})
 const teamRef=useRef(team)
 teamRef.current=team
 const world=useRef(null),viewport=useRef(null),sideContent=useRef(null),drag=useRef(null),pan=useRef(null),lock=useRef(false),generation=useRef(0),sceneGeneration=useRef(createSceneRequestGate()),activeCheck=useRef(createSceneRequestGate()),activeSceneRef=useRef(''),currentSceneRef=useRef(sceneId)
 const cameraRef=useRef(camera),wheelFrame=useRef(0),wheelNext=useRef(null)
 const renderHandlers=useRef(null)
 const clearMapPreview=useCallback(()=>setMapPreview(null),[])
 const clearTokenPreview=useCallback(()=>setTokenPreview(null),[])
 const clearSelection=useCallback(()=>setSelected(''),[])
 useEffect(()=>{cameraRef.current=camera},[camera])
 useEffect(()=>{if(sidebarOpen&&sideContent.current)sideContent.current.scrollTop=0},[panel,selected,sidebarOpen])
 useEffect(()=>()=>{if(drag.current?.frame)cancelAnimationFrame(drag.current.frame);if(pan.current?.frame)cancelAnimationFrame(pan.current.frame);drag.current=null;pan.current=null},[sceneId])
 useEffect(()=>{if(!error)return;const timer=setTimeout(()=>setError(''),4500);return()=>clearTimeout(timer)},[error])
 const sceneAssetsRef=useRef([])
 currentSceneRef.current=sceneId
 sceneAssetsRef.current=[mapAsset,...Object.values(tokenImages)].filter(Boolean)
 const master=campaign?.owner_id===user.id&&['admin','master'].includes(account?.role)
 const activeScene=scenes.find(item=>item.status==='active')
 const currentToken=tokens.find(item=>item.id===selected),entity=entities.find(item=>item.id===currentToken?.campaign_character_id),currentNpc=npcs.find(item=>item.id===currentToken?.narrative_npc_id)
 useEffect(()=>setTokenNameDraft(currentToken?.display_name??''),[currentToken?.id,currentToken?.display_name])
 const loadAvailableImages=useCallback(async()=>{
  const rows=await result(supabase.from('media_assets').select('id,slot,created_at,object_path,campaign_id,visibility').eq('campaign_id',id).in('slot',['token','portrait']).eq('visibility','private').order('created_at',{ascending:false}).limit(100))
  setAvailableImages(rows??[])
 },[id])
 useEffect(()=>{if(master)void loadAvailableImages().catch(()=>{})},[master,loadAvailableImages])
 useEffect(()=>{if(!freeImageId){setChosenImage(null);return}let alive=true
  setChosenImage(peekAssetById(user.id,freeImageId)??null)
  void assetsById(supabase,user.id,[freeImageId]).then(rows=>{if(alive)setChosenImage(rows[freeImageId]??null)}).catch(()=>{if(alive)setChosenImage(null)})
  return()=>{alive=false}
 },[freeImageId,user.id])
 const myTeam=team.filter(item=>item.owner_id===user.id)
 const visualKey=team.map(item=>`${item.link_id}:${item.owner_id}:${isDown(item)}`).join('|')
 const visualTeam=useMemo(()=>new Map(team.map(item=>[item.link_id,{owner_id:item.owner_id,down:isDown(item)}])),[visualKey])
 const canMove=token=>master||(scene?.status==='active'&&token.visibility==='campaign'&&myTeam.some(item=>item.link_id===token.campaign_character_id))
 const myTokens=tokens.filter(token=>myTeam.some(item=>item.link_id===token.campaign_character_id))
 const teamRequest=useRef(0)
 const loadTeam=useCallback(async(fresh=false)=>{
  const request=++teamRequest.current
  try{const rows=await fetchCached({queryKey:cacheKey.team(scope,id),staleTime:10_000,
   queryFn:guardedQuery(scope,async({signal})=>{
    const rows=await result(supabase.from('tabletop_team_status').select('*').eq('campaign_id',id).order('name').abortSignal(signal))
    return mergeTeamStatusRows(rows??[],queryClient.getQueryData(cacheKey.team(scope,id))??[])
   })
  },{fresh})
   if(request!==teamRequest.current)return
   setTeam(rows??[])
   const ids=[...new Set((rows??[]).map(item=>item.portrait_asset_id).filter(Boolean))]
   if(ids.length){const images=await assetsById(supabase,user.id,ids);if(request===teamRequest.current)setTeamPortraits(images)}
   else setTeamPortraits({})
  }catch(cause){if(request===teamRequest.current)setError(errorMessage(cause))}
 },[id,user.id,scope])
 useEffect(()=>{let timer,alive=true,subscribed=false;const changed=()=>{clearTimeout(timer);timer=setTimeout(()=>{if(alive)void loadTeam(true)},90)}
  const channel=supabase.channel('mesa-team-'+id+'-'+user.id)
   .on('postgres_changes',{event:'*',schema:'public',table:'tabletop_team_status',filter:'campaign_id=eq.'+id},event=>{
    const next=event.new
    if(event.eventType!=='UPDATE'||!next?.link_id||next.campaign_id!==id){changed();return}
    const previous=teamRef.current.find(item=>item.link_id===next.link_id)
    if(!previous){changed();return}
    const key=cacheKey.team(scope,id)
    queryClient.setQueryData(key,old=>patchTeamStatusRow(old,next))
    setTeam(current=>patchTeamStatusRow(current,next))
    setEntities(current=>patchCampaignTeamVitals(current,next))
    if(next.portrait_asset_id&&next.portrait_asset_id!==previous.portrait_asset_id){
     const cached=peekAssetById(user.id,next.portrait_asset_id)
     if(cached)setTeamPortraits(current=>({...current,[next.portrait_asset_id]:cached}))
     else void assetsById(supabase,user.id,[next.portrait_asset_id]).then(images=>{if(alive)setTeamPortraits(current=>({...current,...images}))}).catch(changed)
    }
   })
   .subscribe(status=>{if(status==='SUBSCRIBED'){
    const updated=queryClient.getQueryState(cacheKey.team(scope,id))?.dataUpdatedAt??0
    void loadTeam(subscribed||Date.now()-updated>2000);subscribed=true
   }})
  window.addEventListener('focus',changed);window.addEventListener('online',changed)
  return()=>{alive=false;teamRequest.current++;clearTimeout(timer);window.removeEventListener('focus',changed);window.removeEventListener('online',changed);void supabase.removeChannel(channel)}
 },[id,user.id,loadTeam,scope])

 const load=useCallback(async()=>{
  const request=++generation.current
  try{
   const current=await fetchCached(campaignQuery(supabase,scope,id),{fresh:true})
   const owns=current.owner_id===user.id&&['admin','master'].includes(account?.role)
   const [sceneRows,characters]=await Promise.all([
    result(owns?supabase.from('tabletop_scenes').select('*').eq('campaign_id',id).order('sort_order'):supabase.from('tabletop_scenes').select('*').eq('campaign_id',id).eq('status','active')),
    result(supabase.from('campaign_characters').select('id,campaign_id,owner_id,kind,name,sheet_data,revision,link_state,source_character_id').eq('campaign_id',id))
   ])
   const hydrated=await hydrateCampaignCharacters(supabase,characters??[])
   if(request!==generation.current)return true
   const list=ordered(sceneRows??[]),active=list.find(item=>item.status==='active')
   const priorActive=activeSceneRef.current
   setCampaign(current);setScenes(list);setEntities(hydrated)
   setSceneId(previous=>owns&&previous&&previous!==priorActive&&list.some(item=>item.id===previous)
    ?previous:active?.id??(owns?list[0]?.id:'')??'')
   activeSceneRef.current=active?.id??''
   setError('')
   return true
  }catch(cause){if(request===generation.current){dropCampaignAccess(scope,id,user.id);sceneGeneration.current.invalidate();teamRequest.current++
   setCampaign(null);setScenes([]);setEntities([]);setScene(null);setTokens([]);setTeam([]);setTeamPortraits({});setMapAsset(null);setTokenImages({});setNpcPhoto(null);setAvailableImages([]);setChosenImage(null);setPanel('dice');setError(errorMessage(cause))}return false}
  finally{if(request===generation.current)setLoading(false)}
 },[id,user.id,account?.role,scope])
 useEffect(()=>{void load();return()=>{generation.current++}},[load])

 const checkActive=useCallback(async()=>{
  const serial=activeCheck.current.next(),request=generation.current
  try{
   const next=await readActiveSceneId(supabase,id)
   if(!activeCheck.current.isCurrent(serial)||request!==generation.current)return
   if(next!==currentSceneRef.current){generation.current++;for(const asset of sceneAssetsRef.current)invalidatePrivateAsset(asset);setScene(null);setTokens([]);setSceneId(next);void load()}
  }catch{/* A consulta periódica volta a conferir a cena. */}
 },[id,load])

 // Eventos são somente avisos; cada cliente consulta novamente as linhas autorizadas.
 useEffect(()=>{
  if(loading)return
  let timer,alive=true
  const changed=()=>{if(!alive)return;clearTimeout(timer);timer=setTimeout(()=>{if(master)void load();else void checkActive()},100)}
  const unsubscribe=subscribeSceneChanges(supabase,{campaignId:id,userId:user.id,master,onChange:changed,onStatus:status=>{if(alive&&status==='SUBSCRIBED')changed()}})
  window.addEventListener('focus',changed);window.addEventListener('online',changed)
  return()=>{alive=false;activeCheck.current.invalidate();clearTimeout(timer);window.removeEventListener('focus',changed);window.removeEventListener('online',changed);void unsubscribe()}
 },[id,user.id,load,checkActive,master,loading])

 const refreshScene=useCallback(async()=>{
  if(!sceneId)return
  const request=sceneGeneration.current.next()
  try{
  const [current,sceneTokens,characters,narrativeNpcs]=await Promise.all([
   result(supabase.from('tabletop_scenes').select('*').eq('id',sceneId).maybeSingle()),
   result(supabase.from('tabletop_tokens').select('*').eq('scene_id',sceneId)),
   result(supabase.from('campaign_characters').select('id,campaign_id,owner_id,kind,name,sheet_data,revision,link_state,source_character_id').eq('campaign_id',id)),
   result(supabase.from('narrative_npcs').select('id,campaign_id,name,portrait_asset_id,token_asset_id,revision').eq('campaign_id',id))
  ])
  if(!current)throw new Error('Cena indisponível.')
  const hydrated=await hydrateCampaignCharacters(supabase,characters??[])
  if(!sceneGeneration.current.isCurrent(request)||drag.current||currentSceneRef.current!==sceneId)return
  setScene(current);setTokens(sceneTokens??[]);setEntities(hydrated);setNpcs(narrativeNpcs??[])
  setSelected(old=>sceneTokens?.some(item=>item.id===old)?old:'')
  }catch(cause){if(sceneGeneration.current.isCurrent(request))throw cause}
 },[sceneId,id])
 useEffect(()=>{
  sceneGeneration.current.invalidate();setScene(null);setTokens([]);setNpcs([]);setMapAsset(null);setMapPreview(null);setTokenPreview(null);setSelected('');setSizePreview(null)
  if(!sceneId)return
  let alive=true,timer
  const changed=()=>{clearTimeout(timer);timer=setTimeout(()=>{void refreshScene().catch(()=>{if(alive)setError('A cena será sincronizada novamente em instantes.')})},150)}
  changed()
  const channel=supabase.channel('mesa-tabletop-'+sceneId+'-'+user.id,{config:{postgres_changes_options:{wait:true}}})
  channel.on('postgres_changes',{event:'*',schema:'public',table:'tabletop_tokens',filter:'scene_id=eq.'+sceneId},event=>{
   const row=event.new?.id?event.new:event.old
   if(!row?.id){changed();return}
   if(event.eventType!=='DELETE'&&!event.new?.scene_id){changed();return}
   setTokens(current=>{
    if(event.eventType==='DELETE'||!master&&event.new?.visibility!=='campaign'){
     return current.some(item=>item.id===row.id)?current.filter(item=>item.id!==row.id):current
    }
    const index=current.findIndex(item=>item.id===row.id)
    if(index<0)return [...current,event.new]
    if(Number(current[index].revision)>=Number(event.new.revision))return current
    const next=[...current];next[index]=event.new;return next
   })
  })
  channel.on('postgres_changes',{event:'UPDATE',schema:'public',table:'tabletop_scenes',filter:'id=eq.'+sceneId},changed)
  channel.on('postgres_changes',{event:'*',schema:'public',table:'campaign_characters',filter:'campaign_id=eq.'+id},event=>{
   if(event.eventType==='DELETE'){
    setEntities(current=>current.filter(item=>item.id!==event.old?.id));return
   }
   if(!event.new?.id||!event.new.sheet_data){changed();return}
   void hydrateCampaignCharacters(supabase,[event.new]).then(([row])=>{
    if(!alive||currentSceneRef.current!==sceneId)return
    setEntities(current=>{
     const index=current.findIndex(item=>item.id===row.id)
     if(index<0)return [...current,row]
     if(Number(current[index].revision)>Number(row.revision))return current
     const next=[...current];next[index]=mergeCampaignEntityRows([row],[current[index]])[0];return next
    })
   }).catch(changed)
  })
  channel.on('postgres_changes',{event:'UPDATE',schema:'public',table:'characters',filter:'owner_id=eq.'+user.id},changed)
  channel.subscribe(status=>{if(alive&&status==='SUBSCRIBED')changed()})
  window.addEventListener('focus',changed);window.addEventListener('online',changed)
  return()=>{alive=false;sceneGeneration.current.invalidate();clearTimeout(timer);window.removeEventListener('focus',changed);window.removeEventListener('online',changed);void supabase.removeChannel(channel)}
 },[sceneId,id,user.id,refreshScene,load,master])
 useEffect(()=>{setDraft({name:scene?.name??'',description:scene?.description??'',initial_zoom:clampZoom(Number(scene?.initial_zoom??1))})},[scene?.id,scene?.revision])
 useEffect(()=>{setCamera({zoom:clampZoom(Number(scene?.initial_zoom??1)),x:0,y:0})},[scene?.id])
 useEffect(()=>{const element=viewport.current;if(!element||!scene?.id)return
  const onWheel=event=>{event.preventDefault();if(drag.current||pan.current)return
   const bounds=element.getBoundingClientRect(),next=wheelCamera(wheelNext.current??cameraRef.current,event,bounds)
   wheelNext.current=next
   if(!wheelFrame.current)wheelFrame.current=requestAnimationFrame(()=>{wheelFrame.current=0;const latest=wheelNext.current;if(!latest)return
    if(world.current)world.current.style.transform=`translate(${latest.x}px,${latest.y}px) scale(${latest.zoom})`
    cameraRef.current=latest;setCamera(latest);wheelNext.current=null})
  }
  element.addEventListener('wheel',onWheel,{passive:false})
  return()=>{element.removeEventListener('wheel',onWheel);if(wheelFrame.current)cancelAnimationFrame(wheelFrame.current);wheelFrame.current=0;wheelNext.current=null}
 },[scene?.id,loading])
 useEffect(()=>{setInstances(null)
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
 const imageIds=tokens.map(token=>tokenAssetId(token,visualTeam)).filter(Boolean).sort().join(',')
 useEffect(()=>{if(!imageIds){setTokenImages({});return}let alive=true
  const ids=imageIds.split(',')
  setTokenImages(Object.fromEntries(ids.map(assetId=>[assetId,peekAssetById(user.id,assetId)??null])))
  void assetsById(supabase,user.id,ids).then(rows=>{if(alive)setTokenImages(rows)}).catch(()=>{if(alive)setTokenImages({})})
  return()=>{alive=false}
 },[imageIds,user.id])
 useEffect(()=>{if(!viewport.current)return;const observer=new ResizeObserver(entries=>{const box=entries[0]?.contentRect;if(box)setViewportSize({width:box.width,height:box.height})});observer.observe(viewport.current);return()=>observer.disconnect()},[loading])
 const fit=scene&&viewportSize.width&&viewportSize.height?Math.min((viewportSize.width-24)/scene.width,(viewportSize.height-24)/scene.height):0
 const tokenBase=scene&&fit?Math.max(30,Math.min(scene.width,scene.height)*fit*.09):52

 async function run(operation){if(lock.current)return false;lock.current=true;setBusy(true);setError('')
  try{await operation();if(!await load())throw new Error('A operação pode ter sido concluída, mas a atualização falhou. Recarregue antes de repetir.');return true}
  catch(cause){setError(errorMessage(cause));return false}
  finally{lock.current=false;setBusy(false)}
 }
 const save=async(table,row,patch)=>{const updated=await result(supabase.from(table).update(patch).eq('id',row.id).eq('revision',row.revision).select('*').maybeSingle());if(!updated)throw new Error('O registro mudou em outra sessão. Recarregue e tente novamente.');return updated}
 async function adjustTokenSize(token,step){if(lock.current)return
  const size=Math.max(.4,Math.min(3,Math.round((Number(token.size)+step)*100)/100))
  if(size===Number(token.size))return
  lock.current=true;setSizePreview({id:token.id,size});setError('')
  try{const updated=await result(supabase.rpc('resize_tabletop_token',{p_token:token.id,p_size:size,p_revision:token.revision}))
   sceneGeneration.current.invalidate();setTokens(rows=>rows.map(row=>row.id===updated.id?updated:row));setSizePreview(null)
  }catch(cause){setSizePreview(null)
   if(/Token revision changed/i.test(cause.message??'')){
    const {data:latest}=await supabase.from('tabletop_tokens').select('*').eq('id',token.id).maybeSingle()
    if(latest){setTokens(rows=>rows.map(row=>row.id===latest.id?latest:row));if(Number(latest.size)===Number(token.size)){
      try{const updated=await result(supabase.rpc('resize_tabletop_token',{p_token:token.id,p_size:size,p_revision:latest.revision}));setTokens(rows=>rows.map(row=>row.id===updated.id?updated:row));return}catch{/* outra edição venceu */}
    }}
   }setError('O tamanho mudou em outra sessão. Confira o valor atual.')
  }finally{lock.current=false}
 }
 async function addToken(){if(!master||!scene||!newToken)return
  if(newToken==='free'){
   if(!freeTokenName.trim()){setError('Informe um nome para o token.');return}
   let added
   await run(async()=>{added=await result(supabase.from('tabletop_tokens').insert({scene_id:scene.id,display_name:freeTokenName.trim(),image_asset_id:freeImageId||null,x:.5,y:.5,size:1,visibility:'campaign'}).select('id').single());setSelected(added.id);await refreshScene()})
   if(added){setNewToken('');setFreeTokenName('');setFreeImageId('');setPanel('tokens');setSidebarOpen(true)
    if(freeBlob){const prepared=freeBlob;setFreeBlob(null);await run(async()=>{const token=await result(supabase.from('tabletop_tokens').select('*').eq('id',added.id).single());await saveTokenImage(token,prepared)})}
   }
   return
  }
  const [kind,entityId]=newToken.split(':')
  const selectedEntity=kind==='npc'?npcs.find(item=>item.id===entityId):entities.find(item=>item.id===entityId)
  if(!selectedEntity){setError('Entidade indisponível. Recarregue a cena.');return}
  const payload=kind==='npc'?{scene_id:scene.id,narrative_npc_id:selectedEntity.id,display_name:selectedEntity.name,image_asset_id:selectedEntity.token_asset_id??selectedEntity.portrait_asset_id}:{scene_id:scene.id,campaign_character_id:selectedEntity.id,display_name:selectedEntity.name}
  const ok=await run(async()=>{const added=await result(supabase.from('tabletop_tokens').insert(payload).select('id').single());setSelected(added.id);await refreshScene()},'Token adicionado à cena.')
  if(ok){setNewToken('');setPanel('tokens');setSidebarOpen(true)}
 }
 async function removeToken(token){if(!master)return
  await run(async()=>{const deleted=await result(supabase.from('tabletop_tokens').delete().eq('id',token.id).eq('revision',token.revision).select('id').maybeSingle());if(!deleted)throw new Error('O token mudou em outra sessão. Recarregue antes de remover.');if(selected===token.id)setSelected('');await refreshScene()},'Token removido; a entidade de origem foi preservada.')
 }
 async function manageMyToken(link,action,token=null){if(!scene||scene.status!=='active')return
  await run(async()=>{const tokenId=await result(supabase.rpc('manage_my_tabletop_token',{
   p_scene:scene.id,p_link:link.link_id,p_action:action,p_token:token?.id??null,p_revision:token?.revision??null
  }));if(action==='add')setSelected(tokenId);else if(selected===tokenId)setSelected('');await refreshScene()},action==='add'?'Seu token está na cena.':'Seu token foi removido; a ficha foi preservada.')
 }
 async function chooseMyToken(token,choice){await run(async()=>{
  const updated=await result(supabase.rpc('choose_my_tabletop_token',{p_token:token.id,p_choice:choice,p_revision:token.revision}))
  setTokens(rows=>rows.map(row=>row.id===updated.id?updated:row));await refreshScene();await loadTeam()
 },'Aparência atualizada na ficha e no mapa.')}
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
 async function uploadTokenImage(prepared){const token=currentToken;if(!token)return
  const ok=await run(async()=>{await saveTokenImage(token,prepared)})
  if(!ok)throw new Error('A imagem do token não foi atualizada. Confira o erro na página.')
 }
 async function saveTokenImage(token,prepared){const {blob}=prepared
  const asset=await result(supabase.from('media_assets').insert({campaign_id:id,slot:'token',visibility:'private',mime_type:blob.type,byte_size:blob.size}).select('*').single())
  let uploaded;try{uploaded=await uploadPrivateAsset(supabase,asset,prepared)}catch{throw new Error('Envio não confirmado; a reserva da imagem foi preservada para conferência.')}
  await save('tabletop_tokens',token,{image_asset_id:asset.id})
  invalidatePrivateAsset(tokenImages[token.image_asset_id]);setTokenImages(previous=>({...previous,[asset.id]:uploaded}));setTokenPreview({assetId:asset.id,blob})
  await loadAvailableImages();await refreshScene()
 }
 async function removeScene(){if(!scene||scene.status==='active')return
  if(!window.confirm('Excluir a cena vazia “'+scene.name+'”? O servidor bloqueará se houver mapa, tokens, vínculos ou histórico.'))return
  const ok=await run(async()=>{await result(supabase.rpc('delete_empty_tabletop_scene',{p_scene:scene.id,p_revision:scene.revision}));setSceneId('');setScene(null)},'Cena vazia excluída.')
  if(ok)setModal('')
 }
 async function move(token,origin,position){setPreview({id:token.id,...position})
  try{const {row,conflict}=await persistTokenMove(supabase,token,origin,position,crypto.randomUUID())
   sceneGeneration.current.invalidate();setTokens(rows=>rows.map(item=>item.id===row.id?row:item));setPreview(null)
   if(conflict)setError('Outro participante moveu este token. A posição mais recente foi mantida.')
  }catch{setPreview(null);setError('Não foi possível salvar o movimento. Confira a posição atual.');await refreshScene().catch(()=>{})}
 }
 function startToken(event,token){event.stopPropagation();setSelected(token.id);setPanel('tokens');setSidebarOpen(true);if(!canMove(token)||busy||drag.current)return
  event.currentTarget.setPointerCapture(event.pointerId);drag.current={token,pointer:event.pointerId,origin:{x:Number(token.x),y:Number(token.y)},element:event.currentTarget,next:null,frame:0}
 }
 function tokenMove(event){const current=drag.current;if(current?.pointer!==event.pointerId||!world.current)return
  current.next=point(event,world.current)
  if(!current.frame)current.frame=requestAnimationFrame(()=>{current.frame=0;if(drag.current!==current||!current.next||!world.current)return
   const dx=(current.next.x-current.origin.x)*world.current.clientWidth,dy=(current.next.y-current.origin.y)*world.current.clientHeight
   current.element.style.transform=`translate3d(${dx}px,${dy}px,0) translate(-50%,-50%)`})
 }
 function endToken(event){const current=drag.current;if(current?.pointer!==event.pointerId)return
  if(current.frame)cancelAnimationFrame(current.frame)
  const next=point(event,world.current),{token,origin}=current;drag.current=null
  current.element.style.left=percent(next.x);current.element.style.top=percent(next.y);current.element.style.transform=''
  if(Math.hypot(next.x-origin.x,next.y-origin.y)>0.002)void move(token,origin,next)
  else{current.element.style.left=percent(origin.x);current.element.style.top=percent(origin.y)}
 }
 function cancelToken(event){const current=drag.current;if(current?.pointer!==event.pointerId)return
  if(current.frame)cancelAnimationFrame(current.frame);drag.current=null
  current.element.style.left=percent(current.origin.x);current.element.style.top=percent(current.origin.y);current.element.style.transform=''
 }
 function startPan(event){if(event.target.closest('button')||pan.current)return;event.currentTarget.setPointerCapture(event.pointerId);pan.current={pointer:event.pointerId,x:event.clientX,y:event.clientY,start:cameraRef.current,next:cameraRef.current,frame:0}}
 function movePan(event){const current=pan.current;if(current?.pointer!==event.pointerId)return
  current.next={...current.start,x:current.start.x+event.clientX-current.x,y:current.start.y+event.clientY-current.y}
  if(!current.frame)current.frame=requestAnimationFrame(()=>{current.frame=0;if(pan.current!==current||!world.current)return
   const next=current.next;world.current.style.transform=`translate(${next.x}px,${next.y}px) scale(${next.zoom})`})
 }
 function endPan(event){const current=pan.current;if(current?.pointer!==event.pointerId)return
  if(current.frame)cancelAnimationFrame(current.frame);pan.current=null;cameraRef.current=current.next;setCamera(current.next)
 }
 function zoomBy(step){const bounds=viewport.current?.getBoundingClientRect();if(!bounds)return
  setCamera(value=>zoomCameraAt(value,value.zoom+step,bounds.left+bounds.width/2,bounds.top+bounds.height/2,bounds))
 }
 const tokenItems=useMemo(()=>tokens.map(token=>{
  const position=preview?.id===token.id?preview:token,assetId=tokenAssetId(token,visualTeam)
  return {token,x:position.x,y:position.y,size:sizePreview?.id===token.id?sizePreview.size:Number(token.size),
   asset:tokenImages[assetId],selected:selected===token.id,
   canMove:master||scene?.status==='active'&&token.visibility==='campaign'&&visualTeam.get(token.campaign_character_id)?.owner_id===user.id,
   tokenBase,pendingBlob:tokenPreview?.assetId===assetId?tokenPreview.blob:null}
 }),[tokens,preview,visualTeam,sizePreview,tokenImages,selected,master,scene?.status,user.id,tokenBase,tokenPreview])
 renderHandlers.current={startToken,tokenMove,endToken,cancelToken,clearMapPreview,clearTokenPreview,clearSelection}
 const sidebar=<div className="tt-sidebar-layout"><section className="tt-team" aria-label="Equipe"><div className="sidebar-kicker">EQUIPE <span>{team.length}</span></div>
  <div className="tt-team-list">{team.map(member=>{const stats=[['pv','PV',member.pv_current,member.pv_max],['pe','PE',member.pe_current,member.pe_max],['san','SAN',member.san_current,member.san_max]];const down=(member.pv_current!=null&&Number(member.pv_current)<=0)||(member.san_current!=null&&Number(member.san_current)<=0)||(member.conditions??[]).some(condition=>/ca[ií]do|morrendo/i.test(`${condition.id??''} ${condition.label??''}`));return <article key={member.link_id} className={'tt-member '+(down?'is-down':'')}>
   <div className="tt-member-head"><div className="tt-member-photo"><PrivateImage asset={teamPortraits[member.portrait_asset_id]} variant="portrait" alt="" fallback={<UserRound size={30}/>} /></div><div><strong>{member.name}</strong>{(down||Number(member.pv_current)<=Number(member.pv_max)/2||Number(member.pe_current)<=0)&&<small>{down?'Caído':Number(member.pv_current)<=Number(member.pv_max)/2?'Ferido':'Sem PE'}</small>}</div></div>
   <div className="tt-member-stats">{stats.map(([key,label,current,max])=><div className={'tt-stat tt-stat-'+key} key={key}><span>{label}</span><div className="tt-stat-track"><i style={{width:`${Math.max(0,Math.min(100,Number(max)>0?100*Number(current)/Number(max):0))}%`}}/></div><b>{current??'—'}/{max??'—'}</b></div>)}</div>
  </article>})}{!team.length&&<p className="tt-player-scene">Nenhum personagem vinculado.</p>}</div></section>
  {!master&&<MyCharacterPanel members={myTeam} tokens={myTokens} entities={entities} scene={scene} busy={busy}
   onOpenSheet={setSheetWindowId}
   onOpenTokens={token=>{setSelected(token?.id??'');setPanel('tokens');setSidebarOpen(true)}}
   onSelectToken={token=>{setSelected(token.id);setPanel('tokens');setSidebarOpen(true)}}
   onRemoveToken={(member,token)=>void manageMyToken(member,'remove',token)}
   onAddToken={member=>void manageMyToken(member,'add')}
   onChooseToken={(token,choice)=>void chooseMyToken(token,choice)}/>}
 </div>
 return <Shell mode={master?'mestre':'jogador'} sceneSidebar={sidebar} tabletop><div className="tt-page">
  <header className="tt-header"><Link to={'/campanhas/'+id} className="back-link"><ArrowLeft size={17}/> Campanha</Link><span className="tt-header-divider"/><span className="tt-campaign-name">{campaign?.name??'TABLETOP'}</span><strong className="tt-scene-title">{scene?.name??'Mesa virtual'}</strong>{scene&&scene.status!=='active'&&<span className="tt-prepared">Em preparação</span>}{!sidebarOpen&&<button type="button" className="tt-open-sidebar" onClick={()=>setSidebarOpen(true)} aria-label="Abrir painel de ferramentas"><ChevronLeft size={18}/> Ferramentas</button>}</header>
  {loading?<Spinner/>:<>{error&&<p role="alert" className="tt-toast">{/^(Outro participante moveu|O tamanho mudou|A cena será sincronizada)/.test(error)?error:'Não foi possível concluir. Confira a cena e tente novamente.'}</p>}
   <main className="tt-main"><div className={'tt-stage'+(sidebarOpen?'':' is-collapsed')}><div className="tt-viewport" ref={viewport} onPointerDown={startPan} onPointerMove={movePan} onPointerUp={endPan} onPointerCancel={endPan}>
     {scene?<TabletopWorld scene={scene} fit={fit} camera={camera} mapAsset={mapAsset} mapPreview={mapPreview}
      tokenItems={tokenItems} handlers={renderHandlers} world={world}/>
      :<div className="tt-empty">{master?'Crie uma cena em Cenas para começar.':'O mestre ainda não iniciou uma cena.'}</div>}
    </div>
    {sidebarOpen&&<aside className="tt-right-sidebar" aria-label="Painel do tabletop"><div className="tt-right-heading"><strong>MESA DE JOGO</strong><button type="button" onClick={()=>setSidebarOpen(false)} aria-label="Recolher painel"><ChevronRight size={22}/></button></div><nav className="tt-right-nav" aria-label="Opções do tabletop">{[['tools','Ferramentas'],['tokens','Tokens'],['dice','Rolar dados'],['combat','Combate'],...(master?[['scenes','Cenas']]:[])].map(([key,label])=><button type="button" key={key} className={panel===key?'pressed':''} aria-current={panel===key?'page':undefined} disabled={key==='combat'&&!master&&!scene?.combat_enabled} onClick={()=>setPanel(key)}>{label}</button>)}</nav><div className="tt-side-content" ref={sideContent}>
    {currentToken&&panel==='tokens'&&<section className="tt-context" aria-label="Ações do token"><button className="tt-close" type="button" onClick={()=>setSelected('')} aria-label="Fechar ações do token">×</button><h2>{currentToken.name_visible?currentToken.display_name:'Token desconhecido'}</h2>
     <p>{currentToken.narrative_npc_id?'NPC narrativo':entity?.kind==='creature'?'Criatura':entity?.kind==='npc'?'NPC':entity?'Personagem':'Token livre'} · {canMove(currentToken)?'Movimento autorizado':'Somente consulta'}</p>
     {canMove(currentToken)&&<div className="tt-size-control"><span>Tamanho</span><button type="button" aria-label="Diminuir token" disabled={busy||Number(currentToken.size)<=.4} onClick={()=>void adjustTokenSize(currentToken,-.1)}>−</button><output>{Number(sizePreview?.id===currentToken.id?sizePreview.size:currentToken.size).toFixed(1)}×</output><button type="button" aria-label="Aumentar token" disabled={busy||Number(currentToken.size)>=3} onClick={()=>void adjustTokenSize(currentToken,.1)}>+</button></div>}
     {currentNpc?.portrait_asset_id&&<PrivateImage asset={npcPhoto?.id===currentNpc.portrait_asset_id?npcPhoto:null} variant="portrait" className="tt-npc-photo" alt={'Foto de '+currentNpc.name}/>}
     {entity&&<><div className="tt-resources">{[['pv','PV'],['pe','PE'],['sanidade','SAN']].map(([key,label])=><span key={key}>{label} <strong>{number(entity.sheet_data?.resources?.[key]?.current)??'—'}</strong>/{instances?resourceMax(entity.sheet_data,key,instances):'—'}</span>)}</div><button type="button" className="tt-open-sheet" onClick={()=>setSheetWindowId(entity.id)}>Abrir ficha</button><p>Condições: {entity.sheet_data?.conditions?.map(condition=>condition.label??condition.id).join(', ')||'Nenhuma'}</p></>}
     {master&&<details className="tt-panel"><summary>Configurar token</summary>
      <label>Nome do token<input maxLength={120} value={tokenNameDraft} disabled={!currentToken.name_visible} onChange={event=>setTokenNameDraft(event.target.value)}/></label>
      <button type="button" className="btn btn-outline" disabled={busy||!currentToken.name_visible||!tokenNameDraft.trim()||tokenNameDraft.trim()===currentToken.display_name} onClick={()=>void run(async()=>{await save('tabletop_tokens',currentToken,{display_name:tokenNameDraft.trim()});await refreshScene()})}>Salvar nome</button>
      <label className="tt-check"><input type="checkbox" checked={currentToken.visibility==='campaign'} onChange={()=>void run(async()=>{await save('tabletop_tokens',currentToken,{visibility:currentToken.visibility==='campaign'?'master':'campaign'});await refreshScene()})}/>Visível aos jogadores</label>
      {(entity||currentNpc)&&<label className="tt-check"><input type="checkbox" checked={currentToken.name_visible} onChange={()=>void run(async()=>{await save('tabletop_tokens',currentToken,{name_visible:!currentToken.name_visible,display_name:currentToken.name_visible?'Desconhecido':currentNpc?.name??entity?.name??currentToken.display_name});await refreshScene()})}/>Mostrar nome</label>}
      <label>Estado visual<select value={currentToken.visual_state} onChange={event=>void run(async()=>{await save('tabletop_tokens',currentToken,{visual_state:event.target.value});await refreshScene()})}><option value="normal">Normal</option><option value="wounded">Ferido</option><option value="down">Caído</option><option value="marked">Marcado</option></select></label>
      {entity?.kind!=='player_character'&&<><label>Imagem existente<select value={currentToken.image_asset_id??''} onChange={event=>void run(async()=>{await save('tabletop_tokens',currentToken,{image_asset_id:event.target.value||null});await refreshScene()})}><option value="">Sem imagem personalizada</option>{availableImages.filter(asset=>!currentToken.campaign_character_id||asset.slot==='token').map(asset=><option value={asset.id} key={asset.id}>{asset.slot==='portrait'?'Retrato':'Token'} · {new Date(asset.created_at).toLocaleDateString('pt-BR')} · {asset.id.slice(0,8)}</option>)}</select></label><ImageUploadEditor profile="token" label="Enviar imagem do computador" disabled={busy} onConfirm={uploadTokenImage}/></>}
      <button type="button" className="btn btn-outline" disabled={busy} onClick={()=>void removeToken(currentToken)}>Remover token</button>
     </details>}
    </section>}
    <section className="tt-drawer" aria-label={panel==='tokens'?'Tokens':panel==='dice'?'Rolar dados':panel==='scenes'?'Cenas':panel==='combat'?'Combate':'Ferramentas'}>
     {panel==='tools'&&<><h2>Ferramentas</h2><div className="tt-tool-list"><button type="button" onClick={()=>zoomBy(-.2)}><Minus size={16}/> Reduzir zoom</button><span>{Math.round(camera.zoom*100)}%</span><button type="button" onClick={()=>zoomBy(.2)}><Plus size={16}/> Aumentar zoom</button><button type="button" onClick={()=>setCamera({zoom:1,x:0,y:0})}><Focus size={16}/> Ajustar mapa à tela</button><button type="button" onClick={()=>{void load();void refreshScene().catch(cause=>setError(errorMessage(cause)))}}><RotateCcw size={16}/> Atualizar cena</button>{master&&<button type="button" onClick={()=>setModal('edit')}><Settings2 size={16}/> Configurar cena</button>}</div></>}
     {panel==='tokens'&&<><h2>Tokens da cena</h2>{master&&<div className="tt-token-add"><label>Adicionar token<select value={newToken} onChange={event=>setNewToken(event.target.value)}><option value="">Escolha uma opção</option><option value="free">Token livre, sem ficha</option>{entities.filter(item=>!tokens.some(token=>token.campaign_character_id===item.id)).map(item=><option key={item.id} value={'character:'+item.id}>{item.name} · Ficha</option>)}{npcs.filter(item=>!tokens.some(token=>token.narrative_npc_id===item.id)).map(item=><option key={item.id} value={'npc:'+item.id}>{item.name} · NPC narrativo</option>)}</select></label>
      {newToken==='free'&&<><label>Nome<input maxLength={120} value={freeTokenName} onChange={event=>setFreeTokenName(event.target.value)} placeholder="Nome do token"/></label><label>Imagem existente<select value={freeImageId} onChange={event=>{setFreeImageId(event.target.value);setFreeBlob(null)}}><option value="">Sem imagem</option>{availableImages.map(asset=><option value={asset.id} key={asset.id}>{asset.slot==='portrait'?'Retrato':'Token'} · {new Date(asset.created_at).toLocaleDateString('pt-BR')} · {asset.id.slice(0,8)}</option>)}</select></label>{freeImageId&&<PrivateImage asset={chosenImage} variant="token" className="tt-image-choice" alt="Prévia da imagem escolhida" fallback={<UserRound aria-hidden="true"/>}/>}<ImageUploadEditor profile="token" label="Escolher imagem do computador" disabled={busy} onConfirm={prepared=>{setFreeBlob(prepared);setFreeImageId('')}}/>{freeBlob&&<small>Imagem pronta para enviar.</small>}</>}
      <button type="button" className="btn btn-accent" disabled={busy||!newToken||(newToken==='free'&&!freeTokenName.trim())} onClick={()=>void addToken()}>Adicionar token</button></div>}
      {tokens.length?<ul className="tt-token-list">{tokens.map(token=>{const assetId=tokenAssetId(token,visualTeam),own=myTeam.some(member=>member.link_id===token.campaign_character_id),sheet=entities.find(item=>item.id===token.campaign_character_id)?.sheet_data;return <li key={token.id}><span className="tt-token-thumb">{tokenImages[assetId]?<PrivateImage asset={tokenImages[assetId]} variant="token" alt="" fallback={<UserRound aria-hidden="true"/>}/>:<UserRound aria-hidden="true"/>}</span><span className="tt-token-list-name">{master||token.name_visible?token.display_name:'Token desconhecido'}</span><button type="button" className="btn btn-outline" onClick={()=>{setSelected(token.id);setPanel('tokens')}}>Selecionar</button>{master&&<button type="button" className="btn btn-outline" disabled={busy} onClick={()=>void removeToken(token)} aria-label={'Remover token '+token.display_name}>Remover</button>}{own&&<div className="tt-appearance" role="group" aria-label={'Aparência de '+token.display_name}>{tokenGallery(sheet).map(item=><button type="button" key={item.id} disabled={busy||isSheetDown(sheet)||sheet?.modules?.token_state_v1?.active_id===item.id} onClick={()=>void chooseMyToken(token,item.id)}>{item.name}</button>)}{isSheetDown(sheet)&&<span>Caído / Morrendo</span>}</div>}</li>})}</ul>:<p>Nenhum token nesta cena.</p>}</>}
     {panel==='dice'&&<DicePanel client={supabase} campaignId={id} master={master} tabletop/>}
     {panel==='combat'&&<><h2>Combate</h2><p>{scene?.combat_enabled?'Combate ativado para esta cena.':'Aguardando ativação pelo mestre.'}</p>{master&&scene&&<button type="button" className="btn btn-outline" disabled={busy} onClick={()=>void run(async()=>{setScene(await save('tabletop_scenes',scene,{combat_enabled:!scene.combat_enabled}));await refreshScene()})}>{scene.combat_enabled?'Desativar combate':'Ativar combate'}</button>}</>}
     {panel==='scenes'&&master&&<><h2>Cenas</h2><div className="tt-scene-list">{scenes.map((item,index)=><div key={item.id} className={'tt-scene-row '+(item.id===sceneId?'viewing':'')}><button type="button" className="tt-scene-name" onClick={()=>setSceneId(item.id)}>{item.status==='active'&&<span className="tt-live-dot"/>}{item.name}</button>{item.status==='active'?<small>Ativa</small>:<button type="button" className="tt-activate" disabled={busy} onClick={()=>void activate(item)}>Ativar cena</button>}<div className="tt-order"><button type="button" aria-label={'Subir '+item.name} disabled={busy||index===0} onClick={()=>void reorder(item,scenes[index-1])}>↑</button><button type="button" aria-label={'Descer '+item.name} disabled={busy||index===scenes.length-1} onClick={()=>void reorder(item,scenes[index+1])}>↓</button></div></div>)}</div><button type="button" className="tt-new-scene" disabled={busy} onClick={()=>setModal('create')}>+ Nova cena</button></>}
    </section></div></aside>}
   </div></main>
  </>}
  {sheetWindowId&&<Modal className="tt-sheet-modal" ariaLabel="Ficha do personagem" onClose={closeSheetWindow}><div className="tt-sheet-window"><div className="tt-sheet-window-bar"><span>FICHA DO PERSONAGEM</span><button type="button" onClick={closeSheetWindow} aria-label="Fechar ficha"><X size={20}/></button></div><div className="tt-sheet-window-body"><Suspense fallback={<Spinner/>}><FloatingCharacter characterId={sheetWindowId} embeddedCampaignId={id} embedded onClose={closeSheetWindow}/></Suspense></div></div></Modal>}
  {modal&&master&&<div className="tt-modal-backdrop" onClick={event=>{if(event.target===event.currentTarget)setModal('')}}><section className="tt-modal" role="dialog" aria-modal="true" aria-label={modal==='create'?'Nova cena':'Configurar cena'}><button type="button" className="tt-close" onClick={()=>setModal('')} aria-label="Fechar">×</button>
   {modal==='create'?<form onSubmit={createScene}><h2>Nova cena</h2><label>Nome<input required maxLength={120} value={newName} onChange={event=>setNewName(event.target.value)}/></label><ImageUploadEditor profile="map" label={newMap?'Trocar mapa selecionado':'Selecionar mapa (opcional)'} disabled={busy} onConfirm={prepared=>setNewMap(prepared)}/>{newMap&&<p className="tt-hint">Mapa enquadrado e pronto para envio.</p>}<button className="btn btn-accent" disabled={busy||!newName.trim()}>Criar cena</button></form>
   :scene&&<><h2>Configurar cena</h2><label>Nome<input maxLength={120} value={draft.name} onChange={event=>setDraft({...draft,name:event.target.value})}/></label><label>Descrição<textarea maxLength={5000} value={draft.description} onChange={event=>setDraft({...draft,description:event.target.value})}/></label><label>Zoom inicial<input type="number" min="0.25" max="3" step="0.05" value={draft.initial_zoom} onChange={event=>setDraft({...draft,initial_zoom:event.target.value})}/></label><button className="btn btn-accent" disabled={busy||!draft.name.trim()} onClick={()=>void run(async()=>{setScene(await save('tabletop_scenes',scene,{name:draft.name.trim(),description:draft.description,initial_zoom:Number(draft.initial_zoom)}));await refreshScene()},'Cena salva.')}>Salvar cena</button><ImageUploadEditor profile="map" label={scene.map_asset_id?'Substituir mapa':'Enviar mapa'} disabled={busy} onConfirm={uploadMap}/>{scene.map_asset_id&&<button className="btn btn-outline" disabled={busy} onClick={()=>void run(async()=>{setScene(await save('tabletop_scenes',scene,{map_asset_id:null}));await refreshScene()},'Mapa desvinculado; arquivo preservado.')}>Remover mapa</button>}<button className="btn btn-outline" disabled={busy} onClick={()=>void run(async()=>{const copy=await result(supabase.from('tabletop_scenes').insert({campaign_id:id,name:scene.name+' (cópia)',description:scene.description,map_asset_id:scene.map_asset_id,width:scene.width,height:scene.height,initial_zoom:scene.initial_zoom}).select('*').single());setSceneId(copy.id);setModal('')},'Cena duplicada sem tokens.')}>Duplicar cena</button><button className="btn btn-danger-outline" disabled={busy||scene.status==='active'} onClick={()=>void removeScene()}>Excluir cena vazia</button>{scene.status==='active'&&<p className="tt-hint">A cena ativa não pode ser excluída.</p>}</>}
  </section></div>}
 </div></Shell>
}
