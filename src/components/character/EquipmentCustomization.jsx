import {useEffect, useId, useMemo, useRef, useState} from 'react'
import {Check, ChevronRight, Package, Pencil, Plus, Search, Settings2, Shield, Sparkles, Trash2, X} from 'lucide-react'
import {ElementTag} from '../UI.jsx'
import WeaponIcon from './WeaponIcon.jsx'
import {paranormalDifficulty} from '../../domain/rules/character-calculations.js'
import {combatAttacks} from '../../domain/rules/combat-attacks.js'
import {attackOverrideSummary} from '../../domain/rules/sheet-overrides.js'
import {
  accessorySkills,
  ADDITIONAL_FUNCTION,
  ammunitionChoices,
  categoryLabel,
  CURSE_ELEMENTS,
  PROTECTION_ELEMENTS,
  curseElement,
  ENHANCED,
  EQUIPMENT_RULES,
  EQUIPMENT_UPGRADES,
  EQUIPMENT_STATE,
  equipmentConfiguration,
  equipmentProfile,
  equipmentUpgradeError,
  findEquipmentSkill,
  LARGE_CALIBER_AMMUNITION,
  normalizeEquipmentName,
  ritualCanBeStored,
  validateEquipmentConfiguration,
} from '../../domain/rules/equipment-customization.js'
import {attackEquipmentEffect, equipmentActionDefinitions} from '../../domain/rules/equipment-effects.js'
import {AttackOverrideFields} from './OverrideField.jsx'
import './equipment-customization.css'

const typeLabels = {weapon: 'Arma', armor: 'Proteção', accessory: 'Acessório', ammunition: 'Munição'}
const actionTypes = {
  movement: 'Movimento',
  reaction: 'Reação',
  turn: 'Até o fim do turno',
  scene: 'Até o fim da cena',
  round: 'Uma rodada',
  once_per_round: 'Uma vez por rodada',
  once_per_scene: 'Uma vez por cena',
}
const requirements = {
  automatic_weapon: 'Arma automática',
  firearm: 'Arma de fogo',
  short_or_long_bullets: 'Balas curtas ou longas',
  heavy_armor: 'Proteção pesada',
  light_armor: 'Proteção leve',
  melee_weapon: 'Arma corpo a corpo',
}
const arrow = <ChevronRight size={14} aria-hidden="true" />
const capitalize = value => value?.charAt(0).toUpperCase() + value?.slice(1)
const damageLabel = attack =>
  [...(attack?.damage ?? []), ...(attack?.extraDamage ?? [])]
    .map(
      die =>
        `${die.count}d${die.sides}${die.modifier > 0 ? '+' + die.modifier : die.modifier || ''}${die.damageType ? ' ' + die.damageType : ''}`
    )
    .join(' + ')
const effectLabels = {
  defense_bonus: 'Defesa',
  attribute_bonus: 'Atributo',
  element_resistance: 'Resistência',
  mental_resistance: 'Resistência mental',
  movement_meters_bonus: 'Deslocamento (m)',
  ability_power_ritual_dc_bonus: 'DT',
  max_hp_bonus: 'PV máximo',
  max_pe_bonus: 'PE máximo',
  armor_damage_resistance_set: 'RD física',
}

function EquipmentHeadingIcon({profile, snapshot}) {
  if (profile.type === 'weapon') return <WeaponIcon attack={{name: snapshot.name}} snapshot={snapshot} />
  const Icon = profile.type === 'armor' ? Shield : profile.type === 'accessory' ? Sparkles : Package
  return <Icon size={25} strokeWidth={1.5} aria-hidden="true" />
}

