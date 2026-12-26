import {lazy, Suspense, useCallback, useEffect, useId, useMemo, useRef, useState} from 'react'
import {flushSync} from 'react-dom'
import {Link} from 'react-router-dom'
import {
  ArrowLeft,
  Backpack,
  BookOpen,
  Dices,
  HeartPulse,
  IdCard,
  ListChecks,
  MoreHorizontal,
  RectangleHorizontal,
  ScanFace,
  ScrollText,
  Sparkles,
  Swords,
  TrendingUp,
} from 'lucide-react'
import {adaptSheet, prepareSheetSave} from '../../domain/character-sheet'
import {createCharacterRepository} from '../../lib/character-repository'
import {IdentityPanel, AttributePanel} from './IdentityPanel'
import ResourceTracker from './ResourceTracker'
import CharacterTokenTab from './CharacterTokenTab.jsx'
import {useAuth} from '../../context/AuthContext.jsx'
import SkillsTable from './SkillsTable'
import CharacterPortrait from './CharacterPortrait'
import ContentPanel from './ContentPanel'
import {ConditionsPanel, DescriptionPanel, ProgressionPanel} from './DetailPanels'
import CombatPanel from './CombatPanel.jsx'
import DefensePanel from './DefensePanel.jsx'
import {sheetAffinityTheme, sheetClassTheme} from './sheet-theme.js'
import {sheetDiceTheme} from '../dice-tray/dice-colors.js'
import {transitionEffectState} from '../../domain/effects/engine.js'
import DicePanel from './DicePanel.jsx'
import {RollToast} from './RollFeedback.jsx'
import {Spinner} from '../UI.jsx'
import PassiveCompatibilityModal from './PassiveCompatibilityModal.jsx'
import {passiveCompatibilityIssues, setCompatibilityDecision} from '../../domain/rules/passive-compatibility.js'
import {
  cacheKey,
  currentQueryIdentity,
  dropCampaignAccess,
  fetchCached,
  queryClient,
  setRevisionedRow,
} from '../../lib/query-cache.js'
import useSessionSheetWriter from './useSessionSheetWriter.js'
import {canAddSheetToken, tokenGallery} from '../../domain/rules/character-token.js'
import {calculationSignature} from '../../domain/rules/calculation-signature.js'
import {beginRollTrace} from '../../lib/roll-latency.js'
import {recordRollInOpenHistories} from '../../lib/roll-history.js'
import {useDiceVisibility} from '../../lib/use-dice-visibility.js'
import EquipmentCustomization from './EquipmentCustomization.jsx'
import useSheetDice from './useSheetDice.js'
import {catalogQuery} from '../../lib/mesa-queries.js'
import useSheetLayout from './layout/useSheetLayout.js'
import SheetLayoutView, {LayoutSurface} from './layout/SheetLayoutView.jsx'
import useWideSheet from './useWideSheet.js'
import WideSheet from './WideSheet.jsx'
import LayoutTrigger, {LayoutNotices} from './layout/LayoutTrigger.jsx'
import './character-sheet.css'
import './sheet-redesign.css'
import './sheet-navigation.css'
import '../../brand/screens/sheet.css'
const LayoutGallery = lazy(() => import('./layout/LayoutGallery.jsx'))
const LayoutEditor = lazy(() => import('./layout/LayoutEditor.jsx'))
const TABS = [
  ['combat', 'Combate', Swords],
  ['abilities', 'Habilidades', Sparkles],
  ['rituals', 'Rituais', BookOpen],
  ['inventory', 'Inventário', Backpack],
  ['dice', 'Dados', Dices],
  ['description', 'Descrição', ScrollText],
  ['progression', 'Evolução', TrendingUp],
  ['tokens', 'Tokens', ScanFace],
]
// No celular deitado não há coluna de perícias: ela, os recursos completos e a identidade viram abas.
const WIDE_TABS = [
  ['skills', 'Perícias', ListChecks],
  TABS[0],
  ['state', 'Estado', HeartPulse],
  ...TABS.slice(1, 5),
  ['person', 'Personagem', IdCard],
  ...TABS.slice(5),
]

