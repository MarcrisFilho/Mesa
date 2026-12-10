import useSessionSheetWriter from './useSessionSheetWriter.js'
import {useCallback, useEffect, useId, useMemo, useRef, useState} from 'react'
import {useQuery} from '@tanstack/react-query'
import {ArrowLeft, ChevronDown, Link2, Plus, RotateCcw, Settings2, Trash2, X} from 'lucide-react'
import {validateDocument} from '../../domain/contracts'
import {createCharacterRepository} from '../../lib/character-repository'
import {currentQueryIdentity, fetchCached} from '../../lib/query-cache.js'
import {catalogQuery, homebrewModelsQuery} from '../../lib/mesa-queries.js'
import {homebrewInstancePlan, SHEET_HOMEBREW_TYPES} from '../../domain/creations.js'
import HomebrewCatalog from './HomebrewCatalog'
import {CheckField, NumberField, SelectField, TextField} from './Fields'
import {ElementTag} from '../UI'
import ContentImage from './ContentImage'
import {collectEffectSources} from '../../domain/effects/sources.js'
import {transitionEffectState} from '../../domain/effects/engine.js'
import {officialItemSnapshot} from '../../domain/rules/official-item.js'
import {equipmentBase, equipmentConfiguration} from '../../domain/rules/equipment-customization.js'
import {combatAttacks} from '../../domain/rules/combat-attacks.js'
import {chosenSkill} from '../../domain/rules/official-item-effects.js'
import {INVENTORY_CATEGORIES, inventoryItemSummary, inventoryOverview} from '../../domain/rules/inventory-overview.js'
import {manualCatalogInstance} from '../../domain/rules/manual-catalog-content.js'
import OfficialItemCatalog from './OfficialItemCatalog'
import OfficialAbilityCatalog from './OfficialAbilityCatalog'
import OfficialRitualCatalog from './OfficialRitualCatalog'
import RitualCard, {RitualFilters} from './RitualCard.jsx'
import {ritualCardData, ritualCatalogData, ritualSearchKey} from './ritual-card-data.js'
import {paranormalDifficulty} from '../../domain/rules/character-calculations.js'
import {ownedAbilityIds} from '../../domain/rules/official-ability-effects.js'
const TYPES = {inventory: ['weapon', 'equipment', 'item'], abilities: ['ability', 'power'], rituals: ['ritual']}
const LABELS = {
  weapon: 'Arma',
  equipment: 'Equipamento',
  item: 'Item',
  ability: 'Habilidade',
  power: 'Poder',
  ritual: 'Ritual',
}
function newInstance(snapshot) {
  return {
    schema_version: 1,
    snapshot,
    quantity: 1,
    equipped: false,
    state: {},
    modifications: [],
    curses: [],
    adjustments: [],
    notes: '',
  }
}
const customOnly = model => !model.origin?.id?.startsWith('official-modification:')

function ItemLinks({data, models, update, onClose}) {
  const [addition, setAddition] = useState('')
  const ref = useRef(null),
    title = useId()
  useEffect(() => {
    const dialog = ref.current
    dialog.showModal()
    return () => {
      if (dialog.open) dialog.close()
    }
  }, [])
  const close = event => {
    event?.preventDefault()
    event?.stopPropagation()
    onClose()
  }
  function add() {
    const model = models.find(candidate => candidate.id === addition)?.document
    if (!model) return
    const field = model.type === 'curse' ? 'curses' : 'modifications'
    update({[field]: [...data[field], structuredClone(model)]})
    setAddition('')
  }
  return (
    <dialog
      ref={ref}
      className="item-links-dialog"
      aria-labelledby={title}
      onCancel={close}
      onKeyDown={event => {
        if (event.key === 'Escape') close(event)
      }}
    >
      <header>
        <h3 id={title}>Vínculos de {data.snapshot.name}</h3>
        <button type="button" className="icon-action" aria-label="Fechar vínculos" onClick={close}>
          <X size={18} />
        </button>
      </header>
      <label>
        Criação autorizada
        <select value={addition} onChange={event => setAddition(event.target.value)}>
          <option value="">Selecione</option>
          {models.map(model => (
            <option key={model.id} value={model.id}>
              {model.document.name} · {model.document.type === 'curse' ? 'Maldição' : 'Modificação'}
            </option>
          ))}
        </select>
      </label>
      <button type="button" className="btn btn-outline" disabled={!addition} onClick={add}>
        Incorporar cópia
      </button>
      {['modifications', 'curses'].map(field =>
        data[field].map(
          (model, index) =>
            customOnly(model) && (
              <div className="item-link" key={field + index}>
                <span>{model.name}</span>
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => update({[field]: data[field].filter((_, position) => position !== index)})}
                >
                  Remover
                </button>
              </div>
            )
        )
      )}
    </dialog>
  )
}