function Parameters({entry, application, profile, configuration, sheet, rituals, onChange, onDice}) {
  const inputs = []
  if (entry.parameters?.skill) {
    const skills = accessorySkills(sheet)
    let possible = skills
    const base = findEquipmentSkill(sheet, profile.baseSkill)
    if (entry.id === ADDITIONAL_FUNCTION) possible = skills.filter(skill => skill.id !== base)
    if (entry.id === ENHANCED)
      possible = skills.filter(skill =>
        [base, configuration.upgrades.find(upgrade => upgrade.id === ADDITIONAL_FUNCTION)?.skill].includes(skill.id)
      )
    inputs.push(
      <label key="skill">
        Perícia
        <select value={application.skill ?? ''} onChange={event => onChange({skill: event.target.value})}>
          <option value="">Escolha a perícia</option>
          {possible.map(skill => (
            <option key={skill.id} value={skill.id}>
              {skill.name}
            </option>
          ))}
        </select>
      </label>
    )
  }
  const elementKey = entry.parameters?.targetElement ? 'targetElement' : entry.element === 'variable' ? 'element' : null
  if (elementKey)
    inputs.push(
      <label key={elementKey}>
        {elementKey === 'targetElement' ? 'Elemento do alvo' : 'Elemento'}
        <select value={application[elementKey] ?? ''} onChange={event => onChange({[elementKey]: event.target.value})}>
          <option value="">Escolha o elemento</option>
          {(elementKey === 'targetElement' ? CURSE_ELEMENTS : PROTECTION_ELEMENTS).map(element => (
            <option key={element} value={element}>
              {capitalize(element)}
            </option>
          ))}
        </select>
      </label>
    )
  if (elementKey === 'targetElement')
    inputs.push(
      <button
        key="die"
        type="button"
        className="btn btn-outline"
        onClick={() => onDice('1d4', entry.name, result => onChange({targetElement: CURSE_ELEMENTS[result - 1]}))}
      >
        Sortear 1d4
      </button>
    )
  if (entry.parameters?.ritual)
    inputs.push(
      <label key="ritual">
        Ritual (regra: 1º círculo)
        <select value={application.ritual ?? ''} onChange={event => onChange({ritual: event.target.value})}>
          <option value="">Escolha o ritual</option>
          {[...rituals]
            .sort((left, right) => left.circle - right.circle)
            .map(ritual => (
              <option key={ritual.id} value={ritual.id}>
                {ritual.name}
                {ritual.circle === 1 ? '' : ` · ${ritual.circle}º círculo`}
              </option>
            ))}
        </select>
      </label>
    )
  if (entry.effects.some(effect => effect.activation === 'one_day_of_use_manual'))
    inputs.push(
      <label className="equipment-day" key="day">
        <input
          type="checkbox"
          checked={application.day === true}
          onChange={event => onChange({day: event.target.checked ? true : undefined})}
        />{' '}
        Completou um dia de uso
      </label>
    )
  return inputs.length > 0 && <div className="equipment-parameters">{inputs}</div>
}

function UpgradeCard({
  entry,
  application,
  categoryCost,
  reason,
  blocked,
  applied,
  onAdd,
  onRemove,
  change,
  ...parameters
}) {
  const element = curseElement(entry, application ?? {})
  return (
    <article className={`equipment-upgrade ${element ? 'upgrade-' + element : ''}`}>
      <div className="equipment-upgrade-head">
        <div className="equipment-upgrade-mark">
          {entry.kind === 'curse' ? <Sparkles size={16} /> : <Settings2 size={16} />}
        </div>
        <div>
          <h4>{entry.name}</h4>
          {element && <ElementTag element={element} />}
        </div>
        <span className="equipment-cost">+{categoryCost} cat.</span>
      </div>
      <p>{entry.description}</p>
      {application && <Parameters entry={entry} application={application} onChange={change} {...parameters} />}
      {(reason || entry.requirements?.some(requirement => requirements[requirement])) && (
        <p className="equipment-requirement">
          {reason ||
            entry.requirements
              .map(requirement => requirements[requirement])
              .filter(Boolean)
              .join(' · ')}
        </p>
      )}
      <div className="equipment-card-actions">
        {applied ? (
          <button type="button" className="btn btn-outline" onClick={onRemove} aria-label={`Remover ${entry.name}`}>
            <Trash2 size={14} /> Remover
          </button>
        ) : (
          <button
            type="button"
            className="btn btn-outline"
            disabled={Boolean(blocked)}
            onClick={onAdd}
            aria-label={`Adicionar ${entry.name}`}
          >
            <Plus size={14} /> Adicionar
          </button>
        )}
      </div>
    </article>
  )
}

