import {lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState} from 'react'
import {Link, useParams, useSearchParams} from 'react-router-dom'
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Dices,
  Focus,
  GripVertical,
  Minus,
  Plus,
  RotateCcw,
  Scan,
  Settings2,
  Swords,
  UserRound,
  PanelsTopLeft,
  Hand,
  Ruler,
  Radar,
  LocateFixed,
  Users,
  Map as MapIcon,
  PanelLeftClose,
  Rows3,
  LayoutGrid,
  ImageUp,
  MousePointer2,
  Shapes,
  Pencil,
  Eraser,
  Undo2,
  Trash2,
  CircleHelp,
  LayoutDashboard,
  X,
  Search,
  Clapperboard,
  BrickWall,
  NotebookPen,
} from 'lucide-react'
import MuralButton from '../components/MuralButton'
import MuralWindow from '../components/MuralWindow'
import CampaignClock from '../components/tabletop/CampaignClock.jsx'
import useCampaignClock from '../components/tabletop/useCampaignClock.js'
import {AmbienceControl, AmbienceLayer, AmbienceSettings} from '../components/tabletop/SceneAmbience.jsx'
import useSceneAmbience from '../components/tabletop/useSceneAmbience.js'
import {muralEnabled, OPEN_MURAL} from '../lib/mural-window.js'
import {OPEN_PRESENTATION} from '../lib/presentation.js'
import usePresentation from '../components/presentation/usePresentation.js'
import PresentationWindow, {PresentationButton} from '../components/presentation/PresentationWindow.jsx'
import Shell from '../components/Shell'
import {setRainLevel} from '../lib/sounds.js'
import {Modal, Spinner} from '../components/UI'
import {useAuth} from '../context/AuthContext'
import {supabase} from '../lib/supabase'
import useSceneVision, {useSeen} from '../components/tabletop/useSceneVision.js'
import {
  AimLayer,
  DoorRequests,
  LanternPanel,
  NoiseCue,
  PointPicker,
  VisionCover,
  VisionDoors,
  VisionMask,
} from '../components/tabletop/TabletopVision.jsx'
import {directionTo, doorCenter, doorLabel, segmentDistance} from '../lib/tabletop-vision.js'
import {doorInHidden, hiddenRooms, roomBlocks, roomInside} from '../lib/tabletop-rooms.js'
import {RoomCovers, RoomOutlines} from '../components/tabletop/TabletopRooms.jsx'
import {prepareTabletopMap} from '../lib/tabletop-map'
import ImageUploadEditor from '../components/ImageUploadEditor'
import PrivateImage from '../components/PrivateImage'
import {
  acquirePrivateImage,
  acquireProtectedTokenImage,
  assetsById,
  campaignMediaScope,
  expandedPrivateImagesEnabled,
  invalidatePrivateAsset,
  invalidatePrivateAssetMetadata,
  invalidateProtectedTokenImage,
  peekAssetById,
  revokePrivateImageContext,
} from '../lib/private-image-cache'
import {obsoleteSceneImages} from '../lib/private-image-policy'
import {
  createSceneNoticeQueue,
  createSceneRequestGate,
  readActiveScene,
  requestSceneImageCleanup,
  saveTabletopRow,
  sceneImageWasReplaced,
  subscribeSceneChanges,
} from '../lib/tabletop-scene-sync'
import {errorMessage} from '../lib/utils'
import {
  mergeCampaignEntityRows,
  mergeTeamStatusRows,
  patchCampaignTeamVitals,
  patchOriginalLinkRows,
  patchTeamStatusRow,
} from '../lib/campaign-character-links'
import {HANDHELD_MAX_ZOOM, MAX_ZOOM, clampZoom} from '../lib/tabletop-camera'
import {useTabletopCamera} from '../components/tabletop/useTabletopCamera'
import {
  applyTokenChange,
  clampTokenSize,
  mergeTokenSnapshot,
  tabletopTokenAppearance,
  tabletopVariantFile,
  tokenTransform,
} from '../lib/tabletop-token-motion'
import {mergeFog} from '../lib/tabletop-fog.js'
import {
  cacheKey,
  cacheScope,
  currentQueryIdentity,
  dropCampaignAccess,
  fetchCached,
  guardedQuery,
  queryClient,
} from '../lib/query-cache'
import {sheetDiceTheme} from '../components/dice-tray/dice-colors.js'
import {
  campaignEntitiesQuery,
  campaignNpcFoldersQuery,
  campaignQuery,
  narrativeNpcsQuery,
  npcFolderItemFields,
  sheetQuery,
} from '../lib/mesa-queries'
import {uploadPrivateAsset} from '../lib/image-upload.js'
import DicePanel from '../components/character/DicePanel'
import {TabletopWorld} from '../components/tabletop/TabletopWorld'
import {SceneCover, SceneList} from '../components/tabletop/SceneCards'
import useTokenGestures from '../components/tabletop/useTokenGestures'
import useHandheld, {isHandheld, useFullscreen} from '../components/tabletop/useHandheld.js'
import {DoorAction, FullscreenGuide, HandheldHud, LanternStick} from '../components/tabletop/HandheldControls.jsx'
import SoundSettings from '../components/SoundSettings'
import MyCharacterPanel from '../components/tabletop/MyCharacterPanel'
import useCharacterTokenCatalogue from '../components/character/useCharacterTokenCatalogue.js'
import {
  availableLegacyTokenKeys,
  loadCharacterTokenImage,
  manageCharacterTokenVariant,
} from '../lib/character-token-variants.js'
import {freshSheet, markedCopy, spareCopies} from '../lib/creature-copies.js'
import TabletopSheetWindow from '../components/tabletop/TabletopSheetWindow'
import TabletopMasterPanel from '../components/tabletop/TabletopMasterPanel.jsx'
import {
  copiedSheet,
  copiedTokenImage,
  copiedTokenRow,
  copiedTokenTransform,
  copiesSheet,
  nextCopyName,
  pasteSpot,
} from '../lib/tabletop-token-copy.js'
import useTokenCarry, {carryProps} from '../components/tabletop/useTokenCarry.js'
import {byLayer, dropPoint, layersAvailable, moveLayer} from '../lib/tabletop-layers.js'
import MasterWindow from '../components/tabletop/MasterWindow.jsx'
import MasterFinder from '../components/tabletop/MasterFinder.jsx'
import TabletopEncounter from '../components/encounters/TabletopEncounter'
import SceneNotes from '../components/tabletop/SceneNotes.jsx'
import {MarksLayer, TabletopTour} from '../components/tabletop/TabletopMarks.jsx'
import {
  AREA_SHAPES,
  DEFAULT_TOOLBAR,
  MARK_COLORS,
  OPTIONAL_TOOLS,
  markTourSeen,
  personColor,
  readToolbar,
  storeToolbar,
  toggleTool,
  tourSeen,
  tourSteps,
} from '../lib/tabletop-marks.js'
import {
  MapToolLayer,
  RailButton,
  cameraFor,
  readSquareSize,
  storeSquareSize,
  useTabletopSignals,
  keyBelongsToWindow,
  useToolShortcuts,
  viewCenter,
} from '../components/tabletop/TabletopTools.jsx'
import './tabletop.css'
import '../brand/screens/tabletop.css'
import '../components/tabletop/tabletop-tools.css'

const EncounterPlanner = lazy(() => import('../components/encounters/EncounterPlanner.jsx'))
// A Central do Mestre só é baixada quando o mestre abre a janela dela.
const CampaignCenter = lazy(() => import('./CampaignPage.jsx'))
const VisionMasterPanel = lazy(() => import('../components/tabletop/VisionMasterPanel.jsx'))
const VisionEditor = lazy(() => import('../components/tabletop/VisionEditor.jsx'))
// Abas do Painel do Mestre, na ordem de uso durante a sessão. As teclas 1 a 5 levam direto a cada uma.
const masterSections = [
  ['characters', 'Personagens', Users],
  ['combat', 'Combate', Swords],
  ['scenes', 'Cenas', Clapperboard],
  ['map', 'Mapa', MapIcon],
  ['dice', 'Dados', Dices],
]
const noItems = Object.freeze([])
const noLasers = Object.freeze({})
const seesToken = (view, token) => view.seesToken(token)
const seesPing = (view, ping) => ping.mine || view.sees(ping.x, ping.y)
const seesDoor = (view, door) => view.seesDoor(door)

const result = async query => {
  const {data, error} = await query
  if (error) throw error
  return data
}
const isDown = member =>
  Boolean(
    member &&
    ((member.pv_current != null && Number(member.pv_current) <= 0) ||
      (member.san_current != null && Number(member.san_current) <= 0) ||
      (member.conditions ?? []).some(condition =>
        /ca[ií]do|morrendo/i.test(`${condition.id ?? ''} ${condition.label ?? ''}`)
      ))
  )
const tokenAssetId = (token, team) =>
  tabletopVariantFile(token) ? null : tabletopTokenAppearance(token, team?.get(token.campaign_character_id)).assetId
const emptyFog = Object.freeze({})
const tokenAssets = token => [token.image_asset_id, token.automatic_image_asset_id, token.manual_image_asset_id]
function revokeRemovedTokenImages(previous, next, context, user) {
  const currentIds = new Set(next.map(token => token.id))
  const visibleAssets = new Set(next.flatMap(tokenAssets))
  const removed = new Set(
    previous
      .filter(token => !currentIds.has(token.id))
      .flatMap(tokenAssets)
      .filter(Boolean)
  )
  for (const assetId of removed) if (!visibleAssets.has(assetId)) revokePrivateImageContext(context, assetId)
  const visibleVariants = new Set(next.map(tabletopVariantFile).filter(Boolean))
  for (const token of previous) {
    const file = tabletopVariantFile(token)
    if (file && !visibleVariants.has(file)) invalidateProtectedTokenImage(user, context, file)
  }
}
function reconcileSceneImages(previous, next, master) {
  if (!expandedPrivateImagesEnabled()) return
  for (const {context, id} of obsoleteSceneImages(previous, next, {master})) revokePrivateImageContext(context, id)
}
const MARK_COLOR_KEY = 'mesa:tt-cor'
const readMarkColor = userId => {
  try {
    const saved = localStorage.getItem(MARK_COLOR_KEY)
    if (MARK_COLORS.some(([key]) => key === saved)) return saved
  } catch {
    // Sem armazenamento local: usa a cor automática.
  }
  return personColor(userId)
}
const TOOL_OF_MODE = {measure: 'measure', ping: 'ping', laser: 'laser', area: 'area', draw: 'draw', erase: 'draw'}
const TEAM_VIEW_KEY = 'mesa:tt-equipe'
const readTeamView = () => {
  try {
    const value = localStorage.getItem(TEAM_VIEW_KEY)
    return ['full', 'compact', 'hidden'].includes(value) ? value : 'full'
  } catch {
    return 'full'
  }
}
const imageFile = list => [...(list ?? [])].find(file => /^image\/(png|jpeg|webp)$/.test(file.type))
const percent = (current, max) =>
  Number(max) > 0 ? Math.max(0, Math.min(100, (100 * Number(current)) / Number(max))) : 0
const ordered = rows =>
  [...rows].sort((a, b) => a.sort_order - b.sort_order || new Date(b.created_at) - new Date(a.created_at))

