import {lazy, Suspense, useCallback, useEffect, useRef, useState} from 'react'
import {useQuery} from '@tanstack/react-query'
import {Link, useNavigate, useParams, useSearchParams} from 'react-router-dom'
import {
  ArrowLeft,
  BookOpen,
  Clapperboard,
  ClipboardCopy,
  History,
  LayoutDashboard,
  Map as MapIcon,
  Plus,
  Settings2,
  Skull,
  Swords,
  UserPlus,
  UsersRound,
  Waypoints,
} from 'lucide-react'
import Shell from '../components/Shell'
import {Spinner, Tag} from '../components/UI'
import {useAuth} from '../context/AuthContext'
import {supabase} from '../lib/supabase'
import {errorMessage, inviteUrl, manualResource, shortDate} from '../lib/utils'
import ImageUploadEditor from '../components/ImageUploadEditor'
import PrivateImage from '../components/PrivateImage'
import CampaignCast from '../components/npcs/CampaignCast'
import EncounterPlanner from '../components/encounters/EncounterPlanner'
import SceneDirector from '../components/scenes/SceneDirector'
import CreatureRoster from '../components/creatures/CreatureRoster'
import {HomebrewImportLinks} from '../components/creations/HomebrewImport'
import {TYPES as CREATION_TYPES} from '../domain/creations'
import {
  assetsById,
  campaignMediaScope,
  invalidatePrivateAsset,
  latestAsset,
  peekLatestAsset,
} from '../lib/private-image-cache'
import {usePrivateAssets} from '../components/usePrivateAssets.js'
import {calculateResource} from '../domain/rules/character-calculations'
import {patchCampaignTeamVitals} from '../lib/campaign-character-links'
import {
  cacheKey,
  cacheScope,
  cacheTime,
  dropCampaignAccess,
  fetchCached,
  guardedQuery,
  queryClient,
} from '../lib/query-cache'
import {
  campaignCreaturesQuery,
  campaignEntitiesQuery,
  campaignQuery,
  campaignRosterSummaryQuery,
  entitySecretFields,
  entitySecretQuery,
  pendingCampaignDeletionsQuery,
  sheetQuery,
} from '../lib/mesa-queries'
import {useRollHistory} from '../lib/use-roll-history'
import {uploadPrivateAsset} from '../lib/image-upload.js'
import {muralEnabled, OPEN_MURAL} from '../lib/mural-window.js'
import MuralButton from '../components/MuralButton'
import './campaign-center.css'
import '../brand/screens/campaign.css'

const CentralArchive = lazy(() => import('../mural/CentralArchive.jsx'))
const MuralWindow = lazy(() => import('../components/MuralWindow.jsx'))

const masterTabs = [
  ['overview', 'Visão geral', LayoutDashboard],
  ['scenes', 'Cenas', Clapperboard],
  ['combat', 'Combate', Swords],
  ['characters', 'Personagens', UsersRound],
  ['entities', 'Criaturas', Skull],
  ['creations', 'Homebrew', BookOpen],
  ...(muralEnabled ? [['mural', 'Mural e pistas', Waypoints]] : []),
  ['history', 'Histórico', History],
  ['settings', 'Configurações', Settings2],
]
// Central do mestre (V4): as mesmas áreas, agrupadas por tarefa.
const masterGroups = [
  ['Sessão', ['overview', 'scenes', 'combat']],
  ['Acervo', ['characters', 'entities', 'creations', 'mural']],
  ['Campanha', ['history', 'settings']],
]
const playerTabs = [
  ['overview', 'Visão geral', LayoutDashboard],
  ['characters', 'Minha ficha', UsersRound],
  ['history', 'Histórico', History],
]
// A aba fica no endereço (?aba=cenas) para sobreviver ao recarregar e ao voltar do Tabletop.
const tabSlugs = {
  overview: 'visao-geral',
  scenes: 'cenas',
  combat: 'combate',
  characters: 'personagens',
  entities: 'criaturas',
  creations: 'homebrew',
  mural: 'mural',
  history: 'historico',
  settings: 'configuracoes',
}
const tabFromSlug = Object.fromEntries(Object.entries(tabSlugs).map(([key, slug]) => [slug, key]))
const masterOnlyTabs = new Set(['scenes', 'combat', 'entities', 'creations', 'mural', 'settings'])
const statusLabel = {
  preparing: 'Em preparação',
  active: 'Em andamento',
  archived: 'Arquivada',
  planned: 'Planejada',
  completed: 'Concluída',
  prepared: 'Preparado',
  discovered: 'Descoberta',
  revealed: 'Revelada',
}
const result = async promise => {
  const {data, error} = await promise
  if (error) throw error
  return data
}
const resourceMax = (sheet, key) => {
  try {
    return calculateResource(sheet, key).effective ?? null
  } catch {
    return null
  }
}
const field = (label, value, onChange, extra = {}) => (
  <label>
    {label}
    <input className="form-control" value={value} onChange={e => onChange(e.target.value)} {...extra} />
  </label>
)
const textArea = (label, value, onChange, extra = {}) => (
  <label>
    {label}
    <textarea className="form-control" value={value} onChange={e => onChange(e.target.value)} {...extra} />
  </label>
)
const section = (title, children, action, anchor) => (
  <section className="panel-section" id={anchor}>
    <div className="section-toolbar">
      <h2>{title}</h2>
      {action}
    </div>
    {children}
  </section>
)

function useCampaignPart(scope, id, name, read, enabled) {
  return useQuery({
    queryKey: cacheKey.campaignPart(scope, id, name),
    enabled,
    staleTime: cacheTime.campaign,
    queryFn: guardedQuery(scope, ({signal}) => {
      const query = read()
      return result(typeof query.abortSignal === 'function' ? query.abortSignal(signal) : query)
    }),
  })
}

