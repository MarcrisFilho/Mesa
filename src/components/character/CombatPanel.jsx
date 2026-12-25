import {useMemo, useRef, useState} from 'react'
import {flushSync} from 'react-dom'
import DiceGlyph from './DiceGlyph.jsx'
import WeaponIcon from './WeaponIcon.jsx'
import {Plus, Settings2, Swords, Trash2} from 'lucide-react'
import {ElementTag} from '../UI.jsx'
import {attackSkillId, combatAttacks, findCombatAttack} from '../../domain/rules/combat-attacks.js'
import {attackEffectSources, collectEffectSources, effectContext} from '../../domain/effects/sources.js'
import {resolveDiceEffects, resolveEffects} from '../../domain/effects/engine.js'
import {NumberField, SelectField, TextField, moduleValue} from './Fields'
import {beginRollTrace} from '../../lib/roll-latency.js'
import {attackEquipmentEffect as onAttack} from '../../domain/rules/equipment-effects.js'
import {ATTACK_OVERRIDE_LABELS, attackOverridden} from '../../domain/rules/sheet-overrides.js'
import {AttackOverrideFields} from './OverrideField.jsx'

const damageLabel = (attack, effectDice = []) =>
  [...(attack.damage ?? []), ...effectDice, ...(attack.extraDamage ?? [])]
    .map(
      d =>
        `${d.count}d${d.sides}${d.modifier ? `${d.modifier > 0 ? '+' : ''}${d.modifier}` : ''}${d.damageType ? ' ' + d.damageType : ''}`
    )
    .join(' + ') || 'Dano manual'