function SheetTabs({id, active, onChange, tabs = TABS, named = false}) {
  const strip = useRef(null)
  // Faixa com rolagem local: a aba ativa sempre fica visível, sem mexer na rolagem da página.
  useEffect(() => {
    const row = strip.current,
      button = row?.querySelector('[aria-selected="true"]')
    if (!row || !button || row.scrollWidth <= row.clientWidth) return
    const box = row.getBoundingClientRect(),
      tab = button.getBoundingClientRect()
    if (tab.left < box.left) row.scrollLeft -= box.left - tab.left + 16
    else if (tab.right > box.right) row.scrollLeft += tab.right - box.right + 16
  }, [active])
  function navigate(event, index) {
    const last = tabs.length - 1
    const moves = {ArrowRight: (index + 1) % tabs.length, ArrowLeft: (index + last) % tabs.length, Home: 0, End: last}
    if (!Object.hasOwn(moves, event.key)) return
    event.preventDefault()
    const next = moves[event.key]
    onChange(tabs[next][0])
    event.currentTarget.parentElement.children[next].focus()
  }
  return (
    <div className="sheet-tabs" role="tablist" ref={strip} aria-label="Conteúdo da ficha">
      {tabs.map(([key, label, Icon], index) => (
        <button
          type="button"
          role="tab"
          id={`${id}-tab-${key}`}
          aria-controls={`${id}-panel-${key}`}
          aria-selected={active === key}
          tabIndex={active === key ? 0 : -1}
          key={key}
          aria-label={label}
          title={label}
          onClick={() => onChange(key)}
          onKeyDown={event => navigate(event, index)}
        >
          <Icon size={18} strokeWidth={1.7} aria-hidden="true" />
          {named && <span>{label}</span>}
        </button>
      ))}
    </div>
  )
}
function makeDraft(row) {
  const adapted = adaptSheet(row.sheet_data)
  return {
    ...adapted,
    draft: adapted.sheet ? {name: row.name, concept: row.concept ?? row.notes ?? '', sheet_data: adapted.sheet} : null,
  }
}
export default function CharacterSheet({
  row,
  table,
  client,
  editable,
  canAct = editable,
  onReload,
  onDeleted,
  backTo,
  onBack,
  campaignId,
  campaignMaster = false,
  equipmentMaster = campaignMaster,
  compactSection,
  layoutContext,
}) {
  const user = useAuth()?.user
  const tabsId = useId()
  const wide = useWideSheet(user?.id)
  const initial = makeDraft(row),
    [error, setError] = useState(''),
    [chosenTab, setTab] = useState('combat'),
    [diceOpen, setDiceOpen] = useState(false),
    [rollNotice, setRollNotice] = useState(null)
  // Aba que só existe no modo horizontal não deixa a ficha em pé sem conteúdo.
  const tab = wide.active || TABS.some(([key]) => key === chosenTab) ? chosenTab : 'combat'
  const [instances, setInstances] = useState([])
  const [equipmentId, setEquipmentId] = useState(null),
    [equipmentRituals, setEquipmentRituals] = useState([]),
    [equipmentCost, setEquipmentCost] = useState(0),
    [equipmentAttack, setEquipmentAttack] = useState(null)
  const equipmentLock = useRef(false),
    equipmentCommands = useRef(new Map())
  const [attributeRolling, setAttributeRolling] = useState('')
  const attributeLock = useRef(false),
    attributeCommands = useRef(new Map())
  const [ritualRolling, setRitualRolling] = useState(false)
  const ritualLock = useRef(false),
    ritualCommand = useRef(null)
  // Every roll the master makes in a campaign is hidden from the players.
  const [rollVisibility] = useDiceVisibility(client, campaignId, campaignMaster)
  const ritualVisibility = rollVisibility
  const [instancesLoaded, setInstancesLoaded] = useState(false),
    [compatibilityOpen, setCompatibilityOpen] = useState(true),
    [inventoryRefresh, setInventoryRefresh] = useState(0)
  const current = useRef(initial.draft),
    lock = useRef(false),
    tokenLock = useRef(false),
    legacyConfirmed = useRef(false),
    rollSequence = useRef(0)
  const cacheScopeRef = useRef(currentQueryIdentity())
  const target = table === 'characters' ? {character_id: row.id} : {campaign_character_id: row.id}
  // Só a apresentação muda com o layout; dados, ações e rolagens continuam todos aqui.
  const layout = useSheetLayout({client, target, context: compactSection ? undefined : layoutContext})
  const customized = layout.draft?.layout ?? layout.active.layout
  const [blockFocus, setBlockFocus] = useState(null)
  const [writer, view] = useSessionSheetWriter([table, row.id], {
    row,
    draft: initial.draft,
    prepare: (snapshot, prior) => {
      const prepared = prepareSheetSave(snapshot, prior)
      return {
        name: prepared.name,
        sheet_data: prepared.sheet_data,
        [table === 'characters' ? 'concept' : 'notes']: prepared.concept,
      }
    },
    save: (prior, payload) => createCharacterRepository(client).save(table, prior, payload),
    load: () => createCharacterRepository(client).load(table, row.id),
    act: async op => {
      const {
        data,
        error: callError,
        response,
      } = await client.functions.invoke('game-action', {
        body: {command_id: op.command_id, ...target, resource: op.key, delta: op.delta, reason: op.reason},
      })
      if (callError) {
        // Mostra o motivo enviado pelo servidor, não o genérico "non-2xx".
        const payload = await (response ?? callError.context)?.json?.().catch(() => null)
        throw new Error(payload?.error ?? callError.message)
      }
      return data
    },
    adapt: saved => {
      const next = makeDraft(saved).draft
      if (!next) throw new Error('A ficha salva não pôde ser reaberta.')
      return next
    },
    onSaved: saved => {
      const snapshot = {base: saved}
      const scope = cacheScopeRef.current
      if (scope && scope === currentQueryIdentity()) {
        setRevisionedRow(cacheKey.sheet(scope, table, row.id), snapshot.base)
        if (table === 'characters')
          queryClient.setQueryData(cacheKey.library(scope, 'jogador'), old =>
            old
              ? {
                  ...old,
                  characters: old.characters.map(item =>
                    item.id === row.id && Number(snapshot.base.revision) >= Number(item.revision) ? snapshot.base : item
                  ),
                }
              : undefined
          )
        if (campaignId)
          queryClient.setQueryData(cacheKey.campaignPart(scope, campaignId, 'entities'), old =>
            old?.map(item =>
              item.id === (row.linkId ?? row.id) && Number(snapshot.base.revision) >= Number(item.revision)
                ? {
                    ...item,
                    name: snapshot.base.name,
                    sheet_data: snapshot.base.sheet_data,
                    revision: snapshot.base.revision,
                  }
                : item
            )
          )
      }
    },
  })
  const {base, draft, dirty, queue, busy, conflict} = view
  current.current = draft
  const resourceBusy = queue.length > 0
  const calculationKey = useMemo(
    () => calculationSignature(draft?.sheet_data, instances),
    [draft?.sheet_data, instances]
  )
  const saveInstance = async (prior, payload) =>
    writer.runExternal(async () => {
      const repository = createCharacterRepository(client)
      const saved = await repository.save('content_instances', prior, payload)
      // Content changes can advance the sheet revision through a database trigger.
      if (!writer.closed) {
        try {
          writer.rebase(await repository.load(table, row.id))
        } catch {
          writer.requireRefresh()
        }
      }
      return saved
    })
  function acceptInstance(saved) {
    setInstances(entries =>
      entries.map(entry => (entry.id === saved.id && entry.revision < saved.revision ? saved : entry))
    )
  }
  const equipment = instances.find(instance => instance.id === equipmentId)
  const sheetTarget = {...target, campaign_id: campaignId ?? undefined}
  async function invokeEquipment(name, body) {
    const {data, error, response} = await client.functions.invoke(name, {body})
    if (error) {
      const payload = await (response ?? error.context)?.json?.().catch(() => null)
      const failure = new Error(payload?.error ?? error.message)
      failure.status = (response ?? error.context)?.status
      throw failure
    }
    return data
  }
  async function equipmentWrite(work, cost = 0) {
    if (equipmentLock.current) throw Error('Já há uma ação de equipamento em andamento.')
    equipmentLock.current = true
    let release
    try {
      await writer.flush()
      release = writer.pause()
      setEquipmentCost(cost)
      return await work()
    } finally {
      setEquipmentCost(0)
      release?.()
      equipmentLock.current = false
    }
  }
  const sheetDice = useSheetDice({
    sheet: {data: draft?.sheet_data, instances, name: draft?.name},
    target,
    campaignId,
    master: campaignMaster,
    visibility: rollVisibility,
    writer,
    // O painel compacto do mestre continua rolando direto.
    enabled: !compactSection,
    refresh: () => refreshInstances(true),
    equipment: {
      // Trava a gravação da ficha enquanto o ataque pago está no servidor; ao terminar, traz os PE confirmados.
      async begin(cost) {
        if (equipmentLock.current) throw Error('Já há uma ação de equipamento em andamento.')
        equipmentLock.current = true
        let release
        const end = () => {
          setEquipmentCost(0)
          release?.()
          equipmentLock.current = false
        }
        try {
          await writer.flush()
          release = writer.pause()
          setEquipmentCost(cost)
        } catch (cause) {
          end()
          throw cause
        }
        return async () => {
          try {
            writer.rebase(await writer.load())
          } catch {
            setError('Atualize a ficha para conferir os PE.')
          } finally {
            end()
          }
        }
      },
    },
  })
  const prepareRoll = sheetDice
    ? (kind, spec) => {
        const refused = sheetDice.prepare(kind, spec)
        if (refused) handleRoll({error: refused})
      }
    : undefined
  function openEquipment(instanceId) {
    const instance = instances.find(candidate => candidate.id === instanceId)
    if (!instance || !editable) return
    setEquipmentId(instanceId)
  }
  const loadEquipmentRituals = useCallback(
    () =>
      fetchCached(catalogQuery(client, currentQueryIdentity(), 'official_rituals')).then(rituals =>
        setEquipmentRituals(rituals ?? [])
      ),
    [client]
  )
  async function patchEquipment(result) {
    const saved = result?.instance
    if (!saved || !Number.isSafeInteger(Number(result.revision)))
      throw Error('Alteração de equipamento não confirmada.')
    createCharacterRepository(client).acceptInstance(saved)
    setInstances(current =>
      current.map(instance =>
        instance.id === saved.id && Number(instance.revision) <= Number(saved.revision) ? saved : instance
      )
    )
    const revision = Number(result.revision)
    if (revision === Number(writer.base.revision) + 1) writer.rebase({...writer.base, revision})
    else if (revision > Number(writer.base.revision)) writer.rebase(await writer.load())
  }
  async function saveEquipment(instance, configuration, revision) {
    return equipmentWrite(async () =>
      patchEquipment(
        await invokeEquipment('game-action', {
          type: 'equipment_save',
          ...sheetTarget,
          instance_id: instance.id,
          revision,
          configuration,
        })
      )
    )
  }
  async function activateEquipment(instance, effect, extra = {}) {
    const request = {type: 'equipment_action', ...sheetTarget, instance_id: instance.id, action: effect.id, ...extra}
    const key = JSON.stringify(request)
    const command = equipmentCommands.current.get(key) ?? crypto.randomUUID()
    equipmentCommands.current.set(key, command)
    const selectedRitual = equipmentRituals.find(
      ritual => ritual.id === (extra.ritual_id ?? effect.application?.ritual)
    )
    const cost = effect.id.endsWith(':end')
      ? 0
      : effect.id.endsWith(':maintain')
        ? effect.maintenancePE
        : typeof effect.pe === 'number'
          ? effect.pe
          : (extra.ritual_cost ?? selectedRitual?.data?.custo_pe_base ?? 0)
    try {
      return await equipmentWrite(async () => {
        const data = await invokeEquipment('game-action', {...request, command_id: command})
        equipmentCommands.current.delete(key)
        if (data?.instance) {
          if (data.cost > 0) writer.rebase(await writer.load())
          await patchEquipment(data)
        } else if (data?.pe) {
          const operations = [data.pe, data.pv].filter(Boolean)
          const last = operations.at(-1),
            previous = writer.base
          const revision = Number(last.resulting_revision)
          if (revision > Number(previous.revision)) {
            const resources = {...previous.sheet_data.resources}
            if (
              operations.every(
                (operation, index) =>
                  Number(operation.resulting_revision) === Number(previous.revision) + index + 1 &&
                  Number(operation.before_value) === resources[operation.resource_key]?.current
              )
            ) {
              for (const operation of operations)
                resources[operation.resource_key] = {
                  ...resources[operation.resource_key],
                  current: Number(operation.after_value),
                }
              writer.rebase({...previous, revision, sheet_data: {...previous.sheet_data, resources}})
            } else writer.rebase(await writer.load())
          }
        }
        return data
      }, cost)
    } catch (cause) {
      if (cause.status === 400 || cause.status === 403 || cause.status === 422) equipmentCommands.current.delete(key)
      throw cause
    }
  }
  async function paidEquipmentRoll(body, effect) {
    return equipmentWrite(async () => {
      const result = await invokeEquipment('dice-roll', body)
      setEquipmentCost(0)
      try {
        writer.rebase(await writer.load())
      } catch {
        setError('A rolagem foi confirmada. Atualize a ficha para conferir os PE.')
      }
      return result
    }, effect.pe)
  }
  async function rollEquipmentDice(expression, name, onResult) {
    if (equipmentLock.current) return
    if (prepareRoll) {
      prepareRoll('expression', {expression, name, onResult: roll => onResult?.(roll.result.total)})
      return
    }
    try {
      const result = await equipmentWrite(() =>
        invokeEquipment('dice-roll', {
          type: 'manual',
          command_id: crypto.randomUUID(),
          expression,
          visibility: campaignId && campaignMaster ? 'master' : 'personal',
          campaign_id: campaignId && campaignMaster ? campaignId : undefined,
        })
      )
      const total = result?.result?.total
      if (!Number.isFinite(total)) throw Error('Rolagem auxiliar não confirmada.')
      onResult?.(total)
      handleRoll({roll: {...result, result: {...result.result, name}}})
    } catch (cause) {
      handleRoll({error: cause.message})
    }
  }
  function handleRoll(event) {
    setRollNotice({...event, sequence: ++rollSequence.current, shownAt: Date.now()})
  }
  async function rollRitual(reference, ritual, version, formula) {
    if (!canAct || ritualLock.current) return
    if (prepareRoll) {
      prepareRoll('ritual', {reference, ritual, version, formula})
      return
    }
    ritualLock.current = true
    const body = {
      type: 'ritual',
      ...sheetTarget,
      visibility: ritualVisibility,
      ...reference,
      ritual_version: version.id,
      ritual_formula: formula,
    }
    const request = JSON.stringify(body)
    if (ritualCommand.current?.request !== request) ritualCommand.current = {request, id: crypto.randomUUID()}
    const scope = currentQueryIdentity(),
      commandId = ritualCommand.current.id,
      trace = beginRollTrace(commandId)
    flushSync(() => {
      setRitualRolling(true)
      handleRoll({pending: true, name: `${ritual.name} · ${version.name}`, type: 'ritual'})
    })
    trace.visual()
    try {
      if (writer.dirty) await writer.flush()
      trace.request()
      const {
        data,
        error: rollError,
        response,
      } = await client.functions.invoke('dice-roll', {body: {...body, command_id: commandId}})
      trace.confirmed(response)
      if (rollError) {
        const payload = await (response ?? rollError.context)?.json?.().catch(() => null)
        throw Error(payload?.error ?? rollError.message)
      }
      if (!data?.result) throw Error('Rolagem não confirmada. Consulte o histórico antes de repetir.')
      ritualCommand.current = null
      if (scope === currentQueryIdentity())
        flushSync(() => {
          recordRollInOpenHistories(client, scope, data)
          handleRoll({roll: data})
        })
      trace.rendered()
    } catch (cause) {
      if (scope === currentQueryIdentity()) handleRoll({error: cause.message})
    } finally {
      ritualLock.current = false
      setRitualRolling(false)
    }
  }
  async function rollAttribute(key, name) {
    if (attributeLock.current || !canAct) return
    if (prepareRoll) {
      prepareRoll('attribute', {key})
      return
    }
    attributeLock.current = true
    const visibility = rollVisibility
    const requestKey = `${key}:${visibility}`,
      commandId = attributeCommands.current.get(requestKey) ?? crypto.randomUUID()
    const trace = beginRollTrace(commandId)
    attributeCommands.current.set(requestKey, commandId)
    try {
      flushSync(() => {
        setAttributeRolling(key)
        handleRoll({pending: true, name: `teste puro de ${name}`})
      })
      trace.visual()
      if (writer.dirty) await writer.flush()
      trace.request()
      const {data, error, response} = await client.functions.invoke('dice-roll', {
        body: {
          command_id: commandId,
          type: 'attribute',
          attribute_id: key,
          ...target,
          campaign_id: campaignId ?? undefined,
          visibility,
        },
      })
      trace.confirmed(response)
      if (error) throw error
      if (!data?.result) throw Error('Resultado não confirmado.')
      attributeCommands.current.delete(requestKey)
      flushSync(() => handleRoll({roll: data}))
      trace.rendered()
    } catch (cause) {
      handleRoll({error: cause.message})
    } finally {
      attributeLock.current = false
      setAttributeRolling('')
    }
  }
  async function refreshInstances(fresh = false) {
    const [column, id] = Object.entries(target)[0]
    setInstances(await createCharacterRepository(client).list('content_instances', column, id, {fresh}))
    setInstancesLoaded(true)
    if (fresh) setInventoryRefresh(value => value + 1)
  }
  function commitResource(key, delta, reason) {
    writer.enqueueResource(key, delta, reason, instances)
  }
  function renameToken(id, name) {
    change(draft => {
      const sheet = draft.sheet_data
      sheet.modules.token_state_v1 = {
        ...sheet.modules.token_state_v1,
        gallery: tokenGallery(sheet).map(item => (item.id === id ? {...item, name} : item)),
      }
    })
  }
  async function setTokenSetting(field, value) {
    if (editable) {
      change(
        d => {
          d.sheet_data.modules.token_state_v1 = {...d.sheet_data.modules.token_state_v1, [field]: value}
        },
        {immediate: true}
      )
      await writer.flush()
      return
    }
    if (!campaignId || !canAct || tokenLock.current) throw new Error('Alteração indisponível neste momento.')
    tokenLock.current = true
    try {
      const {error: rpcError} = await client.rpc('set_campaign_character_token_setting', {
        p_character: row.id,
        p_field: field,
        p_value: value === null ? null : typeof value === 'object' ? JSON.stringify(value) : String(value),
        p_revision: writer.base.revision,
      })
      if (rpcError) throw rpcError
      await onReload()
    } finally {
      tokenLock.current = false
    }
  }
  useEffect(() => {
    refreshInstances().catch(e => setError(e.message))
  }, [client, row.id, table])
  useEffect(() => {
    let timer,
      closed = false
    const apply = async candidate => {
      if (closed || writer.conflict) return
      if (writer.busy || writer.pauseCount) {
        clearTimeout(timer)
        timer = setTimeout(() => {
          void apply(candidate)
        }, 40)
        return
      }
      const saved =
        candidate?.sheet_data && candidate.revision && candidate.name
          ? {...writer.base, ...candidate}
          : await createCharacterRepository(client).load(table, row.id)
      if (closed || saved.revision <= writer.base.revision) return
      const refreshInventory =
        saved.revision > writer.base.revision + 1 ||
        JSON.stringify(saved.sheet_data) === JSON.stringify(writer.base.sheet_data)
      if (writer.rebase(saved) && refreshInventory)
        void refreshInstances(true).catch(cause => {
          if (!closed) setError(cause.message)
        })
    }
    const reconcile = async () => {
      try {
        const {data, error} = await client.from(table).select('revision').eq('id', row.id).maybeSingle()
        if (!closed && (error || !data) && campaignId) {
          dropCampaignAccess(cacheScopeRef.current, campaignId, '')
          void onReload()
          return
        }
        if (!closed && !error && data?.revision > writer.base.revision) await apply()
      } catch {
        /* Uma nova assinatura ou foco repetirá a conferência. */
      }
    }
    const refresh = () => {
      clearTimeout(timer)
      timer = setTimeout(() => {
        void reconcile()
      }, 40)
    }
    const channel = client
      .channel(`mesa-sheet-${table}-${row.id}`)
      .on('postgres_changes', {event: 'UPDATE', schema: 'public', table, filter: `id=eq.${row.id}`}, event => {
        void apply(event.new).catch(() => refresh())
      })
      .subscribe(status => {
        if (status === 'SUBSCRIBED') refresh()
      })
    window.addEventListener('focus', refresh)
    window.addEventListener('online', refresh)
    return () => {
      closed = true
      clearTimeout(timer)
      window.removeEventListener('focus', refresh)
      window.removeEventListener('online', refresh)
      client.removeChannel(channel)
    }
  }, [client, row.id, table])
  function change(fn, options = {}) {
    if (!editable || lock.current) return
    if (initial.legacy && !base.sheet_data.schema_version && !legacyConfirmed.current) {
      if (
        !window.confirm(
          'Converter esta ficha legada para edição automática? O conteúdo original será preservado em backup.'
        )
      )
        return
      legacyConfirmed.current = true
    }
    writer.edit(fn, options)
  }
  async function resolveCompatibility(issue, value) {
    if (issue.type === 'favorite') {
      change(
        d => {
          d.sheet_data.modules.ability_settings_v1 = {
            ...d.sheet_data.modules.ability_settings_v1,
            favorite_weapon: value,
          }
        },
        {immediate: true}
      )
      await writer.flush()
      return
    }
    if (issue.type === 'resist_element') {
      change(
        d => {
          d.sheet_data.modules.passive_compatibility_v1 = {
            ...d.sheet_data.modules.passive_compatibility_v1,
            version: 1,
            resist_element: value,
          }
        },
        {immediate: true}
      )
      await writer.flush()
      return
    }
    if (issue.type === 'defense_mode' || issue.type === 'reconcile') {
      change(
        d => {
          if (issue.type === 'defense_mode')
            d.sheet_data.modules.combat_config = {
              ...d.sheet_data.modules.combat_config,
              automatic_defense: value === 'automatic',
            }
          setCompatibilityDecision(d.sheet_data, issue.key ?? 'defense_mode', value)
        },
        {immediate: true}
      )
      await writer.flush()
      return
    }
    await writer.flush()
    const release = writer.pause()
    try {
      const repo = createCharacterRepository(client)
      const updates =
        issue.type === 'armor'
          ? instances
              .filter(row => issue.options.some(option => option.value === row.id))
              .map(row => ({row, data: {...row.data, equipped: row.id === value}}))
          : [
              {
                row: issue.row,
                data: {
                  ...issue.row.data,
                  state: {
                    ...issue.row.data.state,
                    [issue.type === 'hand' ? 'in_hand' : 'choice_pericia']:
                      issue.type === 'hand' ? value === 'yes' : value,
                  },
                },
              },
            ]
      for (const {row, data} of updates) {
        const saved = await repo.save('content_instances', row, {data})
        setInstances(current => current.map(entry => (entry.id === saved.id ? saved : entry)))
      }
      writer.rebase(await repo.load(table, row.id))
      setInventoryRefresh(current => current + 1)
    } catch (cause) {
      await refreshInstances()
      writer.rebase(await createCharacterRepository(client).load(table, row.id))
      throw cause
    } finally {
      release()
    }
  }
  function controlSheetEffect(effect, type) {
    change(d => {
      d.sheet_data.modules.effect_state_v1 = transitionEffectState(d.sheet_data.modules.effect_state_v1 ?? {}, {
        id: effect.id,
        type,
        amount: 1,
        initialAmount: effect.duration.amount,
      })
    })
  }
  function exportDraft() {
    const blob = new Blob(
        [JSON.stringify({saved: base, draft: current.current, pendingResources: writer.queue}, null, 2)],
        {type: 'application/json'}
      ),
      url = URL.createObjectURL(blob),
      a = document.createElement('a')
    a.href = url
    a.download = 'mesa-rascunho.json'
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  function reloadSheet() {
    if (writer.pending && (!writer.conflict || !window.confirm('Descartar o rascunho e recarregar a ficha?'))) return
    if (writer.discard({includeResourceCommands: writer.conflict})) onReload()
  }
  function save(e) {
    e.preventDefault()
    if (editable) writer.schedule(0)
  }
  async function remove() {
    if (
      lock.current ||
      writer.dirty ||
      writer.queue.length ||
      writer.busy ||
      !editable ||
      !window.confirm(
        'Excluir este personagem pessoal? Vínculos ativos com campanhas impedem a exclusão até serem removidos.'
      )
    )
      return
    lock.current = true
    try {
      await createCharacterRepository(client).remove(table, writer.base)
      if (table === 'characters' && cacheScopeRef.current === currentQueryIdentity())
        queryClient.setQueryData(cacheKey.library(cacheScopeRef.current, 'jogador'), old =>
          old ? {...old, characters: old.characters.filter(item => item.id !== row.id)} : undefined
        )
      onDeleted()
    } catch (e) {
      setError(e.message)
    } finally {
      lock.current = false
    }
  }
  const occupied = busy || resourceBusy
  if (!draft)
    return (
      <section>
        {!compactSection && <Link to={backTo}>Voltar</Link>}
        <p role="alert" className="notice notice-error">
          {initial.error}
        </p>
        <button className="btn btn-outline" onClick={exportDraft}>
          Exportar dados preservados
        </button>
      </section>
    )
  const s = draft.sheet_data,
    panels = {
      combat: CombatPanel,
      description: DescriptionPanel,
      progression: ProgressionPanel,
    },
    Panel = panels[tab]
  const compatibilityIssues = instancesLoaded ? passiveCompatibilityIssues(s, instances) : []
  let optimistic = {}
  try {
    optimistic = writer.projectResources(instances)
  } catch {
    optimistic = {}
  }
  if (equipmentCost && Number.isFinite(optimistic.pe)) optimistic.pe = Math.max(0, optimistic.pe - equipmentCost)
  const renderContent = (key, active = Boolean(compactSection) || key === tab) => (
    <ContentPanel
      key={`${key}:${inventoryRefresh}`}
      client={client}
      target={target}
      campaignId={campaignId}
      kind={key}
      active={active}
      onRitualRoll={key === 'rituals' && canAct ? rollRitual : undefined}
      ritualRolling={ritualRolling}
      ritualVisibility={ritualVisibility}
      onEquipment={openEquipment}
      saveInstance={saveInstance}
      acceptInstance={acceptInstance}
      sharedInstances={instances}
      rules={s.rules}
      sheet={s}
      calculationKey={calculationKey}
      change={change}
      editable={editable}
      beforeWrite={async () => {
        await writer.flush()
        return writer.pause()
      }}
      onChanged={async () => {
        await refreshInstances()
        const saved = await createCharacterRepository(client).load(table, row.id)
        writer.rebase(saved)
      }}
    />
  )
  const renderPanel = Panel => (
    <fieldset disabled={!editable}>
      <Panel
        sheet={s}
        calculationKey={calculationKey}
        change={change}
        instances={instances}
        client={client}
        target={target}
        campaignId={campaignId}
        rollVisibility={rollVisibility}
        beforeRoll={() => (writer.dirty ? writer.flush() : undefined)}
        onRoll={handleRoll}
        onPrepare={prepareRoll}
        onEquipment={openEquipment}
        onPaidRoll={paidEquipmentRoll}
        onEquipmentDice={rollEquipmentDice}
        equipmentAttack={equipmentAttack}
        clearEquipmentAttack={() => setEquipmentAttack(null)}
        onProgressed={onReload}
        canProgress={!dirty && !occupied}
      />
    </fieldset>
  )
  // Cada seção da ficha, uma vez só: a original e os layouts montam estas mesmas peças.
  const blocks = {
    portrait: () => (
      <CharacterPortrait
        client={client}
        target={target}
        mediaScope={campaignId ? 'campaign:' + campaignId : 'personal'}
        editable={editable}
        selectedId={s.modules.mesa_editor_v1?.portrait_asset_id}
        committedId={base.sheet_data.modules?.mesa_editor_v1?.portrait_asset_id}
        change={change}
      />
    ),
    identity: () => (
      <fieldset disabled={!editable}>
        <IdentityPanel draft={draft} change={change} instances={instances} />
      </fieldset>
    ),
    attributes: () => (
      <AttributePanel
        sheet={s}
        change={change}
        instances={instances}
        editable={editable}
        onRoll={canAct ? rollAttribute : undefined}
        rolling={attributeRolling}
      />
    ),
    resources: () => (
      <ResourceTracker
        sheet={s}
        calculationKey={calculationKey}
        change={change}
        report={setError}
        instances={instances}
        onAction={commitResource}
        displayValues={optimistic}
        actionEnabled={canAct && !view.error}
        configEditable={editable}
      />
    ),
    defenses: section => (
      <fieldset disabled={!editable}>
        <DefensePanel
          sheet={s}
          calculationKey={calculationKey}
          change={change}
          instances={instances}
          section={section}
        />
      </fieldset>
    ),
    skills: () => (
      <SkillsTable
        sheet={s}
        calculationKey={calculationKey}
        change={change}
        editable={editable}
        instances={instances}
        client={client}
        target={target}
        campaignId={campaignId}
        rollVisibility={rollVisibility}
        beforeRoll={() => (writer.dirty ? writer.flush() : undefined)}
        onRoll={handleRoll}
        onPrepare={prepareRoll}
      />
    ),
    dice: (active = true) => (
      <DicePanel
        theme={sheetDiceTheme(draft?.sheet_data)}
        client={client}
        campaignId={campaignId}
        master={campaignMaster}
        open={active}
        inline
        autoOpen={!customized}
        onRoll={handleRoll}
      />
    ),
    tokens: () => (
      <CharacterTokenTab
        client={client}
        user={user?.id}
        link={campaignId ? (row.linkId ?? (row.kind === 'player_character' ? row.id : null)) : null}
        character={campaignId ? null : row.id}
        master={campaignMaster}
        canAct={canAct}
        target={target}
        mediaScope={campaignId ? 'campaign:' + campaignId : 'personal'}
        sheet={s}
        canEdit={editable || Boolean(campaignId && canAct)}
        allowNew={canAddSheetToken({editable, master: campaignMaster, row, userId: user?.id})}
        onSetting={setTokenSetting}
        onRename={editable ? renameToken : undefined}
      />
    ),
  }
  const renderBlock = (id, active) => {
    if (['inventory', 'abilities', 'rituals'].includes(id)) return renderContent(id, active)
    if (['defenses', 'resistances'].includes(id)) return blocks.defenses(id)
    const Panel = {
      attacks: CombatPanel,
      conditions: ConditionsPanel,
      evolution: ProgressionPanel,
      notes: DescriptionPanel,
    }[id]
    return Panel ? renderPanel(Panel) : blocks[id](active)
  }
  const renderWideTab = (key, active) => {
    if (['inventory', 'abilities', 'rituals'].includes(key)) return renderContent(key, active)
    if (key === 'skills') return blocks.skills()
    if (key === 'person') return blocks.identity()
    if (key === 'state')
      return (
        <>
          {blocks.resources()}
          {renderPanel(ConditionsPanel)}
        </>
      )
    // Dados e tokens assinam canais: só montados enquanto aparecem, como na ficha em pé.
    if (['dice', 'tokens'].includes(key)) return active && blocks[key]()
    return renderPanel(panels[key])
  }
  const moreTools = (
    <details className="sheet-tools sheet-more">
      <summary aria-label="Mais opções" title="Mais opções">
        <MoreHorizontal size={16} aria-hidden="true" />
      </summary>
      <div className="sheet-more-content">
        <p className="sheet-more-meta">
          {table === 'characters' ? 'Original pessoal' : 'Instância da campanha'} · {editable ? 'Edição' : 'Consulta'}
        </p>
        {sheetDice && (
          <button
            type="button"
            className="btn btn-outline"
            onClick={event => {
              event.currentTarget.closest('details').open = false
              sheetDice.openFree()
            }}
          >
            Bandeja de dados
          </button>
        )}
        <button type="button" className="btn btn-outline" onClick={exportDraft}>
          Exportar rascunho
        </button>
        <button type="button" className="btn btn-outline" onClick={reloadSheet}>
          Recarregar ficha
        </button>
        {editable && table === 'characters' && !campaignId && (
          <button type="button" className="btn btn-danger-outline" disabled={occupied || dirty} onClick={remove}>
            Excluir original
          </button>
        )}
      </div>
    </details>
  )
  const cornerActions = (
    <div className="sheet-corner-actions">
      {onBack ? (
        <button type="button" className="back-link" onClick={onBack}>
          <ArrowLeft size={14} aria-hidden="true" /> Voltar
        </button>
      ) : (
        <Link className="back-link" to={backTo}>
          <ArrowLeft size={14} aria-hidden="true" /> Voltar
        </Link>
      )}
      {wide.available && (
        <button
          type="button"
          className="back-link sheet-go-wide"
          onClick={() => wide.set(true)}
          title="Ficha para o celular deitado"
        >
          <RectangleHorizontal size={14} aria-hidden="true" /> Modo horizontal
        </button>
      )}
      {moreTools}
    </div>
  )
  const renderEquipment = () =>
    equipment && (
      <EquipmentCustomization
        key={equipment.id}
        row={equipment}
        sheet={s}
        rows={instances}
        master={equipmentMaster}
        rituals={equipmentRituals}
        onNeedRituals={loadEquipmentRituals}
        disabled={!editable || Boolean(view.error)}
        onClose={() => setEquipmentId(null)}
        change={editable ? change : undefined}
        onSave={saveEquipment}
        onAction={activateEquipment}
        onDice={rollEquipmentDice}
        onAttack={(attack, effect) => {
          setTab('combat')
          if (customized) setBlockFocus(current => ({id: 'attacks', sequence: (current?.sequence ?? 0) + 1}))
          setEquipmentAttack({id: attack.id, action: effect.id})
        }}
      />
    )
  const renderRoll = () => (
    <RollToast
      key={rollNotice?.sequence}
      notice={rollNotice}
      affinity={sheetAffinityTheme(s)}
      onDismiss={() => setRollNotice(current => (current?.sequence === rollNotice?.sequence ? null : current))}
    />
  )
  const problems = (error || view.error) && (
    <div className="notice notice-error" role="alert">
      {view.error || error}
      {view.error && !conflict && (
        <button type="button" className="btn btn-outline" onClick={() => writer.retry()}>
          Tentar novamente
        </button>
      )}
      {conflict && <p>Exporte o rascunho e recarregue para comparar antes de editar novamente.</p>}
    </div>
  )
  if (compactSection)
    return (
      <div
        className="character-sheet-view sheet-dossier tt-master-sheet"
        data-affinity={sheetAffinityTheme(s)}
        data-class={sheetClassTheme(s)}
      >
        {(error || view.error) && (
          <div className="notice notice-error" role="alert">
            {view.error || error}
            {view.error && !conflict && (
              <button type="button" className="btn btn-outline" onClick={() => writer.retry()}>
                Tentar novamente
              </button>
            )}
            {conflict && (
              <button type="button" className="btn btn-outline" onClick={reloadSheet}>
                Recarregar ficha
              </button>
            )}
          </div>
        )}
        {compactSection === 'general' ? (
          <ResourceTracker
            compact
            sheet={s}
            calculationKey={calculationKey}
            change={change}
            report={setError}
            instances={instances}
            onAction={commitResource}
            displayValues={optimistic}
            actionEnabled={canAct && instancesLoaded && !view.error}
          />
        ) : (
          <>
            <nav className="tt-master-combat-nav" aria-label="Ações do personagem">
              {[
                ['combat', 'Ataques'],
                ['rituals', 'Rituais'],
                ['abilities', 'Habilidades'],
              ].map(([key, label]) => (
                <button type="button" key={key} aria-pressed={tab === key} onClick={() => setTab(key)}>
                  {label}
                </button>
              ))}
              <button type="button" aria-expanded={diceOpen} onClick={() => setDiceOpen(value => !value)}>
                Histórico
              </button>
            </nav>
            {tab === 'combat' ? (
              renderPanel(CombatPanel)
            ) : (
              <div className="sheet-right tt-master-sheet-content">{renderContent(tab)}</div>
            )}
            {renderEquipment()}
            <DicePanel
              theme={sheetDiceTheme(draft?.sheet_data)}
              client={client}
              campaignId={campaignId}
              master={campaignMaster}
              open={diceOpen}
              onClose={() => setDiceOpen(false)}
              onRoll={handleRoll}
            />
          </>
        )}
        {renderRoll()}
      </div>
    )
  return (
    <div
      ref={layout.root}
      className="full-sheet character-sheet-view sheet-dossier"
      data-layout={customized && !wide.active ? 'custom' : undefined}
      data-affinity={sheetAffinityTheme(s)}
      data-class={sheetClassTheme(s)}
    >
      <h1 className="visually-hidden">{draft.name}</h1>
      <div className="sheet-utilities">
        {s.effects.length > 0 && (
          <details className="sheet-tools">
            <summary>Efeitos da ficha ({s.effects.length})</summary>
            {s.effects.map(effect => {
              const state = s.modules.effect_state_v1 ?? {},
                active =
                  state[`active_${effect.id}`] === undefined ? effect.active : state[`active_${effect.id}`] === true,
                ended = state[`ended_${effect.id}`] === true || state[`remaining_${effect.id}`] === 0
              return (
                <div className="sheet-entry" key={effect.id}>
                  <p>
                    {effect.source.label ?? effect.source.id} · {effect.target.kind}:{effect.target.key} ·{' '}
                    {effect.operation} {effect.value ?? 'dados'} · {active && !ended ? 'ativo' : 'inativo'}
                    {state[`remaining_${effect.id}`] != null ? ` · ${state[`remaining_${effect.id}`]} restantes` : ''}
                  </p>
                  {editable && (
                    <div className="btn-row">
                      <button
                        type="button"
                        className="btn btn-outline"
                        disabled={ended}
                        onClick={() => controlSheetEffect(effect, active ? 'deactivate' : 'activate')}
                      >
                        {active ? 'Desativar' : 'Ativar'}
                      </button>
                      {['round', 'turn'].includes(effect.duration.unit) && (
                        <button
                          type="button"
                          className="btn btn-outline"
                          disabled={
                            ended || !Number.isInteger(state[`remaining_${effect.id}`] ?? effect.duration.amount)
                          }
                          onClick={() => controlSheetEffect(effect, 'advance')}
                        >
                          Avançar duração
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-outline"
                        disabled={ended}
                        onClick={() => controlSheetEffect(effect, 'end')}
                      >
                        Encerrar
                      </button>
                    </div>
                  )}
                </div>
              )
            })}
          </details>
        )}
      </div>
      {initial.legacy && !base.sheet_data.schema_version && (
        <p className="notice">
          Ficha legada carregada sem apagar dados. A conversão será confirmada no primeiro salvamento; o conteúdo
          original permanece em backup.
        </p>
      )}
      {!editable && table === 'campaign_characters' && (
        <p className="hint-box">Cópia antiga da campanha. A reconciliação com a ficha pessoal ainda está pendente.</p>
      )}
      {!wide.active && problems}
      {wide.waiting && (
        <div className="sheet-turn" role="status">
          <span>Modo horizontal ligado. Vire o celular de lado para abrir.</span>
          <button type="button" className="btn btn-outline" onClick={() => wide.set(false)}>
            Desligar
          </button>
        </div>
      )}
      {!wide.active && layout.enabled && <LayoutTrigger control={layout} />}
      {!wide.active && layout.enabled && <LayoutNotices control={layout} />}
      {wide.active ? (
        <WideSheet
          affinity={sheetAffinityTheme(s)}
          characterClass={sheetClassTheme(s)}
          name={draft.name}
          subtitle={[s.identity.class?.label, s.identity.nex != null && `NEX ${s.identity.nex}%`]
            .filter(Boolean)
            .join(' · ')}
          backTo={backTo}
          onBack={onBack}
          onExit={() => wide.set(false)}
          tools={moreTools}
          resources={
            <ResourceTracker
              compact
              sheet={s}
              calculationKey={calculationKey}
              change={change}
              report={setError}
              instances={instances}
              onAction={commitResource}
              displayValues={optimistic}
              actionEnabled={canAct && !view.error}
            />
          }
          side={
            <>
              {blocks.attributes()}
              {blocks.defenses('all')}
            </>
          }
          portrait={blocks.portrait}
          notices={problems}
          tabs={WIDE_TABS}
          tab={tab}
          tabsId={tabsId}
          tabStrip={<SheetTabs id={tabsId} active={tab} onChange={setTab} tabs={WIDE_TABS} named />}
          renderTab={renderWideTab}
          onSubmit={save}
        />
      ) : customized ? (
        <SheetLayoutView
          layout={customized}
          band={layout.draft ? (layout.draft.band ?? layout.band) : layout.band}
          width={layout.width}
          renderBlock={renderBlock}
          focus={blockFocus}
          onMissing={() =>
            setError('Ataques está oculto neste layout. Abra Trocar layout e adicione o bloco para rolar este ataque.')
          }
        >
          {surface =>
            layout.draft ? (
              <Suspense fallback={<Spinner />}>
                <LayoutEditor control={layout} stage={surface.stage} setEditing={surface.setEditing} />
              </Suspense>
            ) : (
              <form id="character-sheet-form" className="layout-play" onSubmit={save}>
                <div className="layout-play-bar">
                  {cornerActions}
                  <strong>{draft.name}</strong>
                </div>
                {!surface.nodes.length && (
                  <div className="layout-empty">
                    <h2>Todos os blocos estão ocultos</h2>
                    <p>As informações do personagem continuam guardadas.</p>
                    <button type="button" className="btn btn-accent" onClick={() => layout.editActive()}>
                      Adicionar bloco
                    </button>
                    <button
                      type="button"
                      className="btn btn-outline"
                      onClick={() => layout.use('original').catch(cause => setError(cause.message))}
                    >
                      Restaurar original
                    </button>
                  </div>
                )}
                {surface.width > 0 && <LayoutSurface {...surface} />}
              </form>
            )
          }
        </SheetLayoutView>
      ) : (
        <>
          <nav className="sheet-region-nav" aria-label="Regiões da ficha">
            {[
              ['identity', 'Personagem'],
              ['skills', 'Perícias'],
              ['content', 'Conteúdo'],
            ].map(([key, label]) => (
              <button
                type="button"
                key={key}
                onClick={() => {
                  const region = document.getElementById(`region-${key}`)
                  region?.scrollIntoView({block: 'start'})
                  region?.focus({preventScroll: true})
                }}
              >
                {label}
              </button>
            ))}
          </nav>
          <form id="character-sheet-form" onSubmit={save}>
            <div className="sheet-regions">
              <div className="sheet-left" id="region-identity" tabIndex={-1}>
                {cornerActions}
                <div className="sheet-identity-top">
                  {blocks.portrait()}
                  {blocks.identity()}
                </div>
                {blocks.attributes()}
                {blocks.resources()}
                {blocks.defenses('all')}
              </div>
              <div className="sheet-center" id="region-skills" tabIndex={-1}>
                {blocks.skills()}
              </div>
              <div className="sheet-right" id="region-content" tabIndex={-1}>
                <SheetTabs id={tabsId} active={tab} onChange={setTab} />
                {TABS.map(([key]) => (
                  <div
                    key={key}
                    className="sheet-tab-panel"
                    role="tabpanel"
                    id={`${tabsId}-panel-${key}`}
                    aria-labelledby={`${tabsId}-tab-${key}`}
                    hidden={tab !== key}
                  >
                    {['inventory', 'abilities', 'rituals'].includes(key)
                      ? renderContent(key)
                      : key === 'dice'
                        ? key === tab && blocks.dice()
                        : key === 'tokens'
                          ? key === tab && blocks.tokens()
                          : key === tab && renderPanel(Panel)}
                  </div>
                ))}
              </div>
            </div>
          </form>
        </>
      )}
      {layout.gallery && (
        <Suspense fallback={null}>
          <LayoutGallery control={layout} />
        </Suspense>
      )}
      {renderEquipment()}
      {editable && compatibilityOpen && compatibilityIssues.length > 0 && (
        <PassiveCompatibilityModal
          issues={compatibilityIssues}
          onResolve={resolveCompatibility}
          onLater={() => setCompatibilityOpen(false)}
        />
      )}
      {renderRoll()}
    </div>
  )
}