export default function TabletopPage() {
  const {id} = useParams(),
    {user, account} = useAuth()
  const [params] = useSearchParams()
  const scope = cacheScope(user, account)
  const handheld = useHandheld()
  const fullscreen = useFullscreen()
  const [menuOpen, setMenuOpen] = useState(false),
    [toolsOpen, setToolsOpen] = useState(false)
  const [campaign, setCampaign] = useState(null),
    [scenes, setScenes] = useState([]),
    [sceneId, setSceneId] = useState(() => params.get('cena') ?? ''),
    [scene, setScene] = useState(null)
  const [tokens, setTokens] = useState([]),
    [entities, setEntities] = useState([]),
    [npcs, setNpcs] = useState([])
  const [fog, setFog] = useState(null),
    [fogEditor, setFogEditor] = useState({sceneId: '', mode: ''}),
    [fogSelected, setFogSelected] = useState(''),
    [fogPending, setFogPending] = useState('')
  const fogWrite = useRef(null)
  const [selected, setSelected] = useState('')
  const [draft, setDraft] = useState(null),
    [newName, setNewName] = useState(''),
    [newMap, setNewMap] = useState(null),
    [newCover, setNewCover] = useState(null)
  const [freeTokenName, setFreeTokenName] = useState(''),
    [freeImageId, setFreeImageId] = useState(''),
    [freeBlob, setFreeBlob] = useState(null)
  const [availableImages, setAvailableImages] = useState([]),
    [chosenImage, setChosenImage] = useState(null),
    [tokenNameDraft, setTokenNameDraft] = useState('')
  const [mapAsset, setMapAsset] = useState(null),
    [mapPreview, setMapPreview] = useState(null),
    [tokenImages, setTokenImages] = useState({}),
    [tokenPreview, setTokenPreview] = useState(null),
    [sceneCovers, setSceneCovers] = useState({}),
    [viewportSize, setViewportSize] = useState({width: 0, height: 0})
  const [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(''),
    [panel, setPanel] = useState(params.get('aba') === 'combate' ? 'combat' : 'character'),
    [sidebarOpen, setSidebarOpen] = useState(() => !isHandheld() || params.get('aba') === 'combate'),
    [modal, setModal] = useState('')
  const [masterOpen, setMasterOpen] = useState(params.get('aba') === 'combate' || Boolean(params.get('cena'))),
    [masterTab, setMasterTab] = useState(params.get('aba') === 'combate' ? 'combat' : 'characters')
  const [masterSelection, setMasterSelection] = useState(''),
    [masterDetail, setMasterDetail] = useState('general')
  const [planningCombat, setPlanningCombat] = useState(false),
    [finderOpen, setFinderOpen] = useState(false),
    [addRequest, setAddRequest] = useState(false)
  const closeFinder = useCallback(() => setFinderOpen(false), [])
  const masterOpener = useRef(null)
  const closeMaster = useCallback(() => setMasterOpen(false), [])
  const [centerOpen, setCenterOpen] = useState(false),
    [frontWindow, setFrontWindow] = useState('master')
  const centerOpener = useRef(null)
  const closeCenter = useCallback(() => setCenterOpen(false), [])
  const raiseMaster = useCallback(() => setFrontWindow('master'), [])
  const raiseCenter = useCallback(() => setFrontWindow('center'), [])
  const [muralOpen, setMuralOpen] = useState(false)
  const muralOpener = useRef(null)
  const closeMural = useCallback(() => setMuralOpen(false), [])
  const raiseMural = useCallback(() => setFrontWindow('mural'), [])
  // A Central aberta aqui dentro também tem um botão do mural: a janela é uma só.
  useEffect(() => {
    const show = () => {
      setFrontWindow('mural')
      setMuralOpen(true)
    }
    window.addEventListener(OPEN_MURAL, show)
    return () => window.removeEventListener(OPEN_MURAL, show)
  }, [])
  const [tvOpen, setTvOpen] = useState(false)
  const tvOpener = useRef(null)
  const closeTv = useCallback(() => setTvOpen(false), [])
  const raiseTv = useCallback(() => setFrontWindow('tv'), [])
  useEffect(() => {
    const show = () => {
      setFrontWindow('tv')
      setTvOpen(true)
    }
    window.addEventListener(OPEN_PRESENTATION, show)
    return () => window.removeEventListener(OPEN_PRESENTATION, show)
  }, [])
  const campaignClock = useCampaignClock(supabase, id)
  const {reload: reloadClock, notify: notifyClock} = campaignClock
  const ambience = useSceneAmbience(supabase, id, sceneId)
  const ambienceStore = ambience.store
  const rainLevel = ambience.enabled && ambience.shown.weather === 'rain' ? ambience.shown.level : 0
  useEffect(() => {
    setRainLevel(rainLevel)
    return () => setRainLevel(0)
  }, [rainLevel])
  const [sceneToDelete, setSceneToDelete] = useState(null)
  const [folders, setFolders] = useState(null),
    [toolMode, setToolMode] = useState('select'),
    [squareSize, setSquareSize] = useState(70),
    [teamView, setTeamViewState] = useState(readTeamView),
    [droppedMap, setDroppedMap] = useState(null),
    [dragActive, setDragActive] = useState(false),
    [toast, setToast] = useState(''),
    [toolbar, setToolbarState] = useState(readToolbar),
    [markColor, setMarkColorState] = useState(() => readMarkColor(user?.id)),
    [areaShape, setAreaShape] = useState('circle'),
    [customOpen, setCustomOpen] = useState(false),
    [tourIndex, setTourIndex] = useState(-1)
  const setToolbar = useCallback(next => {
    setToolbarState(next)
    storeToolbar(next)
  }, [])
  const setMarkColor = useCallback(next => {
    setMarkColorState(next)
    try {
      localStorage.setItem(MARK_COLOR_KEY, next)
    } catch {
      // Sem armazenamento local: a cor vale só nesta aba.
    }
  }, [])
  useEffect(() => {
    if (!modal) setDroppedMap(null)
  }, [modal])
  const toastTimer = useRef(0)
  const showToast = useCallback(text => {
    clearTimeout(toastTimer.current)
    setToast(text)
    toastTimer.current = setTimeout(() => setToast(''), 2600)
  }, [])
  useEffect(() => () => clearTimeout(toastTimer.current), [])
  const setTeamView = useCallback(value => {
    setTeamViewState(value)
    try {
      localStorage.setItem(TEAM_VIEW_KEY, value)
    } catch {
      // Sem armazenamento local: a escolha vale só nesta aba.
    }
  }, [])
  const [sheetWindowId, setSheetWindowId] = useState('')
  const [combatSlot, setCombatSlot] = useState(null),
    [encounterLive, setEncounterLive] = useState(false),
    [battleOpen, setBattleOpen] = useState(false),
    [battleFocus, setBattleFocus] = useState(null)
  const tokensRef = useRef(tokens),
    tokenImagesRef = useRef(tokenImages),
    tokenImagesContext = useRef('')
  tokensRef.current = tokens
  tokenImagesRef.current = tokenImages
  const [team, setTeam] = useState([]),
    [teamPortraits, setTeamPortraits] = useState({})
  const teamRef = useRef(team),
    entitiesRef = useRef(entities),
    scenesRef = useRef(scenes),
    campaignRef = useRef(campaign),
    lastSync = useRef(0),
    tokenSync = useRef(null)
  teamRef.current = team
  entitiesRef.current = entities
  scenesRef.current = scenes
  campaignRef.current = campaign
  const world = useRef(null),
    viewport = useRef(null),
    sideContent = useRef(null),
    drag = useRef(null),
    lock = useRef(false),
    generation = useRef(0),
    sceneGeneration = useRef(createSceneRequestGate()),
    activeCheck = useRef(createSceneRequestGate()),
    activeSceneRef = useRef(''),
    currentSceneRef = useRef(sceneId)
  const tokenCursor = useRef({sceneId: '', revision: null})
  const sceneSnapshot = useRef(null),
    deletedTokens = useRef(new Set()),
    refreshSceneRef = useRef(null)
  const renderHandlers = useRef(null)
  const clearMapPreview = useCallback(() => setMapPreview(null), [])
  const clearTokenPreview = useCallback(() => setTokenPreview(null), [])
  const clearSelection = useCallback(() => setSelected(''), [])
  const {camera, cameraRef, pan, setCamera, startPan, movePan, endPan, zoomBy, glide} = useTabletopCamera({
    sceneId: scene?.id,
    panResetKey: sceneId,
    initialZoom: scene?.initial_zoom,
    loading,
    viewport,
    world,
    drag,
    onPanStart: clearSelection,
    maxZoom: handheld ? HANDHELD_MAX_ZOOM : MAX_ZOOM,
  })
  useEffect(() => {
    if (sidebarOpen && sideContent.current) sideContent.current.scrollTop = 0
  }, [panel, selected, sidebarOpen])
  useEffect(() => {
    if (!error) return
    const timer = setTimeout(() => setError(''), 4500)
    return () => clearTimeout(timer)
  }, [error])
  const sceneAssetIds = useRef([])
  currentSceneRef.current = sceneId
  sceneAssetIds.current = [
    ...new Set(
      [...scenes.flatMap(item => [item.map_asset_id, item.cover_asset_id]), ...tokens.flatMap(tokenAssets)].filter(
        Boolean
      )
    ),
  ]
  const master = campaign?.owner_id === user.id && ['admin', 'master'].includes(account?.role)
  const hasMasterRole = ['admin', 'master'].includes(account?.role),
    masterRef = useRef(master)
  masterRef.current = master
  const activeScene = scenes.find(item => item.status === 'active')
  const masterToken = tokens.find(item => item.id === masterSelection)
  useEffect(() => setTokenNameDraft(masterToken?.display_name ?? ''), [masterToken?.id, masterToken?.display_name])
  const loadAvailableImages = useCallback(async () => {
    const rows = await result(
      supabase
        .from('media_assets')
        .select('id,slot,created_at,object_path,campaign_id,visibility')
        .eq('campaign_id', id)
        .in('slot', ['token', 'portrait'])
        .eq('visibility', 'private')
        .order('created_at', {ascending: false})
        .limit(100)
    )
    setAvailableImages(rows ?? [])
  }, [id])
  useEffect(() => {
    if (!freeImageId) {
      setChosenImage(null)
      return
    }
    let alive = true
    setChosenImage(peekAssetById(user.id, freeImageId) ?? null)
    void assetsById(supabase, user.id, [freeImageId])
      .then(rows => {
        if (alive) setChosenImage(rows[freeImageId] ?? null)
      })
      .catch(() => {
        if (alive) setChosenImage(null)
      })
    return () => {
      alive = false
    }
  }, [freeImageId, user.id])
  const myTeam = team.filter(item => item.owner_id === user.id)
  const ownCatalogue = useCharacterTokenCatalogue(supabase, user.id, !master ? myTeam[0]?.link_id : null)
  const ownLegacyKeys = useMemo(() => availableLegacyTokenKeys(ownCatalogue.rows), [ownCatalogue.rows])
  const myDice = sheetDiceTheme(entities.find(item => item.id === myTeam[0]?.link_id)?.sheet_data)
  const visualKey = team.map(item => `${item.link_id}:${item.owner_id}:${isDown(item)}`).join('|')
  const visualTeam = useMemo(
    () => new Map(team.map(item => [item.link_id, {owner_id: item.owner_id, down: isDown(item)}])),
    [visualKey]
  )
  const fogMode = master && fogEditor.sceneId === sceneId && masterTab === 'map' && masterOpen ? fogEditor.mode : ''
  const fogAreas = fog?.scene_id === sceneId ? fog.areas : emptyFog
  const fogRevision = fog?.scene_id === sceneId ? fog.revision : 0
  const myTokens = tokens.filter(token => myTeam.some(item => item.link_id === token.campaign_character_id))
  const [visionPreview, setVisionPreview] = useState({sceneId: '', tokenId: '', record: null}),
    [visionEditing, setVisionEditing] = useState(''),
    [editorSlot, setEditorSlot] = useState(null),
    [noiseText, setNoiseText] = useState(''),
    [showDoors, setShowDoors] = useState(true),
    [doorBusy, setDoorBusy] = useState(false)
  const aimButton = useRef(null)
  const canMove = useCallback(
    token =>
      !fogMode &&
      !(master && visionPreview.sceneId === sceneId && visionPreview.tokenId) &&
      (master ||
        (scene?.status === 'active' &&
          token.visibility === 'campaign' &&
          visualTeam.get(token.campaign_character_id)?.owner_id === user.id)),
    [master, scene?.status, visualTeam, user.id, fogMode, visionPreview, sceneId]
  )
  const visiblePlayers = useMemo(
    () =>
      tokens.filter(token => token.visibility === 'campaign' && visualTeam.get(token.campaign_character_id)?.owner_id),
    [tokens, visualTeam]
  )
  const previewToken =
    master && visionPreview.sceneId === sceneId
      ? visiblePlayers.find(token => token.id === visionPreview.tokenId)
      : undefined
  // Um observador por vez: o token escolhido, ou o primeiro da pessoa nesta cena.
  const ownVisible = myTokens.filter(token => token.visibility === 'campaign')
  const ownToken = master
    ? undefined
    : (ownVisible.find(token => token.id === selected) ?? [...ownVisible].sort((a, b) => (a.id < b.id ? -1 : 1))[0])
  const observerId = master ? previewToken?.id : ownToken?.id
  const allyTokens = useMemo(
    () => visiblePlayers.filter(token => token.id !== observerId),
    [visiblePlayers, observerId]
  )
  // Onde esta tela soltou cada token: a confirmação desse lugar não é movimento de outra pessoa.
  const droppedAt = useRef(new Map())
  const vision = useSceneVision({
    client: supabase,
    sceneId,
    scene,
    userId: user.id,
    master,
    ownToken,
    allies: allyTokens,
    tokens,
    droppedAt,
    preview: previewToken ? {token: previewToken, record: visionPreview.record} : null,
    onMessage: showToast,
  })
  const {view: sight, restricted: visionRestricted} = vision
  const presentation = usePresentation({client: supabase, campaignId: id, master, open: tvOpen})
  // Muda quando a cena aberta muda: a prévia da TV é refeita pelo servidor.
  const tvStamp = useMemo(
    () => ({tokens, fog, scene, vision: vision.record, ambience: ambience.confirmed}),
    [tokens, fog, scene, vision.record, ambience.confirmed]
  )
  const visionEditorOpen = master && visionEditing !== '' && visionEditing === sceneId && Boolean(vision.record)
  const seenTokens = useSeen(sight, vision.lights, tokens, seesToken)
  // Salas fechadas onde quem olha não está: cobertas e com os tokens de dentro fora da tela.
  const roomViewers = master ? (previewToken ? [previewToken] : []) : ownVisible
  const roomPoints = scene
    ? roomViewers.map(token => Number(token.x) * scene.width + ',' + Number(token.y) * scene.height).join(' ')
    : ''
  const roomsHidden = useMemo(
    () =>
      !scene || (master && !previewToken)
        ? noItems
        : hiddenRooms(vision.rooms, roomPoints ? roomPoints.split(' ').map(point => point.split(',').map(Number)) : []),
    [scene, master, previewToken, vision.rooms, roomPoints]
  )
  const blockMove = (token, origin, patch) =>
    !master &&
    scene &&
    roomBlocks(
      vision.rooms,
      [origin.x * scene.width, origin.y * scene.height],
      [patch.x * scene.width, patch.y * scene.height]
    )
      ? 'Essa sala está fechada. Peça ao mestre para abrir a porta.'
      : ''
  const seenPings = useSeen(sight, vision.lights, vision.pings, seesPing)
  const seenDoors = useSeen(sight, vision.lights, vision.doors, seesDoor)
  const observer = sight?.observer
  const darkLight = Boolean(observer && !sight.covered && vision.mode === 'dark')
  // Na prévia o mestre gira uma cópia local: a lanterna do jogador não muda.
  const commitLight = useCallback(
    (tokenId, soon = false) => {
      if (master) return
      if (soon) vision.lights.commitSoon(tokenId)
      else void vision.lights.commit(tokenId)
    },
    [master, vision.lights]
  )
  // Botão do meio (roda) no mapa: mira a lanterna enquanto segura e grava ao soltar.
  const wheelAim = useRef(null)
  const aimFromPointer = event => {
    const box = world.current?.getBoundingClientRect()
    if (!box?.width || !box.height || !observer || !scene) return
    const ox = observer.x * scene.width,
      oy = observer.y * scene.height,
      px = ((event.clientX - box.left) / box.width) * scene.width,
      py = ((event.clientY - box.top) / box.height) * scene.height
    if (Math.hypot(px - ox, py - oy) >= 3)
      vision.lights.aim(observer.id, {direction: directionTo(ox, oy, px, py), enabled: true})
  }
  const startPreview = (tokenId, record = null) => {
    if (previewToken) vision.lights.cancel(previewToken.id)
    setSelected('')
    setToolMode('select')
    setVisionPreview({sceneId, tokenId, record})
  }
  const teamRequest = useRef(0)
  const loadTeam = useCallback(
    async (fresh = false) => {
      const request = ++teamRequest.current
      try {
        const rows = await fetchCached(
          {
            queryKey: cacheKey.team(scope, id),
            staleTime: 10_000,
            queryFn: guardedQuery(scope, async ({signal}) => {
              const rows = await result(
                supabase
                  .from('tabletop_team_status')
                  .select('*')
                  .eq('campaign_id', id)
                  .order('name')
                  .abortSignal(signal)
              )
              return mergeTeamStatusRows(rows ?? [], queryClient.getQueryData(cacheKey.team(scope, id)) ?? [])
            }),
          },
          {fresh}
        )
        if (request !== teamRequest.current) return
        setTeam(rows ?? [])
        const ids = [...new Set((rows ?? []).map(item => item.portrait_asset_id).filter(Boolean))]
        if (ids.length) {
          const images = await assetsById(supabase, user.id, ids)
          if (request === teamRequest.current) setTeamPortraits(images)
        } else setTeamPortraits({})
      } catch (cause) {
        if (request === teamRequest.current) setError(errorMessage(cause))
      }
    },
    [id, user.id, scope]
  )
  useEffect(() => {
    let timer,
      alive = true,
      subscribed = false,
      started = false,
      lastJoin = 0
    const start = () => {
      if (!started && alive) {
        started = true
        void loadTeam()
      }
    }
    const fallback = setTimeout(start, 180)
    const changed = () => {
      clearTimeout(timer)
      timer = setTimeout(() => {
        if (alive) void loadTeam(true)
      }, 90)
    }
    const channel = supabase
      .channel('mesa-team-' + id + '-' + user.id + '-' + crypto.randomUUID(), {
        config: {postgres_changes_options: {wait: true}},
      })
      .on(
        'postgres_changes',
        {event: '*', schema: 'public', table: 'tabletop_team_status', filter: 'campaign_id=eq.' + id},
        event => {
          if (!alive) return
          const next = event.new
          if (
            event.eventType !== 'UPDATE' ||
            !next?.link_id ||
            next.campaign_id !== id ||
            !next.updated_at ||
            !['pv_current', 'pe_current', 'san_current', 'portrait_asset_id', 'conditions'].every(key =>
              Object.hasOwn(next, key)
            )
          ) {
            changed()
            return
          }
          const previous = teamRef.current.find(item => item.link_id === next.link_id)
          if (!previous) {
            changed()
            return
          }
          const key = cacheKey.team(scope, id)
          queryClient.setQueryData(key, old => patchTeamStatusRow(old, next))
          queryClient.setQueriesData({queryKey: cacheKey.campaignPart(scope, id, 'entities')}, old =>
            patchCampaignTeamVitals(old, next)
          )
          setTeam(current => patchTeamStatusRow(current, next))
          setEntities(current => patchCampaignTeamVitals(current, next))
          if (next.portrait_asset_id && next.portrait_asset_id !== previous.portrait_asset_id) {
            const cached = peekAssetById(user.id, next.portrait_asset_id)
            if (cached) setTeamPortraits(current => ({...current, [next.portrait_asset_id]: cached}))
            else
              void assetsById(supabase, user.id, [next.portrait_asset_id])
                .then(images => {
                  if (alive) setTeamPortraits(current => ({...current, ...images}))
                })
                .catch(changed)
          }
        }
      )
      .subscribe(status => {
        if (status === 'SUBSCRIBED' && alive) {
          lastJoin = Date.now()
          if (subscribed || started) changed()
          else start()
          subscribed = true
          clearTimeout(fallback)
        }
      })
    const focus = () => {
      if (Date.now() - lastSync.current >= 15_000) changed()
    }
    const online = () => {
      if (Date.now() - lastJoin >= 1000) changed()
    }
    window.addEventListener('focus', focus)
    window.addEventListener('online', online)
    return () => {
      alive = false
      teamRequest.current++
      clearTimeout(fallback)
      clearTimeout(timer)
      window.removeEventListener('focus', focus)
      window.removeEventListener('online', online)
      void supabase.removeChannel(channel)
    }
  }, [id, user.id, loadTeam, scope])

  const fetchRoster = useCallback(
    (fresh, owns = masterRef.current) =>
      fetchCached(campaignEntitiesQuery(supabase, scope, id, fresh, owns ? null : user.id), {fresh}),
    [scope, id, user.id]
  )
  const loadRoster = useCallback(
    async (fresh = true) => {
      const request = generation.current
      const rows = await fetchRoster(fresh)
      if (request === generation.current) setEntities(old => mergeCampaignEntityRows(rows, old))
    },
    [fetchRoster]
  )
  const fetchNpcs = useCallback(fresh => fetchCached(narrativeNpcsQuery(supabase, scope, id), {fresh}), [scope, id])
  const clearPlayerScene = useCallback(() => {
    for (const assetId of sceneAssetIds.current) invalidatePrivateAssetMetadata(assetId)
    revokePrivateImageContext(campaignMediaScope(id, 'scene:' + currentSceneRef.current), undefined, {
      retainBytes: !expandedPrivateImagesEnabled(),
    })
    sceneGeneration.current.invalidate()
    setScene(null)
    setTokens([])
    setTokenImages({})
  }, [id])

  const load = useCallback(
    async (recover = false, scenesOnly = false) => {
      const request = ++generation.current
      try {
        const current =
          scenesOnly && campaignRef.current?.id === id
            ? campaignRef.current
            : await fetchCached(campaignQuery(supabase, scope, id), {fresh: true})
        const owns = current.owner_id === user.id && ['admin', 'master'].includes(account?.role)
        const [sceneRows, roster, narrativeNpcs] = await Promise.all([
          result(
            owns
              ? supabase.from('tabletop_scenes').select('*').eq('campaign_id', id).order('sort_order')
              : supabase.from('tabletop_scenes').select('*').eq('campaign_id', id).eq('status', 'active')
          ),
          scenesOnly ? null : fetchRoster(recover, owns),
          scenesOnly || !owns ? null : fetchNpcs(recover),
        ])
        if (request !== generation.current) return true
        const list = ordered(sceneRows ?? []),
          active = list.find(item => item.status === 'active')
        const priorActive = activeSceneRef.current
        if (owns || currentSceneRef.current === (active?.id ?? '')) reconcileSceneImages(scenesRef.current, list, owns)
        if (!owns && currentSceneRef.current && currentSceneRef.current !== (active?.id ?? '')) clearPlayerScene()
        setCampaign(current)
        setScenes(list)
        if (!scenesOnly) {
          setEntities(old => mergeCampaignEntityRows(roster, old))
          setNpcs(narrativeNpcs ?? [])
          lastSync.current = Date.now()
        }
        setScene(
          previous =>
            list.find(row => row.id === previous?.id && Number(row.revision) > Number(previous.revision)) ?? previous
        )
        setSceneId(previous => {
          if (priorActive && !active) return ''
          if (owns && previous && previous !== priorActive && list.some(item => item.id === previous)) return previous
          return active?.id ?? ''
        })
        activeSceneRef.current = active?.id ?? ''
        setError('')
        return true
      } catch (cause) {
        if (request === generation.current) {
          dropCampaignAccess(scope, id, user.id)
          sceneGeneration.current.invalidate()
          teamRequest.current++
          setCampaign(null)
          setScenes([])
          setEntities([])
          setNpcs([])
          setScene(null)
          setSceneId('')
          setTokens([])
          setTeam([])
          setTeamPortraits({})
          setMapAsset(null)
          setTokenImages({})
          setAvailableImages([])
          setChosenImage(null)
          setSheetWindowId('')
          setPanel('dice')
          setError(errorMessage(cause))
        }
        return false
      } finally {
        if (request === generation.current) setLoading(false)
      }
    },
    [id, user.id, account?.role, scope, fetchRoster, fetchNpcs, clearPlayerScene]
  )

  const checkActive = useCallback(async () => {
    const serial = activeCheck.current.next(),
      request = generation.current
    try {
      const active = await readActiveScene(supabase, id),
        next = active?.id ?? ''
      if (!activeCheck.current.isCurrent(serial) || request !== generation.current) return
      if (!active && currentSceneRef.current) {
        void load(true)
        return
      }
      if (next !== currentSceneRef.current) {
        // Require a new RLS-checked asset row before using any cached signed URL again.
        clearPlayerScene()
        setSceneId(next)
      } else if (active) {
        if (Number(active.revision) >= Number(scenesRef.current[0]?.revision ?? 0))
          reconcileSceneImages(scenesRef.current, [active], false)
        setScene(current =>
          current?.id === next && Number(current.revision) < Number(active.revision) ? active : current
        )
      }
      activeSceneRef.current = next
      setScenes(current =>
        active
          ? current[0]?.id === next && Number(current[0].revision) >= Number(active.revision)
            ? current
            : [active]
          : []
      )
    } catch {
      /* Os próximos avisos de Realtime ou de reconexão conferem a cena. */
    }
  }, [id, load, clearPlayerScene])

  // Eventos são somente avisos; cada cliente consulta novamente as linhas autorizadas.
  useEffect(() => {
    let rosterTimer,
      alive = true,
      started = false,
      subscribed = false,
      lastJoin = 0
    const start = () => {
      if (alive && !started) {
        started = true
        void load()
        reloadClock?.()
      }
    }
    const fallback = setTimeout(start, 180)
    const rosterChanged = () => {
      clearTimeout(rosterTimer)
      rosterTimer = setTimeout(() => {
        if (alive) void loadRoster().catch(() => {})
      }, 100)
    }
    const patchRoster = patch => {
      const key = cacheKey.campaignPart(scope, id, 'entities')
      queryClient.setQueryData(masterRef.current ? key : [...key, user.id], patch)
      setEntities(patch)
    }
    const onLink = event => {
      if (!alive) return
      const next = event.new
      if (event.eventType === 'DELETE' && event.old?.id) {
        if (!entitiesRef.current.some(row => row.id === event.old.id)) return
        void queryClient.invalidateQueries({queryKey: cacheKey.campaignPart(scope, id, 'links'), refetchType: 'none'})
        patchRoster(rows => rows?.filter(row => row.id !== event.old.id))
        setSheetWindowId(current => (current === event.old.id ? '' : current))
        rosterChanged()
        return
      }
      if (!masterRef.current && next?.owner_id !== user.id) return
      if (
        !next?.id ||
        next.campaign_id !== id ||
        !next.sheet_data ||
        next.link_state === 'live' ||
        event.errors?.length
      ) {
        rosterChanged()
        return
      }
      void queryClient.invalidateQueries({queryKey: cacheKey.campaignPart(scope, id, 'links'), refetchType: 'none'})
      patchRoster(rows => {
        if (!rows) return rows
        if (!rows.some(row => row.id === next.id)) return [...rows, next]
        return rows.map(row => (row.id === next.id && Number(row.revision) <= Number(next.revision) ? next : row))
      })
    }
    const onOriginal = event => {
      if (!alive) return
      const original = event.new
      if (
        original?.id &&
        !entitiesRef.current.some(row => row.link_state === 'live' && row.source_character_id === original.id)
      )
        return
      if (
        !original?.sheet_data ||
        !original.name ||
        original.owner_id !== user.id ||
        !Number.isFinite(Number(original.revision)) ||
        event.errors?.length
      ) {
        rosterChanged()
        return
      }
      patchRoster(rows => patchOriginalLinkRows(rows, original))
    }
    const sceneNotices = createSceneNoticeQueue({
      campaignId: id,
      getScenes: () => scenesRef.current,
      onFlush: ({recover, verifyCampaign}) => {
        if (recover) {
          const sceneBefore = currentSceneRef.current
          void load(true).then(ok => {
            if (alive && ok && sceneBefore === currentSceneRef.current)
              void refreshSceneRef.current(true).catch(() => {})
          })
        } else if (masterRef.current) void load(false, !verifyCampaign)
        else void checkActive()
      },
    })
    const changed = (source, event) => {
      if (!alive) return
      if (!started) {
        start()
        return
      }
      sceneNotices.notify(source, event)
    }
    const unsubscribe = subscribeSceneChanges(supabase, {
      campaignId: id,
      userId: user.id,
      master: hasMasterRole,
      onChange: changed,
      onLink,
      onOriginal,
      onClock: notifyClock,
      onStatus: status => {
        if (!alive || status !== 'SUBSCRIBED') return
        lastJoin = Date.now()
        if (subscribed || started) {
          changed('reconnect')
          reloadClock?.()
        } else start()
        subscribed = true
        clearTimeout(fallback)
      },
    })
    const focus = () => {
      if (Date.now() - lastSync.current >= 15_000) changed('focus')
    }
    const online = () => {
      if (Date.now() - lastJoin >= 1000) changed('online')
    }
    window.addEventListener('focus', focus)
    window.addEventListener('online', online)
    return () => {
      alive = false
      generation.current++
      activeCheck.current.invalidate()
      sceneNotices.close()
      clearTimeout(rosterTimer)
      clearTimeout(fallback)
      window.removeEventListener('focus', focus)
      window.removeEventListener('online', online)
      void unsubscribe()
    }
  }, [id, user.id, load, loadRoster, checkActive, hasMasterRole, scope, reloadClock, notifyClock])

  const refreshScene = useCallback(
    async (recover = false, incremental = false) => {
      if (!sceneId) return
      if (recover && tokenSync.current?.id === sceneId && Date.now() - tokenSync.current.started < 350) return
      tokenSync.current = {id: sceneId, started: Date.now()}
      const request = sceneGeneration.current.next()
      const changes = new Map()
      sceneSnapshot.current = changes
      try {
        const cursor = tokenCursor.current.sceneId === sceneId && incremental ? tokenCursor.current.revision : null
        const [current, delta] = await Promise.all([
          scenesRef.current.find(row => row.id === sceneId) ??
            result(supabase.from('tabletop_scenes').select('*').eq('id', sceneId).maybeSingle()),
          result(
            supabase.rpc('read_tabletop_token_delta', {
              p_scene: sceneId,
              p_after: cursor,
              p_known: cursor === null ? [] : tokensRef.current.map(row => row.id),
            })
          ),
        ])
        if (!current || !sceneGeneration.current.isCurrent(request) || currentSceneRef.current !== sceneId) return
        setScene(previous =>
          previous?.id === current.id && Number(previous.revision) >= Number(current.revision) ? previous : current
        )
        const previous = tokensRef.current
        let next
        if (delta.reset) next = mergeTokenSnapshot(delta.rows, previous, changes)
        else {
          const removed = new Set(delta.removed)
          next = previous.filter(row => !removed.has(row.id))
          for (const row of delta.rows) next = applyTokenChange(next, row.id, row)
          for (const [key, row] of changes) next = applyTokenChange(next, key, row)
        }
        tokenCursor.current = {sceneId, revision: Number(delta.revision)}
        revokeRemovedTokenImages(previous, next, campaignMediaScope(id, 'scene:' + sceneId), user.id)
        tokensRef.current = next
        setTokens(next)
        setSelected(previous => (next.some(row => row.id === previous) ? previous : ''))
      } catch (cause) {
        if (sceneGeneration.current.isCurrent(request)) throw cause
      } finally {
        if (sceneSnapshot.current === changes) sceneSnapshot.current = null
      }
    },
    [id, sceneId, user.id]
  )
  refreshSceneRef.current = refreshScene
  const recordTokenChange = useCallback(
    (tokenId, row, allowInsert = true) => {
      if (row && deletedTokens.current.has(tokenId)) return
      const changes = sceneSnapshot.current
      const previous = changes?.get(tokenId)
      if (
        changes &&
        (!row ||
          previous === undefined ||
          (previous && Number(previous.revision) < Number(row.revision)) ||
          (previous === null && allowInsert))
      )
        changes.set(tokenId, row)
      const prior = tokensRef.current
      const next = applyTokenChange(prior, tokenId, row)
      const old = prior.find(token => token.id === tokenId)
      if (!row || (old && tabletopVariantFile(old) !== tabletopVariantFile(row)))
        revokeRemovedTokenImages(prior, next, campaignMediaScope(id, 'scene:' + currentSceneRef.current), user.id)
      setTokens(previous =>
        row && !allowInsert && !previous.some(token => token.id === tokenId)
          ? previous
          : applyTokenChange(previous, tokenId, row)
      )
      if (!row) setSelected(previous => (previous === tokenId ? '' : previous))
    },
    [id, user.id]
  )
  const refreshFog = useCallback(async () => {
    if (!sceneId) return
    const record = (await result(
      supabase.from('tabletop_scene_fog').select('scene_id,revision,areas').eq('scene_id', sceneId).maybeSingle()
    )) ?? {scene_id: sceneId, revision: 0, areas: emptyFog}
    if (currentSceneRef.current === sceneId && currentQueryIdentity() === scope)
      setFog(previous => mergeFog(previous, record, sceneId))
  }, [sceneId, scope])
  async function commitFog(areaId, area, revision = fogRevision) {
    if (!master || !fogMode || !sceneId || fogWrite.current === sceneId) return
    fogWrite.current = sceneId
    setFogPending(sceneId)
    setError('')
    try {
      const row = await result(
        supabase.rpc('save_tabletop_fog_area', {
          p_scene_id: sceneId,
          p_area_id: areaId,
          p_area: area,
          p_revision: revision,
        })
      )
      if (currentSceneRef.current !== sceneId || currentQueryIdentity() !== scope) return
      setFog(previous => mergeFog(previous, row, sceneId))
      if (!area) setFogSelected('')
    } catch (cause) {
      if (currentSceneRef.current !== sceneId || currentQueryIdentity() !== scope) return
      const conflict = cause.code === '40001'
      setError(
        conflict
          ? 'Outro mestre alterou a ocultação. Confira a área antes de tentar novamente.'
          : 'Não foi possível atualizar a ocultação da cena.'
      )
      if (conflict) void refreshFog().catch(() => {})
    } finally {
      if (fogWrite.current === sceneId) fogWrite.current = null
      setFogPending(value => (value === sceneId ? '' : value))
    }
  }
  useEffect(() => {
    sceneGeneration.current.invalidate()
    setScene(null)
    setTokens([])
    setTokenImages({})
    setMapAsset(null)
    setMapPreview(null)
    setTokenPreview(null)
    setSelected('')
    deletedTokens.current = new Set()
    tokenCursor.current = {sceneId, revision: null}
    setFog(null)
    setFogSelected('')
    setFogEditor({sceneId: '', mode: ''})
    if (!sceneId) return
    let alive = true,
      timer,
      started = false,
      subscribed = false
    const refresh = (recover, incremental) => {
      void refreshScene(recover, incremental).catch(() => {
        if (alive) setError('A cena será sincronizada novamente em instantes.')
      })
    }
    const refreshMasks = () => {
      void refreshFog().catch(() => {
        if (alive) setError('Não foi possível carregar a ocultação da cena.')
      })
    }
    const start = () => {
      if (alive && !started) {
        started = true
        refresh(false)
        refreshMasks()
        ambienceStore?.reload()
      }
    }
    const fallback = setTimeout(start, 180)
    const changed = () => {
      clearTimeout(timer)
      timer = setTimeout(() => {
        if (alive) refresh(false, true)
      }, 70)
    }
    const channel = supabase.channel('mesa-tabletop-' + sceneId + '-' + user.id + '-' + crypto.randomUUID(), {
      config: {postgres_changes_options: {wait: true}},
    })
    for (const eventType of ['INSERT', 'UPDATE'])
      channel.on(
        'postgres_changes',
        {event: eventType, schema: 'public', table: 'tabletop_token_signals', filter: 'scene_id=eq.' + sceneId},
        event => {
          if (
            alive &&
            event.new?.master === master &&
            (tokenCursor.current.revision === null || Number(event.new.revision) > tokenCursor.current.revision)
          )
            changed()
        }
      )
    channel.on(
      'postgres_changes',
      {event: '*', schema: 'public', table: 'tabletop_scene_fog', filter: 'scene_id=eq.' + sceneId},
      event => {
        if (!alive || currentSceneRef.current !== sceneId || currentQueryIdentity() !== scope) return
        if (
          event.new?.scene_id === sceneId &&
          Number.isInteger(event.new.revision) &&
          event.new.areas &&
          !event.errors?.length
        ) {
          setFog(previous => mergeFog(previous, event.new, sceneId))
        } else refreshMasks()
      }
    )
    // O ambiente chega inteiro no evento (três valores e a revisão): não relê cena, mapa nem tokens.
    if (ambienceStore)
      for (const eventType of ['INSERT', 'UPDATE'])
        channel.on(
          'postgres_changes',
          {event: eventType, schema: 'public', table: 'tabletop_scene_environment', filter: 'scene_id=eq.' + sceneId},
          event => {
            if (alive && currentSceneRef.current === sceneId && currentQueryIdentity() === scope)
              ambienceStore.notify(event)
          }
        )
    channel.subscribe(status => {
      if (alive && status === 'SUBSCRIBED') {
        if (subscribed) {
          refresh(true)
          refreshMasks()
          ambienceStore?.reload()
        } else if (started) {
          changed()
          refreshMasks()
          ambienceStore?.reload()
        } else start()
        subscribed = true
        clearTimeout(fallback)
      }
    })
    return () => {
      alive = false
      sceneGeneration.current.invalidate()
      clearTimeout(fallback)
      clearTimeout(timer)
      void supabase.removeChannel(channel)
    }
  }, [sceneId, user.id, refreshScene, recordTokenChange, master, refreshFog, scope, ambienceStore])
  useEffect(() => {
    if (!scene?.map_asset_id) {
      setMapAsset(null)
      return
    }
    let alive = true
    setMapAsset(peekAssetById(user.id, scene.map_asset_id, {thumbnail: false}) ?? null)
    void assetsById(supabase, user.id, [scene.map_asset_id], {thumbnail: false})
      .then(rows => {
        if (alive) setMapAsset(rows[scene.map_asset_id])
      })
      .catch(cause => {
        if (alive) {
          setMapAsset(null)
          setError(errorMessage(cause))
        }
      })
    return () => {
      alive = false
    }
  }, [scene?.id, scene?.map_asset_id, user.id])
  const coverIds = [
    ...new Set(
      (master && masterOpen && masterTab === 'scenes' ? scenes : [activeScene])
        .map(item => item?.cover_asset_id)
        .filter(Boolean)
    ),
  ]
    .sort()
    .join(',')
  useEffect(() => {
    if (!coverIds) {
      setSceneCovers({})
      return
    }
    let alive = true
    const ids = coverIds.split(',')
    setSceneCovers(Object.fromEntries(ids.map(assetId => [assetId, peekAssetById(user.id, assetId)])))
    for (let offset = 0; offset < ids.length; offset += 60) {
      void assetsById(supabase, user.id, ids.slice(offset, offset + 60))
        .then(rows => {
          if (alive) setSceneCovers(current => ({...current, ...rows}))
        })
        .catch(() => {})
    }
    return () => {
      alive = false
    }
  }, [coverIds, user.id])
  const imageIds = [...new Set(tokens.map(token => tokenAssetId(token, visualTeam)).filter(Boolean))].sort().join(',')
  const tokenContext = JSON.stringify([id, scene?.id, user.id, master])
  useEffect(() => {
    let alive = true
    const previous = tokenImagesContext.current === tokenContext ? tokenImagesRef.current : {}
    tokenImagesContext.current = tokenContext
    const ids = imageIds ? imageIds.split(',') : []
    const retained = Object.fromEntries(
      ids.map(assetId => [assetId, previous[assetId] ?? peekAssetById(user.id, assetId) ?? null])
    )
    setTokenImages(retained)
    const missing = ids.filter(assetId => !retained[assetId])
    if (missing.length)
      void assetsById(supabase, user.id, missing)
        .then(rows => {
          if (alive) setTokenImages(current => ({...current, ...rows}))
        })
        .catch(() => {})
    return () => {
      alive = false
    }
  }, [imageIds, user.id, tokenContext])
  useEffect(() => {
    if (!viewport.current) return
    const observer = new ResizeObserver(entries => {
      const box = entries[0]?.contentRect
      if (box) setViewportSize({width: box.width, height: box.height})
    })
    observer.observe(viewport.current)
    return () => observer.disconnect()
  }, [loading])
  const fit = scene
    ? Math.max(0, Math.min((viewportSize.width - 24) / scene.width, (viewportSize.height - 24) / scene.height))
    : 0
  const tokenBase = scene && fit ? Math.max(handheld ? 18 : 30, Math.min(scene.width, scene.height) * fit * 0.09) : 52
  const viewRef = useRef({scene, fit})
  viewRef.current = {scene, fit}
  useEffect(() => {
    setSquareSize(sceneId ? readSquareSize(sceneId) : 70)
    setToolMode('select')
    setVisionEditing('')
    setVisionPreview({sceneId: '', tokenId: '', record: null})
  }, [sceneId])
  const bringHere = useCallback(
    payload => {
      const {scene: current, fit: currentFit} = viewRef.current
      if (!current || !currentFit || drag.current || pan.current) return
      setCamera(cameraFor(payload, clampZoom(Number(payload.zoom) || 1), current, currentFit))
      showToast('O mestre trouxe a sua visão para cá.')
    },
    [setCamera, pan, showToast]
  )
  const signals = useTabletopSignals({
    client: supabase,
    sceneId: scene?.id ?? '',
    userId: user.id,
    name: account?.display_name ?? '',
    master,
    ownerId: campaign?.owner_id,
    onBring: bringHere,
    color: markColor,
  })
  const sendBringHere = () => {
    if (!scene || !fit) return
    const center = viewCenter(camera, scene, fit)
    if (center && signals.sendBring({...center, zoom: camera.zoom})) showToast('Visão de todos levada para cá.')
  }
  // Virar o celular ou esconder a barra do navegador muda o tamanho do mapa: o centro continua o mesmo.
  const lastFit = useRef({sceneId: '', fit: 0})
  useEffect(() => {
    const before = lastFit.current
    if (!scene?.id || !fit) return
    lastFit.current = {sceneId: scene.id, fit}
    if (!handheld || before.sceneId !== scene.id || before.fit === fit) return
    const ratio = fit / before.fit
    setCamera(current => ({...current, x: current.x * ratio, y: current.y * ratio}))
  }, [scene?.id, fit, handheld, setCamera])
  // Câmera do celular centrada no token do jogador, perto o bastante para jogar com o dedo.
  const cameraOnOwn = close => {
    const {zoom} = cameraRef.current,
      wanted = clampZoom(Math.max(1, 58 / (tokenBase * Number(ownToken.size || 1))), HANDHELD_MAX_ZOOM)
    const next = close && zoom < wanted * 0.6 ? wanted : zoom
    return {
      zoom: next,
      x: (0.5 - Number(ownToken.x)) * scene.width * fit * next,
      y: (0.5 - Number(ownToken.y)) * scene.height * fit * next,
    }
  }
  const framed = useRef({sceneId: '', x: 0, y: 0})
  useEffect(() => {
    if (!handheld || !scene?.id || !fit || !ownToken || ownToken.scene_id !== scene.id) return
    const before = framed.current,
      x = Number(ownToken.x),
      y = Number(ownToken.y)
    framed.current = {sceneId: scene.id, x, y}
    // Primeira vez na cena: já abre no personagem.
    if (before.sceneId !== scene.id) return setCamera(cameraOnOwn(true))
    if (before.x === x && before.y === y) return
    // Depois de andar, segue só se o token ficou perto da borda e o mapa está ampliado.
    const now = cameraRef.current
    if (now.zoom < 1.2) return
    const dx = Math.abs(now.x + (x - 0.5) * scene.width * fit * now.zoom) / viewportSize.width,
      dy = Math.abs(now.y + (y - 0.5) * scene.height * fit * now.zoom) / viewportSize.height
    if (dx > 0.28 || dy > 0.22) glide(cameraOnOwn(false))
  }, [handheld, scene?.id, fit, ownToken?.id, ownToken?.scene_id, ownToken?.x, ownToken?.y]) // eslint-disable-line react-hooks/exhaustive-deps
  const fitMap = () => {
    if (!drag.current && !pan.current) setCamera({zoom: 1, x: 0, y: 0})
  }
  const chooseTool = mode => setToolMode(current => (current === mode && mode !== 'select' ? 'select' : mode))
  const changeSquare = delta => {
    setSquareSize(current => {
      const next = Math.max(10, Math.min(600, current + delta))
      if (sceneId) storeSquareSize(sceneId, next)
      return next
    })
  }
  const hasTool = key => toolbar.includes(key)
  // Ferramenta desligada na barra não fica ativa escondida.
  useEffect(() => {
    const tool = TOOL_OF_MODE[toolMode]
    if (tool && !toolbar.includes(tool)) setToolMode('select')
    if (toolMode === 'laser' && visionRestricted) setToolMode('select')
    if (toolMode === 'aim' && !darkLight) setToolMode('select')
  }, [toolbar, toolMode, visionRestricted, darkLight])
  const leaveAim = () => {
    setToolMode('select')
    aimButton.current?.focus()
  }
  const toggleLight = () => {
    vision.lights.aim(observer.id, {enabled: !vision.lights.get(observer.id).enabled})
    commitLight(observer.id)
  }
  // Q e E giram a peça e a luz de 15 em 15 graus, como no Tabletop Simulator.
  const turnLight = step => {
    vision.lights.aim(observer.id, {direction: vision.lights.get(observer.id).direction + step}, {glide: true})
    commitLight(observer.id, true)
  }
  const sendPing = visionRestricted ? (x, y) => void vision.signal(x, y) : signals.sendPing
  const pings = useMemo(
    () =>
      visionRestricted
        ? vision.pings.filter(ping => !sight || seenPings.has(ping.id)).map(ping => ({...ping, signal: true}))
        : signals.pings,
    [visionRestricted, vision.pings, sight, seenPings, signals.pings]
  )
  const toggleDoor = async door => {
    try {
      await vision.rpc('set_tabletop_door', {p_scene: sceneId, p_door: door.id, p_open: !door.open})
      showToast(doorLabel(vision.doors, door.id) + (door.open ? ' fechada.' : ' aberta.'))
    } catch {
      showToast('A porta não mudou. Tente de novo.')
    }
    vision.refresh()
  }
  const decideDoor = async (request, accept) => {
    setDoorBusy(true)
    try {
      const reply = await vision.rpc('decide_tabletop_door', {p_request: request.id, p_accept: accept})
      if (reply.repeated) showToast('Esse pedido já tinha sido respondido.')
    } catch {
      showToast('A resposta não foi enviada. Tente de novo.')
    } finally {
      setDoorBusy(false)
      vision.refresh()
    }
  }
  const sendNoise = async (x, y) => {
    setToolMode('select')
    try {
      await vision.rpc('send_tabletop_noise', {
        p_scene: sceneId,
        p_x: x,
        p_y: y,
        p_text: noiseText.trim(),
        p_action: crypto.randomUUID(),
      })
      showToast('Ruído enviado aos jogadores.')
    } catch {
      showToast('O ruído não foi enviado. Tente de novo.')
    }
  }
  const undoMark = () => {
    if (!signals.undoMark()) showToast('Nada seu para desfazer nesta cena.')
  }
  const clearMarks = scope => {
    if (signals.clearMarks(scope))
      showToast(scope === 'all' ? 'Todas as marcações foram apagadas.' : 'Suas marcações foram apagadas.')
  }
  const shortcutMap = {
    v: () => setToolMode('select'),
    f: () => hasTool('zoom') && fitMap(),
    Escape: () => {
      setCustomOpen(false)
      if (toolMode === 'aim') leaveAim()
      else setToolMode('select')
    },
  }
  if (darkLight) {
    shortcutMap.g = () => chooseTool('aim')
    shortcutMap.t = toggleLight
  }
  if (hasTool('measure')) shortcutMap.m = () => chooseTool('measure')
  if (hasTool('ping')) shortcutMap.p = () => chooseTool('ping')
  if (hasTool('laser') && !visionRestricted) shortcutMap.l = () => chooseTool('laser')
  if (hasTool('area')) shortcutMap.a = () => chooseTool('area')
  if (hasTool('draw')) {
    shortcutMap.d = () => chooseTool('draw')
    shortcutMap.e = () => chooseTool('erase')
  }
  // Depois das ferramentas: no Escuro, E gira a lanterna e a borracha fica só na barra.
  if (darkLight) {
    shortcutMap.q = () => turnLight(-15)
    shortcutMap.e = () => turnLight(15)
  }
  if (master)
    masterSections.forEach(([key], index) => {
      shortcutMap[index + 1] = () => {
        setFrontWindow('master')
        if (masterOpen && masterTab === key) closeMaster()
        else openMasterTab(key)
      }
    })
  useToolShortcuts(
    shortcutMap,
    Boolean(scene) && (tourIndex < 0 || handheld) && (!visionEditorOpen || Boolean(previewToken))
  )
  useEffect(() => {
    if (!master) return
    const onKey = event => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== 'k') return
      event.preventDefault()
      if (!document.querySelector('dialog:modal')) setFinderOpen(true)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [master])
  const undoRef = useRef(undoMark)
  undoRef.current = undoMark
  const canUndo = Boolean(scene) && !visionEditorOpen && (toolbar.includes('draw') || toolbar.includes('area'))
  useEffect(() => {
    if (!canUndo) return
    const onKey = event => {
      if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.key.toLowerCase() !== 'z') return
      const target = event.target
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
      )
        return
      event.preventDefault()
      undoRef.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [canUndo])
  // Tour na primeira vez que a pessoa abre uma cena; dá para rever pela barra.
  const steps = useMemo(() => {
    const available = new Set(['rail-left', 'tool-select', 'tool-custom'])
    for (const key of toolbar) available.add('tool-' + key)
    if (master) available.add('master-launch')
    return tourSteps(master, available)
  }, [master, toolbar])
  const hasScene = Boolean(scene)
  useEffect(() => {
    if (hasScene && !tourSeen()) setTourIndex(0)
  }, [hasScene])
  const closeTour = useCallback(() => {
    markTourSeen()
    setTourIndex(-1)
  }, [])
  const loadFolders = useCallback(async () => {
    const {data, error: cause} = await supabase
      .from('tabletop_scene_folders')
      .select('id,campaign_id,parent_id,name,sort_order')
      .eq('campaign_id', id)
      .order('sort_order')
    // Sem a migração das pastas, a lista continua funcionando como antes.
    setFolders(cause ? null : (data ?? []))
  }, [id])
  useEffect(() => {
    if (master) void loadFolders()
    else setFolders(null)
  }, [master, loadFolders])

  async function run(operation, _message, refreshList = false) {
    if (lock.current) return false
    lock.current = true
    setBusy(true)
    setError('')
    try {
      await operation()
      if (refreshList && !(await load(false, true)))
        throw new Error('A operação pode ter sido concluída, mas a atualização falhou. Recarregue antes de repetir.')
      return true
    } catch (cause) {
      setError(errorMessage(cause))
      return false
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  const save = (table, row, patch) => saveTabletopRow(supabase, table, row, patch)
  const updateToken = async (token, patch) => {
    const updated = await save('tabletop_tokens', token, patch)
    if (updated.scene_id === currentSceneRef.current && currentQueryIdentity() === scope)
      recordTokenChange(updated.id, updated, false)
  }
  const selectToken = token => {
    setSelected(token.id)
    // O toque no token devolve o teclado ao mapa: Delete apaga o token, não fica preso no botão do painel.
    if (document.activeElement?.closest('dialog[open], .tt-master-window')) document.activeElement.blur()
    if (!master && myTokens.some(item => item.id === token.id) && panel === 'character') {
      // No celular um toque no token não pode tampar o mapa; a ficha tem botão próprio.
      if (!handheld) setSidebarOpen(true)
    } else if (masterOpen && masterTab === 'characters' && masterSelection !== token.id) {
      setMasterSelection(token.id)
      setMasterDetail('general')
    }
  }
  const gestures = useTokenGestures({
    client: supabase,
    sceneId,
    currentScene: currentSceneRef,
    world,
    drag,
    pan,
    camera: cameraRef,
    canMove,
    blockMove,
    busy,
    onCarry: (token, spot, dropped) => {
      vision.carry(token, spot)
      if (!dropped) return
      droppedAt.current.set(token.id, spot)
      vision.lights.drop(token.id)
    },
    onSelect: selectToken,
    onClear: clearSelection,
    onRow: (tokenId, row) => recordTokenChange(tokenId, row, false),
    onError: setError,
    onRefresh: refreshScene,
  })
  const adjustTokenSize = (token, step) =>
    gestures.transformToken(token, origin => ({size: clampTokenSize(Math.round((origin.size + step) * 100) / 100)}))
  async function addToken(choice, point = null) {
    if (!master || !scene) return null
    const [kind, entityId] = choice.split(':')
    const present = kind === 'character' && tokensRef.current.find(token => token.campaign_character_id === entityId)
    // A criatura já está na cena: entra outra igual, com ficha e vida próprias.
    if (present && entitiesRef.current.find(item => item.id === entityId)?.kind === 'creature')
      return pasteToken(freshClip(present), point ?? {x: 0.5, y: 0.5}, true)
    const source =
      kind === 'npc' ? npcs.find(item => item.id === entityId) : entities.find(item => item.id === entityId)
    if (
      kind === 'free'
        ? !freeTokenName.trim()
        : !source ||
          tokensRef.current.some(
            token => token.campaign_character_id === entityId || token.narrative_npc_id === entityId
          )
    )
      return null
    const payload =
      kind === 'free'
        ? {
            display_name: freeTokenName.trim(),
            image_asset_id: freeImageId || null,
            x: 0.5,
            y: 0.5,
            size: 1,
            visibility: 'campaign',
          }
        : kind === 'npc'
          ? {
              narrative_npc_id: entityId,
              display_name: source.name,
              image_asset_id: source.token_asset_id ?? source.portrait_asset_id,
            }
          : {campaign_character_id: entityId, display_name: source.name}
    if (point) Object.assign(payload, {x: point.x, y: point.y})
    let added
    const ok = await run(async () => {
      added = await result(
        supabase
          .from('tabletop_tokens')
          .insert({scene_id: scene.id, ...payload})
          .select('*')
          .single()
      )
      if (scene.id !== currentSceneRef.current || currentQueryIdentity() !== scope) return
      recordTokenChange(added.id, added)
      setSelected(added.id)
      if (kind === 'free' && freeBlob) await saveTokenImage(added, freeBlob)
    })
    if (added && kind === 'free') {
      setFreeTokenName('')
      setFreeImageId('')
      setFreeBlob(null)
    }
    return (ok || added) && scene.id === currentSceneRef.current ? added?.id : null
  }
  async function removeToken(token) {
    if (!master) return
    return run(async () => {
      const deleted = await result(
        supabase
          .from('tabletop_tokens')
          .delete()
          .eq('id', token.id)
          .eq('revision', token.revision)
          .select('id')
          .maybeSingle()
      )
      if (!deleted) throw new Error('O token mudou em outra sessão. Recarregue antes de remover.')
      deletedTokens.current.add(token.id)
      recordTokenChange(token.id, null)
    }, 'Token removido; a entidade de origem foi preservada.')
  }
  // Lixeira do token e teclas Delete/Backspace: apaga só do mapa, a ficha continua na campanha.
  const removing = useRef(new Set())
  async function deleteToken(token) {
    if (!master || removing.current.has(token.id)) return
    removing.current.add(token.id)
    try {
      // Um movimento ainda em envio muda a revisão: espera por ele para o servidor não recusar.
      const saved = await gestures.settled(token.id)
      const current = tokensRef.current.find(item => item.id === token.id)
      if (!current) return
      const latest = saved && Number(saved.revision) > Number(current.revision) ? saved : current
      if (await removeToken(latest)) showToast(`${token.name_visible ? token.display_name : 'Token'} apagado do mapa.`)
    } finally {
      removing.current.delete(token.id)
    }
  }
  const deleteKeys = useRef(null)
  deleteKeys.current = () => {
    if (visionEditorOpen || drag.current) return false
    const item = tokenItems.find(entry => entry.selected && entry.canRemove)
    if (item) void deleteToken(item.token)
    return Boolean(item)
  }
  useEffect(() => {
    if (!master) return
    const onKey = event => {
      if ((event.key !== 'Delete' && event.key !== 'Backspace') || event.repeat || event.defaultPrevented) return
      if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
      const target = event.target
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
      )
        return
      if (keyBelongsToWindow(target)) return
      if (deleteKeys.current()) event.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [master])
  const canLayer = master && layersAvailable(tokens)
  async function orderTokens(ids) {
    if (!master || !scene || !ids?.length) return false
    const sceneAtStart = scene.id
    return run(async () => {
      const rows = await result(supabase.rpc('order_tabletop_tokens', {p_scene: sceneAtStart, p_tokens: ids}))
      if (sceneAtStart !== currentSceneRef.current) return
      for (const row of rows ?? []) recordTokenChange(row.id, row, false)
    })
  }
  function shiftLayer(token, action) {
    const ids = moveLayer(tokensRef.current, token.id, action)
    if (ids) void orderTokens(ids)
  }
  const shiftLayerRef = useRef(null)
  shiftLayerRef.current = shiftLayer
  const layerKeys = useRef(null)
  layerKeys.current = canLayer && selected ? () => tokensRef.current.find(token => token.id === selected) : null
  useEffect(() => {
    // [ e ] mudam a camada do token selecionado; com Shift vão direto ao fundo ou à frente.
    const onKey = event => {
      if (!['[', ']', '{', '}'].includes(event.key) || event.ctrlKey || event.metaKey || event.altKey) return
      const target = event.target
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
      )
        return
      const token = layerKeys.current?.()
      if (!token) return
      event.preventDefault()
      const up = event.key === ']' || event.key === '}'
      shiftLayerRef.current?.(token, event.shiftKey ? (up ? 'front' : 'back') : up ? 'forward' : 'backward')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  // Ctrl+C guarda o token selecionado nesta aba; Ctrl+V cria outro igual, sem mexer no original.
  const tokenClip = useRef(null),
    pasteQueue = useRef(Promise.resolve()),
    pointerSpot = useRef(null)
  function copyToken(token) {
    tokenClip.current = {
      token,
      image: copiedTokenImage(token, visualTeam.get(token.campaign_character_id)),
      imageId: null,
      names: [],
      place: '',
      step: 0,
    }
    showToast(`${token.name_visible ? token.display_name : 'Token'} copiado. Ctrl+V cola no mapa.`)
  }
  // Imagem da ficha não pode ser usada por outro token: vira uma imagem da campanha, enviada uma vez por cópia.
  async function copiedImageId(clip) {
    const {variant, assetId, reusable} = clip.image
    if (reusable) return assetId
    if (clip.imageId) return clip.imageId
    const context = campaignMediaScope(id, 'scene:' + clip.token.scene_id)
    const asset = variant ? null : (await assetsById(supabase, user.id, [assetId], {thumbnail: false}))[assetId]
    const lease = variant
      ? await acquireProtectedTokenImage(user.id, context, variant, (known, signal) =>
          loadCharacterTokenImage(supabase, {action: 'map', scene: clip.token.scene_id, file: variant}, known, signal)
        )
      : await acquirePrivateImage(supabase, user.id, context, asset)
    try {
      if (!lease?.url) throw new Error('A imagem do token não carregou. Tente colar de novo.')
      const response = await fetch(lease.url)
      if (!response.ok) throw new Error('A imagem do token não carregou. Tente colar de novo.')
      clip.imageId = (await storeSceneImage({blob: await response.blob()}, 'token', [])).id
      return clip.imageId
    } finally {
      lease?.release?.()
    }
  }
  // Uma imagem enviada por aparência: soltar dez zumbis não envia dez vezes o mesmo arquivo.
  const freshClips = useRef(new Map())
  function freshClip(token) {
    const entity = entitiesRef.current.find(item => item.id === token.campaign_character_id),
      modules = entity?.sheet_data?.modules,
      own = modules?.creature_v1?.tokenId ?? modules?.token_state_v1?.normal_asset_id ?? null
    const down = token.automatic_down || token.visual_state === 'down'
    // O monstro novo chega de pé, mesmo que o primeiro já tenha caído.
    const image =
      down && own
        ? {variant: null, assetId: own, reusable: false}
        : copiedTokenImage(token, visualTeam.get(token.campaign_character_id))
    const key = JSON.stringify([token.id, image.variant, image.assetId])
    const clip = freshClips.current.get(key) ?? {imageId: null, names: []}
    freshClips.current.set(key, clip)
    return Object.assign(clip, {token: {...token, visual_state: 'normal', rotation: 0, flipped: false}, image})
  }
  // Ficha copiada fica na pasta da original. É só arrumação: se falhar, o token vale do mesmo jeito.
  async function fileCopy(sourceId, copyId) {
    try {
      const query = campaignNpcFoldersQuery(supabase, scope, id)
      const link = (await fetchCached(query)).items.find(item => item.campaign_character_id === sourceId)
      if (!link) return
      const saved = await result(
        supabase
          .from('campaign_npc_folder_items')
          .insert({campaign_id: id, folder_id: link.folder_id, campaign_character_id: copyId})
          .select(npcFolderItemFields)
          .single()
      )
      queryClient.setQueryData(query.queryKey, old => (old ? {...old, items: [...old.items, saved]} : old))
    } catch {
      /* A cópia aparece em "Soltos". */
    }
  }
  // Cópia sem uso em nenhuma cena volta com a vida cheia, em vez de criar mais uma ficha.
  async function reuseCopy(source) {
    const here = new Set(tokensRef.current.map(token => token.campaign_character_id))
    const spares = spareCopies(source, entitiesRef.current, here)
    if (!spares.length) return null
    const used = await result(
      supabase
        .from('tabletop_tokens')
        .select('campaign_character_id')
        .in(
          'campaign_character_id',
          spares.map(row => row.id)
        )
    )
    const spare = spares.find(row => !used.some(token => token.campaign_character_id === row.id))
    if (!spare) return null
    const row = await result(
      supabase
        .from('campaign_characters')
        .update({sheet_data: freshSheet(spare.sheet_data, spare.name)})
        .eq('id', spare.id)
        .eq('revision', spare.revision)
        .select('id,name,sheet_data,revision')
        .maybeSingle()
    )
    if (row) setEntities(old => old.map(item => (item.id === row.id ? {...item, ...row} : item)))
    return row
  }
  // `fresh`: monstro novo vindo da lista. Sem ele, é o Ctrl+V, que repete também a vida atual.
  async function pasteToken(clip, pointer, fresh = false) {
    const target = currentSceneRef.current
    if (!master || !target) return
    const {token} = clip
    let created = null
    const ok = await run(async () => {
      const entity = entitiesRef.current.find(item => item.id === token.campaign_character_id)
      if (token.campaign_character_id && !entity)
        throw new Error('A ficha deste token não está disponível. Copie o token de novo.')
      const imageId = await copiedImageId(clip)
      const withSheet = copiesSheet(entity)
      const taken = [...entitiesRef.current.map(item => item.name), ...tokensRef.current.map(item => item.display_name)]
      let name = nextCopyName(withSheet ? entity.name : token.display_name, [...taken, ...clip.names])
      let entityId = null,
        reused = false
      if (withSheet) {
        const source = await fetchCached(sheetQuery(supabase, scope, 'campaign_characters', entity.id), {fresh: true})
        const sheet = (fresh ? freshSheet : copiedSheet)(source.sheet_data, name)
        const spare = fresh ? await reuseCopy(source) : null
        reused = Boolean(spare)
        if (spare) name = spare.name
        const copy =
          spare ??
          (await result(
            supabase
              .from('campaign_characters')
              .insert({
                campaign_id: id,
                kind: source.kind,
                name,
                notes: source.notes,
                sheet_data: source.kind === 'creature' ? markedCopy(sheet, source.id) : sheet,
              })
              .select('id')
              .single()
          ))
        entityId = copy.id
      }
      const place = fresh ? '' : pointer ? `${target}:${pointer.x}:${pointer.y}` : 'original'
      const step = !fresh && clip.place === place ? clip.step + 1 : 0
      const spot = pasteSpot(token, pointer, step)
      let added
      try {
        added = await result(
          supabase
            .from('tabletop_tokens')
            .insert(copiedTokenRow(token, {sceneId: target, spot, name, imageId, entityId}))
            .select('*')
            .single()
        )
      } catch (cause) {
        // Sem token no mapa, a ficha copiada não deve sobrar na campanha.
        if (entityId && !reused)
          await supabase.from('campaign_characters').delete().eq('id', entityId).eq('campaign_id', id)
        throw cause
      }
      created = added.id
      if (entityId && !reused) void fileCopy(token.campaign_character_id, entityId)
      clip.names.push(name)
      Object.assign(clip, {place, step})
      const show = row => {
        if (target === currentSceneRef.current && currentQueryIdentity() === scope) recordTokenChange(row.id, row)
      }
      show(added)
      if (target === currentSceneRef.current) setSelected(added.id)
      const transform = copiedTokenTransform(token)
      if (transform)
        show(
          await result(
            supabase.rpc('transform_tabletop_token', {
              p_token: added.id,
              p_revision: added.revision,
              p_size: null,
              p_rotation: transform.rotation,
              p_flipped: transform.flipped,
            })
          )
        )
    })
    if (ok && created && !fresh) showToast('Token duplicado.')
    return created
  }
  const copyKeys = useRef(null)
  copyKeys.current =
    master && scene && !fogMode && !visionEditorOpen && !visionPreview.tokenId
      ? {
          copy: () => {
            const token = tokensRef.current.find(item => item.id === selected)
            if (token) copyToken(token)
            return Boolean(token)
          },
          paste: () => {
            const clip = tokenClip.current
            if (!clip) return false
            const at = pointerSpot.current
            const rect = at?.over && world.current?.getBoundingClientRect()
            const inside = rect && at.x >= rect.left && at.x <= rect.right && at.y >= rect.top && at.y <= rect.bottom
            const pointer = inside ? dropPoint(rect, at.x, at.y) : null
            // Em fila: apertar Ctrl+V várias vezes cria uma cópia por vez.
            pasteQueue.current = pasteQueue.current.then(() => pasteLatest.current(clip, pointer))
            return true
          },
        }
      : null
  const pasteLatest = useRef(null)
  pasteLatest.current = pasteToken
  useEffect(() => {
    if (!master) return
    const onPointer = event => {
      pointerSpot.current = {
        x: event.clientX,
        y: event.clientY,
        over: Boolean(viewport.current?.contains(event.target)),
      }
    }
    const onKey = event => {
      if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey || event.repeat) return
      const key = event.key.toLowerCase()
      if ((key !== 'c' && key !== 'v') || event.defaultPrevented) return
      const target = event.target
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
      )
        return
      if (keyBelongsToWindow(target)) return
      // Texto selecionado na página continua sendo copiado normalmente.
      if (key === 'c' && window.getSelection()?.toString()) return
      const keys = copyKeys.current
      if (key === 'c' ? keys?.copy() : keys?.paste()) event.preventDefault()
    }
    window.addEventListener('pointermove', onPointer, {passive: true})
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointermove', onPointer)
      window.removeEventListener('keydown', onKey)
    }
  }, [master])
  // Em fila: soltar um token enquanto o anterior ainda está sendo gravado não perde nenhum dos dois.
  const dropQueue = useRef(Promise.resolve()),
    addLatest = useRef(null)
  addLatest.current = addToken
  function dropToken(key, clientX, clientY) {
    const target = sceneId,
      point = world.current && dropPoint(world.current.getBoundingClientRect(), clientX, clientY)
    if (!point) return
    dropQueue.current = dropQueue.current.then(async () => {
      while (lock.current) await new Promise(done => setTimeout(done, 30))
      if (target !== currentSceneRef.current) return
      await addLatest.current(key, point)
    })
  }
  const carryToken = useTokenCarry({
    target: viewport,
    size: () => tokenBase * camera.zoom,
    onDrop: dropToken,
    onActive: active => setDragActive(active && 'token'),
  })
  // Leva ao cartão do token no painel de combate, com ou sem combate iniciado.
  const openTokenInCombat = token => {
    setSelected(token.id)
    setBattleFocus({token, at: Date.now()})
    setBattleOpen(true)
  }
  async function toggleTokenVisibility(token) {
    await run(async () => {
      const row = await result(
        supabase.rpc('set_tabletop_token_visibility', {
          p_token: token.id,
          p_visibility: token.visibility === 'campaign' ? 'master' : 'campaign',
          p_revision: token.revision,
        })
      )
      if (currentSceneRef.current === row.scene_id) recordTokenChange(row.id, row, false)
    })
  }
  async function manageMyToken(link, action, token = null) {
    if (!scene || scene.status !== 'active') return
    await run(
      async () => {
        const tokenId = await result(
          supabase.rpc('manage_my_tabletop_token', {
            p_scene: scene.id,
            p_link: link.link_id,
            p_action: action,
            p_token: token?.id ?? null,
            p_revision: token?.revision ?? null,
          })
        )
        if (action === 'add') setSelected(tokenId)
        else if (selected === tokenId) setSelected('')
        await refreshScene(false, true)
      },
      action === 'add' ? 'Seu token está na cena.' : 'Seu token foi removido; a ficha foi preservada.'
    )
  }
  async function chooseMyVariant(row) {
    await run(async () => {
      await manageCharacterTokenVariant(supabase, row.link_id, row, 'select')
      ownCatalogue.refresh()
    })
  }
  async function chooseMyToken(token, choice) {
    await run(async () => {
      const updated = await result(
        supabase.rpc('choose_my_tabletop_token', {p_token: token.id, p_choice: choice, p_revision: token.revision})
      )
      recordTokenChange(updated.id, updated, false)
      await loadRoster()
      await loadTeam()
    }, 'Aparência atualizada na ficha e no mapa.')
  }
  const cleanupImages = useCallback(
    ({report = false, rescan = false} = {}) => {
      const isCurrent = () => currentQueryIdentity() === scope
      void requestSceneImageCleanup(supabase, scope, {isCurrent, rescan}).catch(() => {
        if (report && isCurrent()) setError('A limpeza de arquivos ficou pendente. O Tabletop tentará novamente.')
      })
    },
    [scope]
  )
  useEffect(() => {
    if (!master) return
    const retry = () => cleanupImages()
    retry()
    window.addEventListener('online', retry)
    return () => window.removeEventListener('online', retry)
  }, [master, id, cleanupImages])
  async function withSceneUploads(operation) {
    const staged = []
    try {
      return await operation(staged)
    } catch (cause) {
      await Promise.allSettled(
        staged.map(assetId => result(supabase.rpc('discard_tabletop_upload', {p_campaign: id, p_asset: assetId})))
      )
      cleanupImages({rescan: true})
      throw cause
    }
  }
  async function storeSceneImage(prepared, slot, staged) {
    const {blob} = prepared
    const asset = await result(
      supabase
        .from('media_assets')
        .insert({campaign_id: id, slot, visibility: 'private', mime_type: blob.type, byte_size: blob.size})
        .select('*')
        .single()
    )
    staged.push(asset.id)
    return uploadPrivateAsset(supabase, asset, prepared)
  }
  async function mapFields(prepared, staged) {
    const {blob, width, height} = await prepareTabletopMap(prepared)
    const asset = await storeSceneImage({blob}, 'image', staged)
    return {map_asset_id: asset.id, width, height}
  }
  function updateScene(updated) {
    setScenes(rows =>
      rows.map(row => (row.id === updated.id && Number(row.revision) < Number(updated.revision) ? updated : row))
    )
    setScene(current =>
      current?.id === updated.id && Number(current.revision) < Number(updated.revision) ? updated : current
    )
  }
  function openSceneEditor(item) {
    setError('')
    setDraft({item, name: item.name, description: item.description, initial_zoom: clampZoom(Number(item.initial_zoom))})
    setModal('edit')
  }
  function closeSceneEditor() {
    if (!busy) {
      setModal('')
      setDraft(null)
    }
  }
  async function editScene(event) {
    event.preventDefault()
    const {item, name, description, initial_zoom, cover, map} = draft
    let retiredImage = false
    const ok = await run(() =>
      withSceneUploads(async staged => {
        const coverPatch =
          cover === undefined
            ? {}
            : {cover_asset_id: cover ? (await storeSceneImage(cover, 'scene_cover', staged)).id : null}
        const mapPatch = map === undefined ? {} : map ? await mapFields(map, staged) : {map_asset_id: null}
        const updated = await save('tabletop_scenes', item, {
          name: name.trim(),
          description,
          initial_zoom: Number(initial_zoom),
          ...coverPatch,
          ...mapPatch,
        })
        retiredImage = sceneImageWasReplaced(item, updated)
        updateScene(updated)
        if (map && currentSceneRef.current === item.id) setMapPreview({assetId: updated.map_asset_id, blob: map.blob})
      })
    )
    if (ok) {
      setModal('')
      setDraft(null)
      if (retiredImage) cleanupImages({report: true, rescan: true})
    }
  }
  async function createScene(event) {
    event.preventDefault()
    let created
    await run(
      () =>
        withSceneUploads(async staged => {
          const cover = newCover ? await storeSceneImage(newCover, 'scene_cover', staged) : null
          const map = newMap ? await mapFields(newMap, staged) : {}
          created = await result(
            supabase
              .from('tabletop_scenes')
              .insert({campaign_id: id, name: newName.trim(), cover_asset_id: cover?.id ?? null, ...map})
              .select('*')
              .single()
          )
          setScenes(rows => ordered([...rows.filter(row => row.id !== created.id), created]))
          setSceneId(created.id)
        }),
      undefined,
      true
    )
    if (created) {
      setNewName('')
      setNewMap(null)
      setNewCover(null)
      setModal('')
    }
  }
  async function activate(item) {
    if (item.status === 'active') return
    const ok = await run(
      async () => {
        await result(supabase.rpc('activate_tabletop_scene', {p_scene: item.id, p_revision: item.revision}))
        setSceneId(item.id)
      },
      'Cena ativa para todos os participantes.',
      true
    )
    if (ok) {
      setModal('')
      setDraft(null)
    }
  }
  async function createFolder(name, parentId) {
    let created = null
    const ok = await run(async () => {
      const siblings = (folders ?? []).filter(folder => (folder.parent_id ?? null) === (parentId ?? null))
      created = await result(
        supabase
          .from('tabletop_scene_folders')
          .insert({
            campaign_id: id,
            parent_id: parentId ?? null,
            name,
            sort_order: siblings.reduce((top, folder) => Math.max(top, folder.sort_order ?? 0), 0) + 1,
          })
          .select('id,campaign_id,parent_id,name,sort_order')
          .single()
      )
    })
    if (ok && created) {
      setFolders(current => [...(current ?? []), created])
      showToast('Pasta “' + created.name + '” criada.')
    }
    return ok
  }
  async function renameFolder(folder, name) {
    let updated = null
    const ok = await run(async () => {
      updated = await result(
        supabase
          .from('tabletop_scene_folders')
          .update({name})
          .eq('id', folder.id)
          .select('id,campaign_id,parent_id,name,sort_order')
          .single()
      )
    })
    if (ok && updated) setFolders(current => (current ?? []).map(item => (item.id === updated.id ? updated : item)))
    return ok
  }
  async function deleteFolder(folder) {
    const ok = await run(
      async () => {
        await result(supabase.from('tabletop_scene_folders').delete().eq('id', folder.id).select('id'))
      },
      undefined,
      true
    )
    if (ok) {
      setFolders(current =>
        (current ?? [])
          .filter(item => item.id !== folder.id)
          .map(item => (item.parent_id === folder.id ? {...item, parent_id: null} : item))
      )
      showToast('Pasta excluída. Os mapas foram para “Soltos”.')
    }
    return ok
  }
  async function moveSceneToFolder(item, folderId) {
    if ((item.folder_id ?? null) === (folderId ?? null)) return
    let updated = null
    const ok = await run(async () => {
      updated = await save('tabletop_scenes', item, {folder_id: folderId ?? null})
    })
    if (ok && updated) {
      updateScene(updated)
      const target = folders?.find(folder => folder.id === folderId)
      showToast('“' + item.name + '” foi para ' + (target ? '“' + target.name + '”' : '“Soltos”') + '.')
    }
  }
  async function orderScenes(ids) {
    await run(
      async () => {
        await result(supabase.rpc('order_tabletop_scenes', {p_campaign: id, p_scenes: ids}))
      },
      'Ordem das cenas atualizada.',
      true
    )
  }
  async function selectMap(prepared) {
    const target = draft.item
    if (Math.abs(prepared.width / prepared.height - target.width / target.height) > 0.001) {
      const hasTokens =
        target.id === scene?.id
          ? tokens.length
          : (await result(supabase.from('tabletop_tokens').select('id').eq('scene_id', target.id).limit(1))).length
      if (
        hasTokens &&
        !window.confirm(
          'A proporção do mapa mudou. Os tokens manterão suas coordenadas relativas e poderão aparecer em outros pontos. Substituir mapa?'
        )
      )
        return
    }
    setDraft(previous => ({...previous, map: prepared}))
  }
  async function uploadTokenImage(token, prepared) {
    if (!token) return
    const ok = await run(async () => {
      await saveTokenImage(token, prepared)
    })
    if (!ok) throw new Error('A imagem do token não foi atualizada. Confira o erro na página.')
  }
  async function saveTokenImage(token, prepared) {
    const {blob} = prepared
    const asset = await result(
      supabase
        .from('media_assets')
        .insert({campaign_id: id, slot: 'token', visibility: 'private', mime_type: blob.type, byte_size: blob.size})
        .select('*')
        .single()
    )
    let uploaded
    try {
      uploaded = await uploadPrivateAsset(supabase, asset, prepared)
    } catch {
      throw new Error('Envio não confirmado; a reserva da imagem foi preservada para conferência.')
    }
    await updateToken(token, {image_asset_id: asset.id})
    invalidatePrivateAsset(tokenImages[token.image_asset_id])
    setTokenImages(previous => ({...previous, [asset.id]: uploaded}))
    setTokenPreview({assetId: asset.id, blob})
    await loadAvailableImages()
  }
  async function removeScene() {
    const target = sceneToDelete
    if (!target || !master) return
    const ok = await run(
      async () => {
        await result(supabase.rpc('delete_tabletop_scene', {p_scene: target.id, p_revision: target.revision}))
        setSceneToDelete(null)
        setScenes(rows => rows.filter(row => row.id !== target.id))
        if (target.status === 'active' || currentSceneRef.current === target.id) {
          sceneGeneration.current.invalidate()
          setSceneId('')
          setScene(null)
          setTokens([])
        }
      },
      undefined,
      true
    )
    if (ok) cleanupImages({report: true, rescan: true})
  }
  async function duplicateScene(item) {
    const ok = await run(
      async () => {
        const {description, map_asset_id, cover_asset_id, width, height, initial_zoom} = item
        const copy = await result(
          supabase
            .from('tabletop_scenes')
            .insert({
              campaign_id: id,
              name: item.name.slice(0, 112) + ' (cópia)',
              description,
              map_asset_id,
              cover_asset_id,
              width,
              height,
              initial_zoom,
              ...(item.folder_id ? {folder_id: item.folder_id} : {}),
            })
            .select('id')
            .single()
        )
        setSceneId(copy.id)
      },
      undefined,
      true
    )
    if (ok) {
      setModal('')
      setDraft(null)
    }
  }
  const sightId = observer?.id
  const sighted = Boolean(sight)
  const sheetIds = useMemo(() => new Set(entities.filter(row => !row.link_error).map(row => row.id)), [entities])
  const tokenItems = useMemo(
    () =>
      byLayer(tokens)
        // Fora da visão o token nem é montado: sem clique, foco, nome ou imagem dele na tela.
        .filter(
          token =>
            !sighted ||
            token.id === sightId ||
            (token.visibility === 'campaign' && seenTokens.has(token.id)) ||
            (!master && visualTeam.get(token.campaign_character_id)?.owner_id === user.id)
        )
        .filter(
          token =>
            !roomsHidden.length ||
            (!master && visualTeam.get(token.campaign_character_id)?.owner_id === user.id) ||
            !roomsHidden.some(room =>
              roomInside(room, Number(token.x) * (scene?.width ?? 0), Number(token.y) * (scene?.height ?? 0))
            )
        )
        .map(token => {
          const {state} = tabletopTokenAppearance(token, visualTeam.get(token.campaign_character_id))
          const assetId = tokenAssetId(token, visualTeam)
          return {
            token,
            visualState: state,
            ...tokenTransform(token),
            ...gestures.pending[token.id],
            local: gestures.pending[token.id]?.x !== undefined,
            asset: tokenImages[assetId],
            selected: selected === token.id,
            own:
              sighted &&
              (token.id === sightId || (!master && visualTeam.get(token.campaign_character_id)?.owner_id === user.id)),
            canMove: canMove(token),
            canRemove: master && canMove(token),
            canFight: master && sheetIds.has(token.campaign_character_id),
            tokenBase,
            pendingBlob: tokenPreview && tokenPreview.assetId === assetId ? tokenPreview.blob : null,
          }
        }),
    [
      tokens,
      gestures.pending,
      visualTeam,
      tokenImages,
      selected,
      canMove,
      tokenBase,
      tokenPreview,
      sighted,
      sightId,
      seenTokens,
      sheetIds,
      master,
      user.id,
      roomsHidden,
      scene?.width,
      scene?.height,
    ]
  )
  renderHandlers.current = {
    ...gestures,
    selectToken,
    deleteToken,
    openTokenInCombat,
    clearMapPreview,
    clearTokenPreview,
  }
  const memberStatus = member => {
    const down = isDown(member),
      wounded = member.pv_current != null && Number(member.pv_current) <= Number(member.pv_max) / 2
    return {
      down,
      text: down
        ? 'Caído'
        : wounded
          ? 'Ferido'
          : member.pe_current != null && Number(member.pe_current) <= 0
            ? 'Sem PE'
            : '',
    }
  }
  const memberPhoto = member => (
    <PrivateImage
      asset={teamPortraits[member.portrait_asset_id]}
      compact
      mediaScope={campaignMediaScope(id)}
      variant="portrait"
      alt=""
      loading="lazy"
      fallback={<UserRound size={26} aria-hidden="true" />}
    />
  )
  // Um clique no cartão da equipe leva o mestre aos controles daquele personagem.
  const openMember = member =>
    master && (
      <button
        type="button"
        className="tt-member-open"
        aria-label={'Controlar ' + member.name}
        title={'Controlar ' + member.name}
        onClick={() =>
          controlEntity(
            tokens.find(token => token.campaign_character_id === member.link_id)?.id ?? 'character:' + member.link_id
          )
        }
      />
    )
  const compactTeam = teamView === 'compact'
  const sidebar = (
    <div
      className={
        'tt-sidebar-layout tt-session-sidebar' +
        (master ? ' tt-session-master' : '') +
        (compactTeam ? ' tt-team-compact' : '')
      }
    >
      {!compactTeam && (
        <section className="tt-current-scene" aria-label="Cena atual">
          <h2 className="sidebar-kicker">CENA ATUAL</h2>
          <SceneCover
            mediaScope={campaignMediaScope(id, 'scene:' + activeScene?.id)}
            scene={activeScene}
            asset={sceneCovers[activeScene?.cover_asset_id]}
          />
        </section>
      )}
      <section className="tt-team" aria-label="Equipe">
        <div className="sidebar-kicker tt-team-kicker">
          <span className="tt-team-title">
            <span className="tt-team-word">EQUIPE </span>
            <span>{team.length}</span>
          </span>
          <span className="tt-team-view" role="group" aria-label="Como mostrar a equipe">
            <button
              type="button"
              title={compactTeam ? 'Mostrar barras completas' : 'Mostrar só os retratos'}
              aria-label={compactTeam ? 'Mostrar barras completas' : 'Mostrar só os retratos'}
              onClick={() => setTeamView(compactTeam ? 'full' : 'compact')}
            >
              {compactTeam ? <Rows3 size={14} aria-hidden="true" /> : <LayoutGrid size={14} aria-hidden="true" />}
            </button>
            <button
              type="button"
              title="Esconder a equipe nesta tela"
              aria-label="Esconder a equipe nesta tela"
              onClick={() => setTeamView('hidden')}
            >
              <PanelLeftClose size={14} aria-hidden="true" />
            </button>
          </span>
        </div>
        <div className="tt-team-list">
          {team.map(member => {
            const {down, text: status} = memberStatus(member)
            const stats = [
              ['pv', 'PV', member.pv_current, member.pv_max],
              ['pe', 'PE', member.pe_current, member.pe_max],
              ['san', 'SAN', member.san_current, member.san_max],
            ]
            if (compactTeam) {
              const summary = stats.map(
                ([, label, current, max]) => label + ' ' + (current ?? '—') + '/' + (max ?? '—')
              )
              return (
                <article
                  key={member.link_id}
                  className={'tt-member-mini' + (down ? ' is-down' : '')}
                  title={member.name + ' · ' + summary.join(' · ') + (status ? ' · ' + status : '')}
                  aria-label={member.name + ': ' + summary.join(', ') + (status ? ', ' + status : '')}
                  style={{
                    '--tt-pv': percent(member.pv_current, member.pv_max) + '%',
                    '--tt-san': percent(member.san_current, member.san_max) + '%',
                  }}
                >
                  {openMember(member)}
                  <div className="tt-member-ring">
                    <div className="tt-member-photo">{memberPhoto(member)}</div>
                  </div>
                  <strong>{member.name}</strong>
                  {status && <small>{status}</small>}
                </article>
              )
            }
            return (
              <article key={member.link_id} className={'tt-member' + (down ? ' is-down' : '')}>
                {openMember(member)}
                <div className="tt-member-head">
                  <div className="tt-member-photo">{memberPhoto(member)}</div>
                  <div>
                    <strong>{member.name}</strong>
                    {status && <small>{status}</small>}
                  </div>
                </div>
                <div className="tt-member-stats">
                  {stats.map(([key, label, current, max]) => (
                    <div className={'tt-stat tt-stat-' + key} key={key}>
                      <span>{label}</span>
                      <div className="tt-stat-track" aria-hidden="true">
                        <i style={{width: percent(current, max) + '%'}} />
                      </div>
                      <b>
                        {current ?? '—'}
                        <em>/</em>
                        {max ?? '—'}
                      </b>
                    </div>
                  ))}
                </div>
              </article>
            )
          })}
          {!team.length && <p className="tt-player-scene">Nenhum personagem vinculado.</p>}
        </div>
      </section>
    </div>
  )
  const myCharacter = (
    <MyCharacterPanel
      availableKeys={ownLegacyKeys}
      variants={ownCatalogue.rows}
      onChooseVariant={row => void chooseMyVariant(row)}
      members={myTeam}
      tokens={myTokens}
      entities={entities}
      scene={scene}
      busy={busy}
      onOpenSheet={setSheetWindowId}
      onSelectToken={token => {
        setSelected(token.id)
        setPanel('character')
        setSidebarOpen(true)
      }}
      onRemoveToken={(member, token) => void manageMyToken(member, 'remove', token)}
      onAddToken={member => void manageMyToken(member, 'add')}
      onChooseToken={(token, choice) => void chooseMyToken(token, choice)}
    />
  )
  const reloadScene = () => {
    void load()
    ambienceStore?.reload()
    void Promise.all([refreshScene(), refreshFog()]).catch(cause => setError(errorMessage(cause)))
  }
  const mapTools = (
    <div className="tt-tool-list">
      <button type="button" onClick={() => zoomBy(-0.2)}>
        <Minus size={16} /> Reduzir zoom
      </button>
      <span>{Math.round(camera.zoom * 100)}%</span>
      <button type="button" onClick={() => zoomBy(0.2)}>
        <Plus size={16} /> Aumentar zoom
      </button>
      <button
        type="button"
        onClick={() => {
          if (!drag.current && !pan.current) setCamera({zoom: 1, x: 0, y: 0})
        }}
      >
        <Focus size={16} /> Ajustar mapa à tela
      </button>
      <button type="button" onClick={reloadScene}>
        <RotateCcw size={16} /> Atualizar cena
      </button>
    </div>
  )
  const sceneTools = (
    <>
      <div className="tt-tool-list">
        {master && scene && (
          <button type="button" onClick={() => openSceneEditor(scene)}>
            <Settings2 size={16} /> Configurar cena
          </button>
        )}
        {master && scene && (
          <button type="button" aria-pressed={Boolean(fogMode)} onClick={() => toggleFogEditor(!fogMode)}>
            <Scan size={16} /> Ocultação de áreas
          </button>
        )}
        <button type="button" onClick={reloadScene}>
          <RotateCcw size={16} /> Atualizar cena
        </button>
      </div>
      {fogMode && (
        <div className="tt-fog-tools" role="group" aria-label="Ocultação de áreas">
          <button
            type="button"
            className="btn btn-outline"
            aria-pressed={fogMode === 'draw'}
            onClick={() => setFogEditor({sceneId, mode: 'draw'})}
          >
            Desenhar
          </button>
          <button
            type="button"
            className="btn btn-outline"
            aria-pressed={fogMode === 'edit'}
            onClick={() => setFogEditor({sceneId, mode: 'edit'})}
          >
            Editar
          </button>
          <button
            type="button"
            className="btn btn-outline"
            aria-pressed={fogMode === 'pan'}
            onClick={() => setFogEditor({sceneId, mode: 'pan'})}
          >
            Mover câmera
          </button>
          {fogMode === 'edit' && Object.keys(fogAreas).length > 0 && (
            <label>
              Área
              <select
                className="form-select"
                value={fogAreas[fogSelected] ? fogSelected : ''}
                onChange={event => setFogSelected(event.target.value)}
              >
                <option value="">Selecione</option>
                {Object.keys(fogAreas).map((id, index) => (
                  <option key={id} value={id}>
                    Área {index + 1}
                  </option>
                ))}
              </select>
            </label>
          )}
          {fogMode === 'draw' && <p className="hint">Arraste no mapa para desenhar.</p>}
          {fogMode === 'edit' && <p className="hint">Selecione uma área e arraste o corpo ou as alças.</p>}
          {fogAreas[fogSelected] && (
            <>
              <button
                type="button"
                className="btn btn-outline"
                disabled={fogPending === sceneId}
                onClick={() =>
                  void commitFog(fogSelected, {...fogAreas[fogSelected], hidden: !fogAreas[fogSelected].hidden})
                }
              >
                {fogAreas[fogSelected].hidden ? 'Revelar' : 'Ocultar'}
              </button>
              <button
                type="button"
                className="btn btn-danger-outline"
                disabled={fogPending === sceneId}
                onClick={() => void commitFog(fogSelected, null)}
              >
                Excluir área
              </button>
            </>
          )}
        </div>
      )}
    </>
  )
  const sceneList = (
    <SceneList
      campaignId={id}
      scenes={scenes}
      sceneId={sceneId}
      assets={sceneCovers}
      busy={busy}
      onView={setSceneId}
      onActivate={activate}
      onEdit={openSceneEditor}
      onDelete={item => {
        setError('')
        setSceneToDelete(item)
      }}
      onOrder={orderScenes}
      onCreate={() => {
        setError('')
        setModal('create')
      }}
      folders={folders}
      onCreateFolder={folders ? createFolder : undefined}
      onRenameFolder={renameFolder}
      onDeleteFolder={deleteFolder}
      onMoveScene={folders ? moveSceneToFolder : undefined}
    />
  )
  function openMasterTab(key) {
    setMasterTab(key)
    setMasterOpen(true)
  }
  function controlEntity(selection) {
    setMasterSelection(selection)
    setMasterDetail('general')
    setFrontWindow('master')
    openMasterTab('characters')
  }
  function editWalls() {
    startPreview('')
    setVisionEditing(sceneId)
    setMasterOpen(false)
  }
  function toggleFogEditor(on) {
    setVisionEditing('')
    if (previewToken) startPreview('')
    setFogEditor({sceneId, mode: on ? 'draw' : ''})
  }
  const showMasterTab = key => {
    setFrontWindow('master')
    openMasterTab(key)
  }
  // O que a busca rápida (Ctrl+K) abre além de fichas e cenas. Só é montado com ela aberta.
  const finderActions = !finderOpen
    ? noItems
    : [
        scene && {
          key: 'add',
          name: 'Adicionar token à mesa',
          words: 'novo monstro criatura npc colocar',
          icon: Plus,
          run: () => {
            setAddRequest(true)
            showMasterTab('characters')
          },
        },
        {
          key: 'battle',
          name: 'Painel de batalha',
          words: 'combate iniciativa turno luta vida dano',
          icon: Swords,
          run: () => setBattleOpen(true),
        },
        scene && {
          key: 'fog',
          name: 'Ocultar áreas do mapa',
          words: 'nevoa esconder revelar cobrir',
          icon: Scan,
          run: () => {
            showMasterTab('map')
            toggleFogEditor(true)
          },
        },
        scene &&
          vision.available &&
          vision.record &&
          !vision.paused && {
            key: 'walls',
            name: 'Paredes, portas e salas',
            words: 'editor visao desenhar luz',
            icon: BrickWall,
            run: editWalls,
          },
        scene && {
          key: 'map',
          name: 'Visão, luz e portas da cena',
          words: 'escuro claro livre ver como ruido abrir porta mapa',
          icon: MapIcon,
          run: () => showMasterTab('map'),
        },
        scene && {
          key: 'notes',
          name: 'Anotações desta cena',
          words: 'notas segredo lembrar',
          icon: NotebookPen,
          run: () => {
            showMasterTab('map')
            setTimeout(() => document.querySelector('#tt-master-window .tt-scene-notes textarea')?.focus(), 80)
          },
        },
        scene?.status === 'active' && {
          key: 'bring',
          name: 'Trazer todos para cá',
          words: 'jogadores camera juntar tela',
          icon: LocateFixed,
          run: sendBringHere,
        },
        {
          key: 'dice',
          name: 'Dados',
          words: 'rolar bandeja d20',
          icon: Dices,
          run: () => showMasterTab('dice'),
        },
        {
          key: 'new-scene',
          name: 'Nova cena',
          words: 'criar mapa',
          icon: Clapperboard,
          run: () => {
            setError('')
            setModal('create')
          },
        },
        scene && {
          key: 'edit-scene',
          name: 'Configurar cena atual',
          words: 'trocar mapa imagem nome capa',
          icon: Settings2,
          run: () => openSceneEditor(scene),
        },
        muralEnabled && {
          key: 'mural',
          name: 'Mural de investigação',
          words: 'pistas documentos',
          run: () => {
            setFrontWindow('mural')
            setMuralOpen(true)
          },
        },
        {
          key: 'center',
          name: 'Central do Mestre',
          words: 'criaturas homebrew historico configuracoes campanha npc pasta',
          icon: LayoutDashboard,
          run: () => {
            setFrontWindow('center')
            setCenterOpen(true)
          },
        },
      ].filter(Boolean)
  function dropMap(files) {
    const file = imageFile(files)
    if (!file) {
      showToast('Solte uma imagem PNG, JPEG ou WebP.')
      return
    }
    setError('')
    if (scene) openSceneEditor(scene)
    else {
      setNewName(current => current || file.name.replace(/\.[^.]+$/, '').slice(0, 120))
      setModal('create')
    }
    setDroppedMap(file)
  }
  const colorPicker = (
    <div className="tt-rail-colors" role="radiogroup" aria-label="Cor das marcações">
      {MARK_COLORS.map(([key, value, label]) => (
        <button
          key={key}
          type="button"
          role="radio"
          aria-checked={markColor === key}
          aria-label={label}
          title={label}
          style={{'--swatch': value}}
          onClick={() => setMarkColor(key)}
        />
      ))}
    </div>
  )
  const markActions = (
    <div className="tt-rail-panel-actions">
      <button type="button" onClick={undoMark}>
        <Undo2 size={14} aria-hidden="true" /> Desfazer
      </button>
      <button type="button" onClick={() => clearMarks('mine')}>
        <Trash2 size={14} aria-hidden="true" /> Limpar as minhas
      </button>
      {master && (
        <button type="button" className="is-strong" onClick={() => clearMarks('all')}>
          <Trash2 size={14} aria-hidden="true" /> Limpar tudo da cena
        </button>
      )}
    </div>
  )
  // Durante a ocultação de áreas o mapa inteiro fica livre para o editor (ele tem zoom próprio).
  const leftRail =
    (handheld ? toolsOpen : true) &&
    ((scene && !fogMode && !visionEditorOpen) || (teamView === 'hidden' && !handheld)) ? (
      <nav className="tt-rail tt-rail-left" aria-label="Ferramentas da mesa" data-tour="rail-left">
        {teamView === 'hidden' && !handheld && (
          <RailButton
            icon={Users}
            label="Mostrar equipe"
            description="Volta o painel com o status dos personagens."
            onClick={() => setTeamView('full')}
          />
        )}
        {scene && !fogMode && !visionEditorOpen && (
          <>
            <RailButton
              icon={Hand}
              label="Mover"
              shortcut="V"
              description="Arrasta o mapa e os tokens."
              how={
                'Clique e arraste. A roda do mouse dá zoom.' +
                (master ? ' Ctrl+C e Ctrl+V duplicam o token selecionado; Delete apaga.' : '')
              }
              active={toolMode === 'select'}
              pressable
              tour="tool-select"
              onClick={() => setToolMode('select')}
            />
            {hasTool('measure') && (
              <RailButton
                icon={Ruler}
                label="Medir"
                shortcut="M"
                description="Mostra a distância em quadrados e metros (1 quadrado = 1,5 m)."
                how="Arraste do ponto de partida até o destino."
                active={toolMode === 'measure'}
                pressable
                tour="tool-measure"
                onClick={() => chooseTool('measure')}
              />
            )}
            {hasTool('ping') && (
              <RailButton
                icon={Radar}
                label="Ping"
                shortcut="P"
                description={
                  visionRestricted
                    ? 'Marca por 3 segundos um ponto que você vê. Só aparece para quem também vê.'
                    : 'Faz um ponto piscar no mapa para todos da mesa.'
                }
                how="Clique no lugar que quer mostrar."
                active={toolMode === 'ping'}
                pressable
                tour="tool-ping"
                onClick={() => chooseTool('ping')}
              />
            )}
            {hasTool('laser') && !visionRestricted && (
              <RailButton
                icon={MousePointer2}
                label="Laser"
                shortcut="L"
                description="Apontador que todos veem enquanto você arrasta. Some sozinho."
                how="Segure o botão do mouse e mova."
                active={toolMode === 'laser'}
                pressable
                tour="tool-laser"
                onClick={() => chooseTool('laser')}
              />
            )}
            {hasTool('area') && (
              <RailButton
                icon={Shapes}
                label="Área de efeito"
                shortcut="A"
                description="Cone, círculo ou linha no mapa, para magias e explosões."
                how="Escolha a forma e arraste a partir da origem."
                active={toolMode === 'area'}
                pressable
                tour="tool-area"
                onClick={() => chooseTool('area')}
              />
            )}
            {hasTool('draw') && (
              <>
                <RailButton
                  icon={Pencil}
                  label="Desenhar"
                  shortcut="D"
                  description="Riscos e marcações à mão livre, vistos por todos."
                  how="Arraste para riscar. Ctrl+Z desfaz."
                  active={toolMode === 'draw'}
                  pressable
                  tour="tool-draw"
                  onClick={() => chooseTool('draw')}
                />
                <RailButton
                  icon={Eraser}
                  label="Borracha"
                  shortcut="E"
                  description={
                    master
                      ? 'Apaga qualquer desenho ou área com um clique.'
                      : 'Apaga os seus desenhos e áreas com um clique.'
                  }
                  how="Clique em cima do que quer apagar."
                  active={toolMode === 'erase'}
                  pressable
                  onClick={() => chooseTool('erase')}
                />
              </>
            )}
            {hasTool('zoom') && !handheld && (
              <>
                <span className="tt-rail-sep" aria-hidden="true" />
                <RailButton icon={Plus} label="Aumentar zoom" onClick={() => zoomBy(0.2)} />
                <span className="tt-rail-zoom" aria-label="Zoom atual">
                  {Math.round(camera.zoom * 100)}%
                </span>
                <RailButton icon={Minus} label="Reduzir zoom" onClick={() => zoomBy(-0.2)} />
                <RailButton
                  icon={Focus}
                  label="Ajustar à tela"
                  shortcut="F"
                  description="Mostra o mapa inteiro de novo."
                  onClick={fitMap}
                />
              </>
            )}
            <span className="tt-rail-sep" aria-hidden="true" />
            <RailButton
              icon={Settings2}
              label="Personalizar barra"
              description="Escolha quais ferramentas aparecem aqui e reveja o tour."
              active={customOpen}
              pressable
              tour="tool-custom"
              onClick={() => setCustomOpen(open => !open)}
            />
          </>
        )}
        {scene && !fogMode && customOpen && (
          <div className="tt-rail-panel tt-rail-custom" role="group" aria-label="Ferramentas visíveis">
            <span className="tt-rail-panel-title">Ferramentas na barra</span>
            {OPTIONAL_TOOLS.map(([key, label, hint]) => (
              <label key={key} className="tt-rail-check">
                <input
                  type="checkbox"
                  checked={toolbar.includes(key)}
                  onChange={() => setToolbar(toggleTool(toolbar, key))}
                />
                <span>
                  <b>{label}</b>
                  <small>{hint}</small>
                </span>
              </label>
            ))}
            <div className="tt-rail-panel-actions">
              <button type="button" onClick={() => setToolbar(DEFAULT_TOOLBAR)}>
                Mostrar todas
              </button>
              {!handheld && (
                <button
                  type="button"
                  onClick={() => {
                    setCustomOpen(false)
                    setToolMode('select')
                    setTourIndex(0)
                  }}
                >
                  <CircleHelp size={14} aria-hidden="true" /> Rever tour
                </button>
              )}
            </div>
          </div>
        )}
        {scene && !fogMode && !customOpen && toolMode === 'measure' && (
          <div className="tt-rail-square" role="group" aria-label="Tamanho do quadrado da régua">
            <span>Quadrado no mapa</span>
            <button type="button" aria-label="Diminuir quadrado" onClick={() => changeSquare(-5)}>
              −
            </button>
            <output>{squareSize} px</output>
            <button type="button" aria-label="Aumentar quadrado" onClick={() => changeSquare(5)}>
              +
            </button>
          </div>
        )}
        {scene && !fogMode && !customOpen && toolMode === 'area' && (
          <div className="tt-rail-panel" role="group" aria-label="Opções da área de efeito">
            <span className="tt-rail-panel-title">Forma</span>
            <div className="tt-rail-shapes">
              {AREA_SHAPES.map(([key, label]) => (
                <button key={key} type="button" aria-pressed={areaShape === key} onClick={() => setAreaShape(key)}>
                  {label}
                </button>
              ))}
            </div>
            <span className="tt-rail-panel-title">Cor</span>
            {colorPicker}
            <small className="tt-rail-panel-hint">
              Medida pelo quadrado da régua ({squareSize} px = 1,5 m). Use a borracha para tirar uma área.
            </small>
            {markActions}
          </div>
        )}
        {scene && !fogMode && !customOpen && (toolMode === 'draw' || toolMode === 'erase') && (
          <div className="tt-rail-panel" role="group" aria-label="Opções do desenho">
            <span className="tt-rail-panel-title">{toolMode === 'erase' ? 'Borracha' : 'Cor do traço'}</span>
            {toolMode === 'draw' ? (
              colorPicker
            ) : (
              <small className="tt-rail-panel-hint">
                {master ? 'Clique em qualquer desenho ou área.' : 'Clique em um desenho ou área seu.'}
              </small>
            )}
            {markActions}
          </div>
        )}
        {scene && !fogMode && !customOpen && toolMode === 'laser' && (
          <div className="tt-rail-panel" role="group" aria-label="Cor do laser">
            <span className="tt-rail-panel-title">Cor do laser</span>
            {colorPicker}
          </div>
        )}
      </nav>
    ) : null
  // Cenas, personagens, combate e dados ficam só nas abas do Painel do Mestre (botão no topo).
  // Aqui sobra apenas o que é ação do mapa.
  const rightRail = master ? (
    scene?.status === 'active' ? (
      <nav className="tt-rail tt-rail-right" aria-label="Ações do mestre no mapa">
        <RailButton
          icon={LocateFixed}
          label="Trazer todos para cá"
          description="Leva a tela de todos os jogadores para o ponto que você está vendo."
          how="Posicione o mapa e clique."
          onClick={sendBringHere}
        />
      </nav>
    ) : null
  ) : !sidebarOpen && !handheld ? (
    <nav className="tt-rail tt-rail-right" aria-label="Painéis do jogador">
      {[
        ['character', 'Meu personagem', UserRound, 'Sua ficha, seu token e as variações.'],
        ['tools', 'Mapa', Focus, 'Zoom e atualizar a cena.'],
        ['dice', 'Dados', Dices, 'Role dados para a mesa.'],
        ['combat', 'Combate', Swords, 'Sua vez, ataques e iniciativa.'],
      ].map(([key, label, Icon, description]) => (
        <RailButton
          key={key}
          icon={Icon}
          label={label}
          description={description}
          badge={key === 'combat' && encounterLive && <span className="tt-rail-dot" aria-hidden="true" />}
          onClick={() => {
            setPanel(key)
            setSidebarOpen(true)
          }}
        />
      ))}
    </nav>
  ) : null
  const locateToken = token => {
    setSelected(token.id)
    if (!scene || !fit || drag.current || pan.current) return
    const origin = tokenTransform(token)
    const bounds = viewport.current.getBoundingClientRect()
    const panelBounds = document.getElementById('tt-master-window')?.getBoundingClientRect()
    const center = bounds.left + bounds.width / 2
    let offset = 0
    if (panelBounds && panelBounds.left < center && panelBounds.right > center) {
      const left = Math.max(0, panelBounds.left - bounds.left),
        right = Math.max(0, bounds.right - panelBounds.right)
      if (Math.max(left, right) > 80) offset = left >= right ? (left - bounds.width) / 2 : (bounds.width - right) / 2
    }
    setCamera(current => ({
      ...current,
      x: offset + (0.5 - origin.x) * scene.width * fit * current.zoom,
      y: (0.5 - origin.y) * scene.height * fit * current.zoom,
    }))
  }
  const centerOn = (x, y) => {
    if (!scene || !fit || drag.current || pan.current) return
    setCamera(current => ({
      ...current,
      x: (0.5 - x) * scene.width * fit * current.zoom,
      y: (0.5 - y) * scene.height * fit * current.zoom,
    }))
  }
  const locateDoor = doorId => {
    const door = vision.doors.find(item => item.id === doorId)
    if (!door) return
    const [x, y] = doorCenter(door.line)
    centerOn(x / scene.width, y / scene.height)
  }
  const layerMode = fogMode || (visionEditorOpen && !previewToken) ? 'select' : toolMode
  const observerToken = observer && tokens.find(token => token.id === observer.id)
  // Jogador em Livre com salas: as portas fechadas das salas, menos as do miolo de uma sala oculta.
  const visionDoors = sight
    ? vision.doors.filter(door => !door.open && seenDoors.has(door.id))
    : master && (vision.restricted || vision.rooms.length > 0) && showDoors && !visionEditorOpen
      ? vision.doors
      : !master && vision.rooms.length > 0 && !vision.restricted
        ? vision.doors.filter(door => !door.open && !doorInHidden(roomsHidden, door.line))
        : noItems
  const doorReach = door =>
    sight
      ? sight.doorDistance(door)
      : ownToken && scene
        ? segmentDistance(Number(ownToken.x) * scene.width, Number(ownToken.y) * scene.height, ...door.line)
        : Infinity
  // Porta fechada ao alcance do jogador: no celular vira um botão perto do polegar.
  const nearDoor =
    handheld && !master
      ? visionDoors
          .map(door => ({door, distance: doorReach(door)}))
          .filter(item => item.distance <= vision.reach)
          .sort((a, b) => a.distance - b.distance)[0]?.door
      : undefined
  // No Escuro o mestre vê os feixes por cima da cena inteira, menos enquanto edita as paredes.
  const stage = sight ?? (visionEditorOpen ? null : vision.overview)
  const visionLayers = scene && vision.available && (
    <>
      {roomsHidden.length > 0 && <RoomCovers rooms={roomsHidden} scene={scene} />}
      {master && !previewToken && !visionEditorOpen && (
        <RoomOutlines rooms={vision.rooms} scene={scene} players={visiblePlayers} />
      )}
      {stage && <VisionMask view={stage} lights={vision.lights} scene={scene} geo={vision.geo} tokens={tokenItems} />}
      {!fogMode && visionDoors.length > 0 && (
        <VisionDoors
          scene={scene}
          doors={visionDoors}
          waiting={master ? (vision.record?.requests ?? noItems).map(item => item.door) : vision.asked}
          label={(door, asked) => {
            if (master && !sight)
              return (
                (door.open ? 'Fechar ' : 'Abrir ') +
                doorLabel(vision.doors, door.id) +
                (door.secret ? ' (secreta)' : '')
              )
            return asked ? 'Porta fechada, pedido enviado' : 'Porta fechada. Pedir para abrir'
          }}
          disabled={(door, asked) => !(master && !sight) && (master || asked)}
          onPress={door => {
            if (master) void toggleDoor(door)
            else if (doorReach(door) > vision.reach) showToast('Chegue mais perto da porta.')
            else void vision.askDoor(door)
          }}
        />
      )}
      {toolMode === 'aim' && darkLight && (
        <AimLayer view={sight} lights={vision.lights} scene={scene} onCommit={commitLight} />
      )}
      {master && toolMode === 'noise' && !sight && <PointPicker onPick={sendNoise} />}
      {visionEditorOpen && (
        <Suspense fallback={null}>
          <VisionEditor
            key={scene.id}
            scene={scene}
            record={vision.record}
            userId={user.id}
            players={visiblePlayers}
            slot={editorSlot}
            hidden={Boolean(previewToken)}
            pixel={fit ? 1 / (fit * camera.zoom) : 1}
            rpc={vision.rpc}
            onRefresh={vision.refresh}
            onPreview={startPreview}
            onLocate={centerOn}
            onMessage={showToast}
            onClose={() => setVisionEditing('')}
          />
        </Suspense>
      )}
    </>
  )
  const visionOverlay = scene && vision.available && (
    <div className="tt-vision-overlay">
      {sight?.covered && <VisionCover reason={sight.covered} onRetry={vision.refresh} />}
      {!handheld && observerToken && !vision.paused && (!sight.covered || previewToken) && (
        <LanternPanel
          name={observerToken.display_name}
          dark={darkLight}
          lights={vision.lights}
          tokenId={observerToken.id}
          aiming={toolMode === 'aim'}
          aimButton={aimButton}
          onAim={() => chooseTool('aim')}
          onCommit={commitLight}
          onCenter={() => centerOn(observer.x, observer.y)}
          onExit={previewToken ? () => startPreview('') : undefined}
        />
      )}
      {vision.noise && <NoiseCue key={vision.noise.id} noise={vision.noise} />}
      {master && !sight && vision.record?.requests?.length > 0 && (
        <DoorRequests
          requests={vision.record.requests}
          doors={vision.doors}
          busy={doorBusy}
          onDecide={(request, accept) => void decideDoor(request, accept)}
          onLocate={locateDoor}
        />
      )}
    </div>
  )
  function tokenSettings(token) {
    const source = entities.find(item => item.id === token.campaign_character_id),
      npc = npcs.find(item => item.id === token.narrative_npc_id)
    const size = gestures.pending[token.id]?.size ?? Number(token.size)
    return (
      <div className="tt-master-token-settings">
        <div className="tt-size-control">
          <span>Tamanho no mapa</span>
          <button
            type="button"
            aria-label="Diminuir token"
            disabled={busy || size <= 0.4}
            onClick={() => adjustTokenSize(token, -0.1)}
          >
            −
          </button>
          <output>{Math.round(size * 100)}%</output>
          <button
            type="button"
            aria-label="Aumentar token"
            disabled={busy || size >= 3}
            onClick={() => adjustTokenSize(token, 0.1)}
          >
            +
          </button>
        </div>
        <details className="tt-panel">
          <summary>Configurar token</summary>
          <label>
            Nome do token
            <input
              maxLength={120}
              value={tokenNameDraft}
              disabled={!token.name_visible}
              onChange={event => setTokenNameDraft(event.target.value)}
            />
          </label>
          <button
            type="button"
            className="btn btn-outline"
            disabled={
              busy || !token.name_visible || !tokenNameDraft.trim() || tokenNameDraft.trim() === token.display_name
            }
            onClick={() =>
              void run(async () => {
                await updateToken(token, {display_name: tokenNameDraft.trim()})
              })
            }
          >
            Salvar nome
          </button>
          <label className="tt-check">
            <input
              type="checkbox"
              disabled={busy}
              checked={token.visibility === 'campaign'}
              onChange={() => void toggleTokenVisibility(token)}
            />
            Visível aos jogadores
          </label>
          {(source || npc) && (
            <label className="tt-check">
              <input
                type="checkbox"
                checked={token.name_visible}
                onChange={() =>
                  void run(async () => {
                    await updateToken(token, {
                      name_visible: !token.name_visible,
                      display_name: token.name_visible
                        ? 'Desconhecido'
                        : (npc?.name ?? source?.name ?? token.display_name),
                    })
                  })
                }
              />
              Mostrar nome
            </label>
          )}
          <label>
            Estado visual
            <select
              value={token.visual_state}
              onChange={event =>
                void run(async () => {
                  await updateToken(token, {visual_state: event.target.value})
                })
              }
            >
              <option value="normal">Normal</option>
              <option value="wounded">Ferido</option>
              <option value="down">Caído</option>
              <option value="marked">Marcado</option>
            </select>
          </label>
          {source?.kind !== 'player_character' && (
            <>
              <label>
                Imagem existente
                <select
                  onFocus={() => void loadAvailableImages().catch(() => {})}
                  value={token.image_asset_id ?? ''}
                  onChange={event =>
                    void run(async () => {
                      await updateToken(token, {image_asset_id: event.target.value || null})
                    })
                  }
                >
                  <option value="">Sem imagem personalizada</option>
                  {availableImages
                    .filter(asset => !token.campaign_character_id || asset.slot === 'token')
                    .map(asset => (
                      <option value={asset.id} key={asset.id}>
                        {asset.slot === 'portrait' ? 'Retrato' : 'Token'} ·{' '}
                        {new Date(asset.created_at).toLocaleDateString('pt-BR')} · {asset.id.slice(0, 8)}
                      </option>
                    ))}
                </select>
              </label>
              <ImageUploadEditor
                profile="token"
                label="Enviar imagem do computador"
                disabled={busy}
                onConfirm={prepared => uploadTokenImage(token, prepared)}
              />
            </>
          )}
        </details>
      </div>
    )
  }
  function freeForm() {
    return (
      <div className="tt-master-free-fields">
        <label>
          Nome
          <input
            maxLength={120}
            value={freeTokenName}
            onChange={event => setFreeTokenName(event.target.value)}
            placeholder="Nome do token"
          />
        </label>
        <label>
          Imagem existente
          <select
            value={freeImageId}
            onFocus={() => void loadAvailableImages().catch(() => {})}
            onChange={event => {
              setFreeImageId(event.target.value)
              setFreeBlob(null)
            }}
          >
            <option value="">Sem imagem</option>
            {availableImages.map(asset => (
              <option value={asset.id} key={asset.id}>
                {asset.slot === 'portrait' ? 'Retrato' : 'Token'} ·{' '}
                {new Date(asset.created_at).toLocaleDateString('pt-BR')} · {asset.id.slice(0, 8)}
              </option>
            ))}
          </select>
        </label>
        {freeImageId && (
          <PrivateImage
            asset={chosenImage}
            compact
            mediaScope={campaignMediaScope(id)}
            variant="token"
            className="tt-image-choice"
            alt="Prévia da imagem escolhida"
            fallback={<UserRound aria-hidden="true" />}
          />
        )}
        <ImageUploadEditor
          profile="token"
          label="Escolher imagem do computador"
          disabled={busy}
          onConfirm={prepared => {
            setFreeBlob(prepared)
            setFreeImageId('')
          }}
        />
        {freeBlob && <small>Imagem pronta para enviar.</small>}
        {freeTokenName.trim() ? (
          <div className="tt-master-free-token" {...carryProps(carryToken, {key: 'free', name: freeTokenName.trim()})}>
            <GripVertical size={16} aria-hidden="true" />
            <strong>{freeTokenName.trim()}</strong>
            <small>Arraste para o mapa</small>
          </div>
        ) : (
          <small>Dê um nome ao token para poder arrastá-lo ao mapa.</small>
        )}
      </div>
    )
  }
  const draftHasCover = draft?.cover === undefined ? Boolean(draft?.item.cover_asset_id) : Boolean(draft.cover)
  const draftHasMap = draft?.map === undefined ? Boolean(draft?.item.map_asset_id) : Boolean(draft.map)
  const sceneIssue = error
  return (
    <Shell
      mode={master ? 'mestre' : 'jogador'}
      sceneSidebar={teamView === 'hidden' || handheld ? null : sidebar}
      tabletop
    >
      <div className={'tt-page' + (handheld ? ' is-handheld' : '') + (handheld && menuOpen ? ' is-menu-open' : '')}>
        {handheld && menuOpen && (
          <button type="button" className="tt-hud-scrim" aria-label="Fechar menu" onClick={() => setMenuOpen(false)} />
        )}
        <header
          className="tt-header is-compact"
          // No celular este cabeçalho é o menu: escolher um item fecha.
          onClick={event => {
            if (event.target.closest('.tt-master-launch, .tt-menu-item')) setMenuOpen(false)
          }}
        >
          {handheld && (
            <div className="tt-menu-head">
              <strong>{scene?.name ?? 'Mesa virtual'}</strong>
              <SoundSettings />
              <button type="button" className="tt-hud-btn" aria-label="Fechar menu" onClick={() => setMenuOpen(false)}>
                <X size={20} aria-hidden="true" />
              </button>
            </div>
          )}
          <Link to={'/campanhas/' + id} className="back-link">
            <ArrowLeft size={17} /> Campanha
          </Link>
          <span className="tt-header-divider" />
          <span className="tt-campaign-name">{campaign?.name ?? 'TABLETOP'}</span>
          {campaign && <CampaignClock clock={campaignClock} master={master} />}
          <strong className="tt-scene-title">{scene?.name ?? 'Mesa virtual'}</strong>
          {scene && scene.status !== 'active' && <span className="tt-prepared">Em preparação</span>}
          {master && (
            <button
              className="tt-master-launch tt-finder-launch"
              type="button"
              aria-haspopup="dialog"
              aria-keyshortcuts="Control+K"
              onClick={() => setFinderOpen(true)}
            >
              <Search size={16} aria-hidden="true" />
              <span>Busca rápida (Ctrl+K)</span>
            </button>
          )}
          {master && (
            <button
              className="tt-master-launch"
              type="button"
              ref={masterOpener}
              data-tour="master-launch"
              aria-controls="tt-master-window"
              aria-expanded={masterOpen}
              onClick={() => {
                setFrontWindow('master')
                setMasterOpen(value => !value)
              }}
            >
              <PanelsTopLeft size={16} aria-hidden="true" />
              <span>Painel do Mestre</span>
            </button>
          )}
          {(master || encounterLive) && (
            <button
              className="tt-master-launch tt-battle-launch"
              type="button"
              aria-label={encounterLive ? 'Painel de batalha (combate em andamento)' : 'Painel de batalha'}
              aria-expanded={battleOpen}
              onClick={() => setBattleOpen(value => !value)}
            >
              <Swords size={16} aria-hidden="true" />
              <span>Painel de batalha</span>
              {encounterLive && <span className="tt-rail-dot tt-master-launch-dot" aria-hidden="true" />}
            </button>
          )}
          {master && (
            <button
              className="tt-master-launch tt-center-launch"
              type="button"
              ref={centerOpener}
              aria-controls="tt-center-window"
              aria-expanded={centerOpen}
              onClick={() => {
                setFrontWindow('center')
                setCenterOpen(value => !value)
              }}
            >
              <LayoutDashboard size={16} aria-hidden="true" />
              <span>Central do Mestre</span>
            </button>
          )}
          <MuralButton
            open={muralOpen}
            buttonRef={muralOpener}
            onClick={() => {
              setFrontWindow('mural')
              setMuralOpen(value => !value)
            }}
          />
          <PresentationButton
            presentation={presentation}
            sceneId={scene?.id}
            open={tvOpen}
            buttonRef={tvOpener}
            onClick={() => {
              setFrontWindow('tv')
              setTvOpen(value => !value)
            }}
          />
          {handheld &&
            !master &&
            [
              ['team', 'Equipe', Users],
              ['tools', 'Mapa e efeitos', MapIcon],
            ].map(([key, label, Icon]) => (
              <button
                key={key}
                type="button"
                className="tt-menu-item"
                onClick={() => {
                  setPanel(key)
                  setSidebarOpen(true)
                }}
              >
                <Icon size={16} aria-hidden="true" /> {label}
              </button>
            ))}
          {!master && !sidebarOpen && !handheld && (
            <button
              type="button"
              className="tt-open-sidebar"
              onClick={() => setSidebarOpen(true)}
              aria-label="Abrir painel de ferramentas"
            >
              <ChevronLeft size={18} /> Ferramentas
            </button>
          )}
        </header>
        {loading ? (
          <Spinner />
        ) : !campaign ? (
          <p className="tt-scene-issue" role="alert">
            {error || 'Campanha indisponível.'}
          </p>
        ) : (
          <>
            {error && !modal && !sceneToDelete && (
              <p role="alert" className="tt-scene-issue">
                {sceneIssue}
              </p>
            )}
            <main className="tt-main">
              <div className={'tt-stage' + (!master && sidebarOpen ? '' : ' is-collapsed')}>
                <div
                  className={
                    'tt-viewport' +
                    (dragActive === 'token' ? ' is-placing' : dragActive ? ' is-dropping' : '') +
                    (scene ? ' is-' + toolMode : '')
                  }
                  ref={viewport}
                  onDragStart={event => event.preventDefault()}
                  onDragOver={event => {
                    if (!master || !event.dataTransfer?.types?.includes('Files')) return
                    event.preventDefault()
                    event.dataTransfer.dropEffect = 'copy'
                    if (!dragActive) setDragActive(true)
                  }}
                  onDragLeave={event => {
                    if (!event.currentTarget.contains(event.relatedTarget)) setDragActive(false)
                  }}
                  onDrop={event => {
                    if (!master) return
                    event.preventDefault()
                    setDragActive(false)
                    dropMap(event.dataTransfer?.files)
                  }}
                  onPointerDown={startPan}
                  onPointerDownCapture={event => {
                    if (event.button !== 1 || !darkLight || !observer || wheelAim.current !== null) return
                    event.preventDefault()
                    event.stopPropagation()
                    event.currentTarget.setPointerCapture(event.pointerId)
                    wheelAim.current = event.pointerId
                    aimFromPointer(event)
                  }}
                  onPointerMoveCapture={event => {
                    if (wheelAim.current !== event.pointerId) return
                    event.stopPropagation()
                    aimFromPointer(event)
                  }}
                  onPointerUpCapture={event => {
                    if (wheelAim.current !== event.pointerId) return
                    event.stopPropagation()
                    wheelAim.current = null
                    aimFromPointer(event)
                    if (observer) commitLight(observer.id)
                  }}
                  onPointerCancelCapture={event => {
                    if (wheelAim.current !== event.pointerId) return
                    wheelAim.current = null
                    if (observer) vision.lights.cancel(observer.id)
                  }}
                  // Sem a rolagem automática do navegador ao segurar a roda.
                  onMouseDownCapture={event => {
                    if (event.button === 1 && darkLight) event.preventDefault()
                  }}
                  onAuxClick={event => {
                    if (event.button === 1 && darkLight) event.preventDefault()
                  }}
                  onPointerMove={movePan}
                  onPointerUp={endPan}
                  onPointerCancel={endPan}
                  onLostPointerCapture={endPan}
                >
                  {scene ? (
                    <TabletopWorld
                      mediaScope={campaignMediaScope(id, 'scene:' + scene.id)}
                      master={master}
                      scene={scene}
                      fit={fit}
                      camera={camera}
                      mapAsset={mapAsset}
                      mapPreview={mapPreview}
                      tokenItems={tokenItems}
                      handlers={renderHandlers}
                      world={world}
                      variantClient={supabase}
                      viewer={user.id}
                      restricted={visionRestricted}
                      lighting={stage?.mode === 'dark' && !stage.covered ? (stage.overview ? 'master' : 'player') : ''}
                      asPlayer={Boolean(previewToken && sight)}
                      ambience={
                        ambience.enabled && (
                          <AmbienceLayer
                            key={scene.id}
                            ambience={ambience.shown}
                            quality={ambience.quality}
                            active={!sight?.covered}
                            viewport={viewportSize}
                            world={{width: scene.width * fit, height: scene.height * fit}}
                            camera={camera}
                          />
                        )
                      }
                      fog={{
                        areas: fogAreas,
                        loaded: fog?.scene_id === scene.id,
                        mode: fogMode,
                        selected: fogSelected,
                        onSelect: setFogSelected,
                        onSave: commitFog,
                        revision: fogRevision,
                        busy: fogPending === sceneId,
                      }}
                    >
                      <MapToolLayer
                        mode={layerMode}
                        scene={scene}
                        pings={pings}
                        onPing={sendPing}
                        squareSize={squareSize}
                      />
                      <MarksLayer
                        mode={layerMode}
                        scene={scene}
                        marks={signals.marks}
                        lasers={visionRestricted ? noLasers : signals.lasers}
                        squareSize={squareSize}
                        color={markColor}
                        shape={areaShape}
                        userId={user.id}
                        master={master}
                        onPlace={signals.placeMark}
                        onErase={signals.eraseMark}
                        onLaser={signals.sendLaser}
                      />
                      {visionLayers}
                    </TabletopWorld>
                  ) : (
                    <div className="tt-empty tt-ready-card" role="status">
                      <span className="tt-ready-kicker">ARQUIVO DA MESA</span>
                      <MapIcon size={30} strokeWidth={1.4} aria-hidden="true" />
                      <h2>Mesa pronta</h2>
                      <p>
                        {master
                          ? scenes.length
                            ? 'Escolha uma cena no painel ou arraste um mapa para cá.'
                            : 'Crie a primeira cena ou arraste a imagem de um mapa para cá.'
                          : 'Aguardando o mestre abrir uma cena.'}
                      </p>
                      {master && (
                        <div className="tt-ready-actions">
                          <button
                            type="button"
                            className="tt-ready-primary"
                            onClick={() => {
                              setError('')
                              setModal('create')
                            }}
                          >
                            <ImageUp size={16} aria-hidden="true" /> Nova cena
                          </button>
                          <button type="button" onClick={() => openMasterTab('scenes')}>
                            <MapIcon size={16} aria-hidden="true" /> Abrir cenas
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                  {dragActive === 'token' ? (
                    <div className="tt-drop-hint tt-drop-token" aria-hidden="true">
                      Solte onde o token deve aparecer
                    </div>
                  ) : (
                    dragActive && (
                      <div className="tt-drop-hint" aria-hidden="true">
                        <ImageUp size={28} strokeWidth={1.4} />
                        Solte o mapa aqui
                      </div>
                    )
                  )}
                </div>
                {handheld && (
                  <HandheldHud
                    master={master}
                    menuOpen={menuOpen}
                    onMenu={() => setMenuOpen(open => !open)}
                    fullscreen={fullscreen}
                    live={encounterLive}
                    onPanel={key => {
                      setPanel(key)
                      setSidebarOpen(true)
                    }}
                    onMaster={() => {
                      setFrontWindow('master')
                      setMasterOpen(value => !value)
                    }}
                    tools={Boolean(scene) && !fogMode && !visionEditorOpen}
                    toolsOpen={toolsOpen}
                    toolActive={toolMode !== 'select'}
                    onTools={() => {
                      setCustomOpen(false)
                      setToolsOpen(open => !open)
                    }}
                    onFit={fitMap}
                    onCenter={ownToken && !master ? () => glide(cameraOnOwn(true)) : undefined}
                  />
                )}
                {handheld && scene && vision.available && !(sidebarOpen && !master) && (
                  <div className="tt-hud-thumb">
                    {nearDoor && (
                      <DoorAction
                        asked={vision.asked.includes(nearDoor.id)}
                        onPress={() => void vision.askDoor(nearDoor)}
                      />
                    )}
                    {observerToken && darkLight && !vision.paused && (
                      <LanternStick
                        key={observerToken.id}
                        lights={vision.lights}
                        tokenId={observerToken.id}
                        onCommit={commitLight}
                      />
                    )}
                  </div>
                )}
                {handheld && previewToken && (
                  <div className="tt-hud-preview">
                    <button type="button" onClick={() => startPreview('')}>
                      Vendo como {previewToken.display_name}. Sair
                    </button>
                  </div>
                )}
                {leftRail}
                {rightRail}
                {master && scene && ambience.enabled && !visionEditorOpen && (
                  <AmbienceControl
                    key={'ambiente-' + scene.id}
                    ambience={ambience}
                    onApplied={() => showToast('Ambiente aplicado à cena.')}
                  />
                )}
                {visionOverlay}
                {visionEditorOpen && !previewToken && <div className="tt-vision-editor-slot" ref={setEditorSlot} />}
                {scene && tourIndex >= 0 && !handheld && (
                  <TabletopTour
                    steps={steps}
                    index={Math.min(tourIndex, steps.length - 1)}
                    onNext={() => setTourIndex(index => index + 1)}
                    onBack={() => setTourIndex(index => Math.max(0, index - 1))}
                    onClose={closeTour}
                  />
                )}
                {toast && (
                  <div className="tt-toast" role="status">
                    {toast}
                  </div>
                )}
                {!master && sidebarOpen && (
                  <aside className="tt-right-sidebar tt-player-tools" aria-label="Ferramentas do jogador">
                    <div className="tt-right-heading">
                      <strong>Ferramentas</strong>
                      <button type="button" onClick={() => setSidebarOpen(false)} aria-label="Recolher painel">
                        <ChevronRight size={19} />
                      </button>
                    </div>
                    <nav className="tt-right-nav" aria-label="Opções do tabletop">
                      {[
                        ['character', 'Meu personagem', UserRound],
                        ['tools', 'Mapa', Focus],
                        ['dice', 'Dados', Dices],
                        ['combat', 'Combate', Swords],
                        ...(handheld ? [['team', 'Equipe', Users]] : []),
                      ].map(([key, label, Icon]) => (
                        <button
                          type="button"
                          key={key}
                          aria-current={panel === key ? 'page' : undefined}
                          aria-label={handheld ? label : undefined}
                          onClick={() => setPanel(key)}
                        >
                          <Icon size={15} aria-hidden="true" />
                          {label}
                          {key === 'combat' && encounterLive && (
                            <span className="tt-encounter-dot" aria-label="Combate ativo" />
                          )}
                        </button>
                      ))}
                    </nav>
                    <div className="tt-side-content" ref={sideContent}>
                      {panel === 'character' && myCharacter}
                      {panel === 'team' && handheld && sidebar}
                      {panel === 'tools' && (
                        <section className="tt-player-map" aria-label="Câmera do mapa">
                          {mapTools}
                          {ambience.enabled && scene && <AmbienceSettings ambience={ambience} />}
                        </section>
                      )}
                      {panel === 'dice' && (
                        <DicePanel client={supabase} campaignId={id} tabletop autoOpen theme={myDice} />
                      )}
                      {panel === 'combat' && <div ref={setCombatSlot} />}
                    </div>
                  </aside>
                )}
                {master && (
                  <MasterWindow
                    key={id}
                    viewer={user.id}
                    opener={masterOpener}
                    open={masterOpen}
                    scene={scene}
                    tab={masterTab}
                    onTab={setMasterTab}
                    onClose={closeMaster}
                    live={encounterLive}
                    raised={frontWindow === 'master'}
                    onRaise={raiseMaster}
                    storageName="master-panel"
                    sections={masterSections}
                    rail
                    className={masterTab === 'combat' && planningCombat ? 'is-wide' : ''}
                  >
                    {masterOpen && masterTab === 'scenes' && <div className="tt-master-scenes">{sceneList}</div>}
                    {masterOpen &&
                      masterTab === 'map' &&
                      (scene ? (
                        <div className="tt-master-scene-tools">
                          {sceneTools}
                          {vision.available && !fogMode && (
                            <Suspense fallback={null}>
                              <VisionMasterPanel
                                key={scene.id}
                                vision={vision}
                                scene={scene}
                                players={visiblePlayers}
                                previewId={previewToken?.id ?? ''}
                                onPreview={tokenId => {
                                  startPreview(tokenId)
                                  if (tokenId) setMasterOpen(false)
                                }}
                                onEdit={editWalls}
                                onLocateDoor={locateDoor}
                                picking={toolMode === 'noise'}
                                onPickNoise={() => {
                                  if (previewToken) startPreview('')
                                  chooseTool('noise')
                                  setMasterOpen(false)
                                  showToast('Clique no mapa onde o ruído nasce. Esc cancela.')
                                }}
                                noiseText={noiseText}
                                onNoiseText={setNoiseText}
                                showDoors={showDoors}
                                onShowDoors={setShowDoors}
                                onMessage={showToast}
                              />
                            </Suspense>
                          )}
                          <SceneNotes client={supabase} sceneId={scene.id} sceneName={scene.name} />
                        </div>
                      ) : (
                        <p className="tt-master-empty">Escolha uma cena em Cenas para mexer no mapa.</p>
                      ))}
                    {masterOpen && masterTab === 'characters' && (
                      <TabletopMasterPanel
                        client={supabase}
                        campaign={id}
                        user={user.id}
                        scene={scene}
                        tokens={tokens}
                        entities={entities}
                        npcs={npcs}
                        team={team}
                        teamPortraits={teamPortraits}
                        selection={masterSelection}
                        onSelect={setMasterSelection}
                        detail={masterDetail}
                        onDetail={setMasterDetail}
                        busy={busy}
                        onLocate={locateToken}
                        onRemove={removeToken}
                        onOpenSheet={setSheetWindowId}
                        carry={carryToken}
                        startAdding={addRequest}
                        onStartedAdding={() => setAddRequest(false)}
                        layers={canLayer}
                        onOrder={orderTokens}
                        onShiftLayer={shiftLayer}
                        sheetOpen={Boolean(sheetWindowId)}
                        tokenSettings={tokenSettings}
                        freeForm={freeForm}
                        onAppearance={row => {
                          if (row?.scene_id === currentSceneRef.current) recordTokenChange(row.id, row, false)
                        }}
                      />
                    )}
                    {masterOpen &&
                      masterTab === 'combat' &&
                      (planningCombat ? (
                        <>
                          <button
                            type="button"
                            className="btn btn-outline tt-master-combat-back"
                            onClick={() => setPlanningCombat(false)}
                          >
                            Voltar ao combate da mesa
                          </button>
                          <Suspense fallback={<Spinner />}>
                            <EncounterPlanner
                              client={supabase}
                              scope={scope}
                              campaignId={id}
                              userId={user.id}
                              archived={campaign.status === 'archived'}
                              tabletop
                            />
                          </Suspense>
                        </>
                      ) : (
                        <div ref={setCombatSlot} />
                      ))}
                    {masterOpen && masterTab === 'dice' && (
                      <DicePanel client={supabase} campaignId={id} master tabletop autoOpen />
                    )}
                  </MasterWindow>
                )}
                {master && (
                  <MasterWindow
                    key={'center-' + id}
                    viewer={user.id}
                    opener={centerOpener}
                    open={centerOpen}
                    scene={scene}
                    onClose={closeCenter}
                    windowId="tt-center-window"
                    title="Central do Mestre"
                    titleOf="da Central do Mestre"
                    storageName="center-window"
                    sections={[]}
                    className="tt-center-window"
                    raised={frontWindow === 'center'}
                    onRaise={raiseCenter}
                  >
                    {centerOpen && (
                      <Suspense fallback={<Spinner />}>
                        <CampaignCenter embedded />
                      </Suspense>
                    )}
                  </MasterWindow>
                )}
                {muralEnabled && (
                  <MuralWindow
                    key={'mural-' + id}
                    campaignId={id}
                    viewer={user.id}
                    opener={muralOpener}
                    open={muralOpen}
                    onClose={closeMural}
                    raised={frontWindow === 'mural'}
                    onRaise={raiseMural}
                  />
                )}
                <PresentationWindow
                  key={'tv-' + id}
                  presentation={presentation}
                  client={supabase}
                  campaignId={id}
                  userId={user.id}
                  open={tvOpen}
                  onClose={closeTv}
                  opener={tvOpener}
                  openScene={scene}
                  stamp={tvStamp}
                  lanterns={previewToken ? null : vision.lights}
                  raised={frontWindow === 'tv'}
                  onRaise={raiseTv}
                />
                <TabletopEncounter
                  client={supabase}
                  scope={scope}
                  campaignId={id}
                  userId={user.id}
                  master={master}
                  archived={campaign.status === 'archived'}
                  slot={combatSlot}
                  team={team}
                  onActiveChange={setEncounterLive}
                  track={battleOpen}
                  onTrack={setBattleOpen}
                  onPlan={master ? () => setPlanningCombat(true) : undefined}
                  tokens={master ? tokens : undefined}
                  entities={master ? entities : undefined}
                  selectedToken={selected}
                  focus={battleFocus}
                  carry={master && scene ? carryToken : undefined}
                  sheetOpen={Boolean(sheetWindowId)}
                  onLocate={locateToken}
                  onOpenSheet={setSheetWindowId}
                  onPrepare={() => {
                    setBattleOpen(false)
                    setPlanningCombat(false)
                    setFrontWindow('master')
                    openMasterTab('combat')
                  }}
                />
              </div>
            </main>
          </>
        )}
        {fullscreen.guide && <FullscreenGuide onClose={fullscreen.closeGuide} />}
        {finderOpen && (
          <MasterFinder
            tokens={tokens}
            entities={entities}
            npcs={npcs}
            scenes={scenes}
            actions={finderActions}
            busy={busy}
            onClose={closeFinder}
            onControl={item => {
              if (item.token) setSelected(item.token.id)
              controlEntity(item.selection)
            }}
            onSheet={setSheetWindowId}
            onLocate={locateToken}
            onCombat={openTokenInCombat}
            onScene={item => setSceneId(item.id)}
            onActivate={activate}
          />
        )}
        {sheetWindowId && (
          <TabletopSheetWindow
            key={sheetWindowId}
            characterId={sheetWindowId}
            campaignId={id}
            onClose={() => setSheetWindowId('')}
          />
        )}
        {modal && master && (
          <Modal
            className="tt-modal"
            ariaLabel={modal === 'create' ? 'Nova cena' : 'Configurar cena'}
            onClose={closeSceneEditor}
          >
            <button type="button" className="tt-close" disabled={busy} onClick={closeSceneEditor} aria-label="Fechar">
              ×
            </button>
            {modal === 'create' ? (
              <form onSubmit={createScene}>
                <h2>Nova cena</h2>
                <label>
                  Nome
                  <input required maxLength={120} value={newName} onChange={event => setNewName(event.target.value)} />
                </label>
                <div className="tt-scene-field">
                  <ImageUploadEditor
                    profile="sceneCover"
                    label={newCover ? 'Trocar capa selecionada' : 'Selecionar capa (opcional)'}
                    disabled={busy}
                    onConfirm={setNewCover}
                  />
                  {newCover && (
                    <button type="button" className="btn btn-outline" disabled={busy} onClick={() => setNewCover(null)}>
                      Remover capa
                    </button>
                  )}
                </div>
                <div className="tt-scene-field">
                  <ImageUploadEditor
                    profile="map"
                    label={newMap ? 'Trocar mapa selecionado' : 'Selecionar mapa (opcional)'}
                    disabled={busy}
                    initialFile={droppedMap}
                    onConfirm={prepared => {
                      setDroppedMap(null)
                      setNewMap(prepared)
                    }}
                    onCancel={() => setDroppedMap(null)}
                  />
                  {newMap && <small>Mapa enquadrado e pronto para envio.</small>}
                  {newMap && (
                    <button type="button" className="btn btn-outline" disabled={busy} onClick={() => setNewMap(null)}>
                      Remover mapa
                    </button>
                  )}
                </div>
                <div className="tt-modal-actions">
                  <button className="btn btn-accent" disabled={busy || !newName.trim()}>
                    Criar cena
                  </button>
                </div>
              </form>
            ) : (
              draft && (
                <form onSubmit={editScene}>
                  <h2>Configurar cena</h2>
                  <label>
                    Nome
                    <input
                      required
                      maxLength={120}
                      value={draft.name}
                      onChange={event => setDraft({...draft, name: event.target.value})}
                    />
                  </label>
                  <label>
                    Descrição
                    <textarea
                      maxLength={5000}
                      value={draft.description}
                      onChange={event => setDraft({...draft, description: event.target.value})}
                    />
                  </label>
                  <label>
                    Zoom inicial
                    <input
                      type="number"
                      required
                      min="0.25"
                      max="3"
                      step="any"
                      value={draft.initial_zoom}
                      onChange={event => setDraft({...draft, initial_zoom: event.target.value})}
                    />
                  </label>
                  <div className="tt-scene-field">
                    <ImageUploadEditor
                      profile="sceneCover"
                      label={draftHasCover ? 'Substituir capa' : 'Adicionar capa'}
                      disabled={busy}
                      onConfirm={prepared => setDraft(previous => ({...previous, cover: prepared}))}
                    />
                    {draftHasCover && (
                      <button
                        type="button"
                        className="btn btn-outline"
                        disabled={busy}
                        onClick={() => setDraft({...draft, cover: null})}
                      >
                        Remover capa
                      </button>
                    )}
                    {draft.cover && <small>Capa enquadrada e pronta para envio.</small>}
                  </div>
                  <div className="tt-scene-field">
                    <ImageUploadEditor
                      profile="map"
                      label={draftHasMap ? 'Substituir mapa' : 'Enviar mapa'}
                      disabled={busy}
                      initialFile={droppedMap}
                      onConfirm={prepared => {
                        setDroppedMap(null)
                        return selectMap(prepared)
                      }}
                      onCancel={() => setDroppedMap(null)}
                    />
                    {draftHasMap && (
                      <button
                        type="button"
                        className="btn btn-outline"
                        disabled={busy}
                        onClick={() => setDraft({...draft, map: null})}
                      >
                        Remover mapa
                      </button>
                    )}
                    {draft.map && <small>Mapa enquadrado e pronto para envio.</small>}
                  </div>
                  <div className="tt-modal-actions">
                    <button className="btn btn-accent" disabled={busy || !draft.name.trim()}>
                      Salvar cena
                    </button>
                    <button
                      type="button"
                      className="btn btn-outline"
                      disabled={busy}
                      onClick={() => void duplicateScene(draft.item)}
                    >
                      Duplicar cena
                    </button>
                  </div>
                </form>
              )
            )}
            {error && (
              <p className="tt-modal-error" role="alert">
                {sceneIssue}
              </p>
            )}
          </Modal>
        )}
        {sceneToDelete && master && (
          <Modal
            className="tt-modal"
            ariaLabel="Excluir cena"
            onClose={() => {
              if (!busy) setSceneToDelete(null)
            }}
          >
            <h2>Excluir cena?</h2>
            <p>“{sceneToDelete.name}” será excluída com o mapa, os tokens posicionados e as configurações da cena.</p>
            {sceneToDelete.status === 'active' && <p>A mesa ficará sem cena ativa até a próxima seleção.</p>}
            {error && (
              <p className="tt-modal-error" role="alert">
                {sceneIssue}
              </p>
            )}
            <div className="tt-modal-actions">
              <button
                type="button"
                className="btn btn-outline"
                autoFocus
                disabled={busy}
                onClick={() => setSceneToDelete(null)}
              >
                Cancelar
              </button>
              <button
                type="button"
                className="btn btn-danger-outline"
                disabled={busy}
                onClick={() => void removeScene()}
              >
                {busy ? 'Excluindo…' : 'Excluir cena'}
              </button>
            </div>
          </Modal>
        )}
      </div>
    </Shell>
  )
}