function Cover({campaignId, campaign, master}) {
  const {user} = useAuth(),
    [asset, setAsset] = useState(() => peekLatestAsset(user.id, 'campaign_id', campaignId, 'cover') ?? null),
    [previewBlob, setPreviewBlob] = useState(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  const load = useCallback(async () => {
    try {
      setAsset(await latestAsset(supabase, user.id, 'campaign_id', campaignId, 'cover'))
    } catch (e) {
      setError(errorMessage(e))
    }
  }, [campaignId, user.id])
  useEffect(() => {
    void load()
  }, [load])
  async function upload(prepared) {
    const {blob} = prepared
    setBusy(true)
    setError('')
    try {
      const row = await result(
        supabase
          .from('media_assets')
          .insert({
            campaign_id: campaignId,
            slot: 'cover',
            mime_type: blob.type,
            byte_size: blob.size,
            visibility: 'target',
          })
          .select('*')
          .single()
      )
      let uploaded
      try {
        uploaded = await uploadPrivateAsset(supabase, row, prepared)
      } catch {
        throw new Error('Envio não confirmado. A reserva da imagem foi preservada para conferência.')
      }
      invalidatePrivateAsset(asset, {column: 'campaign_id', id: campaignId, slot: 'cover'})
      setAsset(uploaded)
      setPreviewBlob(blob)
      await load()
    } catch (err) {
      setError(errorMessage(err))
      throw err
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="center-campaign-card">
      <div className="center-campaign-cover" aria-hidden="true">
        <PrivateImage
          asset={asset}
          compact
          mediaScope={'campaign:' + campaignId}
          variant="cover"
          pendingBlob={previewBlob}
          onPreviewLoaded={() => setPreviewBlob(null)}
          alt=""
          fallback={<span>Sem capa</span>}
        />
      </div>
      {master && (
        <div className="center-campaign-actions">
          <ImageUploadEditor
            profile="cover"
            label={busy ? 'Enviando…' : asset ? 'Trocar capa' : 'Adicionar capa'}
            disabled={busy}
            onConfirm={upload}
          />
          <small>Recomendado: 1600 × 900 px.</small>
        </div>
      )}
      {error && <small role="alert">{error}</small>}
    </div>
  )
}

// `embedded`: a Central aberta numa janela do Tabletop. A aba fica só na memória,
// sem mexer no endereço do Tabletop, e a moldura da página (Shell, voltar) some.
// No celular a barra de abas rola na horizontal: a ativa precisa ficar à vista.
function showActiveTab(button) {
  const bar = button?.parentElement
  if (bar && bar.scrollWidth > bar.clientWidth)
    bar.scrollLeft = button.offsetLeft - (bar.clientWidth - button.offsetWidth) / 2
}

export default function CampaignPage({embedded = false}) {
  const {id} = useParams(),
    navigate = useNavigate(),
    {user, account} = useAuth(),
    [muralOpen, setMuralOpen] = useState(false),
    muralOpener = useRef(null),
    closeMural = useCallback(() => setMuralOpen(false), [])
  const loadGeneration = useRef(0),
    operationLock = useRef(false)
  const [campaign, setCampaign] = useState(null),
    [links, setLinks] = useState([]),
    [members, setMembers] = useState([])
  const [params, setParams] = useSearchParams()
  const [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [tab, setTabState] = useState(() => {
      const wanted = embedded ? 'overview' : (tabFromSlug[params.get('aba')] ?? 'overview')
      return masterOnlyTabs.has(wanted) && !['master', 'admin'].includes(account?.role) ? 'overview' : wanted
    })
  const [edit, setEdit] = useState(null),
    [search, setSearch] = useState(''),
    [matches, setMatches] = useState([]),
    [recipient, setRecipient] = useState('')
  const [note, setNote] = useState(''),
    [noteRevision, setNoteRevision] = useState(null)
  const [createNpcRequest, setCreateNpcRequest] = useState(0)
  const isMaster = campaign?.owner_id === user.id && ['master', 'admin'].includes(account?.role)
  const scope = cacheScope(user, account)
  const campaignReady = campaign?.id === id,
    historyOpen = campaignReady && tab === 'history'
  const setTab = useCallback(
    next => {
      setTabState(next)
      if (embedded) return
      setParams(
        current => {
          const copy = new URLSearchParams(current)
          if (next === 'overview') copy.delete('aba')
          else copy.set('aba', tabSlugs[next])
          return copy
        },
        {replace: true}
      )
    },
    [embedded, setParams]
  )
  useEffect(() => {
    if (campaignReady && !isMaster && masterOnlyTabs.has(tab)) setTab('overview')
  }, [campaignReady, isMaster, tab, setTab])
  useEffect(() => {
    // Alt + número troca de aba sem tirar a mão do teclado.
    if (embedded) return
    const list = isMaster ? masterTabs : playerTabs
    const onKey = event => {
      if (!event.altKey || event.ctrlKey || event.metaKey) return
      const index = Number(event.key) - 1
      if (!Number.isInteger(index) || index < 0 || index >= list.length) return
      event.preventDefault()
      setTab(list[index][0])
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [embedded, isMaster, setTab])
  const lastRead = useRef(0),
    noteSeeded = useRef(null)
  const entitiesQuery = useQuery({
    ...campaignEntitiesQuery(supabase, scope, id),
    enabled: campaignReady && tab === 'characters',
  })
  const creaturesQuery = useQuery({
    ...campaignCreaturesQuery(supabase, scope, id),
    enabled: campaignReady && isMaster && tab === 'entities',
  })
  const entities =
    tab === 'characters' ? (entitiesQuery.data ?? []) : tab === 'entities' ? (creaturesQuery.data ?? []) : links
  const invites = useCampaignPart(
    scope,
    id,
    'invites',
    () =>
      supabase
        .from('campaign_invites')
        .select('id,recipient_id,invite_code,expires_at,max_uses,uses,is_active')
        .eq('campaign_id', id)
        .order('created_at'),
    campaignReady && isMaster && tab === 'overview'
  )
  const sceneSummary = useCampaignPart(
    scope,
    id,
    'scene-summary',
    () =>
      supabase
        .from('tabletop_scenes')
        .select('id,name,status,map_asset_id,cover_asset_id,visibility')
        .eq('campaign_id', id)
        .order('sort_order'),
    campaignReady && isMaster && tab === 'overview'
  )
  const models = useCampaignPart(
    scope,
    id,
    'creation-cards',
    () =>
      supabase
        .from('creations')
        .select('id,name:document->>name,type:document->>type')
        .eq('campaign_id', id)
        .order('updated_at', {ascending: false}),
    campaignReady && isMaster && ['entities', 'creations'].includes(tab)
  )
  const secret = useCampaignPart(
    scope,
    id,
    'campaign-note',
    () => supabase.from('entity_secrets').select('id,campaign_id,revision,notes').eq('campaign_id', id).maybeSingle(),
    campaignReady && isMaster && tab === 'settings'
  )
  const events = useCampaignPart(
    scope,
    id,
    'events',
    () =>
      supabase
        .from('campaign_events')
        .select('id,event_type,payload,created_at')
        .eq('campaign_id', id)
        .order('created_at', {ascending: false})
        .limit(100),
    historyOpen
  )
  const actions = useCampaignPart(
    scope,
    id,
    'actions',
    () =>
      supabase
        .from('game_actions')
        .select('id,campaign_character_id,resource_key,before_value,after_value,reason,created_at')
        .eq('campaign_id', id)
        .order('created_at', {ascending: false})
        .limit(100),
    historyOpen
  )
  const {rows: rolls, error: rollHistoryError} = useRollHistory(supabase, {
    campaignId: id,
    master: isMaster,
    enabled: historyOpen,
    limit: 100,
  })
  const partError =
    tab === 'overview'
      ? invites.error
      : tab === 'characters'
        ? entitiesQuery.error
        : tab === 'entities'
          ? (creaturesQuery.error ?? models.error)
          : tab === 'creations'
            ? models.error
            : tab === 'settings'
              ? secret.error
              : tab === 'history'
                ? (events.error ?? actions.error)
                : null
  const currentError = error || rollHistoryError || partError?.message

  useEffect(() => {
    if (!secret.isSuccess || !campaignReady || !isMaster || tab !== 'settings' || noteSeeded.current === id) return
    noteSeeded.current = id
    setNote(secret.data?.notes ?? '')
    setNoteRevision(secret.data?.revision ?? null)
  }, [id, secret.isSuccess, secret.data, campaignReady, isMaster, tab])

  const load = useCallback(
    async (quiet = false) => {
      const generation = ++loadGeneration.current
      if (!quiet) setLoading(true)
      setError('')
      try {
        const c = await fetchCached(campaignQuery(supabase, scope, id), {fresh: true})
        const master = c.owner_id === user.id && ['master', 'admin'].includes(account?.role)
        const [rows, people] = await Promise.all([
          fetchCached(campaignRosterSummaryQuery(supabase, scope, id), {fresh: quiet}),
          fetchCached(
            {
              queryKey: cacheKey.campaignPart(scope, id, 'members'),
              staleTime: cacheTime.campaign,
              queryFn: guardedQuery(scope, ({signal}) =>
                result(supabase.rpc('list_campaign_participants', {p_campaign: id}).abortSignal(signal))
              ),
            },
            {fresh: quiet}
          ),
        ])
        if (generation !== loadGeneration.current) return false
        setCampaign(c)
        setLinks(rows ?? [])
        setMembers(people ?? [])
        lastRead.current = Date.now()
        if (master && !quiet)
          setEdit({
            name: c.name,
            description: c.description,
            rule_pack: c.rule_pack,
            status: c.status,
            revision: c.revision,
          })
        if (quiet) {
          void queryClient.invalidateQueries({queryKey: cacheKey.campaignPart(scope, id, 'links'), exact: true})
          void queryClient.invalidateQueries({queryKey: cacheKey.campaignPart(scope, id, 'entities'), exact: true})
          void queryClient.invalidateQueries({queryKey: cacheKey.campaignPart(scope, id, 'creatures'), exact: true})
        }
        return true
      } catch (cause) {
        if (generation === loadGeneration.current) {
          dropCampaignAccess(scope, id, user.id)
          setCampaign(null)
          setLinks([])
          setMembers([])
          setError(errorMessage(cause))
        }
        return false
      } finally {
        if (generation === loadGeneration.current) setLoading(false)
      }
    },
    [id, user.id, account?.role, scope]
  )
  useEffect(() => {
    noteSeeded.current = null
    void load()
    return () => {
      loadGeneration.current++
    }
  }, [load])
  useEffect(() => {
    if (!isMaster || !campaignReady) return
    let active = true
    const pending = queryClient.getQueryState(pendingCampaignDeletionsQuery(supabase, scope).queryKey)
    if (
      pending?.status === 'success' &&
      !pending.isInvalidated &&
      Date.now() - pending.dataUpdatedAt < 20_000 &&
      !pending.data.some(row => row.campaign_id === id)
    )
      return
    void supabase.functions
      .invoke('campaign-deletion', {body: {mode: 'status', campaign_id: id}})
      .then(({data, error}) => {
        if (active && !error && ['copying', 'aborting', 'cleanup'].includes(data?.status))
          navigate('/campanhas/' + id + '/excluir', {replace: true})
      })
    return () => {
      active = false
    }
  }, [id, isMaster, campaignReady, navigate, scope])

  useEffect(() => {
    if (!campaignReady) return
    let timer,
      subscribed = false,
      alive = true
    const historyTimers = new Map()
    const activePart = name =>
      queryClient.invalidateQueries({queryKey: cacheKey.campaignPart(scope, id, name), exact: true})
    const reconcileHistory = name => {
      clearTimeout(historyTimers.get(name))
      historyTimers.set(
        name,
        setTimeout(async () => {
          historyTimers.delete(name)
          const key = cacheKey.campaignPart(scope, id, name)
          await queryClient.cancelQueries({queryKey: key, exact: true})
          if (alive) void activePart(name)
        }, 100)
      )
    }
    const refresh = () => {
      clearTimeout(timer)
      timer = setTimeout(() => {
        void load(true).then(ok => {
          if (alive && ok) {
            void activePart('events')
            void activePart('actions')
            void activePart('invites')
            void activePart('creation-cards')
            if (isMaster) void activePart('encounters')
          }
        })
      }, 200)
    }
    const channel = supabase
      .channel('mesa-campaign-' + id + '-' + user.id, {config: {postgres_changes_options: {wait: true}}})
      .on(
        'postgres_changes',
        {event: '*', schema: 'public', table: 'campaign_events', filter: 'campaign_id=eq.' + id},
        event => {
          if (!alive) return
          const row = event.new
          if (
            event.eventType === 'INSERT' &&
            row?.id &&
            row.campaign_id === id &&
            row.event_type &&
            row.created_at &&
            !event.errors?.length
          ) {
            mergeHistory('events', row)
            if (/member|link/.test(row.event_type)) refresh()
          } else if (
            event.eventType !== 'DELETE' ||
            queryClient
              .getQueryData(cacheKey.campaignPart(scope, id, 'events'))
              ?.some(item => item.id === event.old?.id)
          )
            reconcileHistory('events')
        }
      )
      .on(
        'postgres_changes',
        {event: 'UPDATE', schema: 'public', table: 'tabletop_team_status', filter: 'campaign_id=eq.' + id},
        event => {
          if (!alive) return
          if (event.new?.link_id && event.new.campaign_id === id && event.new.updated_at && !event.errors?.length) {
            queryClient.setQueryData(cacheKey.campaignPart(scope, id, 'entities'), rows =>
              patchCampaignTeamVitals(rows, event.new)
            )
          } else void activePart('entities')
        }
      )
    if (isMaster)
      channel.on(
        'postgres_changes',
        {event: '*', schema: 'public', table: 'campaign_encounters', filter: 'campaign_id=eq.' + id},
        event => {
          if (!alive) return
          const key = cacheKey.campaignPart(scope, id, 'encounters'),
            status = queryClient.getQueryState(key),
            row = event.new
          if (!status) return
          if (status.fetchStatus === 'fetching' || event.eventType === 'INSERT' || row?.status === 'prepared') {
            reconcileHistory('encounters')
            return
          }
          queryClient.setQueryData(key, previous =>
            previous?.flatMap(item => {
              if (event.eventType === 'DELETE' && item.id === event.old?.id) return []
              if (event.eventType === 'UPDATE' && item.id === row?.id && Number(row.revision) > Number(item.revision)) {
                return [
                  {
                    ...item,
                    status: row.status,
                    revision: row.revision,
                    started_at: row.started_at,
                    ended_at: row.ended_at,
                  },
                ]
              }
              return [item]
            })
          )
        }
      )
    if (isMaster)
      channel.on(
        'postgres_changes',
        {event: 'INSERT', schema: 'public', table: 'game_actions', filter: 'campaign_id=eq.' + id},
        event => {
          if (!alive) return
          const row = event.new
          if (row?.id && row.campaign_id === id && row.campaign_character_id && row.before_value != null)
            mergeHistory('actions', row)
          else reconcileHistory('actions')
        }
      )
    channel.subscribe(status => {
      if (alive && status === 'SUBSCRIBED') {
        if (subscribed) refresh()
        subscribed = true
      }
    })
    function mergeHistory(name, row) {
      const key = cacheKey.campaignPart(scope, id, name),
        state = queryClient.getQueryState(key)
      if (!state) return
      if (state.fetchStatus === 'fetching') {
        reconcileHistory(name)
        return
      }
      queryClient.setQueryData(key, old =>
        old
          ? [row, ...old.filter(item => item.id !== row.id)]
              .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at) || b.id.localeCompare(a.id))
              .slice(0, 100)
          : undefined
      )
    }

    const focus = () => {
      if (Date.now() - lastRead.current >= 20_000) refresh()
    }
    window.addEventListener('focus', focus)
    window.addEventListener('online', refresh)
    return () => {
      alive = false
      clearTimeout(timer)
      for (const pending of historyTimers.values()) clearTimeout(pending)
      window.removeEventListener('focus', focus)
      window.removeEventListener('online', refresh)
      void supabase.removeChannel(channel)
    }
  }, [campaignReady, id, user.id, isMaster, load, scope])

  const run = async (fn, message, refresh = 'base') => {
    if (operationLock.current) return false
    operationLock.current = true
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await fn()
      if (refresh === 'base' && !(await load(true))) return false
      if (refresh === 'invites') await invites.refetch({throwOnError: true})
      if (refresh === 'note') await secret.refetch({throwOnError: true})
      setNotice(message)
      return true
    } catch (e) {
      setError(errorMessage(e))
      return false
    } finally {
      setBusy(false)
      operationLock.current = false
    }
  }
  const duplicateEntity = entity =>
    run(async () => {
      const source = await fetchCached(sheetQuery(supabase, scope, 'campaign_characters', entity.id), {fresh: true})
      if (source.campaign_id !== id || source.kind !== entity.kind)
        throw new Error('Entidade indisponível nesta campanha.')
      await result(
        supabase.from('campaign_characters').insert({
          campaign_id: id,
          kind: source.kind,
          name: `${source.name} (cópia)`.slice(0, 90),
          notes: source.notes,
          sheet_data: source.sheet_data,
        })
      )
    }, 'Instância duplicada.')
  // Tokens, vínculos de cena e segredo caem junto (on delete cascade). Num combate, o participante
  // fica sem ficha e visível só ao mestre (on delete set null em encounter_participants).
  const deleteEntity = entity =>
    run(async () => {
      const deleted = await result(
        supabase
          .from('campaign_characters')
          .delete()
          .eq('id', entity.id)
          .eq('campaign_id', id)
          .eq('kind', entity.kind)
          .select('id')
      )
      if (!deleted?.length) throw new Error('A criatura não foi excluída. Recarregue e tente de novo.')
    }, `${entity.name} foi excluída.`)
  const save = async (table, row, payload) => {
    const updated = await result(
      supabase.from(table).update(payload).eq('id', row.id).eq('revision', row.revision).select('id').maybeSingle()
    )
    if (!updated) throw new Error('O registro foi alterado por outra sessão. Recarregue e compare antes de salvar.')
  }
  const saveSecret = async (target, notes, expectedRevision) => {
    const existing = secret.data?.[target.key] === target.id ? secret.data : null
    if (expectedRevision !== undefined && (existing?.revision ?? null) !== expectedRevision)
      throw new Error('Nota alterada por outra sessão. Recarregue antes de salvar.')
    if (existing) await save('entity_secrets', existing, {notes})
    else await result(supabase.from('entity_secrets').insert({[target.key]: target.id, notes}))
  }
  const invite = () =>
    run(
      async () => {
        await result(
          supabase
            .from('campaign_invites')
            .insert({campaign_id: id, created_by: user.id, ...(recipient ? {recipient_id: recipient} : {})})
        )
      },
      'Convite criado. Copie o link para enviar ao jogador.',
      'invites'
    ).then(ok => {
      if (ok) setRecipient('')
    })
  const playerEntities = entities.filter(
      e => e.kind === 'player_character' && members.some(m => m.user_id === e.owner_id)
    ),
    orphanEntities = entities.filter(
      e => e.kind === 'player_character' && !members.some(m => m.user_id === e.owner_id)
    ),
    otherEntities = entities.filter(e => e.kind === 'creature' || e.kind === 'other')
  const tabs = isMaster ? masterTabs : playerTabs
  const Frame = embedded ? EmbeddedFrame : Shell
  return (
    <Frame mode={isMaster ? 'mestre' : 'jogador'}>
      {!embedded && (
        <Link className="back-link" to={`/app?modo=${isMaster ? 'mestre' : 'jogador'}`}>
          <ArrowLeft size={16} /> Voltar ao painel
        </Link>
      )}
      {loading ? (
        <Spinner />
      ) : !campaign ? (
        <div className="notice notice-error" role="alert">
          {error || 'Campanha indisponível.'}
          <button className="btn btn-outline" onClick={() => load()}>
            Tentar novamente
          </button>
        </div>
      ) : (
        <>
          {tab !== 'overview' || (isMaster && !embedded) ? (
            <div className="center-slim-hero">
              <div className="center-slim-title">
                <span className="eyebrow">{isMaster ? 'Central do mestre' : 'Campanha'}</span>
                <h1>{campaign.name}</h1>
              </div>
              <Tag>{statusLabel[campaign.status] ?? campaign.status}</Tag>
              {!embedded && !(isMaster && tab === 'overview') && (
                <Link
                  className="btn btn-accent center-slim-open"
                  to={`/campanhas/${id}/tabletop${tab === 'combat' ? '?aba=combate' : ''}`}
                >
                  <MapIcon size={15} /> Abrir Tabletop
                </Link>
              )}
            </div>
          ) : (
            <header className="center-hero">
              <Cover key={id} campaignId={id} campaign={campaign} master={isMaster} />
              <div className="center-hero-info">
                <div className="center-hero-kicker">
                  <span className="eyebrow">{isMaster ? 'Central do mestre' : 'Campanha'}</span>
                  <Tag>{statusLabel[campaign.status] ?? campaign.status}</Tag>
                </div>
                <h1>{campaign.name}</h1>
                <p>{campaign.description || 'Sem sinopse.'}</p>
                <ul className="center-hero-stats" aria-label="Resumo da campanha">
                  <li>
                    <b>{members.length}</b> participantes
                  </li>
                  <li>
                    <b>{playerEntities.length}</b> fichas
                  </li>
                  <li>
                    <b>{otherEntities.filter(e => e.kind === 'creature').length}</b> criaturas
                  </li>
                </ul>
                {!embedded && (
                  <Link className="btn btn-accent center-hero-open" to={`/campanhas/${id}/tabletop`}>
                    Abrir Tabletop
                  </Link>
                )}
              </div>
            </header>
          )}
          {currentError && (
            <p className="notice notice-error" role="alert">
              {currentError}
            </p>
          )}
          {notice && (
            <p className="notice notice-success" role="status">
              {notice}
            </p>
          )}
          <div className={isMaster && !embedded ? 'center-layout' : 'center-layout is-player'}>
            {isMaster && !embedded ? (
              <CenterNav tabs={tabs} active={tab} onChange={setTab} />
            ) : (
              <nav className="center-tabs center-tabs-dock" aria-label="Áreas da campanha">
                {tabs.map(([key, label, Icon], index) => (
                  <button
                    className={tab === key ? 'active' : ''}
                    key={key}
                    ref={tab === key ? showActiveTab : undefined}
                    type="button"
                    aria-current={tab === key ? 'page' : undefined}
                    aria-keyshortcuts={'Alt+' + (index + 1)}
                    title={label + ' (Alt + ' + (index + 1) + ')'}
                    onClick={() => setTab(key)}
                  >
                    <Icon size={15} aria-hidden="true" />
                    <span>{label}</span>
                  </button>
                ))}
              </nav>
            )}
            <div className="center-content">
              {tab === 'scenes' && isMaster && (
                <SceneDirector
                  key={id}
                  client={supabase}
                  scope={scope}
                  campaignId={id}
                  archived={campaign.status === 'archived'}
                  onNotice={setNotice}
                />
              )}
              {tab === 'mural' && isMaster && muralEnabled && (
                <Suspense fallback={<Spinner text="Abrindo o acervo..." />}>
                  <div className="center-mural-head">
                    <div>
                      <h2>Mural de investigação</h2>
                      <p>
                        O mural é a mesa compartilhada: lá mestre e jogadores abrem as pistas publicadas no leitor (zoom
                        e giro só na sua tela). Abaixo fica o acervo privado; “Pôr na mesa” publica e “Recolher” tira da
                        mesa na hora.
                      </p>
                    </div>
                    <MuralButton
                      className="btn btn-accent mural-central-open"
                      buttonRef={muralOpener}
                      open={muralOpen}
                      onClick={() => (embedded ? window.dispatchEvent(new Event(OPEN_MURAL)) : setMuralOpen(v => !v))}
                    />
                  </div>
                  {!embedded && (
                    <MuralWindow
                      key={'mural-' + id}
                      className="is-over-page"
                      campaignId={id}
                      viewer={user.id}
                      opener={muralOpener}
                      open={muralOpen}
                      onClose={closeMural}
                    />
                  )}
                  <h3 className="center-archive-title">Acervo privado</h3>
                  <CentralArchive key={id} client={supabase} campaignId={id} />
                </Suspense>
              )}
              {tab === 'combat' && isMaster && (
                <p className="center-guide">
                  Próximo passo: monte o encontro e os participantes aqui. Nada começa sozinho; o combate só inicia
                  quando você usar “Iniciar combate” dentro do Tabletop.
                </p>
              )}
              {tab === 'combat' && isMaster && (
                <EncounterPlanner
                  key={id}
                  client={supabase}
                  scope={scope}
                  campaignId={id}
                  userId={user.id}
                  archived={campaign.status === 'archived'}
                />
              )}
              {tab === 'overview' && isMaster && (
                <MasterDashboard
                  campaignId={id}
                  scenes={sceneSummary.data}
                  members={members.length}
                  sheets={playerEntities.length}
                  creatures={otherEntities.filter(e => e.kind === 'creature').length}
                  busy={busy}
                  archived={campaign.status === 'archived'}
                  embedded={embedded}
                  onTab={setTab}
                  onInvite={invite}
                  onNpc={() => {
                    setTab('characters')
                    setCreateNpcRequest(value => value + 1)
                  }}
                  onMural={() => {
                    if (embedded) window.dispatchEvent(new Event(OPEN_MURAL))
                    else {
                      setTab('mural')
                      setMuralOpen(true)
                    }
                  }}
                />
              )}
              {tab === 'overview' && (
                <div className={isMaster ? 'center-overview-grid' : undefined}>
                  {section(
                    'Participantes',
                    members.length ? (
                      <div className="entity-list">
                        {members.map(m => (
                          <div className="entity-row" key={m.user_id}>
                            <div className="entity-info">
                              <strong>{m.display_name}</strong>
                              <div className="entity-sub">Desde {shortDate(m.joined_at)}</div>
                            </div>
                            {isMaster && (
                              <button
                                className="btn btn-outline"
                                disabled={busy}
                                onClick={() => {
                                  if (
                                    window.confirm(
                                      `Remover a conta de ${m.display_name} da campanha? Esta ação é separada da remoção da ficha.`
                                    )
                                  )
                                    run(
                                      () =>
                                        result(
                                          supabase.rpc('remove_campaign_member', {
                                            p_campaign: id,
                                            p_member: m.user_id,
                                            p_command: crypto.randomUUID(),
                                          })
                                        ),
                                      'Participante removido. A ficha pessoal foi preservada.'
                                    )
                                }}
                              >
                                Remover participante
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="panel-placeholder">Nenhum participante.</p>
                    ),
                    null,
                    'center-participants'
                  )}
                  {isMaster &&
                    section(
                      'Convites',
                      <>
                        <div className="form-grid">
                          {field('Buscar conta existente', search, setSearch, {
                            minLength: 2,
                            placeholder: 'Nome ou usuário',
                          })}
                          <label>
                            Destinatário
                            <select
                              className="form-select"
                              value={recipient}
                              onChange={e => setRecipient(e.target.value)}
                            >
                              <option value="">Link geral</option>
                              {matches.map(m => (
                                <option key={m.user_id} value={m.user_id}>
                                  {m.display_name} ({m.username})
                                </option>
                              ))}
                            </select>
                          </label>
                        </div>
                        <button
                          className="btn btn-outline"
                          disabled={search.trim().length < 2 || busy}
                          onClick={() =>
                            run(
                              async () =>
                                setMatches(
                                  await result(
                                    supabase.rpc('search_invitable_accounts', {p_campaign: id, p_prefix: search.trim()})
                                  )
                                ),
                              'Busca concluída.',
                              'none'
                            )
                          }
                        >
                          Buscar conta
                        </button>
                        <div className="invites-list">
                          {(invites.data ?? []).map(v => (
                            <div className="invite-line" key={v.id}>
                              <div className="invite-line-body">
                                <input
                                  className="form-control"
                                  aria-label="Link do convite"
                                  readOnly
                                  onFocus={e => e.target.select()}
                                  value={inviteUrl(v.invite_code)}
                                />
                                <small>
                                  {v.recipient_id ? 'Direcionado' : 'Geral'} · {v.is_active ? 'Ativo' : 'Revogado'} ·{' '}
                                  {v.uses}/{v.max_uses} usos · até {shortDate(v.expires_at)}
                                </small>
                              </div>
                              <div className="btn-row">
                                <button
                                  className="btn btn-outline"
                                  onClick={() =>
                                    navigator.clipboard
                                      .writeText(inviteUrl(v.invite_code))
                                      .then(() => setNotice('Link copiado.'))
                                      .catch(() => setError('Selecione e copie o link manualmente.'))
                                  }
                                >
                                  <ClipboardCopy size={15} /> Copiar
                                </button>
                                <button
                                  className="btn btn-outline"
                                  disabled={busy}
                                  onClick={() =>
                                    run(
                                      () =>
                                        result(
                                          supabase
                                            .from('campaign_invites')
                                            .update({is_active: !v.is_active})
                                            .eq('id', v.id)
                                            .select('id')
                                            .single()
                                        ),
                                      v.is_active ? 'Convite revogado.' : 'Convite reativado.',
                                      'invites'
                                    )
                                  }
                                >
                                  {v.is_active ? 'Revogar' : 'Reativar'}
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      </>,
                      <button
                        className="btn btn-accent"
                        disabled={busy || campaign.status === 'archived'}
                        onClick={invite}
                      >
                        <Plus size={15} /> Gerar convite
                      </button>
                    )}
                </div>
              )}
              {tab === 'characters' && (
                <>
                  {isMaster && (
                    <CampaignCast
                      campaignId={id}
                      scope={scope}
                      players={playerEntities}
                      npcs={entities.filter(e => e.kind === 'npc')}
                      members={members}
                      busy={busy}
                      createRequest={createNpcRequest}
                      resourceMax={resourceMax}
                      manualResource={manualResource}
                      onChanged={() => load(true)}
                      onRemovePlayer={e => {
                        if (
                          window.confirm(
                            `Remover ${e.name} desta campanha? A ficha pessoal e as imagens serão preservadas.`
                          )
                        )
                          run(
                            () => result(supabase.rpc('unlink_campaign_character', {p_link: e.id})),
                            'Ficha desvinculada da campanha.'
                          )
                      }}
                    />
                  )}
                  {!isMaster &&
                    section(
                      isMaster ? 'Personagens dos jogadores' : 'Minha ficha',
                      playerEntities.length ? (
                        <div className="entity-list">
                          {playerEntities.map(e => (
                            <div className="entity-row" key={e.id}>
                              <div className="entity-info">
                                <strong>{e.name}</strong>
                                <div className="entity-sub">
                                  {e.link_error ?? members.find(m => m.user_id === e.owner_id)?.display_name} ·{' '}
                                  {e.link_state === 'legacy'
                                    ? 'Cópia antiga · reconciliação pendente'
                                    : (e.sheet_data?.identity?.class?.label ?? 'Classe não informada')}{' '}
                                  · NEX {e.sheet_data?.identity?.nex ?? '—'}
                                </div>
                                <div className="center-resources">
                                  {[
                                    ['pv', 'PV'],
                                    ['pe', 'PE'],
                                    ['sanidade', 'SAN'],
                                  ].map(([k, label]) => (
                                    <span key={k} className={`resource-${k}`}>
                                      {label} {manualResource(e.sheet_data?.resources?.[k]?.current) ?? '—'}/
                                      {manualResource(resourceMax(e.sheet_data, k)) ?? '—'}
                                    </span>
                                  ))}
                                </div>
                              </div>
                              <Link className="btn btn-outline" to={`/campanhas/${id}/fichas/${e.id}`}>
                                Abrir ficha
                              </Link>
                              {isMaster && (
                                <button
                                  className="btn btn-outline"
                                  disabled={busy || e.link_state !== 'live'}
                                  title={e.link_state !== 'live' ? 'Reconcilie a cópia antes de remover' : ''}
                                  onClick={() => {
                                    if (
                                      window.confirm(
                                        `Remover ${e.name} desta campanha? A ficha pessoal e as imagens serão preservadas.`
                                      )
                                    )
                                      run(
                                        () => result(supabase.rpc('unlink_campaign_character', {p_link: e.id})),
                                        'Ficha desvinculada da campanha.'
                                      )
                                  }}
                                >
                                  Remover da campanha
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="panel-placeholder">
                          Nenhuma ficha vinculada. O jogador escolhe uma ficha pessoal ao aceitar o convite.
                        </p>
                      )
                    )}
                  {isMaster &&
                    orphanEntities.length > 0 &&
                    section(
                      'Cópias preservadas para revisão',
                      <div className="entity-list">
                        {orphanEntities.map(e => (
                          <div className="entity-row" key={e.id}>
                            <div className="entity-info">
                              <strong>{e.name}</strong>
                              <div className="entity-sub">
                                Participante removido ou vínculo inconsistente · dados preservados
                              </div>
                            </div>
                            <div className="btn-row">
                              <Link className="btn btn-outline" to={`/campanhas/${id}/fichas/${e.id}`}>
                                Analisar cópia
                              </Link>
                              <button
                                type="button"
                                className="btn btn-danger-outline"
                                disabled={busy}
                                onClick={() => {
                                  if (
                                    window.confirm(
                                      `Excluir “${e.name}” permanentemente? A cópia desta campanha, os itens, rituais e imagens dela serão apagados e isso não pode ser desfeito. A ficha pessoal do jogador, se ainda existir, não é afetada.`
                                    )
                                  )
                                    run(async () => {
                                      const deleted = await result(
                                        supabase
                                          .from('campaign_characters')
                                          .delete()
                                          .eq('id', e.id)
                                          .eq('campaign_id', id)
                                          .eq('kind', 'player_character')
                                          .select('id')
                                      )
                                      if (!deleted?.length)
                                        throw new Error('A cópia não foi excluída. Recarregue e tente de novo.')
                                    }, 'Cópia excluída permanentemente.')
                                }}
                              >
                                Excluir permanentemente
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                </>
              )}
              {tab === 'entities' && isMaster && (
                <CreatureRoster
                  campaignId={id}
                  scope={scope}
                  onImported={() => load(true)}
                  rows={otherEntities}
                  models={models.data}
                  busy={busy}
                  run={run}
                  insert={async row =>
                    (await result(supabase.from('campaign_characters').insert(row).select('id').single())).id
                  }
                  onDuplicate={duplicateEntity}
                  onDelete={deleteEntity}
                  renderSecret={e => (
                    <EntitySecret key={scope + ':' + e.id} scope={scope} campaignId={id} entityId={e.id} />
                  )}
                />
              )}
              {tab === 'creations' &&
                isMaster &&
                section(
                  'Homebrew da campanha',
                  <>
                    <p className="hint">
                      Modelos, pedidos de compartilhamento e conteúdo autorizado são administrados no Homebrew.
                    </p>
                    <div className="campaign-homebrew-actions">
                      <Link className="btn btn-accent" to="/homebrew">
                        Abrir Homebrew
                      </Link>
                      <Link className="btn btn-outline" to={`/homebrew?importar=${id}`}>
                        Importar JSON
                      </Link>
                      <HomebrewImportLinks />
                    </div>
                    {models.data?.length ? (
                      <div className="entity-list">
                        {models.data.map(c => (
                          <div className="entity-row" key={c.id}>
                            <div className="entity-info">
                              <strong>{c.name ?? c.document?.name ?? 'Criação'}</strong>
                              <div className="entity-sub">{CREATION_TYPES[c.type] ?? c.type ?? 'Criação'}</div>
                            </div>
                            <Link className="btn btn-outline" to={`/homebrew/${c.id}`}>
                              Abrir
                            </Link>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="panel-placeholder">Nada no Homebrew desta campanha.</p>
                    )}
                  </>
                )}
              {tab === 'history' &&
                section(
                  'Histórico da campanha',
                  <CampaignHistory
                    events={events.data ?? []}
                    actions={actions.data ?? []}
                    rolls={rolls}
                    entities={entities}
                  />
                )}
              {tab === 'settings' && isMaster && (
                <div className="center-settings-grid">
                  {section('Capa da campanha', <Cover key={id} campaignId={id} campaign={campaign} master />)}
                  {section(
                    'Dados da campanha',
                    edit && (
                      <form
                        className="center-form"
                        onSubmit={e => {
                          e.preventDefault()
                          run(async () => {
                            const saved = await result(
                              supabase
                                .from('campaigns')
                                .update({
                                  name: edit.name.trim(),
                                  description: edit.description,
                                  rule_pack: edit.rule_pack,
                                  status: edit.status,
                                })
                                .eq('id', id)
                                .eq('revision', edit.revision)
                                .select('id')
                                .maybeSingle()
                            )
                            if (!saved)
                              throw new Error('Campanha alterada por outra sessão. Recarregue antes de salvar.')
                          }, 'Campanha salva.').then(ok => {
                            if (ok) setEdit(d => ({...d, revision: d.revision + 1}))
                          })
                        }}
                      >
                        {field('Nome', edit.name, v => setEdit({...edit, name: v}), {required: true, maxLength: 90})}
                        {textArea('Descrição', edit.description, v => setEdit({...edit, description: v}), {
                          rows: 3,
                          maxLength: 1000,
                        })}
                        <div className="form-grid">
                          <label>
                            Regras
                            <select
                              className="form-select"
                              value={edit.rule_pack}
                              onChange={e => setEdit({...edit, rule_pack: e.target.value})}
                            >
                              <option value="base">Ordem Paranormal (base)</option>
                              <option value="base_survival">Base + Sobrevivendo ao Horror</option>
                            </select>
                          </label>
                          <label>
                            Estado
                            <select
                              className="form-select"
                              value={edit.status}
                              onChange={e => setEdit({...edit, status: e.target.value})}
                            >
                              <option value="preparing">Em preparação</option>
                              <option value="active">Em andamento</option>
                              <option value="archived">Arquivada</option>
                            </select>
                          </label>
                        </div>
                        <button className="btn btn-accent" disabled={busy}>
                          Salvar
                        </button>
                      </form>
                    )
                  )}
                  {section(
                    'Anotações privadas',
                    <>
                      <textarea
                        className="form-control"
                        rows={8}
                        maxLength={20000}
                        value={note}
                        onChange={e => setNote(e.target.value)}
                        aria-label="Anotações privadas"
                      />
                      <button
                        className="btn btn-outline"
                        disabled={busy || !secret.isSuccess}
                        onClick={() =>
                          run(
                            () => saveSecret({key: 'campaign_id', id}, note, noteRevision),
                            'Anotações salvas.',
                            'note'
                          ).then(ok => {
                            if (ok) setNoteRevision(r => (r == null ? 1 : r + 1))
                          })
                        }
                      >
                        Salvar anotações
                      </button>
                    </>
                  )}
                  {section(
                    'Exclusão',
                    <>
                      <p className="hint">
                        Os personagens dos jogadores serão preservados como novas fichas pessoais no estado atual. Todos
                        os dados exclusivos da campanha serão removidos.
                      </p>
                      <Link className="btn btn-danger-outline" to={`/campanhas/${id}/excluir`}>
                        Excluir campanha definitivamente
                      </Link>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </Frame>
  )
}

function EmbeddedFrame({children}) {
  return <div className="center-embedded">{children}</div>
}

/* Menu da Central: lateral agrupado no computador, seletor de seção no celular. */
function CenterNav({tabs, active, onChange}) {
  const byKey = Object.fromEntries(tabs.map(entry => [entry[0], entry]))
  const groups = masterGroups
    .map(([label, keys]) => [label, keys.filter(key => byKey[key])])
    .filter(([, keys]) => keys.length)
  return (
    <>
      <nav className="center-rail" aria-label="Seções da Central">
        {groups.map(([label, keys]) => (
          <div className="center-rail-group" key={label}>
            <span className="center-rail-label">{label}</span>
            {keys.map(key => {
              const [, name, Icon] = byKey[key],
                index = tabs.indexOf(byKey[key])
              return (
                <button
                  type="button"
                  key={key}
                  className={active === key ? 'active' : ''}
                  aria-current={active === key ? 'page' : undefined}
                  aria-keyshortcuts={'Alt+' + (index + 1)}
                  title={name + ' (Alt + ' + (index + 1) + ')'}
                  onClick={() => onChange(key)}
                >
                  <Icon size={16} aria-hidden="true" />
                  <span>{name}</span>
                </button>
              )
            })}
          </div>
        ))}
      </nav>
      <label className="center-section-picker">
        <span>Seção</span>
        <select className="form-select" value={active} onChange={event => onChange(event.target.value)}>
          {groups.map(([label, keys]) => (
            <optgroup label={label} key={label}>
              {keys.map(key => (
                <option value={key} key={key}>
                  {byKey[key][1]}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>
    </>
  )
}

function MasterDashboard({
  campaignId,
  scenes,
  members,
  sheets,
  creatures,
  busy,
  archived,
  embedded,
  onTab,
  onInvite,
  onNpc,
  onMural,
}) {
  const {user} = useAuth()
  const active = scenes?.find(scene => scene.status === 'active')
  const covers = usePrivateAssets(supabase, user?.id, [active?.cover_asset_id].filter(Boolean))
  const link = (key, label, Icon, value) => (
    <button type="button" className="center-dash-link" onClick={() => onTab(key)}>
      <Icon size={16} aria-hidden="true" />
      <span>{label}</span>
      {value != null && <b>{value}</b>}
      <span aria-hidden="true" className="center-dash-chevron">
        ›
      </span>
    </button>
  )
  return (
    <section className="center-dash" aria-label="Visão geral da sessão">
      <article className="center-dash-scene" data-empty={!active}>
        {active?.cover_asset_id && (
          <PrivateImage
            asset={covers[active.cover_asset_id]}
            mediaScope={campaignMediaScope(campaignId, 'scene:' + active.id)}
            variant="cover"
            className="center-dash-scene-art"
            alt=""
          />
        )}
        <div className="center-dash-scene-text">
          <span className="center-dash-label">{active ? 'Cena ativa' : 'Sem cena ativa'}</span>
          <h2>{active ? active.name : scenes ? 'Nenhuma cena na mesa' : 'Carregando…'}</h2>
          <p>
            {active
              ? active.map_asset_id
                ? 'Os jogadores estão vendo esta cena no Tabletop.'
                : 'Os jogadores veem esta cena, ainda sem mapa.'
              : 'Os jogadores não veem mapa agora. Prepare e ative uma cena em Cenas.'}
          </p>
          <div className="center-dash-actions">
            {active && !embedded && (
              <Link className="btn btn-accent" to={`/campanhas/${campaignId}/tabletop`}>
                <MapIcon size={15} /> Abrir tabletop
              </Link>
            )}
            <button
              type="button"
              className={active ? 'btn btn-outline' : 'btn btn-accent'}
              onClick={() => onTab('scenes')}
            >
              <Clapperboard size={15} /> {active ? 'Trocar cena' : 'Escolher cena'}
            </button>
            {!active && !embedded && (
              <Link className="btn btn-outline" to={`/campanhas/${campaignId}/tabletop`}>
                <MapIcon size={15} /> Abrir tabletop
              </Link>
            )}
          </div>
          <small className="center-dash-note">
            Preparar uma cena não muda o que os jogadores veem. Só “Ativar” na seção Cenas publica a troca.
          </small>
        </div>
      </article>
      <div className="center-dash-groups">
        <div className="center-dash-group">
          <span className="center-dash-label">Preparar sessão</span>
          {link('scenes', 'Organizar cenas', Clapperboard, scenes ? scenes.length : '…')}
          {link('combat', 'Planejar combate', Swords)}
          {link('characters', 'Revisar fichas', UsersRound, sheets)}
          {link('entities', 'Criaturas', Skull, creatures)}
        </div>
        {muralEnabled && (
          <div className="center-dash-group">
            <span className="center-dash-label">Investigação</span>
            <button type="button" className="center-dash-link" onClick={onMural}>
              <Waypoints size={16} aria-hidden="true" />
              <span>Abrir mural</span>
              <span aria-hidden="true" className="center-dash-chevron">
                ›
              </span>
            </button>
            {link('mural', 'Analisar documentos', BookOpen)}
            {link('mural', 'Gerenciar visibilidade', Settings2)}
          </div>
        )}
        <div className="center-dash-group">
          <span className="center-dash-label">Mesa e jogadores</span>
          <button
            type="button"
            className="center-dash-link"
            onClick={() => document.getElementById('center-participants')?.scrollIntoView({behavior: 'smooth'})}
          >
            <UserPlus size={16} aria-hidden="true" />
            <span>Participantes</span>
            <b>{members}</b>
            <span aria-hidden="true" className="center-dash-chevron">
              ›
            </span>
          </button>
          <div className="center-dash-quick" aria-label="Atalhos">
            <button type="button" disabled={busy || archived} onClick={onInvite}>
              <Plus size={14} /> Gerar convite
            </button>
            <button type="button" onClick={onNpc}>
              <UsersRound size={14} /> Criar NPC
            </button>
            <button type="button" onClick={() => onTab('entities')}>
              <Skull size={14} /> Nova criatura
            </button>
            <button type="button" onClick={() => onTab('settings')}>
              <Settings2 size={14} /> Anotações privadas
            </button>
          </div>
        </div>
      </div>
    </section>
  )
}

function SessionRow({row, master, busy, run, save, saveSecret, secret}) {
  const [draft, setDraft] = useState(row),
    [privateNote, setPrivateNote] = useState(secret?.notes ?? ''),
    [noteRevision, setNoteRevision] = useState(secret?.revision ?? null)
  return (
    <details className="center-detail">
      <summary>
        {row.session_number}. {row.title} · {statusLabel[row.status]}
      </summary>
      {master ? (
        <>
          <div className="center-form">
            {field('Título', draft.title, v => setDraft({...draft, title: v}), {maxLength: 120})}
            {textArea('Resumo compartilhável', draft.shared_summary, v => setDraft({...draft, shared_summary: v}), {
              rows: 3,
              maxLength: 10000,
            })}
            <label className="center-check">
              <input
                type="checkbox"
                checked={draft.shared}
                onChange={e => setDraft({...draft, shared: e.target.checked})}
              />{' '}
              Compartilhar quando concluída
            </label>
            <button
              className="btn btn-outline"
              disabled={busy}
              onClick={() =>
                run(
                  () =>
                    save('campaign_sessions', draft, {
                      title: draft.title.trim(),
                      shared_summary: draft.shared_summary,
                      shared: draft.shared,
                    }),
                  'Sessão salva.'
                ).then(ok => {
                  if (ok) setDraft(d => ({...d, revision: d.revision + 1}))
                })
              }
            >
              Salvar sessão
            </button>
            {textArea('Notas privadas', privateNote, setPrivateNote, {rows: 3, maxLength: 20000})}
            <button
              className="btn btn-outline"
              disabled={busy || !secret.isSuccess}
              onClick={() =>
                run(
                  () => saveSecret({key: 'session_id', id: row.id}, privateNote, noteRevision),
                  'Nota privada salva.'
                ).then(ok => {
                  if (ok) setNoteRevision(r => (r == null ? 1 : r + 1))
                })
              }
            >
              Salvar nota
            </button>
          </div>
          <div className="btn-row center-actions">
            {row.status === 'planned' && (
              <button
                className="btn btn-accent"
                disabled={busy}
                onClick={() =>
                  run(
                    () =>
                      result(
                        supabase.rpc('set_campaign_session_status', {
                          p_session: row.id,
                          p_status: 'active',
                          p_revision: row.revision,
                          p_command: crypto.randomUUID(),
                        })
                      ),
                    'Sessão iniciada.'
                  )
                }
              >
                Iniciar
              </button>
            )}
            {row.status === 'active' && (
              <button
                className="btn btn-accent"
                disabled={busy}
                onClick={() =>
                  run(
                    () =>
                      result(
                        supabase.rpc('set_campaign_session_status', {
                          p_session: row.id,
                          p_status: 'completed',
                          p_revision: row.revision,
                          p_command: crypto.randomUUID(),
                        })
                      ),
                    'Sessão concluída.'
                  )
                }
              >
                Concluir
              </button>
            )}
          </div>
        </>
      ) : (
        <p>{row.shared_summary || 'Sem resumo publicado.'}</p>
      )}
    </details>
  )
}
function ClueRow({row, members, busy, run, save, reveal}) {
  const commandRef = useRef(crypto.randomUUID()),
    [draft, setDraft] = useState(row),
    [recipient, setRecipient] = useState('')
  return (
    <details className="center-detail">
      <summary>
        {row.title} · {statusLabel[row.status]}
      </summary>
      <div className="center-form">
        {field('Título', draft.title, v => setDraft({...draft, title: v}), {maxLength: 120})}
        {textArea('Texto revelado', draft.description, v => setDraft({...draft, description: v}), {
          rows: 3,
          maxLength: 10000,
        })}
        {field('Origem reservada', draft.source_note, v => setDraft({...draft, source_note: v}), {maxLength: 2000})}
        <button
          className="btn btn-outline"
          disabled={busy}
          onClick={() =>
            run(
              () =>
                save('campaign_clues', draft, {
                  title: draft.title.trim(),
                  description: draft.description,
                  source_note: draft.source_note,
                }),
              'Pista salva.'
            ).then(ok => {
              if (ok) setDraft(d => ({...d, revision: d.revision + 1}))
            })
          }
        >
          Salvar pista
        </button>
        <ClueAttachment row={row} busy={busy} run={run} save={save} />
        <label>
          Revelar para
          <select className="form-select" value={recipient} onChange={e => setRecipient(e.target.value)}>
            <option value="">Toda a campanha</option>
            {members.map(m => (
              <option key={m.user_id} value={m.user_id}>
                {m.display_name}
              </option>
            ))}
          </select>
        </label>
        <button
          className="btn btn-accent"
          disabled={busy || row.status === 'archived'}
          onClick={() => {
            if (
              window.confirm(
                `Revelar a pista “${row.title}” ${recipient ? 'ao participante escolhido' : 'a toda a campanha'}?`
              )
            )
              run(() => reveal(recipient, commandRef.current), 'Pista revelada com snapshot registrado.').then(ok => {
                if (ok) commandRef.current = crypto.randomUUID()
              })
          }}
        >
          Revelar pista
        </button>
      </div>
    </details>
  )
}
function ClueAttachment({row, busy, run, save}) {
  async function upload(prepared) {
    const {blob} = prepared
    const ok = await run(async () => {
      const asset = await result(
        supabase
          .from('media_assets')
          .insert({
            campaign_id: row.campaign_id,
            slot: 'image',
            mime_type: blob.type,
            byte_size: blob.size,
            visibility: 'private',
          })
          .select('*')
          .single()
      )
      try {
        await uploadPrivateAsset(supabase, asset, prepared)
      } catch {
        throw new Error('Envio não confirmado. A reserva da imagem foi preservada para conferência.')
      }
      await save('campaign_clues', row, {media_asset_id: asset.id})
    }, 'Imagem privada anexada à pista.')
    if (!ok) throw new Error('A imagem não foi anexada. Confira o erro na página.')
  }
  return (
    <div>
      {row.media_asset_id && <ClueImage assetId={row.media_asset_id} campaignId={row.campaign_id} />}
      <ImageUploadEditor
        profile="clue"
        label={row.media_asset_id ? 'Trocar imagem' : 'Anexar imagem'}
        disabled={busy}
        onConfirm={upload}
      />
    </div>
  )
}
function ClueImage({assetId, campaignId}) {
  const {user} = useAuth(),
    [asset, setAsset] = useState(null)
  useEffect(() => {
    let alive = true
    void assetsById(supabase, user.id, [assetId], {thumbnail: false})
      .then(rows => {
        if (alive) setAsset(rows[assetId])
      })
      .catch(() => {
        if (alive) setAsset(null)
      })
    return () => {
      alive = false
    }
  }, [assetId, user.id])
  return (
    <PrivateImage
      asset={asset?.id === assetId ? asset : null}
      mediaScope={'campaign:' + campaignId + ':clue:' + assetId}
      className="center-clue-image"
      loading="lazy"
      alt="Imagem da pista revelada"
    />
  )
}
function EntitySecret({scope, campaignId, entityId}) {
  const [requested, setRequested] = useState(false)
  return (
    <details
      className="center-entity-secret"
      onToggle={event => {
        if (event.currentTarget.open) setRequested(true)
      }}
    >
      <summary>Segredo do mestre</summary>
      {requested && <EntitySecretLoader scope={scope} campaignId={campaignId} entityId={entityId} />}
    </details>
  )
}

function EntitySecretLoader({scope, campaignId, entityId}) {
  const query = useQuery({...entitySecretQuery(supabase, scope, campaignId, entityId), refetchOnReconnect: false})
  if (!query.isFetchedAfterMount) return <small role="status">Carregando segredo…</small>
  if (query.isError) return <small role="alert">{errorMessage(query.error)}</small>
  if (!query.isSuccess) return null
  return <EntitySecretEditor entityId={entityId} initial={query.data} />
}

function EntitySecretEditor({entityId, initial}) {
  const [row, setRow] = useState(initial),
    [notes, setNotes] = useState(initial?.notes ?? ''),
    [busy, setBusy] = useState(false)
  const [error, setError] = useState(''),
    [notice, setNotice] = useState('')
  async function save() {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const saved = row
        ? await result(
            supabase
              .from('entity_secrets')
              .update({notes})
              .eq('id', row.id)
              .eq('revision', row.revision)
              .select(entitySecretFields)
              .maybeSingle()
          )
        : await result(
            supabase
              .from('entity_secrets')
              .insert({campaign_character_id: entityId, notes})
              .select(entitySecretFields)
              .single()
          )
      if (!saved) throw new Error('Segredo alterado em outra sessão. Recarregue antes de salvar.')
      setRow(saved)
      setNotice('Segredo confirmado pelo banco.')
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <textarea
        className="form-control"
        rows={3}
        maxLength={20000}
        value={notes}
        onChange={e => setNotes(e.target.value)}
        aria-label="Informação privada da entidade"
      />
      <button className="btn btn-outline" disabled={busy || Boolean(error)} onClick={save}>
        Salvar segredo
      </button>
      {error && <small role="alert">{error}</small>}
      {notice && <small role="status">{notice}</small>}
    </>
  )
}
function CampaignHistory({events, actions, rolls, entities}) {
  const [filter, setFilter] = useState('all'),
    [page, setPage] = useState(0),
    all = [
      ...events.map(e => ({
        id: `event-${e.id}`,
        type: 'event',
        at: e.created_at,
        title: e.event_type.replaceAll('_', ' '),
        detail: e.payload?.title ?? e.payload?.value ?? '',
      })),
      ...actions.map(a => ({
        id: `action-${a.id}`,
        type: 'action',
        at: a.created_at,
        title: `${entities.find(e => e.id === a.campaign_character_id)?.name ?? 'Ficha'} · ${a.resource_key.toUpperCase()}`,
        detail: `${a.before_value} → ${a.after_value}${a.reason ? ` · ${a.reason}` : ''}`,
      })),
      ...rolls.map(r => ({
        id: `roll-${r.id}`,
        type: 'roll',
        at: r.created_at,
        title: `Rolagem · ${r.name}`,
        detail: `Total ${r.result?.total ?? '—'}${r.visibility === 'master' ? ' · oculta' : ''}`,
      })),
    ]
      .filter(x => filter === 'all' || x.type === filter)
      .sort((a, b) => new Date(b.at) - new Date(a.at))
  return (
    <>
      <label>
        Filtrar
        <select
          className="form-select center-select"
          value={filter}
          onChange={e => {
            setFilter(e.target.value)
            setPage(0)
          }}
        >
          <option value="all">Todos</option>
          <option value="event">Eventos</option>
          <option value="action">Recursos</option>
          <option value="roll">Rolagens</option>
        </select>
      </label>
      {all.length ? (
        <>
          <div className="entity-list">
            {all.slice(page * 20, page * 20 + 20).map(e => (
              <div className="entity-row" key={e.id}>
                <div className="entity-info">
                  <strong>{e.title}</strong>
                  <div className="entity-sub">
                    {shortDate(e.at)} · {e.detail}
                  </div>
                </div>
              </div>
            ))}
          </div>
          <div className="btn-row center-actions">
            <button className="btn btn-outline" disabled={page === 0} onClick={() => setPage(p => p - 1)}>
              Anterior
            </button>
            <span>Página {page + 1}</span>
            <button
              className="btn btn-outline"
              disabled={(page + 1) * 20 >= all.length}
              onClick={() => setPage(p => p + 1)}
            >
              Próxima
            </button>
          </div>
        </>
      ) : (
        <p className="panel-placeholder">Nenhum registro disponível.</p>
      )}
    </>
  )
}
