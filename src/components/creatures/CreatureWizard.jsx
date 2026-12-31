import {useEffect, useMemo, useRef, useState} from 'react'
import {ArrowLeft, ArrowRight, Check, Dices, Minus, Plus, Trash2, X} from 'lucide-react'
import {evaluateDice, parseDiceExpression} from '../../domain/dice/engine.js'
import {CREATURE_TESTS, creatureTestExpression} from '../../domain/rules/creature-sheet.js'
import {creatureAttackCritical} from '../../domain/rules/creature-rolls.js'
import {isCriticalRoll} from '../../domain/rules/combat-attacks.js'
import {
  ATTACK_KINDS,
  ATTRIBUTE_LABEL,
  CREATURE_KINDS,
  DAMAGE_TYPES,
  ELEMENTS,
  MOVEMENT_TYPES,
  RANGES,
  SENSES,
  SIZES,
  SKILL_SUGGESTIONS,
  blankAttack,
  blankPower,
  buildCreature,
  testExpression,
  wizardErrors,
} from '../../domain/rules/creature-profile.js'
import CreatureStatBlock from './CreatureStatBlock'
import './creature-wizard.css'

const STEPS = [
  ['identity', 'Identidade', 'Nome, tipo e elementos da ameaça'],
  ['attributes', 'Atributos', 'Quantos dados a criatura rola em cada teste'],
  ['defenses', 'Defesas', 'Vida, defesa, resistências e presença'],
  ['movement', 'Deslocamento', 'Como ela se move e percebe o mundo'],
  ['skills', 'Perícias', 'Testes já ligados aos atributos'],
  ['attacks', 'Ataques', 'Teste, dano, tipo de dano e elemento'],
  ['powers', 'Poderes', 'Habilidades especiais e poderes paranormais'],
  ['review', 'Ficha pronta', 'Confira tudo antes de arquivar'],
]
const ATTRS = ['agi', 'for', 'int', 'pre', 'vig']
const DIE_CHIPS = ['1d4', '1d6', '1d8', '1d10', '1d12', '2d6', '2d8', '3d6', '4d6']

const toNumber = value => (value === '' ? null : Number(value))

