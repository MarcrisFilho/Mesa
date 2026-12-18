import useSessionSheetWriter from './useSessionSheetWriter.js'
import {useCallback, useEffect, useId, useMemo, useRef, useState} from 'react'
import {useQuery} from '@tanstack/react-query'
import {ChevronDown, Link2, PenLine, Plus, RotateCcw, Settings2, Trash2, X} from 'lucide-react'
import WalletCounter from './WalletCounter.jsx'
import {validateDocument} from '../../domain/contracts'
import {createCharacterRepository} from '../../lib/character-repository'
import {currentQueryIdentity, fetchCached} from '../../lib/query-cache.js'
import {catalogQuery, homebrewModelsQuery} from '../../lib/mesa-queries.js'
import {homebrewInstancePlan, SHEET_HOMEBREW_TYPES} from '../../domain/creations.js'
import HomebrewCatalog from './HomebrewCatalog'
import {CheckField, NumberField, SelectField, TextField} from './Fields'
import ContentGlyph from './ContentGlyph.jsx'
import {ArchiveSearch, ArchiveSources, ArchiveToast, KitDialog} from './ContentArchive.jsx'
import './content-panel.css'
import {ElementTag} from '../UI'
import ContentImage from './ContentImage'
import {collectEffectSources} from '../../domain/effects/sources.js'
import {transitionEffectState} from '../../domain/effects/engine.js'
import {officialItemSnapshot} from '../../domain/rules/official-item.js'
import {equipmentBase, equipmentConfiguration} from '../../domain/rules/equipment-customization.js'
import {combatAttacks} from '../../domain/rules/combat-attacks.js'
import {chosenSkill} from '../../domain/rules/official-item-effects.js'
import {
  BACKPACK_CAPACITY_BONUS,
  INVENTORY_CATEGORIES,
  formatItemWeight,
  inventoryItemSummary,
  inventoryOverview,
  parseItemWeight,
} from '../../domain/rules/inventory-overview.js'
import {manualCatalogInstance} from '../../domain/rules/manual-catalog-content.js'
import OfficialItemCatalog from './OfficialItemCatalog'
import OfficialAbilityCatalog from './OfficialAbilityCatalog'
import OfficialRitualCatalog, {RitualArchiveFilters} from './OfficialRitualCatalog'
import RitualCard from './RitualCard.jsx'
import {ritualCardData, ritualCatalogData, ritualSearchKey} from './ritual-card-data.js'
import {paranormalDifficulty} from '../../domain/rules/character-calculations.js'
import {SHEET_OVERRIDE_MODULE} from '../../domain/rules/sheet-overrides.js'
import OverrideField, {writeOverride} from './OverrideField.jsx'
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
  fresh,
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
  const slots =
    item && Number.isFinite(item.slots) ? `${formatItemWeight(item.slots)}${item.assumedSlots ? '*' : ''}` : null
  // Item criado na própria ficha (sem catálogo nem Homebrew): o peso é editável aqui.
  const customWeight =
    editable && !row.source_creation_id && !catalogItem && ['item', 'equipment'].includes(content.type)
  const summary = (
    <summary className="kit-row">
      <span className="kit-row-glyph">
        <ContentGlyph snapshot={content} attack={attack} size={22} />
      </span>
      <span className="kit-row-main">
        <strong title={content.name}>{content.name}</strong>
        {item ? (
          <span className="kit-row-meta">
            {item.weapon && item.damage && <span>{item.damage}</span>}
            {item.weapon && item.critical && <span>Crít. {item.critical}</span>}
            {item.weapon && item.range && <span>{item.range}</span>}
            {item.category && <span>Cat. {item.category}</span>}
            {kind === 'inventory' && equipmentConfiguration({...row, data}).upgrades.length > 0 && (
              <span className="kit-row-flag">Personalizado</span>
            )}
          </span>
        ) : (
          <span className="kit-row-meta">
            <span>{LABELS[content.type] ?? content.type}</span>
            {content.mechanics?.costs?.pe != null && <span>{content.mechanics.costs.pe} PE</span>}
            {content.element && <ElementTag element={content.element} />}
          </span>
        )}
      </span>
      <span className="kit-row-side">
        {data.quantity > 1 && <span className="kit-row-qty">×{data.quantity}</span>}
        {data.equipped && (
          <span className="kit-row-equipped" title="Equipado">
            <span className="visually-hidden">Equipado</span>
          </span>
        )}
        {item?.backpack ? (
          <span
            className="kit-row-slots is-bonus"
            title={`Não ocupa espaço e aumenta a capacidade de carga em ${BACKPACK_CAPACITY_BONUS}`}
          >
            +{BACKPACK_CAPACITY_BONUS}
            <small>carga</small>
          </span>
        ) : (
          slots != null && (
            <span className="kit-row-slots" title={`Ocupa ${slots} espaço(s)`}>
              {slots}
              <small>esp</small>
            </span>
          )
        )}
      </span>
      <ChevronDown className="kit-row-chevron" size={16} aria-hidden="true" />
    </summary>
  )
  const detail = (
    <div className="kit-detail">
      {!ritual && editable && configurable && (
        <div className="content-detail-heading">
          <button
            type="button"
            className="kit-btn"
            disabled={busy || dirty}
            title="Personalizar equipamento"
            aria-label={`Personalizar ${content.name}`}
            onClick={() => onEquipment?.(row.id)}
          >
            <Settings2 size={15} aria-hidden="true" /> Personalizar
          </button>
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
            <dt>Peso (espaço)</dt>
            <dd>
              {customWeight ? (
                <WeightInput
                  value={
                    Number.isFinite(data.state?.custom_weight)
                      ? data.state.custom_weight
                      : (content.mechanics.weight ?? null)
                  }
                  onCommit={weight => {
                    const state = {...data.state}
                    if (weight === null) delete state.custom_weight
                    else state.custom_weight = weight
                    update({state})
                  }}
                />
              ) : (
                <>
                  {formatItemWeight(item.slots)}
                  {item.assumedSlots ? ' (padrão)' : ''}
                </>
              )}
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
              {LABELS[item.type] ?? item.type}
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
        <details
          className={`kit-entry${fresh ? ' is-fresh' : ''}`}
          data-tint={content.element || undefined}
          data-unsaved-content={dirty ? 'true' : undefined}
        >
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
const KIND_COPY = {
  inventory: {
    title: 'Inventário',
    add: 'Adicionar ao inventário',
    addHint: 'Escolha do catálogo oficial ou das suas criações. Toque em um cartão para ver os detalhes.',
    create: 'Criar item',
    empty: 'Mochila vazia. Adicione equipamentos do catálogo ou crie um item seu.',
    catalog: 'Catálogo oficial',
  },
  abilities: {
    title: 'Habilidades e poderes',
    add: 'Adicionar habilidade',
    addHint: 'Habilidades de classe, poderes, trilhas, origens e poderes paranormais.',
    create: 'Criar habilidade',
    empty: 'Nenhuma habilidade ainda. Adicione do catálogo ou crie uma sua.',
    catalog: 'Catálogo oficial',
  },
  rituals: {
    title: 'Rituais',
    add: 'Aprender ritual',
    addHint: 'Rituais do livro e os que você criou no Homebrew. Os dados já rolam daqui.',
    create: 'Criar ritual',
    empty: 'Nenhum ritual conhecido. Aprenda um do catálogo ou crie o seu.',
    catalog: 'Catálogo oficial',
  },
}
const ELEMENT_OPTIONS = [
  ['', 'Nenhum'],
  ['sangue', 'Sangue'],
  ['morte', 'Morte'],
  ['conhecimento', 'Conhecimento'],
  ['energia', 'Energia'],
  ['medo', 'Medo'],
]
const searchKey = value =>
  String(value ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLocaleLowerCase('pt-BR')

function WeightInput({value, onCommit}) {
  const [text, setText] = useState(value === null ? '' : formatItemWeight(value))
  const parsed = parseItemWeight(text)
  const invalid = Number.isNaN(parsed)
  return (
    <input
      className="kit-weight-input"
      inputMode="decimal"
      aria-label="Peso do item"
      aria-invalid={invalid || undefined}
      placeholder="1"
      size={5}
      value={text}
      onChange={event => setText(event.target.value)}
      onBlur={() => {
        if (!invalid && parsed !== value) onCommit(parsed)
      }}
      onKeyDown={event => {
        if (event.key === 'Enter') {
          event.preventDefault()
          event.currentTarget.blur()
        }
      }}
    />
  )
}

// Criação rápida: só o essencial. Para algo completo existe o Homebrew.
function KitCreate({kind, busy, onCreate, onClose}) {
  const [draft, setDraft] = useState({
    name: '',
    description: '',
    type: TYPES[kind][kind === 'inventory' ? 2 : 0],
    element: '',
    cost: null,
    weight: '',
  })
  const nameId = useId()
  const set = patch => setDraft(current => ({...current, ...patch}))
  const weightInvalid = kind === 'inventory' && Number.isNaN(parseItemWeight(draft.weight))
  const ready = draft.name.trim().length > 0 && !weightInvalid
  // A ficha inteira já é um <form>: aqui não pode haver outro, então o envio é manual.
  async function submit() {
    if (!ready || busy) return
    if (await onCreate(draft)) onClose()
  }
  return (
    <KitDialog
      className="kit-create"
      title={KIND_COPY[kind].create}
      subtitle={
        kind === 'inventory'
          ? 'Nome, descrição e peso. O peso entra sozinho na carga do inventário.'
          : 'O básico para usar na mesa. Efeitos e rolagens se cria no Homebrew.'
      }
      onClose={onClose}
    >
      <div className="kit-create-form">
        <label htmlFor={nameId}>Nome</label>
        <input
          id={nameId}
          autoFocus
          maxLength={120}
          value={draft.name}
          placeholder={
            kind === 'inventory' ? 'Ex.: Lanterna tática' : kind === 'rituals' ? 'Ex.: Selo de Proteção' : 'Ex.: Faro'
          }
          onChange={event => set({name: event.target.value})}
          onKeyDown={event => {
            if (event.key === 'Enter') {
              event.preventDefault()
              void submit()
            }
          }}
        />
        {kind === 'inventory' && (
          <label>
            Peso / carga (espaços)
            <input
              inputMode="decimal"
              maxLength={8}
              placeholder="Ex.: 1 ou 0,5 (vazio = 1)"
              aria-invalid={weightInvalid || undefined}
              value={draft.weight}
              onChange={event => set({weight: event.target.value})}
            />
            {weightInvalid && <small className="kit-field-error">Use um número, como 2 ou 0,5.</small>}
          </label>
        )}
        {kind === 'abilities' && (
          <div className="kit-create-pair">
            <label>
              Tipo
              <select value={draft.type} onChange={event => set({type: event.target.value})}>
                {TYPES.abilities.map(type => (
                  <option key={type} value={type}>
                    {LABELS[type]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Custo em PE
              <input
                type="number"
                min={0}
                max={99}
                inputMode="numeric"
                placeholder="—"
                value={draft.cost ?? ''}
                onChange={event => set({cost: event.target.value === '' ? null : Number(event.target.value)})}
              />
            </label>
          </div>
        )}
        {kind === 'rituals' && (
          <div className="kit-create-pair">
            <label>
              Elemento
              <select value={draft.element} onChange={event => set({element: event.target.value})}>
                {ELEMENT_OPTIONS.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Custo em PE
              <input
                type="number"
                min={0}
                max={99}
                inputMode="numeric"
                placeholder="—"
                value={draft.cost ?? ''}
                onChange={event => set({cost: event.target.value === '' ? null : Number(event.target.value)})}
              />
            </label>
          </div>
        )}
        <label>
          Descrição
          <textarea
            rows={5}
            maxLength={10000}
            value={draft.description}
            placeholder="O que é, como funciona, de onde veio…"
            onChange={event => set({description: event.target.value})}
          />
        </label>
        <div className="kit-create-actions">
          <button type="button" className="kit-btn" onClick={onClose}>
            Cancelar
          </button>
          <button type="button" className="kit-btn kit-btn-primary" disabled={!ready || busy} onClick={submit}>
            <Plus size={15} aria-hidden="true" /> {KIND_COPY[kind].create}
          </button>
        </div>
      </div>
    </KitDialog>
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
    [archive, setArchive] = useState(null),
    [creating, setCreating] = useState(false),
    [toast, setToast] = useState(null),
    [fresh, setFresh] = useState(() => new Set()),
    [listSearch, setListSearch] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [modelsLoading, setModelsLoading] = useState(false),
    [uncertain, setUncertain] = useState(false),
    [loading, setLoading] = useState(true)
  const copy = KIND_COPY[kind]
  const itemCatalog = useQuery({
    ...catalogQuery(client, currentQueryIdentity(), 'official_items'),
    enabled: active && kind === 'inventory' && archive === 'catalog',
    refetchOnReconnect: false,
  })
  const ritualRoll = onRitualRoll ? {start: onRitualRoll, busy: ritualRolling, visibility: ritualVisibility} : null
  const [ritualFilters, setRitualFilters] = useState({element: 'Todos', circle: 0, search: ''})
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
  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(null), 2600)
    return () => clearTimeout(timer)
  }, [toast])
  useEffect(() => {
    if (!fresh.size) return
    const timer = setTimeout(() => setFresh(new Set()), 2400)
    return () => clearTimeout(timer)
  }, [fresh])
  // Avisa o que entrou na ficha sem fechar a janela: dá para adicionar vários seguidos.
  function announce(name, added) {
    setToast({text: `${name} entrou na ficha`, at: Date.now()})
    if (added?.id) setFresh(current => new Set(current).add(added.id))
  }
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
  async function insertInstance(payload, name) {
    let added = null
    const ok = await run(
      async () => {
        added = await createCharacterRepository(client).insert('content_instances', payload)
        setRows(r => [...r, added])
      },
      {insert: true}
    )
    if (ok) announce(name, added)
    return ok
  }
  async function add(model, manual) {
    const plan = model ? homebrewInstancePlan(model, target, campaignId) : null
    let snapshot = plan?.snapshot
    if (!snapshot) {
      snapshot = {
        schema_version: 1,
        name: manual.name.trim(),
        type: manual.type,
        description: manual.description,
        secondary_elements: [],
        rules,
        mechanics: {},
        effects: [],
      }
      if (manual.element) snapshot.element = manual.element
      const weight = parseItemWeight(manual.weight)
      if (Number.isFinite(weight) && ['item', 'equipment'].includes(manual.type)) snapshot.mechanics.weight = weight
      if (['power', 'ability', 'ritual'].includes(manual.type)) {
        snapshot.mechanics.costs = manual.cost === null || !Number.isFinite(manual.cost) ? {} : {pe: manual.cost}
        snapshot.mechanics.properties = {prerequisites_text: ''}
      }
    }
    const data = newInstance(snapshot)
    if (model) data.state = {homebrew_id: model.id}
    if (!validateDocument('instance', data)) {
      setError(
        model
          ? 'Esta criação tem campos fora do formato da ficha. Abra-a no Homebrew, salve de novo e tente outra vez.'
          : 'Revise o nome e a descrição do conteúdo.'
      )
      return false
    }
    return insertInstance({...target, source_creation_id: plan?.sourceCreationId ?? null, data}, snapshot.name)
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
      await insertInstance({...target, data}, row.name)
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
    if (ok) announce(row.name)
  }
  async function addManualCatalog(row, family, element) {
    let data
    try {
      data = manualCatalogInstance(row, family, element, rules)
    } catch (cause) {
      setError(cause.message)
      return
    }
    await insertInstance({...target, data}, data.snapshot.name)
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
  // Quantas vezes cada entrada do catálogo ou do Homebrew já está na ficha (selo no cartão).
  const owned = useMemo(() => {
    const counts = new Map()
    const bump = key => key && counts.set(key, (counts.get(key) ?? 0) + 1)
    for (const row of visible) {
      bump(row.data.snapshot.mechanics?.properties?.catalog_id)
      bump(row.data.state?.homebrew_id)
    }
    return counts
  }, [visible])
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
  const matchedRows = useMemo(() => {
    if (ritualCards) return matchedRituals
    const needle = searchKey(listSearch.trim())
    if (!needle) return null
    return new Set(visible.filter(row => searchKey(row.data.snapshot.name).includes(needle)).map(row => row.id))
  }, [ritualCards, matchedRituals, listSearch, visible])
  const ritualDifficulty = useMemo(
    () => (kind === 'rituals' ? paranormalDifficulty(sheet, sharedInstances ?? rows) : null),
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
  // As que entraram à mão pelo catálogo aparecem em "Adicionadas", onde dá para editar e remover.
  const ownedOfficial =
    kind === 'abilities'
      ? abilities.filter(
          row =>
            (selectedOfficial.has(row.id) && !owned.has(row.id)) ||
            (row.family === sheet?.identity.class?.id &&
              row.nex <= (sheet?.identity.nex ?? 0) &&
              (row.group_name === 'classe' ||
                (row.group_name === 'trilha' && row.track === sheet?.identity.path?.label)))
        )
      : []
  const disabled = busy || loading || uncertain
  const sources = [
    ['catalog', copy.catalog],
    ['homebrew', 'Homebrew', models.filter(model => SHEET_HOMEBREW_TYPES[kind]?.includes(model.document?.type)).length],
  ]
  const loadPercent = inventory?.maximum > 0 ? Math.min(100, Math.round((inventory.used / inventory.maximum) * 100)) : 0
  const empty = !loading && !visible.length && !ownedOfficial.length
  return (
    <section className={`sheet-section content-panel kit-panel ${kind}-panel`}>
      <div className="section-heading-inline kit-heading">
        <h2>{copy.title}</h2>
        <div className="kit-actions">
          {kind === 'rituals' && (
            <details className="ritual-dt">
              <summary title={editable ? 'Editar DT de ritual' : undefined}>
                DT de ritual{' '}
                <strong
                  className={ritualDifficulty?.overridden ? 'is-overridden' : undefined}
                  title={
                    ritualDifficulty?.overridden
                      ? `Editada à mão. Original: ${ritualDifficulty.automatic ?? '—'}`
                      : undefined
                  }
                >
                  {ritualDifficulty?.total ?? '—'}
                </strong>
              </summary>
              {editable && (
                <OverrideField
                  label="DT de rituais"
                  numeric
                  value={sheet.modules?.[SHEET_OVERRIDE_MODULE]?.ritual_dc}
                  automatic={ritualDifficulty?.automatic}
                  invalid={
                    ritualDifficulty?.overridden === false && Boolean(sheet.modules?.[SHEET_OVERRIDE_MODULE]?.ritual_dc)
                  }
                  onChange={value =>
                    change(d => writeOverride(d.sheet_data, SHEET_OVERRIDE_MODULE, 'ritual_dc', value, true))
                  }
                />
              )}
            </details>
          )}
          {editable && (
            <>
              <button
                type="button"
                className="kit-btn kit-btn-primary"
                aria-haspopup="dialog"
                onClick={() => setArchive('catalog')}
              >
                <Plus size={15} aria-hidden="true" />
                <span>Adicionar</span>
              </button>
              <button
                type="button"
                className="kit-btn kit-create-trigger"
                aria-haspopup="dialog"
                onClick={() => setCreating(true)}
              >
                <PenLine size={14} aria-hidden="true" />
                <span>{copy.create}</span>
              </button>
            </>
          )}
        </div>
      </div>
      {error && (
        <div role="alert" className="notice notice-error">
          {error}
        </div>
      )}
      {uncertain && (
        <p className="notice">
          Resultado da inclusão não confirmado.{' '}
          <button
            type="button"
            className="kit-link"
            disabled={busy}
            onClick={() => run(async () => {}, {reload: true})}
          >
            Recarregar a lista
          </button>{' '}
          e conferir antes de repetir.
        </p>
      )}
      {inventory && !loading && (
        <div className={`kit-load${inventory.overloaded ? ' is-overloaded' : ''}`}>
          <div className="kit-load-head">
            <span className="kit-load-label">Carga</span>
            <strong className="kit-load-value">
              {formatItemWeight(inventory.used)}
              <small>/ {inventory.maximum ?? '—'}</small>
            </strong>
            {inventory.backpackBonus > 0 && (
              <span className="kit-load-bonus" title="A mochila militar aumenta a capacidade de carga">
                +{inventory.backpackBonus} mochila
              </span>
            )}
            {inventory.overloaded && <strong className="inventory-overload-label">Sobrecarregado</strong>}
          </div>
          {inventory.maximum !== null && (
            <div
              className="kit-load-track"
              role="progressbar"
              aria-label="Carga do personagem"
              aria-valuenow={Math.min(inventory.used, inventory.maximum)}
              aria-valuemin={0}
              aria-valuemax={inventory.maximum}
            >
              <span style={{'--fill': `${loadPercent}%`}} />
            </div>
          )}
          <ul className="kit-load-cats" aria-label="Itens por categoria">
            {INVENTORY_CATEGORIES.map((category, index) => {
              const extended = inventory.extended.includes(category)
              return (
                <li
                  className={
                    `${extended ? 'is-extended' : ''}${inventory.counts[category] ? '' : ' is-zero'}`.trim() ||
                    undefined
                  }
                  key={category}
                  title={
                    extended
                      ? `Categoria estendida: a patente permite ${inventory.limits[index - 1]}. Não bloqueia nada.`
                      : undefined
                  }
                >
                  <span>Cat. {category}</span>
                  <strong>{inventory.counts[category]}</strong>
                  {extended && <small className="inventory-extended">estendida</small>}
                </li>
              )
            })}
            {inventory.outsideRank > 0 && (
              <li
                className={inventory.outsideExtended ? 'is-extended' : undefined}
                title={inventory.outsideExtended ? 'Categoria estendida: acima do que a patente permite.' : undefined}
              >
                <span>Acima de IV</span>
                <strong>{inventory.outsideRank}</strong>
              </li>
            )}
            {inventory.uncategorized > 0 && (
              <li>
                <span>Sem cat.</span>
                <strong>{inventory.uncategorized}</strong>
              </li>
            )}
          </ul>
          {inventory.assumed > 0 && (
            <small className="kit-load-note">
              * {inventory.assumed} item(ns) sem espaço registrado usam 1 espaço padrão.
            </small>
          )}
          <WalletCounter
            value={sheet.modules?.wallet_v1?.money}
            editable={editable}
            onChange={money =>
              change(d => {
                d.sheet_data.modules.wallet_v1 = {...d.sheet_data.modules.wallet_v1, money}
              })
            }
          />
        </div>
      )}
      {kind === 'abilities' && selectedOfficial.has('combatente_trilha_a_favorita') && (
        <label className="kit-inline-field">
          <span>Arma favorita</span>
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
      {ritualCards && !loading && visible.length > 3 && (
        <RitualArchiveFilters
          filters={ritualFilters}
          onChange={(key, value) => setRitualFilters(current => ({...current, [key]: value}))}
          label="Buscar nos meus rituais"
          includeReality
        />
      )}
      {!ritualCards && !loading && visible.length > 6 && (
        <div className="kit-filter">
          <ArchiveSearch
            label={kind === 'inventory' ? 'Filtrar inventário' : 'Filtrar habilidades'}
            placeholder={kind === 'inventory' ? 'Filtrar inventário' : 'Filtrar habilidades'}
            value={listSearch}
            onChange={setListSearch}
          />
        </div>
      )}
      {loading && (
        <div className="kit-skeleton" role="status" aria-label="Carregando conteúdos">
          <span />
          <span />
          <span />
        </div>
      )}
      {kind === 'abilities' && ownedOfficial.length > 0 && (
        <div className="kit-group">
          <h3 className="kit-group-title">Da classe e da evolução</h3>
          <div className="kit-list">
            {ownedOfficial.map(row => (
              <details className="kit-entry" key={row.id}>
                <summary className="kit-row">
                  <span className="kit-row-glyph">
                    <ContentGlyph family={row.family} element={row.element} snapshot={{type: 'ability'}} size={22} />
                  </span>
                  <span className="kit-row-main">
                    <strong>{row.name}</strong>
                    <span className="kit-row-meta">
                      <span>
                        {row.group_name === 'trilha'
                          ? (row.track ?? 'Trilha')
                          : row.group_name === 'poder'
                            ? 'Poder'
                            : row.family === 'paranormal'
                              ? 'Poder paranormal'
                              : 'Classe'}
                      </span>
                      {row.data.custo && row.data.custo !== '—' && <span>{row.data.custo}</span>}
                    </span>
                  </span>
                  <span className="kit-row-side">
                    <small className="kit-row-tag">
                      {selectedOfficial.has(row.id) ? 'Escolhido' : `NEX ${row.nex}%`}
                    </small>
                  </span>
                  <ChevronDown className="kit-row-chevron" size={16} aria-hidden="true" />
                </summary>
                <div className="kit-detail">
                  <p className="content-description-full">{row.data.efeito ?? row.data.efeito_resumido}</p>
                  {row.data.afinidade_efeito && <p className="hint">Afinidade: {row.data.afinidade_efeito}</p>}
                </div>
              </details>
            ))}
          </div>
        </div>
      )}
      {kind === 'abilities' && ownedOfficial.length > 0 && visible.length > 0 && (
        <h3 className="kit-group-title">Adicionadas</h3>
      )}
      {empty && (
        <div className="kit-empty">
          <span className="kit-empty-glyph" aria-hidden="true">
            <ContentGlyph
              snapshot={{type: kind === 'rituals' ? 'ritual' : kind === 'abilities' ? 'ability' : 'item'}}
              size={30}
            />
          </span>
          <p>{copy.empty}</p>
          {editable && (
            <div className="kit-empty-actions">
              <button type="button" className="kit-btn kit-btn-primary" onClick={() => setArchive('catalog')}>
                <Plus size={15} aria-hidden="true" /> Abrir catálogo
              </button>
              <button type="button" className="kit-btn" onClick={() => setCreating(true)}>
                <PenLine size={14} aria-hidden="true" /> {copy.create}
              </button>
            </div>
          )}
        </div>
      )}
      {matchedRows?.size === 0 && visible.length > 0 && <p className="kit-no-match">Nada com esse filtro.</p>}
      <div className={ritualCards ? 'ritual-card-list kit-ritual-list' : 'kit-list'}>
        {visible.map(row => (
          <div key={row.id} className="kit-slot" hidden={Boolean(matchedRows && !matchedRows.has(row.id))}>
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
              fresh={fresh.has(row.id)}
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
      {!loading && visible.length > 0 && (
        <div className="kit-foot">
          <button
            type="button"
            className="kit-link"
            disabled={busy}
            onClick={() => {
              if (window.confirm('Recarregar itens? Alterações locais de itens serão descartadas.'))
                run(async () => {}, {reload: true})
            }}
          >
            <RotateCcw size={13} aria-hidden="true" /> Recarregar lista
          </button>
        </div>
      )}
      {archive && editable && (
        <KitDialog
          className={`kit-archive kit-archive-${kind}`}
          title={copy.add}
          subtitle={copy.addHint}
          onClose={() => setArchive(null)}
          footer={<ArchiveToast toast={toast} />}
        >
          <ArchiveSources sources={sources} value={archive} onChange={setArchive} />
          {error && (
            <div role="alert" className="notice notice-error">
              {error}
            </div>
          )}
          <div className="kit-archive-body">
            {archive === 'homebrew' && SHEET_HOMEBREW_TYPES[kind] && (
              <HomebrewCatalog
                models={models}
                types={SHEET_HOMEBREW_TYPES[kind]}
                campaignId={campaignId}
                editable={editable}
                busy={disabled}
                loading={loading || modelsLoading}
                owned={owned}
                onAdd={model => add(model)}
                onRefresh={refreshHomebrew}
              />
            )}
            {kind === 'inventory' && archive === 'catalog' && (
              <>
                {itemCatalog.isError && (
                  <p role="status" className="notice">
                    Catálogo oficial indisponível. O inventário existente continua acessível.
                  </p>
                )}
                {itemCatalog.isPending ? (
                  <div className="kit-skeleton is-grid" role="status" aria-label="Carregando itens">
                    <span />
                    <span />
                    <span />
                    <span />
                  </div>
                ) : (
                  <OfficialItemCatalog
                    items={itemCatalog.data ?? []}
                    skills={sheet.skills}
                    editable={editable}
                    busy={disabled}
                    owned={owned}
                    onAdd={addOfficial}
                  />
                )}
              </>
            )}
            {kind === 'abilities' && archive === 'catalog' && (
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
                  busy={disabled}
                  owned={owned}
                  onAdd={addManualCatalog}
                />
              </>
            )}
            {kind === 'rituals' && archive === 'catalog' && (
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
                  busy={disabled}
                  roll={ritualRoll}
                  onClaim={claimRitual}
                  onManual={(row, element) => addManualCatalog(row, 'rituals', element)}
                />
              </>
            )}
          </div>
        </KitDialog>
      )}
      {creating && editable && (
        <KitCreate
          kind={kind}
          busy={disabled}
          onCreate={draft => add(null, draft)}
          onClose={() => setCreating(false)}
        />
      )}
    </section>
  )
}
