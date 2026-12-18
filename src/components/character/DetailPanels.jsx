import {useEffect, useRef, useState} from 'react'
import {Plus, Settings2, Swords, Trash2} from 'lucide-react'
import {RollDetail} from './RollFeedback.jsx'
import DiceGlyph from './DiceGlyph.jsx'
import {getNextNex, isValidNex} from '../../domain/rules/progression.js'
import {progressionMilestones} from '../../domain/rules/progression-milestones.js'
import {progressionChoices} from '../../domain/rules/progression-choices.js'
import NexEvolutionModal from './NexEvolutionModal.jsx'
import SurvivorEvolutionModal from './SurvivorEvolutionModal.jsx'
import {isSurvivor} from '../../domain/rules/survivor-transition.js'
import {editorOptions} from '../../domain/rules/character-calculations'
import {combatIndicators} from './combat-indicators.js'
import {RESOURCE_RULE} from '../../domain/rules/registry'
import {attackEffectSources, collectEffectSources, effectContext} from '../../domain/effects/sources.js'
import {resolveEffects} from '../../domain/effects/engine.js'
import {CheckField, NumberField, SelectField, TextField, moduleValue} from './Fields'
export function CombatPanel({sheet, change, instances = [], client, target, campaignId, beforeRoll}) {
  const values = combatIndicators(sheet, instances),
    calc = values.baseCalculation,
    set = (key, value) =>
      change(d => {
        d.sheet_data.combat[key] = value
      })
  const [rolled, setRolled] = useState(null),
    [rollError, setRollError] = useState(''),
    [rolling, setRolling] = useState(false)
  async function rollAttack(type, attackId) {
    if (rolling) return
    setRolling(true)
    setRollError('')
    try {
      await beforeRoll?.()
      const body = {
        command_id: crypto.randomUUID(),
        type,
        ...target,
        campaign_id: campaignId ?? undefined,
        visibility: campaignId ? 'campaign' : 'personal',
        attack_id: attackId,
      }
      if (type === 'attack') body.skill_id = sheet.modules.attack_skill_v1?.[attackId]
      const {data, error} = await client.functions.invoke('dice-roll', {body})
      if (error) throw error
      if (!data?.result) throw Error('Resultado não confirmado.')
      setRolled(data)
    } catch (e) {
      setRollError(e.message)
    } finally {
      setRolling(false)
    }
  }
  const sources = collectEffectSources(sheet, instances),
    context = effectContext(sheet)
  const derived = (kind, key, base) =>
    typeof base === 'number' ? resolveEffects({base, target: {kind, key}, rules: sheet.rules, sources, context}) : null
  return (
    <section className="sheet-section combat-panel">
      <div className="section-heading-inline">
        <h2>Combate</h2>
        <details className="combat-settings section-settings">
          <summary aria-label="Configurar defesa e proteções" title="Configurar defesa e proteções">
            <Settings2 size={16} aria-hidden="true" />
          </summary>
          <div className="section-settings-content">
            <CheckField
              label="Defesa = 10 + AGI + ajuste explícito"
              value={sheet.modules.combat_config?.automatic_defense}
              onChange={v => change(d => moduleValue(d.sheet_data, 'combat_config', {automatic_defense: v}))}
            />
            <div className="sheet-pair">
              <NumberField
                label="Defesa-base manual"
                disabled={Boolean(sheet.modules.combat_config?.automatic_defense)}
                value={sheet.combat.defense}
                onChange={v => set('defense', v)}
              />
              <NumberField
                label="Ajuste de Defesa (proteção/outros)"
                value={sheet.modules.combat_config?.defense_adjustment ?? 0}
                onChange={v => change(d => moduleValue(d.sheet_data, 'combat_config', {defense_adjustment: v ?? 0}))}
              />
            </div>
            <p>
              Defesa efetiva: <strong>{calc.total ?? '—'}</strong>{' '}
              <small>
                ({calc.base ?? '—'} + AGI {calc.attribute ?? '—'} + ajuste {calc.adjustment})
              </small>
            </p>
            {calc.resolution?.applied.map((e, i) => (
              <p className="hint" key={i}>
                {e.sourceName}: {e.operation} {e.value}
              </p>
            ))}
            <div className="sheet-pair">
              {[
                ['block', 'Bloqueio manual'],
                ['dodge', 'Esquiva manual'],
                ['movement', 'Deslocamento manual (m)'],
              ].map(([k, l]) => (
                <NumberField key={k} label={l} value={sheet.combat[k]} min={0} onChange={v => set(k, v)} />
              ))}
            </div>
            {derived('movement', 'base', sheet.combat.movement) && (
              <p className="hint">Deslocamento efetivo: {derived('movement', 'base', sheet.combat.movement).value} m</p>
            )}
            <TextField
              multiline
              label="Proteções (uma por linha)"
              value={sheet.combat.protections?.join('\n')}
              onChange={v => set('protections', v.split('\n'))}
            />
            <TextField
              multiline
              label="Proficiências (uma por linha)"
              value={sheet.combat.proficiencies?.join('\n')}
              onChange={v => set('proficiencies', v.split('\n'))}
            />
          </div>
        </details>
      </div>
      <div className="combat-indicators" aria-label="Defesa e reações">
        <div
          title={
            sheet.modules.combat_config?.automatic_defense ? '10 + AGI + modificadores' : 'Base manual + modificadores'
          }
        >
          <span>Defesa Base</span>
          <strong>{values.base ?? '—'}</strong>
        </div>
        <div title="Defesa Base + bônus de Reflexos treinados">
          <span>Esquiva</span>
          <strong>{values.dodge ?? '—'}</strong>
        </div>
        <div title="Redução de dano pelo bônus de Fortitude treinada">
          <span>Bloqueio · RD</span>
          <strong>{values.block}</strong>
        </div>
      </div>
      <details className="combat-resistances">
        <summary>Resistências</summary>
        {Object.entries(sheet.combat.resistances ?? {}).map(([k, v]) => (
          <div className="sheet-inline" key={k}>
            <NumberField
              label={k}
              value={v}
              onChange={value => set('resistances', {...sheet.combat.resistances, [k]: value ?? 0})}
            />
            <span>Efetivo: {derived('resistance', k, v)?.value ?? '—'}</span>
            <button
              type="button"
              className="icon-action"
              title={`Remover resistência ${k}`}
              aria-label={`Remover resistência ${k}`}
              onClick={() =>
                change(d => {
                  delete d.sheet_data.combat.resistances[k]
                })
              }
            >
              <Trash2 size={15} />
            </button>
          </div>
        ))}
        <button
          type="button"
          className="icon-action"
          title="Adicionar resistência"
          aria-label="Adicionar resistência"
          onClick={() => {
            const name = window.prompt('Nome da resistência')
            if (name?.trim() && !['constructor', 'prototype', '__proto__'].includes(name.trim()))
              set('resistances', {...sheet.combat.resistances, [name.trim()]: 0})
          }}
        >
          <Plus size={16} />
        </button>
      </details>
      <div className="section-heading-inline">
        <h3>Ataques</h3>
        <button
          type="button"
          className="icon-action"
          title="Adicionar ataque"
          aria-label="Adicionar ataque"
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
      {(sheet.combat.attacks ?? []).map((a, i) => {
        const kind = sheet.modules.attack_context_v1?.[a.id] ?? '',
          sources = attackEffectSources(collectEffectSources(sheet, instances), null),
          context = effectContext(sheet, {tags: kind ? [kind] : [], triggers: kind ? [kind] : []}),
          hit = resolveEffects({
            base: 0,
            target: {kind: 'attack', key: kind || a.id},
            rules: sheet.rules,
            sources,
            context,
          }),
          damage = resolveEffects({
            base: 0,
            target: {kind: 'damage', key: kind || a.id},
            rules: sheet.rules,
            sources,
            context,
          })
        return (
          <div className="sheet-entry attack-entry" key={a.id}>
            <div className="attack-row">
              <strong>{a.name || 'Ataque'}</strong>
              <span>
                {(a.damage ?? [])
                  .map(
                    d =>
                      `${d.count ?? 1}d${d.sides ?? 6}${d.modifier ? `${d.modifier > 0 ? '+' : ''}${d.modifier}` : ''}`
                  )
                  .join(' + ') || '—'}
              </span>
              <button
                type="button"
                className="icon-action"
                title="Rolar ataque"
                aria-label={`Rolar ataque ${a.name}`}
                disabled={rolling || !kind || !sheet.modules.attack_skill_v1?.[a.id]}
                onClick={() => rollAttack('attack', a.id)}
              >
                <DiceGlyph sides={20} size={16} />
              </button>
              <button
                type="button"
                className="icon-action"
                title="Rolar dano"
                aria-label={`Rolar dano ${a.name}`}
                disabled={rolling || !kind || !a.damage?.length}
                onClick={() => rollAttack('damage', a.id)}
              >
                <Swords size={16} />
              </button>
            </div>
            <details className="attack-settings">
              <summary title={`Editar ${a.name}`} aria-label={`Editar ${a.name}`}>
                <Settings2 size={15} aria-hidden="true" />
              </summary>
              <div className="attack-fields">
                <SelectField
                  label="Contexto mecânico do ataque"
                  value={kind}
                  onChange={v => change(d => moduleValue(d.sheet_data, 'attack_context_v1', {[a.id]: v}))}
                >
                  <option value="">Não classificado</option>
                  <option value="melee">Corpo a corpo</option>
                  <option value="ranged">À distância</option>
                </SelectField>
                <p className="hint">
                  Acerto: {hit.value >= 0 ? '+' : ''}
                  {hit.value} · ajuste de dano: {damage.value >= 0 ? '+' : ''}
                  {damage.value}
                </p>
                {[...hit.applied, ...damage.applied].map((e, j) => (
                  <p className="hint" key={j}>
                    {e.sourceName}: {e.operation} {e.value}
                  </p>
                ))}
                <TextField
                  label="Nome do ataque"
                  maxLength={120}
                  value={a.name}
                  onChange={v =>
                    change(d => {
                      d.sheet_data.combat.attacks[i].name = v
                    })
                  }
                />
                <TextField
                  label="Alcance"
                  value={a.range}
                  onChange={v =>
                    change(d => {
                      d.sheet_data.combat.attacks[i].range = v
                    })
                  }
                />
                <TextField
                  label="Tipo de dano"
                  maxLength={120}
                  value={a.damage_type}
                  onChange={v =>
                    change(d => {
                      d.sheet_data.combat.attacks[i].damage_type = v
                    })
                  }
                />
                {(a.damage ?? []).map((dice, j) => (
                  <div className="sheet-triple" key={j}>
                    {[
                      ['count', 'Dados', 1, 100],
                      ['sides', 'Faces', 2, 1000],
                      ['modifier', 'Ajuste', -1000000000, 1000000000],
                    ].map(([k, l, min, max]) => (
                      <NumberField
                        key={k}
                        label={l}
                        value={dice[k]}
                        min={min}
                        max={max}
                        step={1}
                        onChange={v =>
                          change(d => {
                            d.sheet_data.combat.attacks[i].damage[j][k] = v
                          })
                        }
                      />
                    ))}
                  </div>
                ))}
                <div className="sheet-pair">
                  <NumberField
                    label="Margem de crítico (manual)"
                    value={a.critical?.threshold}
                    onChange={v =>
                      change(d => {
                        d.sheet_data.combat.attacks[i].critical = {...a.critical, threshold: v}
                      })
                    }
                  />
                  <NumberField
                    label="Multiplicador (manual)"
                    value={a.critical?.multiplier}
                    onChange={v =>
                      change(d => {
                        d.sheet_data.combat.attacks[i].critical = {...a.critical, multiplier: v}
                      })
                    }
                  />
                </div>
                <SelectField
                  label="Perícia do ataque"
                  value={sheet.modules.attack_skill_v1?.[a.id] ?? ''}
                  onChange={v => change(d => moduleValue(d.sheet_data, 'attack_skill_v1', {[a.id]: v}))}
                >
                  <option value="">Selecione</option>
                  {sheet.skills.map(skill => (
                    <option key={skill.id} value={skill.id}>
                      {skill.name}
                    </option>
                  ))}
                </SelectField>
                <div className="btn-row">
                  <button
                    type="button"
                    className="icon-action"
                    title="Adicionar dados de dano"
                    aria-label="Adicionar dados de dano"
                    onClick={() =>
                      change(d => {
                        ;(d.sheet_data.combat.attacks[i].damage ??= []).push({count: 1, sides: 6, modifier: 0})
                      })
                    }
                  >
                    <Plus size={16} />
                  </button>
                  <button
                    type="button"
                    className="icon-action"
                    title="Remover ataque"
                    aria-label={`Remover ataque ${a.name}`}
                    onClick={() =>
                      change(d => {
                        d.sheet_data.combat.attacks.splice(i, 1)
                      })
                    }
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              </div>
            </details>
          </div>
        )
      })}
      {rollError && <p role="alert">{rollError}</p>}
      {rolled && <RollDetail roll={rolled} />}
    </section>
  )
}
export function DescriptionPanel({sheet, change}) {
  return (
    <section className="sheet-section description-panel">
      <h2>Descrição</h2>
      {[
        ['player', 'Jogador'],
        ['personality', 'Personalidade'],
        ['objective', 'Objetivo'],
      ].map(([key, label]) => (
        <TextField
          key={key}
          label={label}
          multiline={key !== 'player'}
          maxLength={2000}
          value={sheet.modules.narrative_v1?.[key]}
          onChange={v => change(d => moduleValue(d.sheet_data, 'narrative_v1', {[key]: v}))}
        />
      ))}
      <NumberField
        label="Idade (opcional)"
        value={sheet.identity.age}
        min={0}
        step={1}
        onChange={v =>
          change(d => {
            d.sheet_data.identity.age = v
          })
        }
      />
      {[
        ['history', 'História'],
        ['appearance', 'Aparência'],
        ['notes', 'Observações'],
      ].map(([k, l]) => (
        <TextField
          multiline
          key={k}
          label={l}
          value={sheet.identity[k]}
          onChange={v =>
            change(d => {
              d.sheet_data.identity[k] = v
            })
          }
        />
      ))}
    </section>
  )
}
export function ConditionsPanel({sheet, change}) {
  return (
    <section className="sheet-section conditions-panel">
      <div className="section-heading-inline">
        <h2>Condições</h2>
        <button
          type="button"
          className="icon-action"
          title="Adicionar condição"
          aria-label="Adicionar condição"
          onClick={() =>
            change(d => {
              d.sheet_data.conditions.push({
                id: `condition_${crypto.randomUUID().replaceAll('-', '')}`,
                version: 'manual-1',
                label: 'Nova condição',
                source: '',
              })
            })
          }
        >
          <Plus size={17} />
        </button>
      </div>
      {sheet.conditions.map((c, i) => {
        const meta = sheet.modules[`condition_${i}`] ?? {}
        return (
          <div className="sheet-entry condition-entry" key={i}>
            <div className="condition-row">
              <label className="sheet-check">
                <input
                  type="checkbox"
                  checked={meta.active ?? true}
                  onChange={e => change(d => moduleValue(d.sheet_data, `condition_${i}`, {active: e.target.checked}))}
                />
                <strong>{c.label ?? c.id}</strong>
              </label>
              <details>
                <summary aria-label={`Editar ${c.label ?? c.id}`} title={`Editar ${c.label ?? c.id}`}>
                  <Settings2 size={15} aria-hidden="true" />
                </summary>
                <div className="condition-fields">
                  <TextField
                    label="Nome"
                    maxLength={120}
                    value={c.label ?? c.id}
                    onChange={v =>
                      change(d => {
                        d.sheet_data.conditions[i].label = v
                      })
                    }
                  />
                  <TextField
                    multiline
                    label="Descrição resumida"
                    value={c.source}
                    onChange={v =>
                      change(d => {
                        d.sheet_data.conditions[i].source = v
                      })
                    }
                  />
                  <TextField
                    label="Duração"
                    maxLength={2000}
                    value={meta.duration}
                    onChange={v => change(d => moduleValue(d.sheet_data, `condition_${i}`, {duration: v}))}
                  />
                  <TextField
                    label="Observações"
                    maxLength={2000}
                    value={meta.notes}
                    onChange={v => change(d => moduleValue(d.sheet_data, `condition_${i}`, {notes: v}))}
                  />
                </div>
              </details>
            </div>
          </div>
        )
      })}
      {!sheet.conditions.length && <p className="hint">Nenhuma condição registrada.</p>}
    </section>
  )
}
export function ProgressionPanel({sheet, change, client, target, onProgressed, canProgress = true}) {
  const [open, setOpen] = useState(false),
    [progressError, setProgressError] = useState('')
  const command = useRef(null),
    confirmedAt = useRef(null)
  const options = editorOptions(sheet),
    set = patch => change(d => moduleValue(d.sheet_data, 'mesa_editor_v1', patch))
  const standard = (options.progression_mode ?? 'nex') === 'nex',
    current = sheet.identity.nex,
    next = getNextNex(current)
  const classId = sheet.identity.class?.id,
    className = sheet.identity.class?.label ?? classId ?? 'Classe não definida'
  const milestones = progressionMilestones(classId)
  const chosen = progressionChoices(sheet)
  useEffect(() => {
    confirmedAt.current = null
    setProgressError('')
  }, [current])
  const onConfirmed = async () => {
    await onProgressed?.()
    confirmedAt.current = current
    setOpen(false)
  }
  if (classId === 'sobrevivente')
    return (
      <section className="sheet-section progression-panel">
        <h2>Evolução</h2>
        <div className="progression-overview">
          <div>
            <span>NEX atual</span>
            <strong>0%</strong>
            <small>Sobrevivente</small>
          </div>
          <div>
            <span>Próximo NEX</span>
            <strong>5%</strong>
            <button
              type="button"
              className="btn btn-accent"
              disabled={!standard || !canProgress || !isSurvivor(sheet) || confirmedAt.current === current}
              onClick={() => setOpen(true)}
            >
              Evoluir para NEX 5%
            </button>
          </div>
        </div>
        {open && (
          <SurvivorEvolutionModal
            sheet={sheet}
            client={client}
            target={target}
            command={command}
            onClose={() => setOpen(false)}
            onConfirmed={onConfirmed}
          />
        )}
      </section>
    )
  return (
    <section className="sheet-section progression-panel">
      <div className="section-heading-inline">
        <h2>Evolução</h2>
        <details className="progression-settings section-settings">
          <summary
            aria-label="Configurar progressão e consultar histórico"
            title="Configurar progressão e consultar histórico"
          >
            <Settings2 size={16} aria-hidden="true" />
          </summary>
          <div className="section-settings-content">
            <SelectField
              label="Progressão"
              value={options.progression_mode ?? 'nex'}
              onChange={v => set({progression_mode: v})}
            >
              <option value="nex">NEX · básico</option>
              <option value="level">Nível separado · suplemento (manual)</option>
              <option value="manual">Etapas personalizadas</option>
            </SelectField>
            <NumberField
              label="Nível de experiência"
              min={1}
              step={1}
              value={options.level}
              onChange={v => set({level: v})}
            />
            {options.progression_mode === 'manual' && (
              <NumberField
                label="Etapas (inclui a inicial)"
                min={1}
                step={1}
                value={options.steps}
                onChange={v => set({steps: v})}
              />
            )}
            <SelectField
              label="Referência para recursos automáticos"
              value={options.resource_rules ?? 'manual'}
              onChange={v => set({resource_rules: v})}
            >
              <option value="manual">Manual / fórmulas personalizadas</option>
              <option value={RESOURCE_RULE.id}>Básico · fonte comunitária (1ª edição)</option>
            </SelectField>
            <h3>Histórico</h3>
            {sheet.progression.map(e => (
              <details key={e.id}>
                <summary>
                  {e.at} · {e.kind}
                </summary>
                <p>{e.notes}</p>
                {e.choices.map((c, i) => (
                  <p key={i}>
                    {c.label ?? c.id} · {c.version}
                  </p>
                ))}
              </details>
            ))}
            <button
              type="button"
              className="icon-action"
              title="Registrar escolha ou benefício"
              aria-label="Registrar escolha ou benefício"
              onClick={() => {
                const note = window.prompt('Escolha, benefício ou evolução registrada manualmente')
                if (note?.trim())
                  change(d => {
                    d.sheet_data.progression.push({
                      id: `evolution_${crypto.randomUUID().replaceAll('-', '')}`,
                      at: new Date().toISOString(),
                      kind: 'manual_choice',
                      choices: [],
                      resource_changes: {},
                      notes: note,
                    })
                  })
              }}
            >
              <Plus size={17} />
            </button>
          </div>
        </details>
      </div>
      <div className="progression-overview">
        <div>
          <span>NEX atual</span>
          <strong>{current ?? '—'}%</strong>
          <small>{className}</small>
        </div>
        <div>
          <span>Próximo NEX</span>
          <strong>{next === null ? '—' : `${next}%`}</strong>
          <button
            type="button"
            className="btn btn-accent"
            disabled={
              !standard || !isValidNex(current) || next === null || !canProgress || confirmedAt.current === current
            }
            onClick={() => setOpen(true)}
          >
            Evoluir
          </button>
        </div>
      </div>
      {!standard && (
        <p role="status" className="hint">
          Esta ficha usa outro modo de progressão.
        </p>
      )}
      {standard && !isValidNex(current) && (
        <p role="alert">NEX legado fora da sequência padrão. Revise a ficha antes de evoluir.</p>
      )}
      {progressError && (
        <p role="alert" className="notice notice-error">
          {progressError}
        </p>
      )}
      {milestones.length > 0 && (
        <ol className="progression-trail" aria-label={`Marcos de ${className}`}>
          {milestones.map(stage => (
            <li
              key={stage.nex}
              className={
                stage.nex === next ? 'next' : isValidNex(current) && stage.nex <= current ? 'completed' : 'future'
              }
              aria-current={stage.nex === next ? 'step' : undefined}
            >
              <span>{stage.nex}%</span>
              <strong>{stage.label}</strong>
              {chosen.has(stage.nex) && <em className="progression-choice">{chosen.get(stage.nex).join(' · ')}</em>}
            </li>
          ))}
        </ol>
      )}
      {open && next !== null && (
        <NexEvolutionModal
          sheet={sheet}
          client={client}
          target={target}
          next={next}
          command={command}
          onClose={() => setOpen(false)}
          onConfirmed={onConfirmed}
        />
      )}
    </section>
  )
}