function NumberField({label, value, onChange, min = 0, max = 1000000, hint, step = 1}) {
  return (
    <label className="cw-field">
      <span>{label}</span>
      <input
        type="number"
        inputMode="numeric"
        className="form-control"
        min={min}
        max={max}
        step={step}
        value={value ?? ''}
        onChange={event => onChange(toNumber(event.target.value))}
      />
      {hint && <small>{hint}</small>}
    </label>
  )
}
function TextField({label, value, onChange, placeholder, list, maxLength = 90, hint}) {
  return (
    <label className="cw-field">
      <span>{label}</span>
      <input
        className="form-control"
        value={value ?? ''}
        placeholder={placeholder}
        list={list}
        maxLength={maxLength}
        onChange={event => onChange(event.target.value)}
      />
      {hint && <small>{hint}</small>}
    </label>
  )
}
function SelectField({label, value, onChange, options, empty}) {
  return (
    <label className="cw-field">
      <span>{label}</span>
      <select className="form-select" value={value ?? ''} onChange={event => onChange(event.target.value)}>
        {empty !== undefined && <option value="">{empty}</option>}
        {options.map(option => {
          const [id, text] = Array.isArray(option) ? option : [option, option]
          return (
            <option key={id} value={id}>
              {text}
            </option>
          )
        })}
      </select>
    </label>
  )
}
function Stepper({value, onChange, min = 0, max = 20, label}) {
  const current = Number.isInteger(value) ? value : 0
  return (
    <div className="cw-stepper" role="group" aria-label={label}>
      <button
        type="button"
        onClick={() => onChange(Math.max(min, current - 1))}
        disabled={current <= min}
        aria-label={`Diminuir ${label}`}
      >
        <Minus size={14} />
      </button>
      <output aria-live="polite">{current}</output>
      <button
        type="button"
        onClick={() => onChange(Math.min(max, current + 1))}
        disabled={current >= max}
        aria-label={`Aumentar ${label}`}
      >
        <Plus size={14} />
      </button>
    </div>
  )
}
function ElementPicker({value, onChange, allowNone, noneLabel = 'Nenhum', exclude}) {
  return (
    <div className="cw-elements" role="radiogroup">
      {allowNone && (
        <button
          type="button"
          role="radio"
          aria-checked={!value}
          className={`cw-element is-none${!value ? ' is-on' : ''}`}
          onClick={() => onChange('')}
        >
          {noneLabel}
        </button>
      )}
      {ELEMENTS.filter(([id]) => id !== exclude).map(([id, label]) => (
        <button
          type="button"
          role="radio"
          key={id}
          aria-checked={value === id}
          data-element={id}
          className={`cw-element${value === id ? ' is-on' : ''}`}
          onClick={() => onChange(id)}
        >
          <i aria-hidden="true" />
          {label}
        </button>
      ))}
    </div>
  )
}
function ChipToggle({options, values, onChange}) {
  const set = new Set(values)
  return (
    <div className="cw-chips">
      {options.map(([id, label]) => (
        <button
          type="button"
          key={id}
          aria-pressed={set.has(id)}
          className={`cw-chip${set.has(id) ? ' is-on' : ''}`}
          onClick={() => onChange(set.has(id) ? values.filter(item => item !== id) : [...values, id])}
        >
          {label}
        </button>
      ))}
    </div>
  )
}
/** Dados do teste: atributo ligado + bônus, com prévia da expressão. */
function TestEditor({entry, attributes, onChange, compact}) {
  const expression = testExpression(entry, attributes)
  return (
    <div className={`cw-test${compact ? ' is-compact' : ''}`}>
      <SelectField
        label="Dados"
        value={entry.attribute ?? ''}
        onChange={value => onChange({attribute: value})}
        options={ATTRS.map(key => [key, `${key.toUpperCase()} (${attributes[key] ?? 0}d20)`])}
        empty="Fixo"
      />
      {!entry.attribute && (
        <NumberField
          label="Qtd. de d20"
          value={entry.dice ?? 1}
          min={1}
          max={100}
          onChange={v => onChange({dice: v ?? 1})}
        />
      )}
      {entry.attribute && (
        <NumberField
          label="Dados extras"
          value={entry.extraDice ?? 0}
          min={0}
          max={20}
          onChange={v => onChange({extraDice: v ?? 0})}
        />
      )}
      <NumberField
        label="Bônus"
        value={entry.bonus ?? 0}
        min={-999}
        max={999}
        onChange={v => onChange({bonus: v ?? 0})}
      />
      <code className="cw-expression" title="Rola todos e usa o maior dado">
        {expression?.replace(/\+0$/, '') ?? '—'}
      </code>
    </div>
  )
}

function DamageField({label = 'Dano', value, onChange}) {
  let valid = true
  try {
    if (value?.trim()) parseDiceExpression(value)
  } catch {
    valid = false
  }
  const bump = chip => {
    const match = /^(\d+d\d+)(.*)$/.exec((value ?? '').replace(/\s+/g, ''))
    onChange(match ? chip + match[2] : chip)
  }
  return (
    <div className="cw-field cw-damage">
      <label>
        <span>{label}</span>
        <input
          className={`form-control${valid ? '' : ' is-invalid'}`}
          value={value ?? ''}
          placeholder="ex.: 2d8+4"
          maxLength={120}
          onChange={event => onChange(event.target.value)}
          aria-invalid={!valid}
        />
      </label>
      <div className="cw-die-chips" aria-label="Atalhos de dados">
        {DIE_CHIPS.map(chip => (
          <button type="button" key={chip} onClick={() => bump(chip)}>
            {chip}
          </button>
        ))}
      </div>
      {!valid && <small className="cw-invalid">Use o formato 2d6+3.</small>}
    </div>
  )
}