export default function CombatPanel({
  sheet,
  calculationKey = sheet,
  change,
  instances = [],
  client,
  target,
  campaignId,
  rollVisibility,
  beforeRoll,
  onRoll,
  onPrepare,
  onEquipment,
  onPaidRoll,
  onEquipmentDice,
  equipmentAttack,
  clearEquipmentAttack,
}) {
  const [modes, setModes] = useState({}),
    [queued, setQueued] = useState({}),
    [defenses, setDefenses] = useState({})
  const [confirmedHit, setConfirmedHit] = useState({})
  const attacks = useMemo(
    () => [
      ...combatAttacks(sheet, instances).map(attack =>
        modes[attack.id] ? (findCombatAttack(sheet, instances, attack.id, modes[attack.id]) ?? attack) : attack
      ),
      ...(sheet.combat.attacks ?? []).map(attack => findCombatAttack(sheet, instances, attack.id)),
    ],
    [calculationKey, modes]
  )
  const snapshots = useMemo(
    () =>
      new Map(instances.filter(row => row?.data?.snapshot?.type === 'weapon').map(row => [row.id, row.data.snapshot])),
    [instances]
  )
  const sources = useMemo(() => collectEffectSources(sheet, instances), [calculationKey])
  const modifiers = useMemo(
    () =>
      Object.fromEntries(
        attacks.map(attack => {
          const attackContext = effectContext(sheet, {
            tags: attack.kind ? [attack.kind] : [],
            triggers: attack.kind ? [attack.kind] : [],
          })
          const attackSources = attackEffectSources(sources, attack)
          let dice = []
          try {
            dice =
              attack.kind && attack.damage?.length
                ? resolveDiceEffects({
                    expression: attack.damage,
                    target: {kind: 'damage', key: attack.kind},
                    rules: sheet.rules,
                    sources: attackSources,
                    context: attackContext,
                    policy: 'append',
                  }).expression.slice(attack.damage.length)
                : []
          } catch {
            dice = []
          }
          return [
            attack.id,
            {
              hit: attack.kind
                ? resolveEffects({
                    base: 0,
                    target: {kind: 'attack', key: attack.kind},
                    rules: sheet.rules,
                    sources: attackSources,
                    context: attackContext,
                  }).value
                : 0,
              damage: attack.kind
                ? resolveEffects({
                    base: 0,
                    target: {kind: 'damage', key: attack.kind},
                    rules: sheet.rules,
                    sources: attackSources,
                    context: attackContext,
                  }).value
                : 0,
              dice,
            },
          ]
        })
      ),
    [attacks, calculationKey, sources]
  )
  const [rolling, setRolling] = useState(''),
    [error, setError] = useState('')
  const command = useRef({}),
    rollLock = useRef(false)
  const overrideFields = attack => <AttackOverrideFields attack={attack} sheet={sheet} change={change} />
  const editedTitle = (attack, ...fields) => {
    const edited = fields.filter(field => attackOverridden(attack, field))
    return edited.length
      ? `Editado à mão. Original: ${edited.map(field => `${ATTACK_OVERRIDE_LABELS[field]} ${attack.overrides.original[field] || '—'}`).join(' · ')}`
      : undefined
  }
  async function roll(type, attack, effect) {
    if (rollLock.current) return
    const key = attack.id,
      requestedMode = modes[key]
    const mode =
      (requestedMode === 'burst' && attack.automatic) || (requestedMode === 'throw' && attack.throwing)
        ? requestedMode
        : undefined
    const confirmed = result => {
      if (type === 'attack') setConfirmedHit(current => ({...current, [key]: result.details?.confirmedHitAuxiliary}))
      if (effect) {
        setQueued(current => ({...current, [key]: undefined}))
        clearEquipmentAttack?.()
        setDefenses(current => ({...current, [key]: ''}))
      }
    }
    if (onPrepare) {
      onPrepare(type, {attack, mode, effect, defense: defenses[key], onResult: roll => confirmed(roll.result)})
      return
    }
    rollLock.current = true
    const visibility = rollVisibility ?? (campaignId ? 'campaign' : 'personal')
    const commandKey = [
      type,
      key,
      mode,
      effect?.id,
      effect?.type === 'conditional_damage' ? defenses[key] : '',
      visibility,
    ].join(':')
    const commandId = command.current[commandKey] ?? crypto.randomUUID()
    command.current[commandKey] = commandId
    const trace = beginRollTrace(commandId)
    flushSync(() => {
      setRolling(`${type}:${key}`)
      setError('')
      onRoll?.({pending: true, name: attack.name, type})
    })
    trace.visual()
    try {
      const body = {
        command_id: commandId,
        type,
        ...target,
        campaign_id: campaignId ?? undefined,
        visibility,
        attack_id: key,
      }
      if (mode) body.attack_mode = mode
      if (type === 'attack') {
        body.skill_id = attackSkillId(sheet, attack)
        body.include_damage = true
      }
      if (effect) {
        body.equipment_action = effect.id
        if (effect.type === 'conditional_damage') {
          body.target_element = effect.application.targetElement
          if (defenses[key]) body.target_defense = Number(defenses[key])
        }
      } else await beforeRoll?.()
      trace.request()
      const {
        data,
        error: invokeError,
        response,
      } = effect ? {data: await onPaidRoll(body, effect)} : await client.functions.invoke('dice-roll', {body})
      trace.confirmed(response)
      if (invokeError) throw invokeError
      if (!data?.result) throw Error('Resultado não confirmado. Consulte o histórico antes de repetir.')
      delete command.current[commandKey]
      confirmed(data.result)
      flushSync(() => onRoll?.({roll: data}))
      trace.rendered()
    } catch (cause) {
      const message = cause.message || 'Rolagem não confirmada. Consulte o histórico antes de repetir.'
      setError(message)
      onRoll?.({error: message})
    } finally {
      setRolling('')
      rollLock.current = false
    }
  }
  return (
    <section className="sheet-section combat-panel">
      <h2>Combate</h2>
      <div className="section-heading-inline">
        <h3>Ataques</h3>
        <button
          type="button"
          className="icon-action"
          title="Adicionar ataque personalizado"
          aria-label="Adicionar ataque personalizado"
          onClick={() =>
            change(d => {
              ;(d.sheet_data.combat.attacks ??= []).push({
                id: `attack_${crypto.randomUUID().replaceAll('-', '')}`,
                name: 'Novo ataque',
              })
            })
          }
        >
          <Plus size={17} />
        </button>
      </div>
      {attacks.map(attack => {
        const skillId = attackSkillId(sheet, attack),
          legacyIndex =
            attack.source === 'legacy' ? sheet.combat.attacks.findIndex(value => value.id === attack.id) : -1
        const hit = (modifiers[attack.id]?.hit ?? 0) + (attack.attackBonus ?? 0),
          damageBonus = modifiers[attack.id]?.damage ?? 0
        const actionId = queued[attack.id] ?? (equipmentAttack?.id === attack.id ? equipmentAttack.action : null)
        const action = attack.actions?.find(effect => effect.id === actionId && onAttack(effect))
        const ready = !rolling && attack.kind && skillId && attack.damage?.length
        return (
          <div className="sheet-entry attack-entry" key={attack.id}>
            <div className="attack-row">
              <div className="attack-emblem" aria-hidden="true">
                <WeaponIcon attack={attack} snapshot={snapshots.get(attack.instanceId)} />
              </div>
              <div className="attack-identity">
                <strong>{attack.source === 'unarmed' ? 'Ataque Desarmado' : attack.name}</strong>
                <small>
                  {attack.kind === 'melee'
                    ? 'Corpo a corpo'
                    : attack.kind === 'ranged'
                      ? 'À distância'
                      : 'Personalizado'}
                  {attack.damage_type && ` · ${attack.damage_type}`}
                  {attack.range && ` · ${attack.range}`}
                </small>
              </div>
              <div className="attack-stat">
                <small>Dano</small>
                <strong
                  className={attackOverridden(attack, 'damage') ? 'is-overridden' : undefined}
                  title={editedTitle(attack, 'damage')}
                >
                  {damageLabel(attack, modifiers[attack.id]?.dice)}
                </strong>
              </div>
              <div className="attack-stat">
                <small>Crítico</small>
                <strong
                  className={
                    attackOverridden(attack, 'critical_threshold') || attackOverridden(attack, 'critical_multiplier')
                      ? 'is-overridden'
                      : undefined
                  }
                  title={editedTitle(attack, 'critical_threshold', 'critical_multiplier')}
                >
                  {attack.critical ? `${attack.critical.threshold} / ×${attack.critical.multiplier}` : '—'}
                </strong>
              </div>
              <button
                type="button"
                className={`attack-button attack-hit dice-action ${rolling === `attack:${attack.id}` ? 'is-rolling' : ''}`}
                title={onPrepare ? 'Rolar o acerto. O dano vem depois' : 'Rolar ataque e dano'}
                aria-label={`Rolar ${onPrepare ? 'ataque' : 'ataque e dano'} de ${attack.name}`}
                disabled={!ready}
                onClick={() => roll('attack', attack)}
              >
                <DiceGlyph sides={20} size={17} /> Atacar
              </button>
              <button
                type="button"
                className={`attack-button attack-damage ${rolling === `damage:${attack.id}` ? 'is-rolling' : ''}`}
                title="Rolar dano avulso"
                aria-label={`Rolar dano avulso de ${attack.name}`}
                disabled={Boolean(rolling) || !attack.kind || !attack.damage?.length}
                onClick={() => roll('damage', attack)}
              >
                <Swords size={17} /> Dano
              </button>
            </div>
            {(hit !== 0 || damageBonus !== 0) && (
              <p className="hint">
                Acerto {hit >= 0 ? '+' : ''}
                {hit} · Dano {damageBonus >= 0 ? '+' : ''}
                {damageBonus}
              </p>
            )}
            {attack.attackDicePenalty > 0 && (
              <p className="hint">Rajada · −{attack.attackDicePenalty} dados no teste de ataque.</p>
            )}
            {attack.forms && (
              <p className="hint">
                {attack.selectedForm
                  ? `Forma: ${attack.selectedForm.replaceAll('_', ' ')}`
                  : 'Selecione a forma de uso no Inventário para rolar o dano.'}
              </p>
            )}
            {Boolean(attack.modifications?.length || attack.curses?.length) && (
              <div className="equipment-indicators">
                <span>Cat. {attack.category ?? '—'}</span>
                {Boolean(attack.modifications?.length) && (
                  <span title={attack.modifications.join(', ')}>{attack.modifications.length} mod.</span>
                )}
                {[...new Set(attack.curses.map(curse => curse.element ?? ''))].map(element => (
                  <span
                    key={element || 'sem-elemento'}
                    title={attack.curses
                      .filter(curse => (curse.element ?? '') === element)
                      .map(curse => curse.name)
                      .join(', ')}
                  >
                    {element ? <ElementTag element={element} /> : 'Maldição'}
                  </span>
                ))}
              </div>
            )}
            {attack.cursesInactive && (
              <p className="equipment-warning">
                Maldições inativas: marque a arma como “Equipado” no inventário para aplicar os efeitos.
              </p>
            )}
            {Boolean(attack.automatic || attack.throwing || attack.actions?.some(onAttack)) && (
              <div className="equipment-attack-controls">
                {attack.automatic && (
                  <button
                    className="btn btn-outline"
                    type="button"
                    aria-pressed={modes[attack.id] === 'burst'}
                    onClick={() =>
                      setModes(current => ({
                        ...current,
                        [attack.id]: current[attack.id] === 'burst' ? undefined : 'burst',
                      }))
                    }
                  >
                    Rajada
                  </button>
                )}
                {attack.throwing && (
                  <button
                    className="btn btn-outline"
                    type="button"
                    aria-pressed={modes[attack.id] === 'throw'}
                    onClick={() =>
                      setModes(current => ({
                        ...current,
                        [attack.id]: current[attack.id] === 'throw' ? undefined : 'throw',
                      }))
                    }
                  >
                    Arremessar
                  </button>
                )}
                {attack.actions?.filter(onAttack).map(effect => (
                  <button
                    key={effect.id}
                    type="button"
                    className="btn btn-outline"
                    title={effect.entry.description}
                    aria-pressed={actionId === effect.id}
                    onClick={() => {
                      clearEquipmentAttack?.()
                      setQueued(current => ({...current, [attack.id]: actionId === effect.id ? undefined : effect.id}))
                    }}
                  >
                    {effect.entry.name} · {effect.pe} PE
                  </button>
                ))}
                {action?.type === 'conditional_damage' && (
                  <label>
                    Defesa revelada do alvo de {action.application.targetElement}{' '}
                    <input
                      type="number"
                      min="0"
                      max="1000"
                      value={defenses[attack.id] ?? ''}
                      onChange={event => setDefenses(current => ({...current, [attack.id]: event.target.value}))}
                    />
                  </label>
                )}
                {action && (
                  <button
                    type="button"
                    className="btn btn-accent"
                    disabled={
                      !ready ||
                      (action.type === 'conditional_damage' &&
                        defenses[attack.id] &&
                        (!Number.isInteger(Number(defenses[attack.id])) ||
                          Number(defenses[attack.id]) < 0 ||
                          Number(defenses[attack.id]) > 1000))
                    }
                    onClick={() => roll('attack', attack, action)}
                  >
                    Atacar com {action.entry.name}
                  </button>
                )}
                {confirmedHit[attack.id] && (
                  <button
                    type="button"
                    className="btn btn-outline"
                    disabled={Boolean(rolling)}
                    onClick={() =>
                      onEquipmentDice?.(confirmedHit[attack.id], 'Antielemento', () =>
                        setConfirmedHit(current => ({...current, [attack.id]: undefined}))
                      )
                    }
                  >
                    Acerto confirmado · rolar {confirmedHit[attack.id]}
                  </button>
                )}
              </div>
            )}
            {attack.source === 'inventory' && (
              <details className="attack-settings">
                <summary aria-label={`Configurar ataque ${attack.name}`} title="Configurar ataque">
                  <Settings2 size={15} />
                </summary>
                <div className="attack-fields">
                  <button type="button" className="btn btn-outline" onClick={() => onEquipment?.(attack.instanceId)}>
                    Personalizar equipamento
                  </button>
                  <SelectField
                    label="Tipo de ataque"
                    value={sheet.modules.attack_context_v1?.[attack.id] ?? ''}
                    onChange={value =>
                      change(d => {
                        if (value) moduleValue(d.sheet_data, 'attack_context_v1', {[attack.id]: value})
                        else delete d.sheet_data.modules.attack_context_v1?.[attack.id]
                      })
                    }
                  >
                    <option value="">Padrão do item</option>
                    <option value="melee">Corpo a corpo</option>
                    <option value="ranged">À distância</option>
                  </SelectField>
                  <SelectField
                    label="Perícia do ataque"
                    value={sheet.modules.attack_skill_v1?.[attack.id] ?? ''}
                    onChange={value =>
                      change(d => {
                        if (value) moduleValue(d.sheet_data, 'attack_skill_v1', {[attack.id]: value})
                        else delete d.sheet_data.modules.attack_skill_v1?.[attack.id]
                      })
                    }
                  >
                    <option value="">Padrão</option>
                    {sheet.skills.map(skill => (
                      <option key={skill.id} value={skill.id}>
                        {skill.name}
                      </option>
                    ))}
                  </SelectField>
                  {overrideFields(attack)}
                </div>
              </details>
            )}
            {attack.source === 'unarmed' && (
              <details className="attack-settings">
                <summary aria-label="Editar ataque desarmado" title="Editar ataque desarmado">
                  <Settings2 size={15} />
                </summary>
                <div className="attack-fields">{overrideFields(attack)}</div>
              </details>
            )}
            {legacyIndex >= 0 && (
              <details className="attack-settings">
                <summary aria-label={`Editar ataque antigo ${attack.name}`} title="Ataque antigo">
                  <Settings2 size={15} />
                </summary>
                <div className="attack-fields">
                  <TextField
                    label="Nome"
                    value={attack.name}
                    onChange={value =>
                      change(d => {
                        d.sheet_data.combat.attacks[legacyIndex].name = value
                      })
                    }
                  />
                  <TextField
                    label="Alcance"
                    value={attack.range}
                    onChange={value =>
                      change(d => {
                        d.sheet_data.combat.attacks[legacyIndex].range = value
                      })
                    }
                  />
                  <TextField
                    label="Tipo de dano"
                    value={attack.damage_type}
                    onChange={value =>
                      change(d => {
                        d.sheet_data.combat.attacks[legacyIndex].damage_type = value
                      })
                    }
                  />
                  <SelectField
                    label="Contexto"
                    value={attack.kind ?? ''}
                    onChange={value =>
                      change(d => moduleValue(d.sheet_data, 'attack_context_v1', {[attack.id]: value}))
                    }
                  >
                    <option value="">Manual</option>
                    <option value="melee">Corpo a corpo</option>
                    <option value="ranged">À distância</option>
                  </SelectField>
                  <SelectField
                    label="Perícia"
                    value={sheet.modules.attack_skill_v1?.[attack.id] ?? ''}
                    onChange={value =>
                      change(d => {
                        if (value) moduleValue(d.sheet_data, 'attack_skill_v1', {[attack.id]: value})
                        else delete d.sheet_data.modules.attack_skill_v1?.[attack.id]
                      })
                    }
                  >
                    <option value="">Padrão</option>
                    {sheet.skills.map(skill => (
                      <option key={skill.id} value={skill.id}>
                        {skill.name}
                      </option>
                    ))}
                  </SelectField>
                  {(attack.damage ?? []).map((die, index) => (
                    <div className="sheet-triple" key={index}>
                      <NumberField
                        label="Dados"
                        min={1}
                        max={100}
                        value={die.count}
                        onChange={value =>
                          change(d => {
                            d.sheet_data.combat.attacks[legacyIndex].damage[index].count = value
                          })
                        }
                      />
                      <NumberField
                        label="Faces"
                        min={2}
                        max={1000}
                        value={die.sides}
                        onChange={value =>
                          change(d => {
                            d.sheet_data.combat.attacks[legacyIndex].damage[index].sides = value
                          })
                        }
                      />
                      <NumberField
                        label="Ajuste"
                        value={die.modifier}
                        onChange={value =>
                          change(d => {
                            d.sheet_data.combat.attacks[legacyIndex].damage[index].modifier = value ?? 0
                          })
                        }
                      />
                    </div>
                  ))}
                  <div className="sheet-pair">
                    <NumberField
                      label="Margem de crítico"
                      min={2}
                      max={20}
                      value={sheet.combat.attacks[legacyIndex]?.critical?.threshold}
                      onChange={value =>
                        change(d => {
                          d.sheet_data.combat.attacks[legacyIndex].critical = {
                            ...d.sheet_data.combat.attacks[legacyIndex].critical,
                            threshold: value,
                          }
                        })
                      }
                    />
                    <NumberField
                      label="Multiplicador de crítico"
                      min={2}
                      max={10}
                      value={sheet.combat.attacks[legacyIndex]?.critical?.multiplier}
                      onChange={value =>
                        change(d => {
                          d.sheet_data.combat.attacks[legacyIndex].critical = {
                            ...d.sheet_data.combat.attacks[legacyIndex].critical,
                            multiplier: value,
                          }
                        })
                      }
                    />
                  </div>
                  <div className="btn-row">
                    <button
                      type="button"
                      className="icon-action"
                      title="Adicionar dados de dano"
                      aria-label="Adicionar dados de dano"
                      onClick={() =>
                        change(d => {
                          ;(d.sheet_data.combat.attacks[legacyIndex].damage ??= []).push({
                            count: 1,
                            sides: 6,
                            modifier: 0,
                          })
                        })
                      }
                    >
                      <Plus size={16} />
                    </button>
                    <button
                      type="button"
                      className="icon-action"
                      title="Remover ataque antigo"
                      aria-label={`Remover ataque ${attack.name}`}
                      onClick={() =>
                        change(d => {
                          d.sheet_data.combat.attacks.splice(legacyIndex, 1)
                        })
                      }
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                </div>
              </details>
            )}
          </div>
        )
      })}
      {error && (
        <p role="alert" className="notice notice-error">
          {error}
        </p>
      )}
    </section>
  )
}