function InstanceEditor({
  row,
  client,
  editable,
  saveInstance,
  onCommitted,
  onRemove,
  refresh,
  busy,
  models,
  kind,
  sheet,
  rows,
  ritual,
  attack,
  onEquipment,
  ritualRoll,
}) {
  const [writer, view] = useSessionSheetWriter(['content_instances', row.id], {
    row,
    draft: row.data,
    adapt: saved => saved.data,
    save: saveInstance,
    prepare: data => {
      if (!validateDocument('instance', data)) throw new Error('Dados inválidos. Rascunho do item preservado.')
      return {data}
    },
  })
  const {draft: data, dirty, error: saveError, conflict} = view
  const [linksOpen, setLinksOpen] = useState(false)
  useEffect(() => {
    if (view.base.revision > row.revision) onCommitted(view.base)
  }, [view.base, row.revision, onCommitted])
  const update = patch => writer.edit(draft => Object.assign(draft, patch))
  const content = data.snapshot
  const catalogItem = (() => {
    try {
      return ['weapon', 'equipment', 'item'].includes(content.type)
        ? JSON.parse(content.mechanics.extensions?.catalog_json ?? 'null')
        : null
    } catch {
      return null
    }
  })()
  const item = kind === 'inventory' ? inventoryItemSummary({...row, data}, sheet, rows, attack) : null
  const equipment = kind === 'inventory' ? equipmentBase({...row, data}) : null
  const configurable = data.quantity > 0 && Boolean(equipment?.type)
  const linkModels = useMemo(
    () =>
      kind === 'inventory' && ['weapon', 'equipment', 'item'].includes(content.type)
        ? models.filter(
            ({document}) =>
              document.type === 'curse' ||
              (document.type === 'modification' &&
                (!document.mechanics.compatible_equipment?.length ||
                  document.mechanics.compatible_equipment.includes(content.type)))
          )
        : [],
    [content.type, kind, models]
  )
  const canManageLinks =
    editable &&
    kind === 'inventory' &&
    (linkModels.length > 0 || data.modifications.some(customOnly) || data.curses.some(customOnly))
  const effects = collectEffectSources(
    {rules: content.rules, identity: {}, attributes: {}, skills: [], effects: [], modules: {}},
    [{...row, data}]
  ).filter(
    // Rolagens de ritual do Homebrew aparecem como botões de dado, não como efeito ligável.
    source => (source.type !== 'adjustment' || source.effect) && source.effect?.trigger !== 'ritual_roll'
  )
  const control = (source, kind) => {
    const type = kind === 'remaining' ? 'advance' : kind === 'ended' ? 'end' : source.active ? 'deactivate' : 'activate'
    update({
      state: transitionEffectState(
        data.state,
        {id: source.stateId, type, amount: 1, initialAmount: source.effect.duration.amount},
        'effect_'
      ),
    })
  }
  const summary = (
    <summary className="content-summary">
      <strong title={content.name}>{content.name}</strong>
      {item ? (
        <span className="content-summary-meta">
          {item.weapon && item.damage && <span>{item.damage}</span>}
          {item.weapon && item.critical && <span>Crít. {item.critical}</span>}
          {item.weapon && item.range && <span>{item.range}</span>}
          {item.category && <span>Cat. {item.category}</span>}
          {kind === 'inventory' && equipmentConfiguration({...row, data}).upgrades.length > 0 && (
            <span>Personalizado</span>
          )}
          {Number.isFinite(item.slots) && (
            <span>
              Espaço {item.slots}
              {item.assumedSlots ? '*' : ''}
            </span>
          )}
        </span>
      ) : (
        <span className="content-summary-meta">
          {content.element && <ElementTag element={content.element} />}
          <span>{LABELS[content.type] ?? content.type}</span>
        </span>
      )}
      <ChevronDown size={14} aria-hidden="true" />
    </summary>
  )
  const detail = (
    <div className="content-detail">
      {!ritual && (
        <div className="content-detail-heading">
          <h3>{content.name}</h3>
          {content.element && <ElementTag element={content.element} />}{' '}
          {editable && configurable && (
            <button
              type="button"
              className="icon-action"
              disabled={busy || dirty}
              title="Personalizar equipamento"
              aria-label={`Personalizar ${content.name}`}
              onClick={() => onEquipment?.(row.id)}
            >
              <Settings2 size={17} />
            </button>
          )}
        </div>
      )}
      <ContentImage client={client} creationId={row.source_creation_id} type={content.type} />
      {item && (
        <dl className="inventory-detail-grid">
          <div>
            <dt>Categoria</dt>
            <dd>{item.category ?? '—'}</dd>
          </div>
          <div>
            <dt>Espaço</dt>
            <dd>
              {item.slots}
              {item.assumedSlots ? ' (padrão)' : ''}
            </dd>
          </div>
          {item.damage && (
            <div>
              <dt>Dano</dt>
              <dd>{item.damage}</dd>
            </div>
          )}
          {item.critical && (
            <div>
              <dt>Crítico</dt>
              <dd>{item.critical}</dd>
            </div>
          )}
          {item.range && (
            <div>
              <dt>Alcance</dt>
              <dd>{item.range}</dd>
            </div>
          )}
          <div>
            <dt>Tipo</dt>
            <dd>
              {item.type}
              {item.damageType ? ` · ${item.damageType}` : ''}
            </dd>
          </div>
          <div>
            <dt>Quantidade</dt>
            <dd>{data.quantity}</dd>
          </div>
        </dl>
      )}
      {!ritual && content.description && <p className="content-description-full">{content.description}</p>}

      {catalogItem?.formas_dano && (
        <SelectField
          label="Forma de uso em combate"
          disabled={!editable}
          value={data.state.choice_attack_form ?? ''}
          onChange={value => update({state: {...data.state, choice_attack_form: value}})}
        >
          <option value="">Selecione para rolar dano</option>
          {Object.entries(catalogItem.formas_dano).map(([key, value]) => (
            <option key={key} value={key}>
              {key.replaceAll('_', ' ')} · {value}
            </option>
          ))}
        </SelectField>
      )}
      {equipment?.type === 'accessory' && (
        <SelectField
          label="Perícia beneficiada"
          disabled={
            !editable ||
            equipmentConfiguration({...row, data}).upgrades.some(
              application =>
                application.id === 'modification-accessory-aprimorado' ||
                application.id === 'modification-accessory-funcao-adicional'
            )
          }
          value={chosenSkill(sheet, equipment.baseSkill)?.id ?? ''}
          onChange={value => update({state: {...data.state, choice_pericia: value}})}
        >
          <option value="">Selecione</option>
          {sheet.skills
            .filter(skill => !['luta', 'pontaria'].includes(skill.id))
            .map(skill => (
              <option key={skill.id} value={skill.id}>
                {skill.name}
              </option>
            ))}
        </SelectField>
      )}
      {(['utensilio', 'escudo'].includes(catalogItem?.id) ||
        (equipment?.type === 'accessory' &&
          equipmentConfiguration({...row, data}).upgrades.some(
            entry => entry.id === 'curse-accessory-conjuracao'
          ))) && (
        <CheckField
          label="Empunhado"
          disabled={!editable}
          value={data.state.in_hand === true}
          onChange={value => update({state: {...data.state, in_hand: value}})}
        />
      )}
      {catalogItem &&
        Object.entries(data.state)
          .filter(([key]) => key.startsWith('choice_') && key !== 'choice_attack_form')
          .map(([key, value]) => (
            <p className="hint" key={key}>
              {key.slice(7)}: {value}
            </p>
          ))}
      {content.origin && (
        <p className="hint">
          Origem: {content.origin.label ?? content.origin.id} · {content.origin.version}
        </p>
      )}
      {!ritual && Object.keys(content.mechanics.costs ?? {}).length > 0 && (
        <p>
          Custo:{' '}
          {Object.entries(content.mechanics.costs)
            .map(([k, v]) => `${v} ${k}`)
            .join(', ')}
        </p>
      )}
      {content.mechanics.properties?.prerequisites_text && (
        <p>Pré-requisitos: {content.mechanics.properties.prerequisites_text}</p>
      )}
      {(content.mechanics.prerequisites?.length ?? 0) > 0 && (
        <details>
          <summary>Pré-requisitos estruturados</summary>
          <pre>{JSON.stringify(content.mechanics.prerequisites, null, 2)}</pre>
        </details>
      )}
      <fieldset disabled={!editable}>
        {content.origin?.id?.startsWith('manual-catalog-') && (
          <>
            <TextField
              label="Nome nesta ficha"
              maxLength={120}
              value={content.name}
              onChange={value => update({snapshot: {...content, name: value}})}
            />
            <TextField
              multiline
              label="Descrição nesta ficha"
              maxLength={10000}
              value={content.description}
              onChange={value => update({snapshot: {...content, description: value}})}
            />
          </>
        )}
        <div className="sheet-pair">
          <NumberField
            label="Quantidade"
            min={0}
            max={1000000}
            step={1}
            value={data.quantity}
            onChange={v => update({quantity: v})}
          />
          <CheckField label="Equipado" value={data.equipped} onChange={v => update({equipped: v})} />
        </div>
        <TextField
          label="Estado"
          maxLength={2000}
          value={data.state.description}
          onChange={v => update({state: {...data.state, description: v}})}
        />
        <TextField multiline label="Observações da instância" value={data.notes} onChange={v => update({notes: v})} />
        {editable && (
          <div className="btn-row">
            {canManageLinks && (
              <button type="button" className="btn btn-outline" onClick={() => setLinksOpen(true)}>
                <Link2 size={14} /> Vínculos
              </button>
            )}
            {saveError && (
              <button type="button" className="btn btn-outline" disabled={conflict} onClick={() => writer.retry()}>
                Tentar novamente
              </button>
            )}
            <button
              type="button"
              className="btn btn-outline"
              disabled={!dirty || view.busy}
              onClick={() => {
                writer.discard()
                if (conflict) void refresh()
              }}
            >
              Descartar alterações
            </button>
            <button
              type="button"
              className="icon-action"
              title={`Remover ${content.name}`}
              aria-label={`Remover ${content.name}`}
              disabled={writer.pending}
              onClick={() => onRemove(view.base)}
            >
              <Trash2 size={16} />
            </button>
          </div>
        )}
      </fieldset>
      {saveError && (
        <p className="notice notice-error" role="alert">
          {saveError}
        </p>
      )}
      {[
        ['modifications', 'Modificações'],
        ['curses', 'Maldições'],
      ]
        .filter(([key]) => data[key].filter(customOnly).length > 0)
        .map(([k, label]) => (
          <p className="hint" key={k}>
            {label}:{' '}
            {data[k]
              .filter(customOnly)
              .map(c => c.name)
              .join(', ')}
          </p>
        ))}

      {effects.length > 0 && (
        <details>
          <summary>Efeitos ({effects.length})</summary>
          {effects.map((source, i) => (
            <div className="sheet-entry" key={`${source.instanceId}:${source.effect.id}:${i}`}>
              <p className="hint">
                {source.name} · {source.effect.target.kind}:{source.effect.target.key} · {source.effect.operation}{' '}
                {source.effect.value ?? 'dados'} · {source.active ? 'ativo' : 'inativo'}
                {source.remaining != null ? ` · ${source.remaining} restantes` : ''}
              </p>
              {editable && (
                <div className="btn-row">
                  <button
                    type="button"
                    className="btn btn-outline"
                    disabled={busy || source.ended || source.remaining === 0}
                    onClick={() => control(source, 'active')}
                  >
                    {source.active ? 'Desativar' : 'Ativar'}
                  </button>
                  {['round', 'turn'].includes(source.effect.duration.unit) && (
                    <button
                      type="button"
                      className="btn btn-outline"
                      disabled={
                        busy ||
                        source.ended ||
                        source.remaining === 0 ||
                        !Number.isInteger(source.remaining ?? source.effect.duration.amount)
                      }
                      onClick={() => control(source, 'remaining')}
                    >
                      Avançar duração
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-outline"
                    disabled={busy || source.ended}
                    onClick={() => control(source, 'ended')}
                  >
                    Encerrar
                  </button>
                </div>
              )}
            </div>
          ))}
        </details>
      )}
      {kind !== 'inventory' && (
        <details>
          <summary>Origem e mecânica preservadas</summary>
          <p className="hint">
            Snapshot independente · {row.source_creation_id ? 'modelo vinculado' : 'cadastro manual ou cópia'} · revisão{' '}
            {row.revision}
          </p>
          <pre>{JSON.stringify(content.mechanics, null, 2)}</pre>
        </details>
      )}
    </div>
  )
  return (
    <>
      {ritual ? (
        <RitualCard
          ritual={{...ritual, name: content.name}}
          dirty={dirty}
          roll={ritualRoll}
          reference={{ritual_instance_id: row.id}}
        >
          {detail}
        </RitualCard>
      ) : (
        <details className="sheet-entry content-entry" data-unsaved-content={dirty ? 'true' : undefined}>
          {summary}
          {detail}
        </details>
      )}
      {linksOpen && editable && (
        <ItemLinks data={data} models={linkModels} update={update} onClose={() => setLinksOpen(false)} />
      )}
    </>
  )
}
export default function ContentPanel({
  client,
  target,
  campaignId,
  kind,
  active,
  rules,
  sheet,
  calculationKey = sheet,
  change,
  editable,
  onChanged,
  beforeWrite,
  onEquipment,
  saveInstance,
  acceptInstance,
  sharedInstances,
  onRitualRoll,
  ritualRolling,
  ritualVisibility,
}) {
  const [rows, setRows] = useState([]),
    [models, setModels] = useState([]),
    [abilities, setAbilities] = useState([]),
    [origins, setOrigins] = useState([]),
    [rituals, setRituals] = useState([]),
    [catalogError, setCatalogError] = useState(''),
    [view, setView] = useState('mine'),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [modelsLoading, setModelsLoading] = useState(false),
    [uncertain, setUncertain] = useState(false),
    [loading, setLoading] = useState(true)
  const itemCatalog = useQuery({
    ...catalogQuery(client, currentQueryIdentity(), 'official_items'),
    enabled: active && kind === 'inventory' && view === 'catalog',
    refetchOnReconnect: false,
  })
  const ritualRoll = onRitualRoll ? {start: onRitualRoll, busy: ritualRolling, visibility: ritualVisibility} : null
  const [ritualFilters, setRitualFilters] = useState({element: 'Todos', circle: 0, search: ''})
  const [draft, setDraft] = useState({
    name: '',
    type: TYPES[kind][0],
    description: '',
    element: '',
    cost: null,
    prerequisites: '',
  })
  const lock = useRef(false),
    [column, id] = Object.entries(target)[0]
  const load = useCallback(
    async (fresh = false) => {
      const repo = createCharacterRepository(client),
        scope = currentQueryIdentity()
      const [items, models] = await Promise.all([
        repo.list('content_instances', column, id, {fresh}),
        fetchCached(homebrewModelsQuery(client, scope), {fresh}),
      ])
      setRows(items)
      setModels(models ?? [])
      setUncertain(false)
      if (kind === 'abilities') {
        try {
          const scope = currentQueryIdentity(),
            [abilities, origins] = await Promise.all([
              fetchCached(catalogQuery(client, scope, 'official_abilities')),
              fetchCached(catalogQuery(client, scope, 'official_origins')),
            ])
          setAbilities(abilities ?? [])
          setOrigins(origins ?? [])
          setCatalogError('')
        } catch {
          setCatalogError('Catálogo de habilidades indisponível. Seus poderes existentes continuam acessíveis.')
          setAbilities([])
          setOrigins([])
        }
      }
      if (kind === 'rituals') {
        try {
          const result = await fetchCached(catalogQuery(client, currentQueryIdentity(), 'official_rituals'))
          setRituals(result ?? [])
          setCatalogError('')
        } catch {
          setCatalogError('Catálogo de rituais indisponível. Seus rituais existentes continuam acessíveis.')
          setRituals([])
        }
      }
    },
    [client, column, id, kind]
  )
  useEffect(() => {
    if (kind !== 'inventory' || !sharedInstances?.length) return
    const byId = new Map(sharedInstances.map(row => [row.id, row]))
    setRows(current =>
      current.map(item => {
        const updated = byId.get(item.id)
        return updated && Number(updated.revision) > Number(item.revision) ? updated : item
      })
    )
  }, [sharedInstances, kind])
  useEffect(() => {
    setLoading(true)
    load()
      .catch(e => setError(e.message))
      .finally(() => setLoading(false))
  }, [load])
  async function run(action, {insert = false, reload = false} = {}) {
    if (lock.current) return false
    lock.current = true
    setBusy(true)
    setError('')
    let release
    try {
      release = await beforeWrite?.()
      await action()
      if (reload) await load(true)
      await onChanged?.()
      return true
    } catch (e) {
      setError(e.message)
      if (insert) setUncertain(true)
      return false
    } finally {
      release?.()
      setBusy(false)
      lock.current = false
    }
  }
  async function add(model) {
    const plan = model ? homebrewInstancePlan(model, target, campaignId) : null
    let snapshot = plan?.snapshot
    if (!snapshot) {
      snapshot = {
        schema_version: 1,
        name: draft.name.trim(),
        type: draft.type,
        description: draft.description,
        secondary_elements: [],
        rules,
        mechanics: {},
        effects: [],
      }
      if (draft.element) snapshot.element = draft.element
      if (['power', 'ability', 'ritual'].includes(draft.type)) {
        snapshot.mechanics.costs = draft.cost === null ? {} : {pe: draft.cost}
        snapshot.mechanics.properties = {prerequisites_text: draft.prerequisites}
      }
    }
    const data = newInstance(snapshot)
    if (model) data.state = {homebrew_id: model.id}
    if (!validateDocument('instance', data))
      return setError(
        model
          ? 'Esta criação tem campos fora do formato da ficha. Abra-a no Homebrew, salve de novo e tente outra vez.'
          : 'Revise nome, descrição, custo e campos do conteúdo.'
      )
    const ok = await run(
      async () => {
        const added = await createCharacterRepository(client).insert('content_instances', {
          ...target,
          source_creation_id: plan?.sourceCreationId ?? null,
          data,
        })
        setRows(r => [...r, added])
      },
      {insert: true}
    )
    if (ok && model) setView('mine')
  }
  async function refreshHomebrew() {
    setModelsLoading(true)
    try {
      setModels((await fetchCached(homebrewModelsQuery(client, currentQueryIdentity()), {fresh: true})) ?? [])
    } catch (cause) {
      setError(cause.message)
    } finally {
      setModelsLoading(false)
    }
  }
  async function addOfficial(row, choices) {
    try {
      const required = [
        ...(row.data.requer_escolha ?? []),
        ...(row.data.mecanicas?.categoria_por_circulo ? ['circulo'] : []),
      ]
      if (required.some(key => !choices[key]?.trim())) throw new Error('Preencha as escolhas obrigatórias do item.')
      if (['utensilio', 'vestimenta'].includes(row.id) && !chosenSkill(sheet, choices.pericia))
        throw new Error('Escolha uma perícia válida, exceto Luta e Pontaria.')
      if (row.data.elementos && choices.elemento && !row.data.elementos.includes(choices.elemento))
        throw new Error('Elemento inválido para o item.')
      if (row.data.mecanicas?.categoria_por_circulo && !row.data.mecanicas.categoria_por_circulo[choices.circulo])
        throw new Error('Círculo inválido para o selo.')
      const data = newInstance(officialItemSnapshot(row, rules))
      data.state = Object.fromEntries(Object.entries(choices).map(([key, value]) => [`choice_${key}`, value.trim()]))
      if (!validateDocument('instance', data)) throw new Error('Item oficial inválido para o inventário.')
      await run(
        async () => {
          const added = await createCharacterRepository(client).insert('content_instances', {...target, data})
          setRows(current => [...current, added])
          setView('mine')
        },
        {insert: true}
      )
    } catch (cause) {
      setError(cause.message)
    }
  }
  async function claimRitual(row, element) {
    const ok = await run(
      async () => {
        const {data, error: claimError} = await client.rpc('claim_official_ritual', {
          p_personal: column === 'character_id' ? id : null,
          p_campaign_character: column === 'campaign_character_id' ? id : null,
          p_ritual_id: row.id,
          p_element: element,
        })
        if (claimError) throw claimError
        if (!data) throw new Error('Seleção do ritual não confirmada. Confira a ficha antes de repetir.')
      },
      {insert: true, reload: true}
    )
    if (ok) setView('mine')
  }
  async function addManualCatalog(row, family, element) {
    let data
    try {
      data = manualCatalogInstance(row, family, element, rules)
    } catch (cause) {
      setError(cause.message)
      return
    }
    await run(
      async () => {
        const added = await createCharacterRepository(client).insert('content_instances', {...target, data})
        setRows(current => [...current, added])
        setView('mine')
      },
      {insert: true}
    )
  }
  const visible = useMemo(
    () =>
      rows.filter(
        r =>
          TYPES[kind].includes(r.data.snapshot.type) ||
          (kind === 'inventory' && !['ability', 'power', 'ritual'].includes(r.data.snapshot.type))
      ),
    [rows, kind]
  )
  const ritualCards = useMemo(() => {
    if (kind !== 'rituals') return null
    const catalogById = new Map(rituals.map(entry => [entry.id, entry.data]))
    return new Map(
      visible.map(row => {
        const snapshot = row.data.snapshot
        return [row.id, ritualCardData({snapshot, record: ritualCatalogData(snapshot, catalogById)})]
      })
    )
  }, [kind, rituals, visible])
  const matchedRituals = useMemo(
    () =>
      ritualCards &&
      new Set(
        [...ritualCards]
          .filter(
            ([, ritual]) =>
              (ritualFilters.element === 'Todos' || ritual.element === ritualSearchKey(ritualFilters.element)) &&
              (!ritualFilters.circle || ritual.circle === ritualFilters.circle) &&
              ritualSearchKey(ritual.name).includes(ritualSearchKey(ritualFilters.search))
          )
          .map(([id]) => id)
      ),
    [ritualCards, ritualFilters]
  )
  const ritualDT = useMemo(
    () => (kind === 'rituals' ? paranormalDifficulty(sheet, sharedInstances ?? rows).total : null),
    [kind, calculationKey, rows, sharedInstances]
  )
  const attacks = useMemo(
    () =>
      kind === 'inventory' ? new Map(combatAttacks(sheet, rows).map(attack => [attack.instanceId, attack])) : null,
    [kind, calculationKey, rows]
  )
  const inventory = useMemo(
    () => (kind === 'inventory' ? inventoryOverview(sheet, visible) : null),
    [kind, calculationKey, visible]
  )
  const selectedOfficial = ownedAbilityIds(sheet, rows)
  const ownedOfficial =
    kind === 'abilities'
      ? abilities.filter(
          row =>
            selectedOfficial.has(row.id) ||
            (row.family === sheet?.identity.class?.id &&
              row.nex <= (sheet?.identity.nex ?? 0) &&
              (row.group_name === 'classe' ||
                (row.group_name === 'trilha' && row.track === sheet?.identity.path?.label)))
        )
      : []
  return (
    <section className={`sheet-section content-panel ${kind}-panel`}>
      <div className="section-heading-inline">
        <h2>{kind === 'inventory' ? 'Inventário' : kind === 'rituals' ? 'Rituais' : 'Habilidades e poderes'}</h2>
        <div className="content-heading-actions">
          {kind === 'rituals' && (
            <span className="ritual-dt">
              DT de ritual <strong>{ritualDT ?? '—'}</strong>
            </span>
          )}
          {editable && kind !== 'inventory' && (
            <button
              type="button"
              className="btn btn-outline sheet-add-to-catalog"
              onClick={() => setView(view === 'mine' ? 'catalog' : 'mine')}
            >
              {view !== 'mine' ? (
                <>
                  <ArrowLeft size={14} /> Voltar
                </>
              ) : (
                <>
                  <Plus size={14} /> Adicionar
                </>
              )}
            </button>
          )}
        </div>
      </div>
      {error && (
        <div role="alert" className="notice notice-error">
          {error}
        </div>
      )}
      {['inventory', 'abilities', 'rituals'].includes(kind) && (
        <div
          className="item-catalog-tabs"
          role="group"
          aria-label={
            kind === 'inventory'
              ? 'Itens do inventário'
              : kind === 'rituals'
                ? 'Rituais da ficha'
                : 'Habilidades da ficha'
          }
        >
          <button type="button" aria-pressed={view === 'catalog'} onClick={() => setView('catalog')}>
            {kind === 'inventory' ? 'Itens' : 'Catálogo'}
          </button>
          <button type="button" aria-pressed={view === 'homebrew'} onClick={() => setView('homebrew')}>
            Homebrew
          </button>
          <button type="button" aria-pressed={view === 'mine'} onClick={() => setView('mine')}>
            {kind === 'inventory' ? 'Meus Itens' : kind === 'rituals' ? 'Meus Rituais' : 'Minhas Habilidades'}
          </button>
        </div>
      )}
      {SHEET_HOMEBREW_TYPES[kind] && view === 'homebrew' && (
        <HomebrewCatalog
          models={models}
          types={SHEET_HOMEBREW_TYPES[kind]}
          campaignId={campaignId}
          editable={editable}
          busy={busy || loading || uncertain}
          loading={loading || modelsLoading}
          onAdd={add}
          onRefresh={refreshHomebrew}
        />
      )}
      {kind === 'inventory' && view === 'catalog' && (
        <>
          {itemCatalog.isError && (
            <p role="status" className="notice">
              Catálogo oficial indisponível. O inventário existente continua acessível.
            </p>
          )}
          {itemCatalog.isPending ? (
            <p className="hint" role="status">
              Carregando itens…
            </p>
          ) : (
            <OfficialItemCatalog
              items={itemCatalog.data ?? []}
              skills={sheet.skills}
              editable={editable}
              busy={busy || loading || uncertain}
              onAdd={addOfficial}
            />
          )}
        </>
      )}
      {kind === 'abilities' && view === 'catalog' && (
        <>
          {catalogError && (
            <p role="status" className="notice">
              {catalogError}
            </p>
          )}
          <OfficialAbilityCatalog
            abilities={abilities}
            origins={origins}
            sheet={sheet}
            editable={editable}
            busy={busy || loading || uncertain}
            onAdd={addManualCatalog}
          />
        </>
      )}
      {kind === 'rituals' && view === 'catalog' && (
        <>
          {catalogError && (
            <p role="status" className="notice">
              {catalogError}
            </p>
          )}
          <OfficialRitualCatalog
            rows={rituals}
            sheet={sheet}
            instances={rows}
            editable={editable}
            busy={busy || loading || uncertain}
            roll={ritualRoll}
            onClaim={claimRitual}
            onManual={(row, element) => addManualCatalog(row, 'rituals', element)}
          />
        </>
      )}
      {(!['inventory', 'abilities', 'rituals'].includes(kind) || view === 'mine') && (
        <>
          {kind === 'abilities' && selectedOfficial.has('combatente_trilha_a_favorita') && (
            <label className="favorite-weapon-choice">
              Arma favorita{' '}
              <select
                disabled={!editable}
                value={sheet.modules?.ability_settings_v1?.favorite_weapon ?? ''}
                onChange={event =>
                  change(d => {
                    d.sheet_data.modules.ability_settings_v1 = {
                      ...d.sheet_data.modules.ability_settings_v1,
                      favorite_weapon: event.target.value,
                    }
                  })
                }
              >
                <option value="">Escolher arma</option>
                {rows
                  .filter(row => row.data?.snapshot?.type === 'weapon' && row.data.quantity > 0)
                  .map(row => (
                    <option value={row.id} key={row.id}>
                      {row.data.snapshot.name}
                    </option>
                  ))}
              </select>
            </label>
          )}
          {kind === 'abilities' && ownedOfficial.length > 0 && (
            <div className="official-ability-owned">
              <h3>Habilidades oficiais da ficha</h3>
              {ownedOfficial.map(row => (
                <details className="item-catalog-entry" key={row.id}>
                  <summary>
                    <strong>{row.name}</strong>
                    <small>{selectedOfficial.has(row.id) ? 'Escolhido' : `NEX ${row.nex}%`}</small>
                  </summary>
                  <p>{row.data.efeito ?? row.data.efeito_resumido}</p>
                  {row.data.afinidade_efeito && <p>Afinidade: {row.data.afinidade_efeito}</p>}
                </details>
              ))}
            </div>
          )}
          {inventory && !loading && (
            <div className={`inventory-overview${inventory.overloaded ? ' is-overloaded' : ''}`}>
              <div className="inventory-categories" aria-label="Itens por categoria">
                <span>Itens por categoria</span>
                {INVENTORY_CATEGORIES.map((category, index) => {
                  const extended = inventory.extended.includes(category)
                  return (
                    <span
                      className={`inventory-category${extended ? ' is-extended' : ''}`}
                      key={category}
                      title={
                        extended
                          ? `Categoria estendida: a patente permite ${inventory.limits[index - 1]}. Não bloqueia nada.`
                          : undefined
                      }
                    >
                      Cat. {category} <strong>{inventory.counts[category]}</strong>
                      {extended && <small className="inventory-extended">estendida</small>}
                    </span>
                  )
                })}
                {inventory.outsideRank > 0 && (
                  <span
                    className={`inventory-category${inventory.outsideExtended ? ' is-extended' : ''}`}
                    title={
                      inventory.outsideExtended ? 'Categoria estendida: acima do que a patente permite.' : undefined
                    }
                  >
                    Acima de IV <strong>{inventory.outsideRank}</strong>
                    {inventory.outsideExtended && <small className="inventory-extended">estendida</small>}
                  </span>
                )}
                {inventory.uncategorized > 0 && (
                  <span className="inventory-category">
                    Sem cat. <strong>{inventory.uncategorized}</strong>
                  </span>
                )}
              </div>
              <div className="inventory-load">
                <span>
                  Carga{' '}
                  <strong>
                    {inventory.used} / {inventory.maximum ?? '—'}
                  </strong>
                </span>
                {inventory.maximum !== null && (
                  <div
                    className="inventory-load-track"
                    role="progressbar"
                    aria-label="Carga do personagem"
                    aria-valuenow={Math.min(inventory.used, inventory.maximum)}
                    aria-valuemin={0}
                    aria-valuemax={inventory.maximum}
                  >
                    <span style={{width: `${Math.min(100, (inventory.used / inventory.maximum) * 100)}%`}} />
                  </div>
                )}
                {inventory.overloaded && <strong className="inventory-overload-label">Sobrecarregado</strong>}
              </div>
              {inventory.assumed > 0 && (
                <small>* {inventory.assumed} item(ns) sem espaço registrado usam 1 espaço padrão.</small>
              )}
            </div>
          )}
          {loading ? (
            <p role="status">Carregando conteúdos…</p>
          ) : (
            !visible.length && !ownedOfficial.length && <p className="hint">Nenhum conteúdo associado.</p>
          )}
          {uncertain && (
            <p className="notice">
              Resultado da inclusão não confirmado. Recarregue e confira a lista antes de repetir.
            </p>
          )}
          <div className="content-actions">
            <button
              type="button"
              className="icon-action"
              title="Recarregar lista"
              aria-label="Recarregar lista"
              disabled={busy}
              onClick={() => {
                if (window.confirm('Recarregar itens? Alterações locais de itens serão descartadas.'))
                  run(async () => {}, {reload: true})
              }}
            >
              <RotateCcw size={16} />
            </button>
            {editable && (
              <details className="content-add">
                <summary className="content-add-trigger">
                  <Plus size={16} aria-hidden="true" />
                  {kind === 'rituals' ? 'Novo ritual' : kind === 'inventory' ? 'Novo item' : 'Nova habilidade'}
                </summary>
                <div className="content-add-body">
                  <fieldset disabled={busy || uncertain || loading}>
                    <p className="hint">
                      Para algo completo (dano, círculo, variações, efeitos), crie no Homebrew e adicione pela aba
                      Homebrew.
                    </p>
                    <details>
                      <summary>Cadastro manual simples</summary>
                      <TextField
                        label="Nome do conteúdo"
                        maxLength={120}
                        value={draft.name}
                        onChange={v => setDraft(d => ({...d, name: v}))}
                      />
                      <SelectField label="Tipo" value={draft.type} onChange={v => setDraft(d => ({...d, type: v}))}>
                        {TYPES[kind].map(t => (
                          <option key={t} value={t}>
                            {LABELS[t]}
                          </option>
                        ))}
                      </SelectField>
                      <TextField
                        multiline
                        label="Descrição"
                        value={draft.description}
                        onChange={v => setDraft(d => ({...d, description: v}))}
                      />
                      <SelectField
                        label="Elemento"
                        value={draft.element}
                        onChange={v => setDraft(d => ({...d, element: v}))}
                      >
                        <option value="">Nenhum</option>
                        {['morte', 'sangue', 'conhecimento', 'energia', 'medo', 'realidade'].map(e => (
                          <option key={e} value={e}>
                            {e}
                          </option>
                        ))}
                      </SelectField>
                      {kind !== 'inventory' && (
                        <>
                          <NumberField
                            label="Custo PE manual"
                            min={0}
                            value={draft.cost}
                            onChange={v => setDraft(d => ({...d, cost: v}))}
                          />
                          <TextField
                            label="Pré-requisitos (anotação)"
                            maxLength={2000}
                            value={draft.prerequisites}
                            onChange={v => setDraft(d => ({...d, prerequisites: v}))}
                          />
                        </>
                      )}
                      <button type="button" className="btn btn-accent" onClick={() => add()}>
                        Adicionar à ficha
                      </button>
                    </details>
                  </fieldset>
                </div>
              </details>
            )}
          </div>
          {ritualCards && !loading && visible.length > 0 && (
            <RitualFilters
              filters={ritualFilters}
              onChange={(key, value) => setRitualFilters(current => ({...current, [key]: value}))}
              label="Buscar nos meus rituais"
              includeReality
              count={matchedRituals.size}
            />
          )}
          {matchedRituals?.size === 0 && visible.length > 0 && <p className="hint">Nenhum ritual encontrado.</p>}
          <div className={ritualCards ? 'ritual-card-list' : 'sheet-content-list'}>
            {visible.map(row => (
              <div key={row.id} hidden={Boolean(matchedRituals && !matchedRituals.has(row.id))}>
                <InstanceEditor
                  row={row}
                  client={client}
                  editable={editable}
                  busy={busy}
                  models={models}
                  kind={kind}
                  onEquipment={onEquipment}
                  attack={attacks?.get(row.id)}
                  sheet={sheet}
                  rows={rows}
                  ritual={ritualCards?.get(row.id)}
                  ritualRoll={ritualRoll}
                  saveInstance={saveInstance}
                  onCommitted={saved => {
                    setRows(entries =>
                      entries.map(item => (item.id === saved.id && item.revision < saved.revision ? saved : item))
                    )
                    acceptInstance(saved)
                  }}
                  refresh={() => load(true)}
                  onRemove={r => {
                    if (window.confirm('Remover esta instância? O modelo original será preservado.'))
                      run(async () => {
                        await createCharacterRepository(client).remove('content_instances', r)
                        setRows(rows => rows.filter(row => row.id !== r.id))
                      })
                  }}
                />
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  )
}