function localRoll(payload, doc) {
  let expression,
    selection = 'highest',
    label
  if (payload.type === 'attribute') {
    const value = doc.attributes[payload.key]
    if (!value) throw Error('Atributo 0 não rola nesta prévia.')
    expression = `${value}d20`
    label = `Teste de ${ATTRIBUTE_LABEL[payload.key]}`
  } else if (payload.type === 'skill') {
    const test = doc.tests[payload.name] ?? doc.extraSkills.find(item => item.name === payload.name)
    expression = creatureTestExpression(test, doc.attributes)
    label = payload.name
  } else if (payload.type === 'attack') {
    expression = creatureTestExpression(payload.attack, doc.attributes)
    label = payload.attack.name || 'Ataque'
  } else {
    expression = payload.expression
    selection = 'all'
    label = payload.label
  }
  const result = evaluateDice(parseDiceExpression(expression), {selection})
  const critical = payload.type === 'attack' && creatureAttackCritical(payload.attack)
  if (critical && isCriticalRoll(result, {critical})) label += ` · Crítico ×${critical.multiplier}!`
  return {
    label,
    expression,
    total: result.total,
    dice: result.dice.map(die => ({value: die.value, selected: die.selected})),
  }
}

export default function CreatureWizard({
  initial,
  mode = 'create',
  busy = false,
  error: outerError,
  onSubmit,
  onCancel,
}) {
  const [draft, setDraft] = useState(initial),
    [step, setStep] = useState(0),
    [error, setError] = useState(''),
    [preview, setPreview] = useState(null),
    [direction, setDirection] = useState('forward')
  const heading = useRef(null),
    dirty = useRef(false),
    mounted = useRef(false)
  const stepId = STEPS[step][0],
    last = step === STEPS.length - 1
  const built = useMemo(() => buildCreature(draft), [draft])
  useEffect(() => {
    if (mounted.current) heading.current?.focus()
    mounted.current = true
  }, [step])
  useEffect(() => {
    const warn = event => {
      if (dirty.current) {
        event.preventDefault()
        event.returnValue = ''
      }
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [])
  const change = fn => {
    dirty.current = true
    setError('')
    setDraft(previous => {
      const next = structuredClone(previous)
      fn(next)
      return next
    })
  }
  const set = (field, value) =>
    change(next => {
      next[field] = value
    })
  const updateItem = (list, index, patch) =>
    change(next => {
      next[list][index] = {...next[list][index], ...patch}
    })
  const removeItem = (list, index) =>
    change(next => {
      next[list].splice(index, 1)
    })
  function goTo(target) {
    if (target > step) {
      for (let i = step; i < target; i++) {
        const errors = wizardErrors(draft, STEPS[i][0])
        if (errors.length) {
          setStep(i)
          setError(errors.join(' '))
          return
        }
      }
    }
    setError('')
    setDirection(target < step ? 'back' : 'forward')
    setStep(target)
  }
  function submit(event) {
    event.preventDefault()
    if (!last) {
      goTo(step + 1)
      return
    }
    const errors = wizardErrors(draft, 'all')
    if (errors.length) {
      setError(errors.join(' '))
      return
    }
    dirty.current = false
    onSubmit(draft)
  }
  const cancel = () => {
    if (!dirty.current || window.confirm('Descartar a criatura em andamento?')) onCancel()
  }
  const roll = payload => {
    try {
      setPreview({...localRoll(payload, built.creature), at: Date.now()})
    } catch (cause) {
      setPreview({label: 'Prévia', error: cause.message, at: Date.now()})
    }
  }
  const attributes = draft.attributes
  return (
    <section className="cw" data-tint={draft.primaryElement || undefined} aria-label="Criação de criatura">
      <header className="cw-header">
        <div>
          <span className="cw-eyebrow">
            {mode === 'edit' ? 'EDITAR AMEAÇA' : 'NOVA AMEAÇA'} · ETAPA {step + 1} DE {STEPS.length}
          </span>
          <h2 ref={heading} tabIndex={-1}>
            {STEPS[step][1]}
          </h2>
          <p>{STEPS[step][2]}</p>
        </div>
        <button type="button" className="btn btn-outline" onClick={cancel} disabled={busy}>
          <X size={15} /> Cancelar
        </button>
      </header>
      <ol className="cw-steps" aria-label="Etapas">
        {STEPS.map(([id, name], index) => (
          <li key={id} className={index < step ? 'is-done' : index === step ? 'is-current' : ''}>
            <button
              type="button"
              aria-current={index === step ? 'step' : undefined}
              onClick={() => goTo(index)}
              disabled={busy}
            >
              <span>{index < step ? <Check size={12} /> : index + 1}</span>
              <em>{name}</em>
            </button>
          </li>
        ))}
      </ol>

      <div className={`cw-body${last ? ' is-review' : ''}`}>
        <form className="cw-form" onSubmit={submit} data-direction={direction} key={stepId} noValidate>
          <fieldset disabled={busy}>
            {stepId === 'identity' && (
              <>
                <div className="cw-grid">
                  <div className="cw-span-2">
                    <TextField
                      label="Nome da criatura"
                      value={draft.name}
                      onChange={v => set('name', v)}
                      placeholder="ex.: Zumbi de Sangue"
                    />
                  </div>
                  <TextField
                    label="Tipo"
                    value={draft.type}
                    onChange={v => set('type', v)}
                    list="cw-kinds"
                    hint="Escolha ou escreva o seu"
                  />
                  <datalist id="cw-kinds">
                    {CREATURE_KINDS.map(item => (
                      <option key={item} value={item} />
                    ))}
                  </datalist>
                  <SelectField label="Tamanho" value={draft.size} onChange={v => set('size', v)} options={SIZES} />
                  <NumberField
                    label="VD (valor de desafio)"
                    value={draft.vd}
                    onChange={v => set('vd', v)}
                    hint="Referência de dificuldade, opcional"
                  />
                </div>
                <div className="cw-block">
                  <h3>Elemento da criatura</h3>
                  <ElementPicker
                    value={draft.primaryElement}
                    onChange={v =>
                      change(next => {
                        next.primaryElement = v
                        if (next.secondaryElement === v) next.secondaryElement = ''
                      })
                    }
                    allowNone
                    noneLabel="Mundano"
                  />
                </div>
                <div className="cw-block">
                  <h3>Elemento secundário</h3>
                  <ElementPicker
                    value={draft.secondaryElement}
                    onChange={v => set('secondaryElement', v)}
                    allowNone
                    exclude={draft.primaryElement}
                  />
                </div>
                <label className="cw-field">
                  <span>Aparência</span>
                  <textarea
                    className="form-control"
                    rows={3}
                    maxLength={10000}
                    value={draft.appearance}
                    onChange={e => set('appearance', e.target.value)}
                    placeholder="O que os agentes veem quando ela aparece?"
                  />
                </label>
              </>
            )}

            {stepId === 'attributes' && (
              <>
                <p className="cw-hint">
                  Cada ponto de atributo é um d20 no teste; a criatura fica com o maior resultado. Ameaças podem passar
                  de 5.
                </p>
                <div className="cw-attrs">
                  {ATTRS.map(key => (
                    <div className="cw-attr" key={key}>
                      <small>{key.toUpperCase()}</small>
                      <strong>{ATTRIBUTE_LABEL[key]}</strong>
                      <Stepper
                        label={ATTRIBUTE_LABEL[key]}
                        value={attributes[key]}
                        max={20}
                        onChange={v =>
                          change(next => {
                            next.attributes[key] = v
                          })
                        }
                      />
                      <button type="button" className="cw-try" onClick={() => roll({type: 'attribute', key})}>
                        <Dices size={13} /> testar
                      </button>
                    </div>
                  ))}
                </div>
                {ATTRS.some(key => !attributes[key]) && (
                  <p className="cw-hint">Atributo 0 rola 1d20 fixo nos testes ligados a ele.</p>
                )}
              </>
            )}

            {stepId === 'defenses' && (
              <>
                <div className="cw-grid">
                  <NumberField label="Pontos de vida" value={draft.hp} onChange={v => set('hp', v)} />
                  <NumberField label="Defesa" value={draft.defense} onChange={v => set('defense', v)} />
                </div>
                <div className="cw-block">
                  <h3>Resistências a dano</h3>
                  <p className="cw-hint">Deixe vazio o que não resiste. “Dano” vale para todos os tipos.</p>
                  <div className="cw-resists">
                    {[['dano', 'Dano (todos)'], ...DAMAGE_TYPES].map(([id, label]) => (
                      <label key={id} className={`cw-resist${draft.resistances[id] ? ' is-on' : ''}`} data-element={id}>
                        <span>{label}</span>
                        <input
                          type="number"
                          min={0}
                          max={1000}
                          className="form-control"
                          value={draft.resistances[id] ?? ''}
                          onChange={e =>
                            change(next => {
                              const value = toNumber(e.target.value)
                              if (value) next.resistances[id] = value
                              else delete next.resistances[id]
                            })
                          }
                        />
                      </label>
                    ))}
                  </div>
                </div>
                <div className="cw-block">
                  <h3>Imunidades</h3>
                  <ChipToggle options={DAMAGE_TYPES} values={draft.immunities} onChange={v => set('immunities', v)} />
                  <TextField
                    label="Outras imunidades"
                    value={draft.immunitiesNote}
                    onChange={v => set('immunitiesNote', v)}
                    placeholder="ex.: atordoado, condições de medo"
                    maxLength={1000}
                  />
                </div>
                <div className="cw-block">
                  <h3>Vulnerabilidades</h3>
                  <ChipToggle
                    options={DAMAGE_TYPES}
                    values={draft.vulnerabilities}
                    onChange={v => set('vulnerabilities', v)}
                  />
                  <TextField
                    label="Outras vulnerabilidades"
                    value={draft.vulnerabilitiesNote}
                    onChange={v => set('vulnerabilitiesNote', v)}
                    placeholder="ex.: luz solar"
                    maxLength={1000}
                  />
                </div>
                <div className="cw-block">
                  <label className="cw-switch">
                    <input
                      type="checkbox"
                      checked={draft.presence.enabled}
                      onChange={e =>
                        change(next => {
                          next.presence.enabled = e.target.checked
                        })
                      }
                    />
                    <span>Presença perturbadora</span>
                  </label>
                  {draft.presence.enabled && (
                    <div className="cw-grid">
                      <NumberField
                        label="DT (Vontade)"
                        value={draft.presence.dt}
                        onChange={v =>
                          change(next => {
                            next.presence.dt = v
                          })
                        }
                      />
                      <DamageField
                        label="Dano mental"
                        value={draft.presence.damage}
                        onChange={v =>
                          change(next => {
                            next.presence.damage = v
                          })
                        }
                      />
                      <NumberField
                        label="NEX imune (%)"
                        value={draft.presence.nexImmune}
                        max={99}
                        onChange={v =>
                          change(next => {
                            next.presence.nexImmune = v
                          })
                        }
                      />
                    </div>
                  )}
                </div>
              </>
            )}

            {stepId === 'movement' && (
              <>
                <div className="cw-block">
                  <h3>Deslocamento principal</h3>
                  <div className="cw-inline">
                    <NumberField label="Metros" value={draft.movement} onChange={v => set('movement', v)} />
                    <div className="cw-die-chips">
                      {[6, 9, 12, 18].map(value => (
                        <button type="button" key={value} onClick={() => set('movement', value)}>
                          {value} m
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
                <div className="cw-block">
                  <h3>Outros deslocamentos</h3>
                  {draft.alternativeMovement.map((item, index) => (
                    <div className="cw-row" key={index}>
                      <TextField
                        label="Tipo"
                        value={item.type}
                        list="cw-moves"
                        onChange={v => updateItem('alternativeMovement', index, {type: v})}
                      />
                      <NumberField
                        label="Metros"
                        value={item.meters}
                        onChange={v => updateItem('alternativeMovement', index, {meters: v})}
                      />
                      <button
                        type="button"
                        className="cw-icon"
                        onClick={() => removeItem('alternativeMovement', index)}
                        aria-label="Remover deslocamento"
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  ))}
                  <datalist id="cw-moves">
                    {MOVEMENT_TYPES.map(item => (
                      <option key={item} value={item} />
                    ))}
                  </datalist>
                  <div className="cw-die-chips">
                    {MOVEMENT_TYPES.map(item => (
                      <button
                        type="button"
                        key={item}
                        onClick={() =>
                          change(next => {
                            next.alternativeMovement.push({type: item, meters: next.movement ?? 9})
                          })
                        }
                      >
                        <Plus size={12} /> {item}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="cw-block">
                  <h3>Sentidos</h3>
                  <ChipToggle
                    options={SENSES.map(item => [item, item])}
                    values={draft.senses}
                    onChange={v => set('senses', v)}
                  />
                  <TextField
                    label="Outros sentidos"
                    value={draft.sensesNote}
                    onChange={v => set('sensesNote', v)}
                    placeholder="ex.: sente sangue a 30 m"
                    maxLength={1000}
                  />
                </div>
              </>
            )}

            {stepId === 'skills' && (
              <>
                <p className="cw-hint">
                  Os testes básicos já vêm ligados ao atributo usual. Troque o atributo ou some bônus se a ameaça for
                  treinada.
                </p>
                {CREATURE_TESTS.map(name => (
                  <div className="cw-skill" key={name}>
                    <strong>{name}</strong>
                    <TestEditor
                      entry={draft.tests[name]}
                      attributes={attributes}
                      onChange={patch =>
                        change(next => {
                          next.tests[name] = {...next.tests[name], ...patch}
                        })
                      }
                    />
                  </div>
                ))}
                <div className="cw-block">
                  <h3>Perícias extras</h3>
                  {draft.extraSkills.map((skill, index) => (
                    <div className="cw-skill" key={skill.key ?? index}>
                      <TextField
                        label="Perícia"
                        value={skill.name}
                        onChange={v => updateItem('extraSkills', index, {name: v})}
                      />
                      <TestEditor
                        entry={skill}
                        attributes={attributes}
                        onChange={patch => updateItem('extraSkills', index, patch)}
                      />
                      <button
                        type="button"
                        className="cw-icon"
                        onClick={() => removeItem('extraSkills', index)}
                        aria-label={`Remover ${skill.name || 'perícia'}`}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  ))}
                  <div className="cw-die-chips">
                    {SKILL_SUGGESTIONS.filter(
                      ([name]) => !draft.extraSkills.some(item => item.name.trim() === name)
                    ).map(([name, attribute]) => (
                      <button
                        type="button"
                        key={name}
                        onClick={() =>
                          change(next => {
                            next.extraSkills.push({key: crypto.randomUUID(), name, attribute, bonus: 5, extraDice: 0})
                          })
                        }
                      >
                        <Plus size={12} /> {name}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() =>
                        change(next => {
                          next.extraSkills.push({
                            key: crypto.randomUUID(),
                            name: '',
                            attribute: 'agi',
                            bonus: 0,
                            extraDice: 0,
                          })
                        })
                      }
                    >
                      <Plus size={12} /> Outra
                    </button>
                  </div>
                </div>
              </>
            )}

            {stepId === 'attacks' && (
              <>
                {draft.attacks.map((attack, index) => (
                  <div className="cw-card" key={attack.id} data-element={attack.element || undefined}>
                    <div className="cw-card-head">
                      <strong>{attack.name || `Ataque ${index + 1}`}</strong>
                      <button
                        type="button"
                        className="cw-icon"
                        onClick={() => removeItem('attacks', index)}
                        aria-label={`Remover ${attack.name || 'ataque'}`}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                    <div className="cw-grid">
                      <TextField
                        label="Nome"
                        value={attack.name}
                        placeholder="ex.: Garras"
                        onChange={v => updateItem('attacks', index, {name: v})}
                      />
                      <SelectField
                        label="Tipo de ataque"
                        value={attack.kind}
                        options={ATTACK_KINDS}
                        onChange={v =>
                          updateItem('attacks', index, {
                            kind: v,
                            range:
                              v === 'Corpo a corpo'
                                ? 'Corpo a corpo'
                                : attack.range === 'Corpo a corpo'
                                  ? 'Curto (9 m)'
                                  : attack.range,
                            attribute: v === 'Corpo a corpo' ? 'for' : 'agi',
                          })
                        }
                      />
                      <SelectField
                        label="Alcance"
                        value={attack.range}
                        options={RANGES.includes(attack.range) || !attack.range ? RANGES : [attack.range, ...RANGES]}
                        onChange={v => updateItem('attacks', index, {range: v})}
                      />
                    </div>
                    <h4>Teste de ataque</h4>
                    <TestEditor
                      entry={attack}
                      attributes={attributes}
                      onChange={patch => updateItem('attacks', index, patch)}
                    />
                    <h4>Dano</h4>
                    <div className="cw-damage-row">
                      <DamageField value={attack.damage} onChange={v => updateItem('attacks', index, {damage: v})} />
                      <SelectField
                        label="Tipo de dano"
                        value={attack.damageType}
                        options={DAMAGE_TYPES}
                        empty="—"
                        onChange={v => updateItem('attacks', index, {damageType: v})}
                      />
                      <SelectField
                        label="Crítico"
                        value={String(attack.critMargin)}
                        options={[20, 19, 18, 17, 16].map(value => [
                          String(value),
                          value === 20 ? '20' : `${value}-20`,
                        ])}
                        onChange={v => updateItem('attacks', index, {critMargin: Number(v)})}
                      />
                      <SelectField
                        label="Mult."
                        value={String(attack.critMultiplier)}
                        options={[2, 3, 4, 5].map(value => [String(value), `x${value}`])}
                        onChange={v => updateItem('attacks', index, {critMultiplier: Number(v)})}
                      />
                    </div>
                    <h4>Elemento do ataque</h4>
                    <ElementPicker
                      value={attack.element}
                      onChange={v =>
                        updateItem('attacks', index, {
                          element: v,
                          damageType:
                            v && (!attack.damageType || attack.damageType === attack.element) ? v : attack.damageType,
                        })
                      }
                      allowNone
                    />
                    <div className="cw-card-try">
                      <button
                        type="button"
                        className="cw-try"
                        onClick={() => roll({type: 'attack', attack: built.creature.attacks[index]})}
                      >
                        <Dices size={13} /> testar ataque
                      </button>
                      {attack.damage && (
                        <button
                          type="button"
                          className="cw-try"
                          onClick={() =>
                            roll({
                              type: 'damage',
                              label: `Dano de ${attack.name || 'ataque'}`,
                              expression: attack.damage,
                            })
                          }
                        >
                          <Dices size={13} /> testar dano
                        </button>
                      )}
                    </div>
                  </div>
                ))}
                <button
                  type="button"
                  className="cw-add"
                  onClick={() =>
                    change(next => {
                      next.attacks.push({...blankAttack(next.attributes), element: next.primaryElement || ''})
                    })
                  }
                >
                  <Plus size={16} /> Adicionar ataque
                </button>
              </>
            )}

            {stepId === 'powers' && (
              <>
                <div className="cw-block">
                  <h3>Habilidades</h3>
                  <p className="cw-hint">Traços passivos ou reações: “Regeneração”, “Faro aguçado”, “Enxame”…</p>
                  {draft.abilities.map((ability, index) => (
                    <div className="cw-card" key={ability.key ?? index}>
                      <div className="cw-card-head">
                        <TextField
                          label="Nome"
                          value={ability.name}
                          onChange={v => updateItem('abilities', index, {name: v})}
                        />
                        <button
                          type="button"
                          className="cw-icon"
                          onClick={() => removeItem('abilities', index)}
                          aria-label={`Remover ${ability.name || 'habilidade'}`}
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                      <label className="cw-field">
                        <span>Descrição</span>
                        <textarea
                          className="form-control"
                          rows={3}
                          maxLength={10000}
                          value={ability.description}
                          onChange={e => updateItem('abilities', index, {description: e.target.value})}
                        />
                      </label>
                    </div>
                  ))}
                  <button
                    type="button"
                    className="cw-add"
                    onClick={() =>
                      change(next => {
                        next.abilities.push({key: crypto.randomUUID(), name: '', description: ''})
                      })
                    }
                  >
                    <Plus size={16} /> Adicionar habilidade
                  </button>
                </div>
                <div className="cw-block">
                  <h3>Poderes paranormais</h3>
                  {draft.powers.map((power, index) => (
                    <div className="cw-card" key={power.id} data-element={power.element || undefined}>
                      <div className="cw-card-head">
                        <TextField
                          label="Nome"
                          value={power.name}
                          onChange={v => updateItem('powers', index, {name: v})}
                        />
                        <button
                          type="button"
                          className="cw-icon"
                          onClick={() => removeItem('powers', index)}
                          aria-label={`Remover ${power.name || 'poder'}`}
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                      <ElementPicker
                        value={power.element}
                        onChange={v => updateItem('powers', index, {element: v})}
                        allowNone
                      />
                      <div className="cw-grid">
                        <SelectField
                          label="Ação"
                          value={power.action}
                          options={['Padrão', 'Movimento', 'Completa', 'Livre', 'Reação', 'Passiva']}
                          onChange={v => updateItem('powers', index, {action: v})}
                        />
                        <TextField
                          label="Custo"
                          value={power.cost}
                          placeholder="ex.: 1 rodada de recarga"
                          onChange={v => updateItem('powers', index, {cost: v})}
                        />
                        <NumberField label="DT" value={power.dt} onChange={v => updateItem('powers', index, {dt: v})} />
                        <DamageField
                          label="Dano (opcional)"
                          value={power.damage}
                          onChange={v => updateItem('powers', index, {damage: v})}
                        />
                        <SelectField
                          label="Tipo de dano"
                          value={power.damageType}
                          options={DAMAGE_TYPES}
                          empty="—"
                          onChange={v => updateItem('powers', index, {damageType: v})}
                        />
                      </div>
                      <label className="cw-field">
                        <span>Efeito</span>
                        <textarea
                          className="form-control"
                          rows={3}
                          maxLength={10000}
                          value={power.description}
                          onChange={e => updateItem('powers', index, {description: e.target.value})}
                        />
                      </label>
                      {power.damage && (
                        <div className="cw-card-try">
                          <button
                            type="button"
                            className="cw-try"
                            onClick={() =>
                              roll({type: 'damage', label: power.name || 'Poder', expression: power.damage})
                            }
                          >
                            <Dices size={13} /> testar dano
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                  <button
                    type="button"
                    className="cw-add"
                    onClick={() =>
                      change(next => {
                        next.powers.push({...blankPower(), element: next.primaryElement || ''})
                      })
                    }
                  >
                    <Plus size={16} /> Adicionar poder
                  </button>
                </div>
              </>
            )}

            {stepId === 'review' && (
              <>
                <CreatureStatBlock doc={built.creature} profile={built.profile} onRoll={roll} title="Ficha pronta" />
                <div className="cw-grid cw-review-notes">
                  <label className="cw-field">
                    <span>Comportamento</span>
                    <textarea
                      className="form-control"
                      rows={3}
                      maxLength={10000}
                      value={draft.behavior}
                      onChange={e => set('behavior', e.target.value)}
                      placeholder="Como ela age em combate?"
                    />
                  </label>
                  <label className="cw-field">
                    <span>História</span>
                    <textarea
                      className="form-control"
                      rows={3}
                      maxLength={10000}
                      value={draft.history}
                      onChange={e => set('history', e.target.value)}
                      placeholder="De onde ela veio?"
                    />
                  </label>
                </div>
                <p className="cw-hint">Retrato e token você envia na ficha depois de criar.</p>
              </>
            )}

            {(error || outerError) && (
              <p className="notice notice-error cw-error" role="alert">
                {error || outerError}
              </p>
            )}
            <div className="cw-nav">
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => goTo(step - 1)}
                disabled={step === 0 || busy}
              >
                <ArrowLeft size={15} /> Voltar
              </button>
              <button type="submit" className="btn btn-accent" disabled={busy}>
                {last ? (
                  <>
                    <Check size={15} /> {busy ? 'Salvando…' : mode === 'edit' ? 'Salvar ficha' : 'Criar criatura'}
                  </>
                ) : (
                  <>
                    Próximo <ArrowRight size={15} />
                  </>
                )}
              </button>
            </div>
          </fieldset>
        </form>
        {!last && (
          <aside className="cw-preview" aria-label="Prévia da ficha">
            <CreatureStatBlock doc={built.creature} profile={built.profile} onRoll={roll} title="Prévia" compact />
          </aside>
        )}
      </div>
      {preview && (
        <div className="cw-toast" role="status" key={preview.at}>
          <div>
            <small>Rolagem de teste · {preview.label}</small>
            {preview.error ? (
              <strong className="cw-invalid">{preview.error}</strong>
            ) : (
              <>
                <strong>{preview.total}</strong>
                <span>
                  {preview.expression} ·{' '}
                  {preview.dice.map((die, index) => (
                    <b key={index} className={die.selected ? 'is-kept' : ''}>
                      {die.value}
                    </b>
                  ))}
                </span>
              </>
            )}
          </div>
          <button type="button" onClick={() => setPreview(null)} aria-label="Fechar">
            <X size={14} />
          </button>
        </div>
      )}
    </section>
  )
}
