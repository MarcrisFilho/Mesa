import {lazy,Suspense,useCallback,useEffect,useMemo,useRef,useState} from 'react'
import {Link,useParams,useSearchParams} from 'react-router-dom'
import {ArrowLeft,ChevronLeft,ChevronRight,Focus,Minus,Plus,RotateCcw,Scan,Settings2,Swords,UserRound,PanelsTopLeft} from 'lucide-react'
import Shell from '../components/Shell'
import {Modal,Spinner} from '../components/UI'
import {useAuth} from '../context/AuthContext'
import {supabase} from '../lib/supabase'
import {prepareTabletopMap} from '../lib/tabletop-map'
import ImageUploadEditor from '../components/ImageUploadEditor'
import PrivateImage from '../components/PrivateImage'
import {assetsById,campaignMediaScope,expandedPrivateImagesEnabled,invalidatePrivateAsset,invalidatePrivateAssetMetadata,invalidateProtectedTokenImage,peekAssetById,revokePrivateImageContext} from '../lib/private-image-cache'
import {obsoleteSceneImages} from '../lib/private-image-policy'
import {createSceneNoticeQueue,createSceneRequestGate,readActiveScene,requestSceneImageCleanup,saveTabletopRow,sceneImageWasReplaced,subscribeSceneChanges} from '../lib/tabletop-scene-sync'
import {errorMessage} from '../lib/utils'
import {calculateResource} from '../domain/rules/character-calculations'
import {mergeCampaignEntityRows,mergeTeamStatusRows,patchCampaignTeamVitals,patchOriginalLinkRows,patchTeamStatusRow} from '../lib/campaign-character-links'
import {clampZoom,wheelCamera,zoomCameraAt} from '../lib/tabletop-camera'
import {applyTokenChange,clampTokenSize,mergeTokenSnapshot,tabletopTokenAppearance,tokenTransform} from '../lib/tabletop-token-motion'
import {mergeFog} from '../lib/tabletop-fog.js'
import {cacheKey,cacheScope,currentQueryIdentity,dropCampaignAccess,fetchCached,guardedQuery,queryClient} from '../lib/query-cache'
import {campaignEntitiesQuery,campaignQuery,narrativeNpcsQuery} from '../lib/mesa-queries'
import {createCharacterRepository} from '../lib/character-repository'
import {uploadPrivateAsset} from '../lib/image-upload.js'
import {tokenGallery,isDown as isSheetDown} from '../domain/rules/character-token.js'
import DicePanel from '../components/character/DicePanel'
import {TabletopWorld} from '../components/tabletop/TabletopWorld'
import {SceneCover,SceneList} from '../components/tabletop/SceneCards'
import useTokenGestures from '../components/tabletop/useTokenGestures'
import MyCharacterPanel from '../components/tabletop/MyCharacterPanel'
import useCharacterTokenCatalogue from '../components/character/useCharacterTokenCatalogue.js'
import {availableLegacyTokenKeys} from '../lib/character-token-variants.js'
import TabletopSheetWindow from '../components/tabletop/TabletopSheetWindow'
import TabletopMasterPanel from '../components/tabletop/TabletopMasterPanel.jsx'
import MasterWindow from '../components/tabletop/MasterWindow.jsx'
import TabletopEncounter from '../components/encounters/TabletopEncounter'
import './tabletop.css'

const EncounterPlanner=lazy(()=>import('../components/encounters/EncounterPlanner.jsx'))

const result=async query=>{const {data,error}=await query;if(error)throw error;return data}
const number=value=>typeof value==='number'&&Number.isFinite(value)?value:null
const isDown=member=>Boolean(member&&(member.pv_current!=null&&Number(member.pv_current)<=0||member.san_current!=null&&Number(member.san_current)<=0||(member.conditions??[]).some(condition=>/ca[ií]do|morrendo/i.test(`${condition.id??''} ${condition.label??''}`))))
const tokenAssetId=(token,team)=>token.variant_image_key?null:tabletopTokenAppearance(token,team?.get(token.campaign_character_id)).assetId
const emptyFog=Object.freeze({})
function revokeRemovedTokenImages(previous,next,context,user){
 const currentIds=new Set(next.map(token=>token.id))
 const visibleAssets=new Set(next.flatMap(token=>[token.image_asset_id,token.automatic_image_asset_id]))
 const removed=new Set(previous.filter(token=>!currentIds.has(token.id))
  .flatMap(token=>[token.image_asset_id,token.automatic_image_asset_id]).filter(Boolean))
 for(const assetId of removed)if(!visibleAssets.has(assetId))revokePrivateImageContext(context,assetId)
 const visibleVariants=new Set(next.map(token=>token.variant_image_key).filter(Boolean))
 for(const token of previous)if(token.variant_image_key&&!visibleVariants.has(token.variant_image_key))
  invalidateProtectedTokenImage(user,context,token.variant_image_key)
}
function reconcileSceneImages(previous,next,master){
 if(!expandedPrivateImagesEnabled())return
 for(const {context,id} of obsoleteSceneImages(previous,next,{master}))revokePrivateImageContext(context,id)
}
const resourceMax=(sheet,key,instances)=>{try{return calculateResource(sheet,key,instances).effective??'—'}catch{return '—'}}
const ordered=rows=>[...rows].sort((a,b)=>a.sort_order-b.sort_order||new Date(b.created_at)-new Date(a.created_at))