function AttackPreview({before, after}) {
  if (!after) return null
  return (
    <dl className="equipment-stats equipment-weapon-stats">
      <div>
        <dt>Dano</dt>
        <dd>
          {damageLabel(before) || '—'} {arrow}
          <strong>{damageLabel(after) || '—'}</strong>
        </dd>
      </div>
      <div>
        <dt>Crítico</dt>
        <dd>
          {before ? before.critical.threshold + ' / ×' + before.critical.multiplier : '—'} {arrow}
          <strong>
            {after.critical.threshold} / ×{after.critical.multiplier}
          </strong>
        </dd>
      </div>
      <div>
        <dt>Acerto</dt>
        <dd>
          <strong>
            {after.attackBonus >= 0 ? '+' : ''}
            {after.attackBonus}
          </strong>
        </dd>
      </div>
      <div>
        <dt>Alcance</dt>
        <dd>
          <strong>{after.range || '—'}</strong>
        </dd>
      </div>
    </dl>
  )
}

export default function EquipmentCustomization({
  row,
  sheet,
  rows,
  master,
  rituals = [],
  onNeedRituals,
  onClose,
  onSave,
  onAction,
  onDice,
  onAttack,
  disabled,
  change,
}) {
  const baseId = useId(),
    modal = useRef(null),
    lock = useRef(false)
  const [tab, setTab] = useState('modification'),
    [query, setQuery] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState('')
  const [configuration, setConfiguration] = useState(() => equipmentConfiguration(row))
  const initial = useRef({configuration, revision: row.revision})
  const profile = useMemo(() => equipmentProfile(row, sheet, rows, configuration), [row, sheet, rows, configuration])
  const persisted = useMemo(() => equipmentProfile(row, sheet, rows), [row, sheet, rows])
  const serialized = JSON.stringify(configuration),
    changed = serialized !== JSON.stringify(initial.current.configuration)
  const updateDraft = fn => {
    setConfiguration(fn)
    setError('')
    setNotice('')
  }
  const ammunition = useMemo(
    () => ammunitionChoices(row, sheet, rows, configuration),
    [row, sheet, rows, configuration]
  )
  const {validated, warnings} = useMemo(() => {
    const warnings = []
    try {
      validateEquipmentConfiguration(row, configuration, {sheet, rows, master, preview: true, warnings})
      return {validated: '', warnings}
    } catch (cause) {
      return {validated: cause.message, warnings}
    }
  }, [row, configuration, sheet, rows, master])
  const ritualWarning = configuration.upgrades
    .filter(application => application.ritual)
    .map(application => rituals.find(ritual => ritual.id === application.ritual))
    .some(ritual => ritual && ritual.circle !== 1)
    ? 'Ritual acima do 1º círculo: fora da regra, combine com o mestre.'
    : ''
  const advice = [...warnings, ritualWarning].filter(Boolean).join(' · ')
  const allOptions = EQUIPMENT_UPGRADES.filter(entry => entry.targetType === profile.type)
  const hasRitual = profile.effects.some(effect => ['item_ritual', 'store_and_release_ritual'].includes(effect.type))
  const results = allOptions
    .filter(entry => entry.kind === tab && normalizeEquipmentName(entry.name).includes(normalizeEquipmentName(query)))
    .map(entry => {
      const count = configuration.upgrades.filter(application => application.id === entry.id).length
      // Só bloqueia o que quebraria os dados (repetir a mesma função).
      // O resto é aviso da regra: dá para adicionar mesmo assim.
      const blocked =
        (entry.id === ENHANCED && count >= profile.skills.length
          ? 'Selecione outra função válida para aprimorar.'
          : '') || (count >= entry.maxApplications ? 'Já aplicada.' : '')
      const warning =
        equipmentUpgradeError(entry, configuration, profile) ||
        (entry.id === ADDITIONAL_FUNCTION && !master ? 'Pela regra, configurada pelo mestre.' : '')
      return {entry, blocked, reason: blocked || (warning ? `Fora da regra: ${warning}` : '')}
    })
    .sort((left, right) => Number(Boolean(left.blocked)) - Number(Boolean(right.blocked)))
  const visibleApplied = profile.entries.filter(({entry}) => entry.kind === tab)
  // Maldições só valem com a arma equipada. A prévia mostra a arma em uso
  // para o jogador ver o efeito, e o aviso abaixo explica o que falta.
  const inUse = candidate =>
    candidate.id === row.id && !profile.use
      ? {...candidate, data: {...candidate.data, equipped: true, state: {...candidate.data.state, in_hand: true}}}
      : candidate
  const before = useMemo(
    () =>
      profile.type === 'weapon'
        ? combatAttacks(sheet, rows.map(inUse)).find(attack => attack.instanceId === row.id)
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [row.id, sheet, rows, profile.type, profile.use]
  )
  const after = useMemo(
    () =>
      profile.type === 'weapon'
        ? combatAttacks(
            sheet,
            rows.map(candidate =>
              inUse(
                candidate.id === row.id
                  ? {
                      ...candidate,
                      data: {...candidate.data, state: {...candidate.data.state, [EQUIPMENT_STATE]: serialized}},
                    }
                  : candidate
              )
            )
          ).find(attack => attack.instanceId === row.id)
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [row.id, sheet, rows, profile.type, serialized, profile.use]
  )
  useEffect(() => {
    const dialog = modal.current
    dialog.showModal()
    return () => {
      if (dialog.open) dialog.close()
    }
  }, [])
  useEffect(() => {
    if (hasRitual && !rituals.length) void onNeedRituals?.().catch(() => setError('Catálogo de rituais indisponível.'))
  }, [hasRitual, onNeedRituals, rituals.length])
  function updateUpgrades(updates) {
    updateDraft(current => {
      const next = {...current, upgrades: updates(current.upgrades)}
      if (next.ammo && !ammunitionChoices(row, sheet, rows, next).some(ammo => ammo.id === next.ammo)) delete next.ammo
      return next
    })
  }
  function updateApplication(index, patch) {
    updateUpgrades(upgrades =>
      upgrades.map((application, position) => {
        if (index !== position) return application
        const updated = {...application, ...patch}
        return Object.fromEntries(Object.entries(updated).filter(([, value]) => value !== undefined && value !== ''))
      })
    )
  }
  function rollAuxiliary(expression, name, apply) {
    onDice(expression, name, result => {
      if (apply) apply(result)
      setNotice(`${name} · ${expression} = ${result}`)
    })
  }
  function add(entry) {
    const application = {id: entry.id}
    if (entry.id === ENHANCED)
      application.skill = profile.skills.find(
        ({skill}) =>
          !profile.entries.some(({entry, application}) => entry.id === ENHANCED && application.skill === skill)
      )?.skill
    if (!application.skill) delete application.skill
    updateUpgrades(upgrades => [...upgrades, application])
  }
  async function save() {
    if (lock.current || validated || !changed) return
    lock.current = true
    setBusy(true)
    setError('')
    try {
      await onSave(row, configuration, initial.current.revision)
      onClose()
    } catch (cause) {
      setError(cause.message)
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  async function action(effect, extra) {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const result = await onAction(row, effect, extra)
      const healed = result?.pv ? Number(result.pv.after_value) - Number(result.pv.before_value) : null
      const ritualName = id => rituals.find(ritual => ritual.id === id)?.name ?? id
      setNotice(
        healed !== null
          ? `1d12 = ${result.rolled}. Recuperou ${healed} PV.`
          : result?.released
            ? `${ritualName(result.released)} foi liberado. Resolva o ritual na mesa.`
            : result?.instance && result.ritual
              ? `${ritualName(result.ritual)} foi armazenado · ${result.cost} PE.`
              : result?.ritual
                ? `${result.ritual} · ${result.cost} PE. Resolva os efeitos do ritual na mesa.`
                : result?.active === false
                  ? `${effect.entry.name} encerrada.`
                  : `${effect.entry.name} · ${result.cost} PE. ${effect.type === 'reroll_resistance' ? 'Repita o teste de resistência na ficha.' : 'Efeito disponível para resolução na mesa.'}`
      )
    } catch (cause) {
      setError(cause.message)
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  const readyActions = equipmentActionDefinitions(persisted, sheet, rows).filter(action => action.entry.kind === tab)
  const passivePreview = profile.effects.filter(
    effect => Object.hasOwn(effectLabels, effect.type) && typeof effect.value === 'number'
  )
  const dt =
    profile.use && profile.effects.some(effect => ['item_ritual', 'store_and_release_ritual'].includes(effect.type))
      ? paranormalDifficulty(sheet, rows).total
      : null
  const handleCloseRequest = event => {
    event.preventDefault()
    event.stopPropagation()
    if (!busy) onClose()
  }
  return (
    <dialog
      className="equipment-dialog"
      ref={modal}
      aria-labelledby={baseId + '-title'}
      onCancel={handleCloseRequest}
      onKeyDown={event => {
        if (event.key === 'Escape') handleCloseRequest(event)
      }}
    >
      <header className="equipment-header">
        <div className="equipment-heading-icon">
          <EquipmentHeadingIcon profile={profile} snapshot={row.data.snapshot} />
        </div>
        <div>
          <p>{typeLabels[profile.type]} · Inventário</p>
          <h2 id={baseId + '-title'}>{row.data.snapshot.name}</h2>
        </div>
        <button
          type="button"
          className="icon-action equipment-close"
          disabled={busy}
          onClick={onClose}
          aria-label="Fechar personalização"
        >
          <X size={21} />
        </button>
      </header>
      <div className="equipment-body">
        <dl className="equipment-stats">
          <div>
            <dt>Categoria</dt>
            <dd>
              {categoryLabel(profile.baseCategory)} {arrow}
              <strong>
                {profile.category === null && profile.categoryIncrease
                  ? '+' + profile.categoryIncrease
                  : categoryLabel(profile.category)}
              </strong>
            </dd>
          </div>
          <div>
            <dt>Espaços</dt>
            <dd>
              {profile.baseSlots} {arrow}
              <strong>{profile.slots}</strong>
            </dd>
          </div>
          <div>
            <dt>Uso</dt>
            <dd>
              <strong>{profile.use ? 'Em uso' : 'Guardado'}</strong>
            </dd>
          </div>
        </dl>
        <AttackPreview before={before} after={after} />
        {attackOverrideSummary(before).length > 0 && (
          <p className="equipment-warning equipment-override-warning" role="note">
            Valores editados à mão na ficha, fora do original:{' '}
            {attackOverrideSummary(before)
              .map(({label, original}) => `${label} (original ${original})`)
              .join(' · ')}
            . As modificações e maldições não mudam esses campos enquanto a edição existir.
          </p>
        )}
        {profile.type === 'weapon' && before && (
          <details className="equipment-overrides" open={Boolean(before.overrides)}>
            <summary>
              <Pencil size={15} aria-hidden="true" /> Editar dano, crítico, acerto e alcance à mão
            </summary>
            {change && !disabled ? (
              <AttackOverrideFields attack={before} sheet={sheet} change={change} title="Valores da arma" />
            ) : (
              <p className="equipment-empty">Só quem pode editar esta ficha (o dono ou o mestre) muda esses valores.</p>
            )}
          </details>
        )}
        {!profile.use && (profile.curses.length > 0 || profile.homebrew.some(({entry}) => entry.kind === 'curse')) && (
          <p className="equipment-warning">
            {profile.type === 'weapon'
              ? 'A arma está guardada: as maldições só valem com ela equipada. Marque “Equipado” no inventário. A prévia acima já mostra como fica equipada.'
              : 'O item está guardado: as maldições só valem com ele equipado. Marque “Equipado” no inventário.'}
          </p>
        )}
        {profile.category > 4 && (
          <p className="equipment-warning">Categoria acima de IV. A confirmação exige permissão do mestre.</p>
        )}
        {(passivePreview.length > 0 || profile.skills.length > 0 || dt !== null) && (
          <ul className="equipment-preview-effects" aria-label="Prévia dos efeitos">
            {passivePreview.map(effect => (
              <li key={effect.entry.id + effect.type}>
                {effectLabels[effect.type]} {effect.type === 'armor_damage_resistance_set' ? '' : '+'}
                {effect.value}
                {effect.attribute ? ' ' + effect.attribute : ''}
                {effect.damageType || effect.type === 'element_resistance'
                  ? ' ' + capitalize(effect.damageType ?? curseElement(effect.entry, effect.application))
                  : ''}
                {effect.activation && effect.application.day !== true ? ' · após 1 dia' : ''}
              </li>
            ))}
            {profile.skills.map(({skill, value}) => (
              <li key={skill}>
                {sheet.skills.find(entry => entry.id === skill)?.name} +{value}
              </li>
            ))}
            {dt !== null && <li>DT de ritual no item {dt}</li>}
          </ul>
        )}
        {profile.type === 'weapon' && profile.ammo && (
          <label className="equipment-ammunition">
            Munição usada
            <select
              value={configuration.ammo ?? ''}
              onChange={event =>
                updateDraft(current => {
                  const next = {...current}
                  if (event.target.value) next.ammo = event.target.value
                  else delete next.ammo
                  return next
                })
              }
            >
              <option value="">Nenhuma selecionada</option>
              {ammunition.map(item => (
                <option key={item.id} value={item.id}>
                  {item.data.snapshot.name}
                  {equipmentConfiguration(item).large ? ' · calibre grosso' : ''}
                  {equipmentConfiguration(item).upgrades.length ? ' · modificada' : ''}
                </option>
              ))}
            </select>
            {after?.ammunitionError && <small>{after.ammunitionError}</small>}
          </label>
        )}
        {profile.type === 'ammunition' && LARGE_CALIBER_AMMUNITION.includes(profile.ammo) && (
          <label className="equipment-day">
            <input
              type="checkbox"
              checked={configuration.large === true}
              onChange={event =>
                updateDraft(current => {
                  const next = {...current}
                  if (event.target.checked) next.large = true
                  else delete next.large
                  return next
                })
              }
            />{' '}
            Munição de calibre grosso
          </label>
        )}
        <div className="equipment-tabs" role="group" aria-label="Personalização">
          <button
            type="button"
            aria-pressed={tab === 'modification'}
            onClick={() => {
              setTab('modification')
              setQuery('')
            }}
          >
            <Settings2 size={16} /> Modificações <small>{profile.modifications.length}</small>
          </button>
          <button
            type="button"
            aria-pressed={tab === 'curse'}
            onClick={() => {
              setTab('curse')
              setQuery('')
            }}
          >
            <Sparkles size={16} /> Maldições <small>{profile.curses.length}</small>
          </button>
        </div>
        {!changed && readyActions.length > 0 && (
          <div className="equipment-active-effects">
            <h3>Efeitos em uso</h3>
            {readyActions.map(effect => (
              <EquipmentAction
                key={effect.id}
                effect={effect}
                profile={persisted}
                rituals={rituals}
                rows={rows}
                busy={busy || disabled}
                onAction={action}
                onDice={rollAuxiliary}
                onAttack={
                  onAttack && before
                    ? () => {
                        onClose()
                        onAttack(before, effect)
                      }
                    : undefined
                }
              />
            ))}
          </div>
        )}
        <div className="equipment-columns">
          <section className="equipment-applied">
            <h3>Aplicadas</h3>
            {visibleApplied.length === 0 && <p className="equipment-empty">Nenhuma melhoria aplicada nesta aba.</p>}
            {visibleApplied.map(({entry, application}, index) => {
              const position = configuration.upgrades.indexOf(application)
              return (
                <UpgradeCard
                  key={entry.id + '/' + index}
                  entry={entry}
                  application={application}
                  categoryCost={entry.kind === 'curse' && index === 0 ? 2 : 1}
                  applied
                  profile={profile}
                  configuration={configuration}
                  sheet={sheet}
                  rituals={rituals}
                  onDice={rollAuxiliary}
                  change={patch => updateApplication(position, patch)}
                  onRemove={() => updateUpgrades(upgrades => upgrades.filter((_, index) => index !== position))}
                />
              )
            })}
          </section>
          <section className="equipment-options">
            <div className="equipment-options-heading">
              <h3>Catálogo</h3>
              <label className="equipment-search">
                <Search size={16} />
                <input
                  type="search"
                  placeholder="Buscar por nome"
                  aria-label="Buscar melhoria por nome"
                  value={query}
                  onChange={event => setQuery(event.target.value)}
                />
              </label>
            </div>
            {results.length === 0 && <p className="equipment-empty">Nenhuma melhoria encontrada.</p>}
            {results.map(({entry, reason, blocked}) => (
              <UpgradeCard
                key={entry.id}
                entry={entry}
                categoryCost={entry.kind === 'curse' && profile.curses.length === 0 ? 2 : 1}
                reason={reason}
                blocked={blocked}
                onAdd={() => add(entry)}
              />
            ))}
          </section>
        </div>
        {tab === 'curse' &&
          profile.entries.some(({entry}) => entry.id === 'curse-accessory-conjuracao') &&
          !profile.held && (
            <p className="equipment-empty">Para conjurar, marque o acessório como empunhado no inventário.</p>
          )}
        {tab === 'curse' && (
          <details className="equipment-price">
            <summary>Preço da Maldição</summary>
            <p>{EQUIPMENT_RULES.cursePrice.description}</p>
          </details>
        )}
      </div>
      <footer className="equipment-footer">
        {(error || (changed && validated) || notice) && (
          <p
            role={error ? 'alert' : 'status'}
            className={error || validated ? 'equipment-warning' : 'equipment-notice'}
          >
            {error || (changed && validated) || notice}
          </p>
        )}
        {changed && !validated && advice && (
          <p role="status" className="equipment-notice">
            Aviso (não impede salvar): {advice}
          </p>
        )}
        <button type="button" className="btn btn-outline" disabled={busy} onClick={onClose}>
          {changed ? 'Cancelar' : 'Fechar'}
        </button>
        <button
          type="button"
          className="btn btn-accent"
          disabled={busy || disabled || !changed || Boolean(validated)}
          onClick={save}
        >
          <Check size={17} /> {busy ? 'Confirmando…' : 'Confirmar alterações'}
        </button>
      </footer>
    </dialog>
  )
}

function EquipmentAction({effect, profile, rituals, rows, busy, onAction, onDice, onAttack}) {
  const [cost, setCost] = useState(''),
    [ritualId, setRitualId] = useState('')
  const value = typeof effect.value === 'object' ? effect.value[profile.armor] : effect.value
  const auxiliary =
    typeof value === 'string' &&
    /^\d+d\d+$/.test(value) &&
    effect.type !== 'heal' &&
    effect.type !== 'conditional_damage'
      ? value
      : null
  const pooled = Number.isInteger(effect.pe) || effect.pe === 'ritual_cost' || effect.type === 'item_ritual'
  const attack = attackEquipmentEffect(effect)
  const storage = effect.type === 'store_and_release_ritual'
  // A regra pede ritual conhecido com alvo ser ou área: os demais aparecem
  // depois, marcados, e podem ser escolhidos mesmo assim.
  const knownRitual = ritual =>
    rows.some(
      row =>
        row.data.quantity > 0 &&
        row.data.snapshot.type === 'ritual' &&
        ['official-ritual:', 'manual-catalog-ritual:'].some(
          prefix => row.data.snapshot.origin?.id === prefix + ritual.id
        )
    )
  const availableRituals = storage
    ? rituals
        .filter(ritual => Number.isInteger(ritual.data?.custo_pe_base))
        .map(ritual => ({...ritual, ruleOk: ritualCanBeStored(ritual) && knownRitual(ritual)}))
        .sort((left, right) => Number(right.ruleOk) - Number(left.ruleOk))
    : []
  return (
    <article>
      <div>
        <strong>{effect.entry.name}</strong>
        <span>
          {[
            Number.isInteger(effect.pe) ? effect.pe + ' PE' : effect.pe === 'ritual_cost' ? 'Custo do ritual' : null,
            actionTypes[effect.action],
            actionTypes[effect.duration],
            actionTypes[effect.limit],
          ]
            .filter(Boolean)
            .join(' · ')}
        </span>
      </div>
      <p>{effect.entry.description}</p>
      {effect.pe === 'ritual_cost' && (
        <label>
          Custo validado pelo mestre{' '}
          <input type="number" min="0" max="100" value={cost} onChange={event => setCost(event.target.value)} />
        </label>
      )}
      <div className="equipment-card-actions">
        {storage &&
          (profile.storedRitual ? (
            <button
              type="button"
              className="btn btn-outline"
              disabled={busy}
              onClick={() => onAction({...effect, id: effect.id + ':release'})}
            >
              Liberar após acertar ·{' '}
              {rituals.find(ritual => ritual.id === profile.storedRitual)?.name ?? profile.storedRitual}
            </button>
          ) : (
            <>
              <select
                aria-label="Ritual conhecido para armazenar"
                value={ritualId}
                onChange={event => setRitualId(event.target.value)}
              >
                <option value="">Escolha um ritual conhecido</option>
                {availableRituals.map(ritual => (
                  <option value={ritual.id} key={ritual.id}>
                    {ritual.name} · {ritual.data.custo_pe_base} PE{ritual.ruleOk ? '' : ' · fora da regra'}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="btn btn-outline"
                disabled={busy || !ritualId}
                onClick={() => onAction({...effect, id: effect.id + ':store'}, {ritual_id: ritualId})}
              >
                Armazenar
              </button>
            </>
          ))}
        {attack && onAttack ? (
          <button type="button" className="btn btn-outline" disabled={busy} onClick={onAttack}>
            Usar no ataque
          </button>
        ) : (
          pooled &&
          !attack &&
          (!effect.persistent || !effect.active) && (
            <button
              type="button"
              className="btn btn-outline"
              disabled={busy || (effect.pe === 'ritual_cost' && cost === '')}
              onClick={() => onAction(effect, effect.pe === 'ritual_cost' ? {ritual_cost: Number(cost)} : undefined)}
            >
              {effect.type === 'heal'
                ? 'Recuperar 1d12 PV'
                : effect.type === 'item_ritual'
                  ? 'Conjurar ritual'
                  : effect.type === 'reroll_resistance'
                    ? 'Autorizar repetição de resistência'
                    : 'Ativar'}
            </button>
          )
        )}
        {effect.persistent && effect.active && (
          <button
            type="button"
            className="btn btn-outline"
            disabled={busy}
            onClick={() => onAction({...effect, id: effect.id + ':end'})}
          >
            Encerrar efeito
          </button>
        )}
        {effect.maintenancePE && effect.active && (
          <button
            type="button"
            className="btn btn-outline"
            disabled={busy}
            onClick={() => onAction({...effect, id: effect.id + ':maintain'})}
          >
            Manter · {effect.maintenancePE} PE
          </button>
        )}
        {auxiliary && (!effect.persistent || effect.active) && (
          <button
            type="button"
            className="btn btn-outline"
            disabled={busy}
            onClick={() => onDice(auxiliary, effect.entry.name)}
          >
            Rolar {auxiliary}
          </button>
        )}
        {effect.type === 'ignore_extra_damage_chance' && (
          <button
            type="button"
            className="btn btn-outline"
            disabled={busy}
            onClick={() => onDice('1d100', effect.entry.name)}
          >
            Rolar chance de {value}%
          </button>
        )}
      </div>
    </article>
  )
}