export default function TabletopPage(){
 const {id}=useParams(),{user,account}=useAuth()
 const [params]=useSearchParams()
 const scope=cacheScope(user,account)
 const [campaign,setCampaign]=useState(null),[scenes,setScenes]=useState([]),[sceneId,setSceneId]=useState(''),[scene,setScene]=useState(null)
 const [tokens,setTokens]=useState([]),[entities,setEntities]=useState([]),[npcs,setNpcs]=useState([]),[npcPhoto,setNpcPhoto]=useState(null),[instances,setInstances]=useState(null)
 const [fog,setFog]=useState(null),[fogEditor,setFogEditor]=useState({sceneId:'',mode:''}),[fogSelected,setFogSelected]=useState(''),[fogPending,setFogPending]=useState('')
 const fogWrite=useRef(null)
 const [selected,setSelected]=useState('')
 const [draft,setDraft]=useState(null),[newName,setNewName]=useState(''),[newMap,setNewMap]=useState(null),[newCover,setNewCover]=useState(null)
 const [freeTokenName,setFreeTokenName]=useState(''),[freeImageId,setFreeImageId]=useState(''),[freeBlob,setFreeBlob]=useState(null)
 const [availableImages,setAvailableImages]=useState([]),[chosenImage,setChosenImage]=useState(null),[tokenNameDraft,setTokenNameDraft]=useState('')
 const [mapAsset,setMapAsset]=useState(null),[mapPreview,setMapPreview]=useState(null),[tokenImages,setTokenImages]=useState({}),[tokenPreview,setTokenPreview]=useState(null),[sceneCovers,setSceneCovers]=useState({}),[camera,setCamera]=useState({zoom:1,x:0,y:0}),[viewportSize,setViewportSize]=useState({width:0,height:0})
 const [busy,setBusy]=useState(false),[loading,setLoading]=useState(true),[error,setError]=useState(''),[panel,setPanel]=useState(params.get('aba')==='combate'?'combat':'dice'),[sidebarOpen,setSidebarOpen]=useState(true),[modal,setModal]=useState('')
 const [masterOpen,setMasterOpen]=useState(params.get('aba')==='combate'),[masterTab,setMasterTab]=useState(params.get('aba')==='combate'?'combat':'characters')
 const [masterSelection,setMasterSelection]=useState(''),[masterDetail,setMasterDetail]=useState('general')
 const [planningCombat,setPlanningCombat]=useState(false)
 const masterOpener=useRef(null)
 const closeMaster=useCallback(()=>setMasterOpen(false),[])
 const [sceneToDelete,setSceneToDelete]=useState(null)
 const [sheetWindowId,setSheetWindowId]=useState('')
 const [combatSlot,setCombatSlot]=useState(null),[encounterLive,setEncounterLive]=useState(false)
 const tokensRef=useRef(tokens),tokenImagesRef=useRef(tokenImages),tokenImagesContext=useRef('')
 tokensRef.current=tokens;tokenImagesRef.current=tokenImages
 const [team,setTeam]=useState([]),[teamPortraits,setTeamPortraits]=useState({})
 const teamRef=useRef(team),entitiesRef=useRef(entities),scenesRef=useRef(scenes),campaignRef=useRef(campaign),lastSync=useRef(0),tokenSync=useRef(null),inventoryLoaded=useRef(null)
 teamRef.current=team
 entitiesRef.current=entities
 scenesRef.current=scenes
 campaignRef.current=campaign
 const world=useRef(null),viewport=useRef(null),sideContent=useRef(null),drag=useRef(null),pan=useRef(null),lock=useRef(false),generation=useRef(0),sceneGeneration=useRef(createSceneRequestGate()),activeCheck=useRef(createSceneRequestGate()),activeSceneRef=useRef(''),currentSceneRef=useRef(sceneId)
 const cameraRef=useRef(camera),wheelFrame=useRef(0),wheelNext=useRef(null)
 const sceneSnapshot=useRef(null),deletedTokens=useRef(new Set()),refreshSceneRef=useRef(null)
 const renderHandlers=useRef(null)
 const clearMapPreview=useCallback(()=>setMapPreview(null),[])
 const clearTokenPreview=useCallback(()=>setTokenPreview(null),[])
 const clearSelection=useCallback(()=>setSelected(''),[])
 useEffect(()=>{cameraRef.current=camera},[camera])
 useEffect(()=>{if(sidebarOpen&&sideContent.current)sideContent.current.scrollTop=0},[panel,selected,sidebarOpen])
 useEffect(()=>()=>{
  const gesture=pan.current;pan.current=null
  if(gesture?.frame)cancelAnimationFrame(gesture.frame)
  if(gesture?.element.hasPointerCapture(gesture.pointer))gesture.element.releasePointerCapture(gesture.pointer)
 },[sceneId])
 useEffect(()=>{if(!error)return;const timer=setTimeout(()=>setError(''),4500);return()=>clearTimeout(timer)},[error])
 const sceneAssetIds=useRef([])
 currentSceneRef.current=sceneId
 sceneAssetIds.current=[...new Set([
  ...scenes.flatMap(item=>[item.map_asset_id,item.cover_asset_id]),
  ...tokens.flatMap(token=>[token.image_asset_id,token.automatic_image_asset_id])
 ].filter(Boolean))]
 const master=campaign?.owner_id===user.id&&['admin','master'].includes(account?.role)
 const hasMasterRole=['admin','master'].includes(account?.role),masterRef=useRef(master)
 masterRef.current=master
 const activeScene=scenes.find(item=>item.status==='active')
 const currentToken=tokens.find(item=>item.id===selected),entity=entities.find(item=>item.id===currentToken?.campaign_character_id),currentNpc=npcs.find(item=>item.id===currentToken?.narrative_npc_id)
 const masterToken=tokens.find(item=>item.id===masterSelection)
 const entityTeam=team.find(row=>row.link_id===entity?.id)
 useEffect(()=>setTokenNameDraft(masterToken?.display_name??''),[masterToken?.id,masterToken?.display_name])
 const loadAvailableImages=useCallback(async()=>{
  const rows=await result(supabase.from('media_assets').select('id,slot,created_at,object_path,campaign_id,visibility').eq('campaign_id',id).in('slot',['token','portrait']).eq('visibility','private').order('created_at',{ascending:false}).limit(100))
  setAvailableImages(rows??[])
 },[id])
 useEffect(()=>{if(!freeImageId){setChosenImage(null);return}let alive=true
  setChosenImage(peekAssetById(user.id,freeImageId)??null)
  void assetsById(supabase,user.id,[freeImageId]).then(rows=>{if(alive)setChosenImage(rows[freeImageId]??null)}).catch(()=>{if(alive)setChosenImage(null)})
  return()=>{alive=false}
 },[freeImageId,user.id])
 const myTeam=team.filter(item=>item.owner_id===user.id)
 const ownCatalogue=useCharacterTokenCatalogue(supabase,user.id,!master?myTeam[0]?.link_id:null)
 const ownLegacyKeys=useMemo(()=>availableLegacyTokenKeys(ownCatalogue.rows),[ownCatalogue.rows])
 const visualKey=team.map(item=>`${item.link_id}:${item.owner_id}:${isDown(item)}`).join('|')
 const visualTeam=useMemo(()=>new Map(team.map(item=>[item.link_id,{owner_id:item.owner_id,down:isDown(item)}])),[visualKey])
 const fogMode=master&&fogEditor.sceneId===sceneId&&masterTab==='scenes'&&masterOpen?fogEditor.mode:''
 const fogAreas=fog?.scene_id===sceneId?fog.areas:emptyFog
 const fogRevision=fog?.scene_id===sceneId?fog.revision:0
 const canMove=useCallback(token=>!fogMode&&(master||scene?.status==='active'&&token.visibility==='campaign'&&visualTeam.get(token.campaign_character_id)?.owner_id===user.id),
  [master,scene?.status,visualTeam,user.id,fogMode])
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
 useEffect(()=>{let timer,alive=true,subscribed=false,started=false,lastJoin=0
  const start=()=>{if(!started&&alive){started=true;void loadTeam()}}
  const fallback=setTimeout(start,180)
  const changed=()=>{clearTimeout(timer);timer=setTimeout(()=>{if(alive)void loadTeam(true)},90)}
  const channel=supabase.channel('mesa-team-'+id+'-'+user.id+'-'+crypto.randomUUID(),{config:{postgres_changes_options:{wait:true}}})
   .on('postgres_changes',{event:'*',schema:'public',table:'tabletop_team_status',filter:'campaign_id=eq.'+id},event=>{
    if(!alive)return
    const next=event.new
    if(event.eventType!=='UPDATE'||!next?.link_id||next.campaign_id!==id||!next.updated_at
     ||!['pv_current','pe_current','san_current','portrait_asset_id','conditions'].every(key=>Object.hasOwn(next,key))){changed();return}
    const previous=teamRef.current.find(item=>item.link_id===next.link_id)
    if(!previous){changed();return}
    const key=cacheKey.team(scope,id)
    queryClient.setQueryData(key,old=>patchTeamStatusRow(old,next))
    queryClient.setQueryData(cacheKey.campaignPart(scope,id,'entities'),old=>patchCampaignTeamVitals(old,next))
    setTeam(current=>patchTeamStatusRow(current,next))
    setEntities(current=>patchCampaignTeamVitals(current,next))
    if(next.portrait_asset_id&&next.portrait_asset_id!==previous.portrait_asset_id){
     const cached=peekAssetById(user.id,next.portrait_asset_id)
     if(cached)setTeamPortraits(current=>({...current,[next.portrait_asset_id]:cached}))
     else void assetsById(supabase,user.id,[next.portrait_asset_id]).then(images=>{if(alive)setTeamPortraits(current=>({...current,...images}))}).catch(changed)
    }
   })
   .subscribe(status=>{if(status==='SUBSCRIBED'&&alive){lastJoin=Date.now();if(subscribed||started)changed();else start();subscribed=true;clearTimeout(fallback)}})
  const focus=()=>{if(Date.now()-lastSync.current>=15_000)changed()}
  const online=()=>{if(Date.now()-lastJoin>=1000)changed()}
  window.addEventListener('focus',focus);window.addEventListener('online',online)
  return()=>{alive=false;teamRequest.current++;clearTimeout(fallback);clearTimeout(timer);window.removeEventListener('focus',focus);window.removeEventListener('online',online);void supabase.removeChannel(channel)}
 },[id,user.id,loadTeam,scope])

 const fetchRoster=useCallback(fresh=>fetchCached(campaignEntitiesQuery(supabase,scope,id,fresh),{fresh}),[scope,id])
 const loadRoster=useCallback(async(fresh=true)=>{
  const request=generation.current
  const rows=await fetchRoster(fresh)
  if(request===generation.current)setEntities(old=>mergeCampaignEntityRows(rows,old))
 },[fetchRoster])
 const fetchNpcs=useCallback(fresh=>fetchCached(narrativeNpcsQuery(supabase,scope,id),{fresh}),[scope,id])
 const clearPlayerScene=useCallback(()=>{
  for(const assetId of sceneAssetIds.current)invalidatePrivateAssetMetadata(assetId)
  revokePrivateImageContext(campaignMediaScope(id,'scene:'+currentSceneRef.current),undefined,{retainBytes:!expandedPrivateImagesEnabled()})
  sceneGeneration.current.invalidate();setScene(null);setTokens([]);setTokenImages({})
 },[id])

 const load=useCallback(async(recover=false,scenesOnly=false)=>{
  const request=++generation.current
  try{
   const current=scenesOnly&&campaignRef.current?.id===id?campaignRef.current:await fetchCached(campaignQuery(supabase,scope,id),{fresh:true})
   const owns=current.owner_id===user.id&&['admin','master'].includes(account?.role)
   const [sceneRows,roster,narrativeNpcs]=await Promise.all([
    result(owns?supabase.from('tabletop_scenes').select('*').eq('campaign_id',id).order('sort_order'):supabase.from('tabletop_scenes').select('*').eq('campaign_id',id).eq('status','active')),
    scenesOnly?null:fetchRoster(recover),scenesOnly?null:fetchNpcs(recover)
   ])
   if(request!==generation.current)return true
   const list=ordered(sceneRows??[]),active=list.find(item=>item.status==='active')
   const priorActive=activeSceneRef.current
   if(owns||currentSceneRef.current===(active?.id??''))reconcileSceneImages(scenesRef.current,list,owns)
   if(!owns&&currentSceneRef.current&&currentSceneRef.current!==(active?.id??''))clearPlayerScene()
   setCampaign(current);setScenes(list)
   if(!scenesOnly){setEntities(old=>mergeCampaignEntityRows(roster,old));setNpcs(narrativeNpcs??[]);lastSync.current=Date.now()}
   setScene(previous=>list.find(row=>row.id===previous?.id&&Number(row.revision)>Number(previous.revision))??previous)
   setSceneId(previous=>{
    if(priorActive&&!active)return ''
    if(owns&&previous&&previous!==priorActive&&list.some(item=>item.id===previous))return previous
    return active?.id??''
   })
   activeSceneRef.current=active?.id??''
   setError('')
   return true
  }catch(cause){if(request===generation.current){dropCampaignAccess(scope,id,user.id);sceneGeneration.current.invalidate();teamRequest.current++
   setCampaign(null);setScenes([]);setEntities([]);setNpcs([]);setScene(null);setSceneId('');setTokens([]);setTeam([]);setTeamPortraits({});setMapAsset(null);setTokenImages({});setNpcPhoto(null);setAvailableImages([]);setChosenImage(null);setSheetWindowId('');setPanel('dice');setError(errorMessage(cause))}return false}
  finally{if(request===generation.current)setLoading(false)}
 },[id,user.id,account?.role,scope,fetchRoster,fetchNpcs,clearPlayerScene])

 const checkActive=useCallback(async()=>{
  const serial=activeCheck.current.next(),request=generation.current
  try{
   const active=await readActiveScene(supabase,id),next=active?.id??''
   if(!activeCheck.current.isCurrent(serial)||request!==generation.current)return
   if(!active&&currentSceneRef.current){void load(true);return}
   if(next!==currentSceneRef.current){
    // Require a new RLS-checked asset row before using any cached signed URL again.
    clearPlayerScene();setSceneId(next)
   }else if(active){
    if(Number(active.revision)>=Number(scenesRef.current[0]?.revision??0))
     reconcileSceneImages(scenesRef.current,[active],false)
    setScene(current=>current?.id===next&&Number(current.revision)<Number(active.revision)?active:current)
   }
   activeSceneRef.current=next
   setScenes(current=>active?(current[0]?.id===next&&Number(current[0].revision)>=Number(active.revision)?current:[active]):[])
  }catch{/* Os próximos avisos de Realtime ou de reconexão conferem a cena. */}
 },[id,load,clearPlayerScene])

 // Eventos são somente avisos; cada cliente consulta novamente as linhas autorizadas.
 useEffect(()=>{
  let rosterTimer,alive=true,started=false,subscribed=false,lastJoin=0
  const start=()=>{if(alive&&!started){started=true;void load()}}
  const fallback=setTimeout(start,180)
  const rosterChanged=()=>{clearTimeout(rosterTimer);rosterTimer=setTimeout(()=>{if(alive)void loadRoster().catch(()=>{})},100)}
  const patchRoster=patch=>{
   queryClient.setQueryData(cacheKey.campaignPart(scope,id,'entities'),patch)
   setEntities(patch)
  }
  const onLink=event=>{
   if(!alive)return
   const next=event.new
   if(event.eventType==='DELETE'&&event.old?.id){
    if(!entitiesRef.current.some(row=>row.id===event.old.id))return
    void queryClient.invalidateQueries({queryKey:cacheKey.campaignPart(scope,id,'links'),exact:true,refetchType:'none'})
    patchRoster(rows=>rows?.filter(row=>row.id!==event.old.id))
    setSheetWindowId(current=>current===event.old.id?'':current)
    rosterChanged();return
   }
   if(!next?.id||next.campaign_id!==id||!next.sheet_data||next.link_state==='live'||event.errors?.length){rosterChanged();return}
   void queryClient.invalidateQueries({queryKey:cacheKey.campaignPart(scope,id,'links'),exact:true,refetchType:'none'})
   patchRoster(rows=>{
    if(!rows)return rows
    if(!rows.some(row=>row.id===next.id))return [...rows,next]
    return rows.map(row=>row.id===next.id&&Number(row.revision)<=Number(next.revision)?next:row)
   })
  }
  const onOriginal=event=>{
   if(!alive)return
   const original=event.new
   if(original?.id&&!entitiesRef.current.some(row=>row.link_state==='live'&&row.source_character_id===original.id))return
   if(!original?.sheet_data||!original.name||original.owner_id!==user.id||!Number.isFinite(Number(original.revision))||event.errors?.length){rosterChanged();return}
   patchRoster(rows=>patchOriginalLinkRows(rows,original))
  }
  const sceneNotices=createSceneNoticeQueue({campaignId:id,getScenes:()=>scenesRef.current,onFlush:({recover,verifyCampaign})=>{
    if(recover){
     const sceneBefore=currentSceneRef.current
     void load(true).then(ok=>{if(alive&&ok&&sceneBefore===currentSceneRef.current)void refreshSceneRef.current(true).catch(()=>{})})
    }else if(masterRef.current)void load(false,!verifyCampaign)
    else void checkActive()
  }})
  const changed=(source,event)=>{
   if(!alive)return
   if(!started){start();return}
   sceneNotices.notify(source,event)
  }
  const unsubscribe=subscribeSceneChanges(supabase,{campaignId:id,userId:user.id,master:hasMasterRole,onChange:changed,onLink,onOriginal,onStatus:status=>{
   if(!alive||status!=='SUBSCRIBED')return
   lastJoin=Date.now()
   if(subscribed||started)changed('reconnect');else start()
   subscribed=true;clearTimeout(fallback)
  }})
  const focus=()=>{if(Date.now()-lastSync.current>=15_000)changed('focus')}
  const online=()=>{if(Date.now()-lastJoin>=1000)changed('online')}
  window.addEventListener('focus',focus);window.addEventListener('online',online)
  return()=>{alive=false;generation.current++;activeCheck.current.invalidate();sceneNotices.close();clearTimeout(rosterTimer);clearTimeout(fallback);window.removeEventListener('focus',focus);window.removeEventListener('online',online);void unsubscribe()}
 },[id,user.id,load,loadRoster,checkActive,hasMasterRole,scope])

 const refreshScene=useCallback(async(recover=false)=>{
  if(!sceneId)return
  if(recover&&tokenSync.current?.id===sceneId&&Date.now()-tokenSync.current.started<350)return
  tokenSync.current={id:sceneId,started:Date.now()}
  const request=sceneGeneration.current.next()
  const changes=new Map()
  sceneSnapshot.current=changes
  try{
  const [current,sceneTokens]=await Promise.all([
   scenesRef.current.find(row=>row.id===sceneId)??result(supabase.from('tabletop_scenes').select('*').eq('id',sceneId).maybeSingle()),
   result(supabase.from('tabletop_tokens').select('*').eq('scene_id',sceneId))
  ])
  if(!current||!sceneGeneration.current.isCurrent(request)||currentSceneRef.current!==sceneId)return
  setScene(previous=>previous?.id===current.id&&Number(previous.revision)>=Number(current.revision)?previous:current)
  const next=mergeTokenSnapshot(sceneTokens??[],tokensRef.current,changes)
  revokeRemovedTokenImages(tokensRef.current,next,campaignMediaScope(id,'scene:'+sceneId),user.id)
  setTokens(previous=>mergeTokenSnapshot(sceneTokens??[],previous,changes))
  setSelected(previous=>previous&&(changes.has(previous)?changes.get(previous):sceneTokens?.some(row=>row.id===previous))?previous:'')
  }catch(cause){if(sceneGeneration.current.isCurrent(request))throw cause}
  finally{if(sceneSnapshot.current===changes)sceneSnapshot.current=null}
 },[id,sceneId,user.id])
 refreshSceneRef.current=refreshScene
 const recordTokenChange=useCallback((tokenId,row,allowInsert=true)=>{
  if(row&&deletedTokens.current.has(tokenId))return
  const changes=sceneSnapshot.current
  const previous=changes?.get(tokenId)
  if(changes&&(!row||previous===undefined||previous&&Number(previous.revision)<Number(row.revision)||previous===null&&allowInsert))changes.set(tokenId,row)
  const prior=tokensRef.current
  const next=applyTokenChange(prior,tokenId,row)
  if(!row||prior.find(token=>token.id===tokenId)?.variant_image_key!==row.variant_image_key)
   revokeRemovedTokenImages(prior,next,campaignMediaScope(id,'scene:'+currentSceneRef.current),user.id)
  setTokens(previous=>row&&!allowInsert&&!previous.some(token=>token.id===tokenId)?previous:applyTokenChange(previous,tokenId,row))
  if(!row)setSelected(previous=>previous===tokenId?'':previous)
 },[id,user.id])
 const refreshFog=useCallback(async()=>{
  if(!sceneId)return
  const record=await result(supabase.from('tabletop_scene_fog').select('scene_id,revision,areas').eq('scene_id',sceneId).maybeSingle())
   ??{scene_id:sceneId,revision:0,areas:emptyFog}
  if(currentSceneRef.current===sceneId&&currentQueryIdentity()===scope)setFog(previous=>mergeFog(previous,record,sceneId))
 },[sceneId,scope])
 async function commitFog(areaId,area,revision=fogRevision){
  if(!master||!fogMode||!sceneId||fogWrite.current===sceneId)return
  fogWrite.current=sceneId
  setFogPending(sceneId)
  setError('')
  try{
   const row=await result(supabase.rpc('save_tabletop_fog_area',{
    p_scene_id:sceneId,p_area_id:areaId,p_area:area,p_revision:revision,
   }))
   if(currentSceneRef.current!==sceneId||currentQueryIdentity()!==scope)return
   setFog(previous=>mergeFog(previous,row,sceneId))
   if(!area)setFogSelected('')
  }catch(cause){
   if(currentSceneRef.current!==sceneId||currentQueryIdentity()!==scope)return
   const conflict=cause.code==='40001'
   setError(conflict?'Outro mestre alterou a ocultação. Confira a área antes de tentar novamente.':'Não foi possível atualizar a ocultação da cena.')
   if(conflict)void refreshFog().catch(()=>{})
  }finally{
   if(fogWrite.current===sceneId)fogWrite.current=null
   setFogPending(value=>value===sceneId?'':value)
  }
 }
 useEffect(()=>{
  sceneGeneration.current.invalidate();setScene(null);setTokens([]);setTokenImages({});setMapAsset(null);setMapPreview(null);setTokenPreview(null);setSelected('')
  deletedTokens.current=new Set()
  setFog(null);setFogSelected('');setFogEditor({sceneId:'',mode:''})
  if(!sceneId)return
  let alive=true,timer,started=false,subscribed=false
  const refresh=recover=>{void refreshScene(recover).catch(()=>{if(alive)setError('A cena será sincronizada novamente em instantes.')})}
  const refreshMasks=()=>{void refreshFog().catch(()=>{if(alive)setError('Não foi possível carregar a ocultação da cena.')})}
  const start=()=>{if(alive&&!started){started=true;refresh(false);refreshMasks()}}
  const fallback=setTimeout(start,180)
  const changed=()=>{clearTimeout(timer);timer=setTimeout(()=>{if(alive)refresh(false)},150)}
  const channel=supabase.channel('mesa-tabletop-'+sceneId+'-'+user.id+'-'+crypto.randomUUID(),{config:{postgres_changes_options:{wait:true}}})
  channel.on('postgres_changes',{event:'*',schema:'public',table:'tabletop_tokens',filter:'scene_id=eq.'+sceneId},event=>{
   if(!alive||currentSceneRef.current!==sceneId)return
   const row=event.new?.id?event.new:event.old
   if(!row?.id){changed();return}
   if(event.eventType!=='DELETE'&&(!event.new?.scene_id||event.errors?.length)){changed();return}
   if(event.eventType==='DELETE')deletedTokens.current.add(row.id)
   recordTokenChange(row.id,event.eventType==='DELETE'||row.scene_id!==sceneId||!master&&row.visibility!=='campaign'?null:row)
  })
  channel.on('postgres_changes',{event:'*',schema:'public',table:'tabletop_scene_fog',filter:'scene_id=eq.'+sceneId},event=>{
   if(!alive||currentSceneRef.current!==sceneId||currentQueryIdentity()!==scope)return
   if(event.new?.scene_id===sceneId&&Number.isInteger(event.new.revision)&&event.new.areas&&!event.errors?.length){
    setFog(previous=>mergeFog(previous,event.new,sceneId))
   }else refreshMasks()
  })
  channel.subscribe(status=>{if(alive&&status==='SUBSCRIBED'){
   if(subscribed){refresh(true);refreshMasks()}else if(started){changed();refreshMasks()}else start()
   subscribed=true;clearTimeout(fallback)
  }})
  return()=>{alive=false;sceneGeneration.current.invalidate();clearTimeout(fallback);clearTimeout(timer);void supabase.removeChannel(channel)}
 },[sceneId,user.id,refreshScene,recordTokenChange,master,refreshFog,scope])
 useEffect(()=>{setCamera({zoom:clampZoom(Number(scene?.initial_zoom??1)),x:0,y:0})},[scene?.id])
 useEffect(()=>{const element=viewport.current;if(!element||!scene?.id)return
  const onWheel=event=>{event.preventDefault();if(drag.current||pan.current)return
   const bounds=element.getBoundingClientRect(),next=wheelCamera(wheelNext.current??cameraRef.current,event,bounds)
   wheelNext.current=next
   if(!wheelFrame.current)wheelFrame.current=requestAnimationFrame(()=>{wheelFrame.current=0;const latest=wheelNext.current;wheelNext.current=null;if(!latest||drag.current||pan.current)return
    if(world.current){world.current.style.transform=`translate(${latest.x}px,${latest.y}px) scale(${latest.zoom})`;world.current.style.setProperty('--tt-inverse-zoom',1/latest.zoom)}
    cameraRef.current=latest;setCamera(latest)})
  }
  element.addEventListener('wheel',onWheel,{passive:false})
  return()=>{element.removeEventListener('wheel',onWheel);if(wheelFrame.current)cancelAnimationFrame(wheelFrame.current);wheelFrame.current=0;wheelNext.current=null}
 },[scene?.id,loading])
 const inventoryRevision=entity?.inventory_revision??entity?.revision
 useEffect(()=>{
  if(master||!entity?.id){inventoryLoaded.current=null;setInstances(null);return}
  let alive=true
  const source=entity.link_state==='live'&&!entity.link_error?entity.source_character_id:null
  const column=source?'character_id':'campaign_character_id',key=source??entity.id
  const same=inventoryLoaded.current?.key===key
  if(!same)setInstances(null)
  createCharacterRepository(supabase).list('content_instances',column,key,{fresh:same&&inventoryLoaded.current.revision!==inventoryRevision})
   .then(rows=>{if(alive){if(rows.length>500)throw new Error('Inventário muito grande para calcular o máximo.');inventoryLoaded.current={key,revision:inventoryRevision};setInstances(rows)}})
   .catch(cause=>{if(alive)setError(errorMessage(cause))})
  return()=>{alive=false}
 },[master,entity?.id,inventoryRevision,entity?.link_state,entity?.link_error,entity?.source_character_id])
 useEffect(()=>{if(master||!currentNpc?.portrait_asset_id){setNpcPhoto(null);return}let alive=true
  setNpcPhoto(peekAssetById(user.id,currentNpc.portrait_asset_id)??null)
  void assetsById(supabase,user.id,[currentNpc.portrait_asset_id]).then(rows=>{if(alive)setNpcPhoto(rows[currentNpc.portrait_asset_id])}).catch(()=>{if(alive)setNpcPhoto(null)})
  return()=>{alive=false}
 },[master,currentNpc?.portrait_asset_id,user.id])
 useEffect(()=>{if(!scene?.map_asset_id){setMapAsset(null);return}let alive=true
  setMapAsset(peekAssetById(user.id,scene.map_asset_id,{thumbnail:false})??null)
  void assetsById(supabase,user.id,[scene.map_asset_id],{thumbnail:false}).then(rows=>{if(alive)setMapAsset(rows[scene.map_asset_id])}).catch(cause=>{if(alive){setMapAsset(null);setError(errorMessage(cause))}})
  return()=>{alive=false}
 },[scene?.id,scene?.map_asset_id,user.id])
 const coverIds=[...new Set((master&&masterOpen&&masterTab==='scenes'?scenes:[activeScene]).map(item=>item?.cover_asset_id).filter(Boolean))].sort().join(',')
 useEffect(()=>{
  if(!coverIds){setSceneCovers({});return}
  let alive=true
  const ids=coverIds.split(',')
  setSceneCovers(Object.fromEntries(ids.map(assetId=>[assetId,peekAssetById(user.id,assetId)])))
  for(let offset=0;offset<ids.length;offset+=60){
   void assetsById(supabase,user.id,ids.slice(offset,offset+60)).then(rows=>{
    if(alive)setSceneCovers(current=>({...current,...rows}))
   }).catch(()=>{})
  }
  return()=>{alive=false}
 },[coverIds,user.id])
 const imageIds=[...new Set(tokens.map(token=>tokenAssetId(token,visualTeam)).filter(Boolean))].sort().join(',')
 const tokenContext=JSON.stringify([id,scene?.id,user.id,master])
 useEffect(()=>{
  let alive=true
  const previous=tokenImagesContext.current===tokenContext?tokenImagesRef.current:{}
  tokenImagesContext.current=tokenContext
  const ids=imageIds?imageIds.split(','):[]
  const retained=Object.fromEntries(ids.map(assetId=>[assetId,previous[assetId]??peekAssetById(user.id,assetId)??null]))
  setTokenImages(retained)
  const missing=ids.filter(assetId=>!retained[assetId])
  if(missing.length)void assetsById(supabase,user.id,missing).then(rows=>{
   if(alive)setTokenImages(current=>({...current,...rows}))
  }).catch(()=>{})
  return()=>{alive=false}
 },[imageIds,user.id,tokenContext])
 useEffect(()=>{if(!viewport.current)return;const observer=new ResizeObserver(entries=>{const box=entries[0]?.contentRect;if(box)setViewportSize({width:box.width,height:box.height})});observer.observe(viewport.current);return()=>observer.disconnect()},[loading])
 const fit=scene?Math.max(0,Math.min((viewportSize.width-24)/scene.width,(viewportSize.height-24)/scene.height)):0
 const tokenBase=scene&&fit?Math.max(30,Math.min(scene.width,scene.height)*fit*.09):52

 async function run(operation,_message,refreshList=false){if(lock.current)return false;lock.current=true;setBusy(true);setError('')
  try{await operation();if(refreshList&&!await load(false,true))throw new Error('A operação pode ter sido concluída, mas a atualização falhou. Recarregue antes de repetir.');return true}
  catch(cause){setError(errorMessage(cause));return false}
  finally{lock.current=false;setBusy(false)}
 }
 const save=(table,row,patch)=>saveTabletopRow(supabase,table,row,patch)
 const updateToken=async(token,patch)=>{
  const updated=await save('tabletop_tokens',token,patch)
  if(updated.scene_id===currentSceneRef.current&&currentQueryIdentity()===scope)recordTokenChange(updated.id,updated,false)
 }
 const selectToken=token=>{
  setSelected(token.id)
  if(!master)setPanel('tokens')
  else if(masterOpen&&masterTab==='characters'&&masterSelection!==token.id){
   setMasterSelection(token.id)
   setMasterDetail('general')
  }
 }
 const gestures=useTokenGestures({client:supabase,sceneId,currentScene:currentSceneRef,world,drag,pan,camera:cameraRef,canMove,busy,
  onSelect:selectToken,onClear:clearSelection,onRow:(tokenId,row)=>recordTokenChange(tokenId,row,false),onError:setError,onRefresh:refreshScene})
 const adjustTokenSize=(token,step)=>gestures.transformToken(token,origin=>({size:clampTokenSize(Math.round((origin.size+step)*100)/100)}))
 async function addToken(choice){
  if(!master||!scene)return null
  const [kind,entityId]=choice.split(':')
  const source=kind==='npc'?npcs.find(item=>item.id===entityId):entities.find(item=>item.id===entityId)
  if(kind==='free'?!freeTokenName.trim():!source||tokensRef.current.some(token=>token.campaign_character_id===entityId||token.narrative_npc_id===entityId))return null
  const payload=kind==='free'?{display_name:freeTokenName.trim(),image_asset_id:freeImageId||null,x:.5,y:.5,size:1,visibility:'campaign'}:
   kind==='npc'?{narrative_npc_id:entityId,display_name:source.name,image_asset_id:source.token_asset_id??source.portrait_asset_id}:
    {campaign_character_id:entityId,display_name:source.name}
  let added
  const ok=await run(async()=>{
   added=await result(supabase.from('tabletop_tokens').insert({scene_id:scene.id,...payload}).select('*').single())
   if(scene.id!==currentSceneRef.current||currentQueryIdentity()!==scope)return
   recordTokenChange(added.id,added)
   setSelected(added.id)
   if(kind==='free'&&freeBlob)await saveTokenImage(added,freeBlob)
  })
  if(added&&kind==='free'){setFreeTokenName('');setFreeImageId('');setFreeBlob(null)}
  return (ok||added)&&scene.id===currentSceneRef.current?added?.id:null
 }
 async function removeToken(token){if(!master)return
  return run(async()=>{const deleted=await result(supabase.from('tabletop_tokens').delete().eq('id',token.id).eq('revision',token.revision).select('id').maybeSingle());if(!deleted)throw new Error('O token mudou em outra sessão. Recarregue antes de remover.');deletedTokens.current.add(token.id);recordTokenChange(token.id,null)},'Token removido; a entidade de origem foi preservada.')
 }
 async function toggleTokenVisibility(token){
  await run(async()=>{
   const row=await result(supabase.rpc('set_tabletop_token_visibility',{p_token:token.id,p_visibility:token.visibility==='campaign'?'master':'campaign',p_revision:token.revision}))
   if(currentSceneRef.current===row.scene_id)recordTokenChange(row.id,row,false)
  })
 }
 async function manageMyToken(link,action,token=null){if(!scene||scene.status!=='active')return
  await run(async()=>{const tokenId=await result(supabase.rpc('manage_my_tabletop_token',{
   p_scene:scene.id,p_link:link.link_id,p_action:action,p_token:token?.id??null,p_revision:token?.revision??null
  }));if(action==='add')setSelected(tokenId);else if(selected===tokenId)setSelected('');await refreshScene()},action==='add'?'Seu token está na cena.':'Seu token foi removido; a ficha foi preservada.')
 }
 async function chooseMyToken(token,choice){await run(async()=>{
  const updated=await result(supabase.rpc('choose_my_tabletop_token',{p_token:token.id,p_choice:choice,p_revision:token.revision}))
  recordTokenChange(updated.id,updated,false);await loadRoster();await loadTeam()
 },'Aparência atualizada na ficha e no mapa.')}
 const cleanupImages=useCallback(({report=false,rescan=false}={})=>{
  const isCurrent=()=>currentQueryIdentity()===scope
  void requestSceneImageCleanup(supabase,scope,{isCurrent,rescan}).catch(()=>{
   if(report&&isCurrent())setError('A limpeza de arquivos ficou pendente. O Tabletop tentará novamente.')
  })
 },[scope])
 useEffect(()=>{if(!master)return
  const retry=()=>cleanupImages()
  retry();window.addEventListener('online',retry)
  return()=>window.removeEventListener('online',retry)
 },[master,id,cleanupImages])
 async function withSceneUploads(operation){
  const staged=[]
  try{return await operation(staged)}
  catch(cause){
   await Promise.allSettled(staged.map(assetId=>result(supabase.rpc('discard_tabletop_upload',{p_campaign:id,p_asset:assetId}))))
   cleanupImages({rescan:true})
   throw cause
  }
 }
 async function storeSceneImage(prepared,slot,staged){
  const {blob}=prepared
  const asset=await result(supabase.from('media_assets').insert({campaign_id:id,slot,visibility:'private',mime_type:blob.type,byte_size:blob.size}).select('*').single())
  staged.push(asset.id)
  return uploadPrivateAsset(supabase,asset,prepared)
 }
 async function mapFields(prepared,staged){
  const {blob,width,height}=await prepareTabletopMap(prepared)
  const asset=await storeSceneImage({blob},'image',staged)
  return {map_asset_id:asset.id,width,height}
 }
 function updateScene(updated){
  setScenes(rows=>rows.map(row=>row.id===updated.id&&Number(row.revision)<Number(updated.revision)?updated:row))
  setScene(current=>current?.id===updated.id&&Number(current.revision)<Number(updated.revision)?updated:current)
 }
 function openSceneEditor(item){
  setError('')
  setDraft({item,name:item.name,description:item.description,initial_zoom:clampZoom(Number(item.initial_zoom))})
  setModal('edit')
 }
 function closeSceneEditor(){if(!busy){setModal('');setDraft(null)}}
 async function editScene(event){event.preventDefault()
  const {item,name,description,initial_zoom,cover,map}=draft
  let retiredImage=false
  const ok=await run(()=>withSceneUploads(async staged=>{
   const coverPatch=cover===undefined?{}:{cover_asset_id:cover?(await storeSceneImage(cover,'scene_cover',staged)).id:null}
   const mapPatch=map===undefined?{}:map?await mapFields(map,staged):{map_asset_id:null}
   const updated=await save('tabletop_scenes',item,{name:name.trim(),description,initial_zoom:Number(initial_zoom),...coverPatch,...mapPatch})
   retiredImage=sceneImageWasReplaced(item,updated)
   updateScene(updated)
   if(map&&currentSceneRef.current===item.id)setMapPreview({assetId:updated.map_asset_id,blob:map.blob})
  }))
  if(ok){setModal('');setDraft(null);if(retiredImage)cleanupImages({report:true,rescan:true})}
 }
 async function createScene(event){event.preventDefault();let created
  await run(()=>withSceneUploads(async staged=>{
   const cover=newCover?await storeSceneImage(newCover,'scene_cover',staged):null
   const map=newMap?await mapFields(newMap,staged):{}
   created=await result(supabase.from('tabletop_scenes').insert({campaign_id:id,name:newName.trim(),cover_asset_id:cover?.id??null,...map}).select('*').single())
   setScenes(rows=>ordered([...rows.filter(row=>row.id!==created.id),created]))
   setSceneId(created.id)
  }),undefined,true)
  if(created){setNewName('');setNewMap(null);setNewCover(null);setModal('')}
 }
 async function activate(item){if(item.status==='active')return;const ok=await run(async()=>{await result(supabase.rpc('activate_tabletop_scene',{p_scene:item.id,p_revision:item.revision}));setSceneId(item.id)},'Cena ativa para todos os participantes.',true)
  if(ok){setModal('');setDraft(null)}
 }
 async function reorder(item,neighbor){await run(async()=>{await result(supabase.rpc('order_tabletop_scene',{p_scene:item.id,p_neighbor:neighbor.id}))},'Ordem das cenas atualizada.',true)}
 async function selectMap(prepared){
  const target=draft.item
  if(Math.abs(prepared.width/prepared.height-target.width/target.height)>0.001){
   const hasTokens=target.id===scene?.id?tokens.length:(await result(supabase.from('tabletop_tokens').select('id').eq('scene_id',target.id).limit(1))).length
   if(hasTokens&&!window.confirm('A proporção do mapa mudou. Os tokens manterão suas coordenadas relativas e poderão aparecer em outros pontos. Substituir mapa?'))return
  }
  setDraft(previous=>({...previous,map:prepared}))
 }
 async function uploadTokenImage(token,prepared){if(!token)return
  const ok=await run(async()=>{await saveTokenImage(token,prepared)})
  if(!ok)throw new Error('A imagem do token não foi atualizada. Confira o erro na página.')
 }
 async function saveTokenImage(token,prepared){const {blob}=prepared
  const asset=await result(supabase.from('media_assets').insert({campaign_id:id,slot:'token',visibility:'private',mime_type:blob.type,byte_size:blob.size}).select('*').single())
  let uploaded;try{uploaded=await uploadPrivateAsset(supabase,asset,prepared)}catch{throw new Error('Envio não confirmado; a reserva da imagem foi preservada para conferência.')}
  await updateToken(token,{image_asset_id:asset.id})
  invalidatePrivateAsset(tokenImages[token.image_asset_id]);setTokenImages(previous=>({...previous,[asset.id]:uploaded}));setTokenPreview({assetId:asset.id,blob})
  await loadAvailableImages()
 }
 async function removeScene(){
  const target=sceneToDelete
  if(!target||!master)return
  const ok=await run(async()=>{
   await result(supabase.rpc('delete_tabletop_scene',{p_scene:target.id,p_revision:target.revision}))
   setSceneToDelete(null)
   setScenes(rows=>rows.filter(row=>row.id!==target.id))
   if(target.status==='active'||currentSceneRef.current===target.id){sceneGeneration.current.invalidate();setSceneId('');setScene(null);setTokens([])}
  },undefined,true)
  if(ok)cleanupImages({report:true,rescan:true})
 }
 async function duplicateScene(item){
  const ok=await run(async()=>{
   const {description,map_asset_id,cover_asset_id,width,height,initial_zoom}=item
   const copy=await result(supabase.from('tabletop_scenes').insert({campaign_id:id,name:item.name.slice(0,112)+' (cópia)',
    description,map_asset_id,cover_asset_id,width,height,initial_zoom}).select('id').single())
   setSceneId(copy.id)
  },undefined,true)
  if(ok){setModal('');setDraft(null)}
 }
 function startPan(event){
  if(event.button!==0||!event.isPrimary||event.target.closest('.tt-token,button')||pan.current||drag.current)return
  clearSelection()
  if(!world.current)return
  event.preventDefault()
  event.currentTarget.setPointerCapture(event.pointerId)
  pan.current={element:event.currentTarget,pointer:event.pointerId,x:event.clientX,y:event.clientY,start:cameraRef.current,next:cameraRef.current,frame:0}
 }
 function movePan(event){const current=pan.current;if(current?.pointer!==event.pointerId)return
  current.next={...current.start,x:current.start.x+event.clientX-current.x,y:current.start.y+event.clientY-current.y}
  if(!current.frame)current.frame=requestAnimationFrame(()=>{current.frame=0;if(pan.current!==current||!world.current)return
   const next=current.next;world.current.style.transform=`translate(${next.x}px,${next.y}px) scale(${next.zoom})`})
 }
 function endPan(event){const current=pan.current;if(current?.pointer!==event.pointerId)return
  if(event.type==='pointerup')movePan(event)
  if(current.frame)cancelAnimationFrame(current.frame)
  pan.current=null
  if(current.element.hasPointerCapture(current.pointer))current.element.releasePointerCapture(current.pointer)
  cameraRef.current=current.next;setCamera(current.next)
 }
 function zoomBy(step){const bounds=viewport.current?.getBoundingClientRect();if(!bounds||drag.current||pan.current)return
  setCamera(value=>zoomCameraAt(value,value.zoom+step,bounds.left+bounds.width/2,bounds.top+bounds.height/2,bounds))
 }
 const tokenItems=useMemo(()=>tokens.map(token=>{
  const {state}=tabletopTokenAppearance(token,visualTeam.get(token.campaign_character_id))
  const assetId=tokenAssetId(token,visualTeam)
  return {token,visualState:state,...tokenTransform(token),...gestures.pending[token.id],
   asset:tokenImages[assetId],selected:selected===token.id,
   canMove:canMove(token),
   tokenBase,pendingBlob:tokenPreview&&tokenPreview.assetId===assetId?tokenPreview.blob:null}
 }),[tokens,gestures.pending,visualTeam,tokenImages,selected,canMove,tokenBase,tokenPreview])
 renderHandlers.current={...gestures,selectToken,clearMapPreview,clearTokenPreview}
 const sidebar=<div className="tt-sidebar-layout"><section className="tt-current-scene" aria-label="Cena atual">
  <h2 className="sidebar-kicker">CENA ATUAL</h2><SceneCover mediaScope={campaignMediaScope(id,'scene:'+activeScene?.id)} scene={activeScene} asset={sceneCovers[activeScene?.cover_asset_id]}/>
 </section><section className="tt-team" aria-label="Equipe"><div className="sidebar-kicker">EQUIPE <span>{team.length}</span></div>
  <div className="tt-team-list">{team.map(member=>{
   const stats=[['pv','PV',member.pv_current,member.pv_max],['pe','PE',member.pe_current,member.pe_max],['san','SAN',member.san_current,member.san_max]]
   const down=isDown(member),wounded=member.pv_current!=null&&Number(member.pv_current)<=Number(member.pv_max)/2
   const status=down?'Caído':wounded?'Ferido':member.pe_current!=null&&Number(member.pe_current)<=0?'Sem PE':''
   return <article key={member.link_id} className={'tt-member'+(down?' is-down':'')}>
    <div className="tt-member-head"><div className="tt-member-photo"><PrivateImage asset={teamPortraits[member.portrait_asset_id]} compact mediaScope={campaignMediaScope(id)} variant="portrait" alt="" loading="lazy" fallback={<UserRound size={26} aria-hidden="true"/>}/></div><div><strong>{member.name}</strong>{status&&<small>{status}</small>}</div></div>
    <div className="tt-member-stats">{stats.map(([key,label,current,max])=>{
     const fill=Number(max)>0?Math.max(0,Math.min(100,100*Number(current)/Number(max))):0
     return <div className={'tt-stat tt-stat-'+key} key={key}><span>{label}</span><div className="tt-stat-track" aria-hidden="true"><i style={{width:fill+'%'}}/></div><b>{current??'—'}<em>/</em>{max??'—'}</b></div>
    })}</div>
  </article>})}{!team.length&&<p className="tt-player-scene">Nenhum personagem vinculado.</p>}</div></section>
  {!master&&<MyCharacterPanel availableKeys={ownLegacyKeys} members={myTeam} tokens={myTokens} entities={entities} scene={scene} busy={busy}
   onOpenSheet={setSheetWindowId}
   onOpenTokens={token=>{setSelected(token?.id??'');setPanel('tokens');setSidebarOpen(true)}}
   onSelectToken={token=>{setSelected(token.id);setPanel('tokens');setSidebarOpen(true)}}
   onRemoveToken={(member,token)=>void manageMyToken(member,'remove',token)}
   onAddToken={member=>void manageMyToken(member,'add')}
   onChooseToken={(token,choice)=>void chooseMyToken(token,choice)}/>}
 </div>
 const selectedSize=currentToken?gestures.pending[currentToken.id]?.size??Number(currentToken.size):0
 const mapTools=<div className="tt-tool-list"><button type="button" onClick={()=>zoomBy(-.2)}><Minus size={16}/> Reduzir zoom</button><span>{Math.round(camera.zoom*100)}%</span><button type="button" onClick={()=>zoomBy(.2)}><Plus size={16}/> Aumentar zoom</button><button type="button" onClick={()=>{if(!drag.current&&!pan.current)setCamera({zoom:1,x:0,y:0})}}><Focus size={16}/> Ajustar mapa à tela</button><button type="button" onClick={()=>{void load();void Promise.all([refreshScene(),refreshFog()]).catch(cause=>setError(errorMessage(cause)))}}><RotateCcw size={16}/> Atualizar cena</button></div>
 const sceneTools=<><div className="tt-tool-list">{master&&scene&&<button type="button" onClick={()=>openSceneEditor(scene)}><Settings2 size={16}/> Configurar cena</button>}{master&&scene&&<button type="button" aria-pressed={Boolean(fogMode)} onClick={()=>setFogEditor({sceneId,mode:fogMode?'':'draw'})}><Scan size={16}/> Ocultação de áreas</button>}</div>
      {fogMode&&<div className="tt-fog-tools" role="group" aria-label="Ocultação de áreas">
       <button type="button" className="btn btn-outline" aria-pressed={fogMode==='draw'} onClick={()=>setFogEditor({sceneId,mode:'draw'})}>Desenhar</button>
       <button type="button" className="btn btn-outline" aria-pressed={fogMode==='edit'} onClick={()=>setFogEditor({sceneId,mode:'edit'})}>Editar</button>
       <button type="button" className="btn btn-outline" aria-pressed={fogMode==='pan'} onClick={()=>setFogEditor({sceneId,mode:'pan'})}>Mover câmera</button>
       {fogMode==='edit'&&Object.keys(fogAreas).length>0&&<label>Área
        <select className="form-select" value={fogAreas[fogSelected]?fogSelected:''} onChange={event=>setFogSelected(event.target.value)}>
         <option value="">Selecione</option>
         {Object.keys(fogAreas).map((id,index)=><option key={id} value={id}>Área {index+1}</option>)}
        </select>
       </label>}
       {fogMode==='draw'&&<p className="hint">Arraste no mapa para desenhar.</p>}
       {fogMode==='edit'&&<p className="hint">Selecione uma área e arraste o corpo ou as alças.</p>}
       {fogAreas[fogSelected]&&<>
        <button type="button" className="btn btn-outline" disabled={fogPending===sceneId} onClick={()=>void commitFog(fogSelected,{...fogAreas[fogSelected],hidden:!fogAreas[fogSelected].hidden})}>{fogAreas[fogSelected].hidden?'Revelar':'Ocultar'}</button>
        <button type="button" className="btn btn-danger-outline" disabled={fogPending===sceneId} onClick={()=>void commitFog(fogSelected,null)}>Excluir área</button>
       </>}
      </div>}</>
 const sceneList=<SceneList campaignId={id} scenes={scenes} sceneId={sceneId} assets={sceneCovers} busy={busy}
      onView={setSceneId} onActivate={activate} onEdit={openSceneEditor}
      onDelete={item=>{setError('');setSceneToDelete(item)}} onReorder={reorder}
      onCreate={()=>{setError('');setModal('create')}}/>
 const locateToken=token=>{
  setSelected(token.id)
  if(!scene||!fit||drag.current||pan.current)return
  const origin=tokenTransform(token)
  const bounds=viewport.current.getBoundingClientRect()
  const panelBounds=document.getElementById('tt-master-window')?.getBoundingClientRect()
  const center=bounds.left+bounds.width/2
  let offset=0
  if(panelBounds&&panelBounds.left<center&&panelBounds.right>center){
   const left=Math.max(0,panelBounds.left-bounds.left),right=Math.max(0,bounds.right-panelBounds.right)
   if(Math.max(left,right)>80)offset=left>=right?(left-bounds.width)/2:(bounds.width-right)/2
  }
  setCamera(current=>({...current,x:offset+(.5-origin.x)*scene.width*fit*current.zoom,y:(.5-origin.y)*scene.height*fit*current.zoom}))
 }
 function tokenSettings(token){
  const source=entities.find(item=>item.id===token.campaign_character_id),npc=npcs.find(item=>item.id===token.narrative_npc_id)
  const size=gestures.pending[token.id]?.size??Number(token.size)
  return <div className="tt-master-token-settings"><div className="tt-size-control"><span>Tamanho no mapa</span><button type="button" aria-label="Diminuir token" disabled={busy||size<=.4} onClick={()=>adjustTokenSize(token,-.1)}>−</button><output>{Math.round(size*100)}%</output><button type="button" aria-label="Aumentar token" disabled={busy||size>=3} onClick={()=>adjustTokenSize(token,.1)}>+</button></div><details className="tt-panel"><summary>Configurar token</summary>
      <label>Nome do token<input maxLength={120} value={tokenNameDraft} disabled={!token.name_visible} onChange={event=>setTokenNameDraft(event.target.value)}/></label>
      <button type="button" className="btn btn-outline" disabled={busy||!token.name_visible||!tokenNameDraft.trim()||tokenNameDraft.trim()===token.display_name} onClick={()=>void run(async()=>{await updateToken(token,{display_name:tokenNameDraft.trim()})})}>Salvar nome</button>
      <label className="tt-check"><input type="checkbox" disabled={busy} checked={token.visibility==='campaign'} onChange={()=>void toggleTokenVisibility(token)}/>Visível aos jogadores</label>
      {(source||npc)&&<label className="tt-check"><input type="checkbox" checked={token.name_visible} onChange={()=>void run(async()=>{await updateToken(token,{name_visible:!token.name_visible,display_name:token.name_visible?'Desconhecido':npc?.name??source?.name??token.display_name})})}/>Mostrar nome</label>}
      <label>Estado visual<select value={token.visual_state} onChange={event=>void run(async()=>{await updateToken(token,{visual_state:event.target.value})})}><option value="normal">Normal</option><option value="wounded">Ferido</option><option value="down">Caído</option><option value="marked">Marcado</option></select></label>
      {source?.kind!=='player_character'&&<><label>Imagem existente<select onFocus={()=>void loadAvailableImages().catch(()=>{})} value={token.image_asset_id??''} onChange={event=>void run(async()=>{await updateToken(token,{image_asset_id:event.target.value||null})})}><option value="">Sem imagem personalizada</option>{availableImages.filter(asset=>!token.campaign_character_id||asset.slot==='token').map(asset=><option value={asset.id} key={asset.id}>{asset.slot==='portrait'?'Retrato':'Token'} · {new Date(asset.created_at).toLocaleDateString('pt-BR')} · {asset.id.slice(0,8)}</option>)}</select></label><ImageUploadEditor profile="token" label="Enviar imagem do computador" disabled={busy} onConfirm={prepared=>uploadTokenImage(token,prepared)}/></>}
     </details></div>
 }
 function freeForm(done){return <div className="tt-master-free-fields"><label>Nome<input maxLength={120} value={freeTokenName} onChange={event=>setFreeTokenName(event.target.value)} placeholder="Nome do token"/></label><label>Imagem existente<select value={freeImageId} onFocus={()=>void loadAvailableImages().catch(()=>{})} onChange={event=>{setFreeImageId(event.target.value);setFreeBlob(null)}}><option value="">Sem imagem</option>{availableImages.map(asset=><option value={asset.id} key={asset.id}>{asset.slot==='portrait'?'Retrato':'Token'} · {new Date(asset.created_at).toLocaleDateString('pt-BR')} · {asset.id.slice(0,8)}</option>)}</select></label>{freeImageId&&<PrivateImage asset={chosenImage} compact mediaScope={campaignMediaScope(id)} variant="token" className="tt-image-choice" alt="Prévia da imagem escolhida" fallback={<UserRound aria-hidden="true"/>}/>}<ImageUploadEditor profile="token" label="Escolher imagem do computador" disabled={busy} onConfirm={prepared=>{setFreeBlob(prepared);setFreeImageId('')}}/>{freeBlob&&<small>Imagem pronta para enviar.</small>}<button type="button" className="tt-master-accent" disabled={busy||!freeTokenName.trim()} onClick={async()=>{const tokenId=await addToken('free');if(tokenId){setMasterSelection(tokenId);setMasterDetail('tokens');done()}}}>Adicionar token</button></div>}
 const draftHasCover=draft?.cover===undefined?Boolean(draft?.item.cover_asset_id):Boolean(draft.cover)
 const draftHasMap=draft?.map===undefined?Boolean(draft?.item.map_asset_id):Boolean(draft.map)
 const toast=/^(Outro participante alterou|Não foi possível salvar a transformação|A cena será sincronizada|A limpeza de arquivos|Outro mestre alterou|Não foi possível atualizar a ocultação|Não foi possível carregar a ocultação)/.test(error)?error:'Não foi possível concluir. Confira a cena e tente novamente.'
 return <Shell mode={master?'mestre':'jogador'} sceneSidebar={sidebar} tabletop><div className="tt-page">
  <header className="tt-header"><Link to={'/campanhas/'+id} className="back-link"><ArrowLeft size={17}/> Campanha</Link><span className="tt-header-divider"/><span className="tt-campaign-name">{campaign?.name??'TABLETOP'}</span><strong className="tt-scene-title">{scene?.name??'Mesa virtual'}</strong>{scene&&scene.status!=='active'&&<span className="tt-prepared">Em preparação</span>}{master&&<button className="tt-master-launch" type="button" ref={masterOpener} aria-controls="tt-master-window" aria-expanded={masterOpen} onClick={()=>setMasterOpen(value=>!value)}><PanelsTopLeft size={16}/> Painel do Mestre</button>}{!master&&!sidebarOpen&&<button type="button" className="tt-open-sidebar" onClick={()=>setSidebarOpen(true)} aria-label="Abrir painel de ferramentas"><ChevronLeft size={18}/> Ferramentas</button>}</header>
  {loading?<Spinner/>:!campaign?<p className="tt-toast" role="alert">{error||'Campanha indisponível.'}</p>:<>{error&&!modal&&!sceneToDelete&&<p role="alert" className="tt-toast">{toast}</p>}
   <main className="tt-main"><div className={'tt-stage'+(!master&&sidebarOpen?'':' is-collapsed')}><div className="tt-viewport" ref={viewport}
     onDragStart={event=>event.preventDefault()} onPointerDown={startPan} onPointerMove={movePan} onPointerUp={endPan} onPointerCancel={endPan} onLostPointerCapture={endPan}>
     {scene?<TabletopWorld mediaScope={campaignMediaScope(id,'scene:'+scene.id)} master={master} scene={scene} fit={fit} camera={camera} mapAsset={mapAsset} mapPreview={mapPreview}
      tokenItems={tokenItems} handlers={renderHandlers} world={world}
      variantClient={supabase} viewer={user.id}
      fog={{areas:fogAreas,loaded:fog?.scene_id===scene.id,mode:fogMode,selected:fogSelected,onSelect:setFogSelected,onSave:commitFog,revision:fogRevision,busy:fogPending===sceneId}}/>
      :<div className="tt-empty">{master?(scenes.length?'Selecione uma cena no Painel do Mestre.':'Crie uma cena no Painel do Mestre para começar.'):'O mestre ainda não iniciou uma cena.'}</div>}
    </div>
    {!master&&sidebarOpen&&<aside className="tt-right-sidebar" aria-label="Painel do tabletop"><div className="tt-right-heading"><strong>MESA DE JOGO</strong><button type="button" onClick={()=>setSidebarOpen(false)} aria-label="Recolher painel"><ChevronRight size={22}/></button></div><nav className="tt-right-nav" aria-label="Opções do tabletop">{[['tools','Ferramentas'],['tokens','Tokens'],['dice','Rolar dados'],['combat','Combate']].map(([key,label])=><button type="button" key={key} className={panel===key?'pressed':''} aria-current={panel===key?'page':undefined} onClick={()=>setPanel(key)}>{key==='combat'&&<Swords size={15} aria-hidden="true"/>}{label}{key==='combat'&&encounterLive&&<span className="tt-encounter-dot" aria-label="Combate ativo"/>}</button>)}</nav><div className="tt-side-content" ref={sideContent}>
    {currentToken&&panel==='tokens'&&<section className="tt-context" aria-label="Ações do token"><button className="tt-close" type="button" onClick={()=>setSelected('')} aria-label="Fechar ações do token">×</button><h2>{currentToken.name_visible?currentToken.display_name:'Token desconhecido'}</h2>
     <p>{currentToken.narrative_npc_id?'NPC narrativo':entity?.kind==='creature'?'Criatura':entity?.kind==='npc'?'NPC':entity?'Personagem':'Token livre'} · {canMove(currentToken)?'Movimento autorizado':'Somente consulta'}</p>
     {canMove(currentToken)&&<div className="tt-size-control"><span>Tamanho</span><button type="button" aria-label="Diminuir token" disabled={busy||selectedSize<=.4} onClick={()=>adjustTokenSize(currentToken,-.1)}>−</button><output>{Math.round(selectedSize*100)}%</output><button type="button" aria-label="Aumentar token" disabled={busy||selectedSize>=3} onClick={()=>adjustTokenSize(currentToken,.1)}>+</button></div>}
     {currentNpc?.portrait_asset_id&&<PrivateImage asset={npcPhoto?.id===currentNpc.portrait_asset_id?npcPhoto:null} mediaScope={campaignMediaScope(id,'npc:'+currentNpc.id)} variant="portrait" className="tt-npc-photo" alt={'Foto de '+currentNpc.name}/>}
     {entity&&<><div className="tt-resources">{[['pv','PV'],['pe','PE'],['sanidade','SAN']].map(([key,label])=><span key={key}>{label} <strong>{number(entity.sheet_data?.resources?.[key]?.current)??'—'}</strong>/{instances?resourceMax(entity.sheet_data,key,instances):'—'}</span>)}</div><button type="button" className="tt-open-sheet" onClick={()=>setSheetWindowId(entity.id)}>Abrir ficha</button><p>Condições: {(entityTeam?.conditions??entity.sheet_data?.conditions)?.map(condition=>condition.label??condition.id).join(', ')||'Nenhuma'}</p></>}
    </section>}
    <section className="tt-drawer" aria-label={panel==='tokens'?'Tokens':panel==='dice'?'Rolar dados':panel==='combat'?'Combate':'Ferramentas'}>
     {panel==='tools'&&<><h2>Ferramentas</h2>{mapTools}</>}
     {panel==='tokens'&&<><h2>Tokens da cena</h2>      {tokens.length?<ul className="tt-token-list">{tokens.map(token=>{const assetId=tokenAssetId(token,visualTeam),own=myTeam.some(member=>member.link_id===token.campaign_character_id),sheet=entities.find(item=>item.id===token.campaign_character_id)?.sheet_data;return <li key={token.id}><span className="tt-token-thumb">{tokenImages[assetId]?<PrivateImage asset={tokenImages[assetId]} compact mediaScope={campaignMediaScope(id,'scene:'+scene?.id)} variant="token" alt="" loading="lazy" fallback={<UserRound aria-hidden="true"/>}/>:<UserRound aria-hidden="true"/>}</span><span className="tt-token-list-name">{master||token.name_visible?token.display_name:'Token desconhecido'}</span><button type="button" className="btn btn-outline" onClick={()=>{setSelected(token.id);setPanel('tokens')}}>Selecionar</button>{own&&<div className="tt-appearance" role="group" aria-label={'Aparência de '+token.display_name}>{tokenGallery(sheet,ownLegacyKeys).map(item=><button type="button" key={item.id} disabled={busy||isSheetDown(sheet)||sheet?.modules?.token_state_v1?.active_id===item.id} onClick={()=>void chooseMyToken(token,item.id)}>{item.name}</button>)}{isSheetDown(sheet)&&<span>Caído / Morrendo</span>}</div>}</li>})}</ul>:<p>Nenhum token nesta cena.</p>}</>}
     {panel==='dice'&&<DicePanel client={supabase} campaignId={id} master={master} tabletop/>}
     {panel==='combat'&&<div ref={setCombatSlot}/>}
    </section></div></aside>}
   {master&&<MasterWindow key={id} opener={masterOpener} open={masterOpen} scene={scene} tab={masterTab} onTab={setMasterTab} onClose={closeMaster} live={encounterLive}>
    {masterOpen&&masterTab==='scenes'&&<div className="tt-master-scenes"><section>{sceneList}</section><section className="tt-master-scene-tools"><h3>Mapa da cena</h3>{mapTools}{sceneTools}</section></div>}
    {masterOpen&&masterTab==='characters'&&<TabletopMasterPanel client={supabase} campaign={id} user={user.id} scene={scene} tokens={tokens} entities={entities} npcs={npcs} team={team} teamPortraits={teamPortraits}
     selection={masterSelection} onSelect={setMasterSelection} detail={masterDetail} onDetail={setMasterDetail} busy={busy} onLocate={locateToken} onRemove={removeToken} onOpenSheet={setSheetWindowId} onAdd={addToken} sheetOpen={Boolean(sheetWindowId)} tokenSettings={tokenSettings} freeForm={freeForm}/>}
    {masterOpen&&masterTab==='combat'&&(planningCombat?<><button type="button" className="btn btn-outline tt-master-combat-back" onClick={()=>setPlanningCombat(false)}>Voltar ao combate da mesa</button>
     <Suspense fallback={<Spinner/>}><EncounterPlanner client={supabase} scope={scope} campaignId={id} userId={user.id} archived={campaign.status==='archived'} tabletop/></Suspense></>:
     <div ref={setCombatSlot}/>)}
    {masterOpen&&masterTab==='dice'&&<DicePanel client={supabase} campaignId={id} master tabletop/>}
   </MasterWindow>}
   <TabletopEncounter client={supabase} scope={scope} campaignId={id} userId={user.id} master={master}
    archived={campaign.status==='archived'} slot={combatSlot} team={team} onActiveChange={setEncounterLive} onPlan={master?()=>setPlanningCombat(true):undefined}/>
   </div></main>
  </>}
  {sheetWindowId&&<TabletopSheetWindow key={sheetWindowId} characterId={sheetWindowId} campaignId={id} onClose={()=>setSheetWindowId('')}/>}
  {modal&&master&&<Modal className="tt-modal" ariaLabel={modal==='create'?'Nova cena':'Configurar cena'} onClose={closeSceneEditor}>
   <button type="button" className="tt-close" disabled={busy} onClick={closeSceneEditor} aria-label="Fechar">×</button>
   {modal==='create'?<form onSubmit={createScene}>
    <h2>Nova cena</h2><label>Nome<input required maxLength={120} value={newName} onChange={event=>setNewName(event.target.value)}/></label>
    <div className="tt-scene-field"><ImageUploadEditor profile="sceneCover" label={newCover?'Trocar capa selecionada':'Selecionar capa (opcional)'} disabled={busy} onConfirm={setNewCover}/>
     {newCover&&<button type="button" className="btn btn-outline" disabled={busy} onClick={()=>setNewCover(null)}>Remover capa</button>}</div>
    <div className="tt-scene-field"><ImageUploadEditor profile="map" label={newMap?'Trocar mapa selecionado':'Selecionar mapa (opcional)'} disabled={busy} onConfirm={setNewMap}/>
     {newMap&&<button type="button" className="btn btn-outline" disabled={busy} onClick={()=>setNewMap(null)}>Remover mapa</button>}</div>
    <div className="tt-modal-actions"><button className="btn btn-accent" disabled={busy||!newName.trim()}>Criar cena</button></div>
   </form>:draft&&<form onSubmit={editScene}>
    <h2>Configurar cena</h2>
    <label>Nome<input required maxLength={120} value={draft.name} onChange={event=>setDraft({...draft,name:event.target.value})}/></label>
    <label>Descrição<textarea maxLength={5000} value={draft.description} onChange={event=>setDraft({...draft,description:event.target.value})}/></label>
    <label>Zoom inicial<input type="number" required min="0.25" max="3" step="any" value={draft.initial_zoom} onChange={event=>setDraft({...draft,initial_zoom:event.target.value})}/></label>
    <div className="tt-scene-field"><ImageUploadEditor profile="sceneCover" label={draftHasCover?'Substituir capa':'Adicionar capa'} disabled={busy} onConfirm={prepared=>setDraft(previous=>({...previous,cover:prepared}))}/>
     {draftHasCover&&<button type="button" className="btn btn-outline" disabled={busy} onClick={()=>setDraft({...draft,cover:null})}>Remover capa</button>}
     {draft.cover&&<small>Capa enquadrada e pronta para envio.</small>}
    </div>
    <div className="tt-scene-field"><ImageUploadEditor profile="map" label={draftHasMap?'Substituir mapa':'Enviar mapa'} disabled={busy} onConfirm={selectMap}/>
     {draftHasMap&&<button type="button" className="btn btn-outline" disabled={busy} onClick={()=>setDraft({...draft,map:null})}>Remover mapa</button>}
     {draft.map&&<small>Mapa enquadrado e pronto para envio.</small>}
    </div>
    <div className="tt-modal-actions"><button className="btn btn-accent" disabled={busy||!draft.name.trim()}>Salvar cena</button>
     <button type="button" className="btn btn-outline" disabled={busy} onClick={()=>void duplicateScene(draft.item)}>Duplicar cena</button></div>
   </form>}
   {error&&<p className="tt-modal-error" role="alert">{toast}</p>}
  </Modal>}
  {sceneToDelete&&master&&<Modal className="tt-modal" ariaLabel="Excluir cena" onClose={()=>{if(!busy)setSceneToDelete(null)}}>
   <h2>Excluir cena?</h2><p>“{sceneToDelete.name}” será excluída com o mapa, os tokens posicionados e as configurações da cena.</p>
   {sceneToDelete.status==='active'&&<p>A mesa ficará sem cena ativa até a próxima seleção.</p>}
   {error&&<p className="tt-modal-error" role="alert">{toast}</p>}
   <div className="tt-modal-actions"><button type="button" className="btn btn-outline" autoFocus disabled={busy} onClick={()=>setSceneToDelete(null)}>Cancelar</button>
    <button type="button" className="btn btn-danger-outline" disabled={busy} onClick={()=>void removeScene()}>{busy?'Excluindo…':'Excluir cena'}</button></div>
  </Modal>}
 </div></Shell>
}
