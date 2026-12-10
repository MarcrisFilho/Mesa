import {useEffect, useRef, useState} from 'react'
import {Swords, Compass, Flame, Shield, ArrowRight, ArrowLeft, Check, FolderOpen} from 'lucide-react'
import {creationDraft, attributeBudget, creationErrors, finishCreation} from '../../domain/character-creation'
import {ATTRIBUTES, CLASSES, RESOURCE_RULE} from '../../domain/rules/registry'
import {calculateResource, defense} from '../../domain/rules/character-calculations'
import {TextField, CheckField, SelectField, moduleValue} from './Fields'
import {initialTrainingPlan} from '../../domain/rules/initial-training.js'
import {SURVIVOR_SPECIALIZATIONS} from '../../domain/rules/survivor-specialization.js'
import {prefersReducedMotion} from '../../brand/motion.js'
import OfficialOriginPicker from './OfficialOriginPicker'
import './character-sheet.css'
import './character-creator.css'
const STEPS = ['Atributos', 'Origem', 'Classe', 'Perícias Treinadas', 'Toques finais', 'Sua ficha']
const STEP_NOTES = [
  'Do que o agente é feito',
  'Quem você era antes',
  'Como você enfrenta o paranormal',
  'O que você sabe fazer',
  'Rosto, voz e passado',
  'Revisão antes de arquivar',
]
const CLASS_INFO = {
  combatente: [Swords, 'Na linha de frente', 'Mais vitalidade para enfrentar ameaças.'],
  especialista: [Compass, 'Conhecimento em ação', 'Versatilidade para investigar e resolver problemas.'],
  ocultista: [Flame, 'Além do desconhecido', 'Mais esforço e sanidade para lidar com o paranormal.'],
  sobrevivente: [Shield, 'Resistir ao horror', 'Armas simples · 1 + INT perícias treinadas.'],
}
const RESOURCES = [
  ['pv', 'PV'],
  ['pe', 'PE'],
  ['sanidade', 'SAN'],
]
const safeResource = (sheet, key) => {
  try {
    return calculateResource(sheet, key).effective ?? '—'
  } catch {
    return '—'
  }
}
const safeDefense = sheet => {
  try {
    return defense(sheet).total ?? '—'
  } catch {
    return '—'
  }
}
const initials = name =>
  name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(part => part[0].toLocaleUpperCase('pt-BR'))
    .join('')

/** Texto datilografado: só a primeira vez que o campo recebe valor é animada. */
function Typed({value, placeholder = '________________'}) {
  const text = typeof value === 'string' ? value.trim() : value
  const filled = text !== '' && text != null
  return (
    <span key={filled ? 'ink' : 'blank'} className={filled ? 'dc-ink' : 'dc-blank'}>
      {filled ? text : placeholder}
    </span>
  )
}

export default function CharacterCreator({player, onCreate, onCancel}) {
  const [draft, setDraft] = useState(() => creationDraft(player)),
    [step, setStep] = useState(0),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [accepted, setAccepted] = useState(false),
    [skillSearch, setSkillSearch] = useState(''),
    [folder, setFolder] = useState('closed'),
    [direction, setDirection] = useState('forward')
  const requestId = useRef(crypto.randomUUID()),
    attempted = useRef(false),
    lock = useRef(false),
    heading = useRef(null),
    openButton = useRef(null),
    form = useRef(null),
    dirty = useRef(false),
    submitted = useRef(null)
  const [dossierNumber] = useState(() => requestId.current.slice(0, 4).toUpperCase()),
    [openedOn] = useState(() => new Date().toLocaleDateString('pt-BR'))
  const change = fn => {
    if (lock.current || submitted.current) return
    dirty.current = true
    setDraft(previous => {
      const next = structuredClone(previous)
      fn(next)
      return next
    })
  }
  const sheet = draft.sheet_data,
    budget = attributeBudget(sheet),
    training = initialTrainingPlan(sheet),
    classId = sheet.identity.class?.id,
    isOpen = folder === 'open'
  const spent = ATTRIBUTES.reduce((sum, [key]) => sum + Math.max(0, (sheet.attributes[key]?.base ?? 1) - 1), 0)
  const trainedSkills = [...new Set([...(training.origin ?? []), ...training.fixed, ...training.free])]
    .map(id => sheet.skills.find(s => s.id === id)?.name)
    .filter(Boolean)
  useEffect(() => {
    if (isOpen) heading.current?.focus()
    else openButton.current?.focus()
  }, [step, isOpen])
  useEffect(() => {
    if (folder !== 'opening') return undefined
    // Rede de segurança caso o evento de fim da animação não chegue (aba oculta, movimento reduzido).
    const timer = setTimeout(() => setFolder('open'), prefersReducedMotion() ? 0 : 1500)
    return () => clearTimeout(timer)
  }, [folder])
  useEffect(() => {
    const warn = e => {
      if (dirty.current) {
        e.preventDefault()
        e.returnValue = ''
      }
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [])
  function goTo(target) {
    setError('')
    setDirection(target < step ? 'back' : 'forward')
    setStep(target)
  }
  function next() {
    const errors = creationErrors(draft, step)
    if (step === 2 && !accepted) errors.push('Confirme o perfil de regras para preparar os recursos.')
    if (errors.length) {
      setError(errors.join(' '))
      return
    }
    goTo(step + 1)
  }
  async function submit(e) {
    e.preventDefault()
    if (step < 5) {
      next()
      return
    }
    if (lock.current) return
    setError('')
    try {
      const ready = submitted.current ?? finishCreation(draft)
      ready.sheet_data.modules.creation_v1.request_id = requestId.current
      submitted.current = ready
      lock.current = true
      setBusy(true)
      const verifyOnly = attempted.current
      attempted.current = true
      await onCreate(ready, {verifyOnly})
      dirty.current = false
    } catch (e) {
      setError(e.message)
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  const cancel = () => {
    if (!dirty.current || window.confirm('Descartar a criação em andamento?')) onCancel()
  }
  const filed = busy || Boolean(submitted.current)
  return (
    <section
      className="full-sheet character-creator dossier-creator"
      data-folder={folder}
      data-tint={classId || undefined}
      aria-label="Criação de personagem"
    >
      {folder !== 'open' && (
        <div
          className="dc-cover"
          onAnimationEnd={e => {
            if (e.target === e.currentTarget && folder === 'opening') setFolder('open')
          }}
        >
          <div className="dc-cover-tab">
            <span>MESA</span> · AGENTE Nº {dossierNumber}
          </div>
          <div className="dc-cover-body">
            <div className="dc-cover-label">
              <span className="eyebrow">NOVO PERSONAGEM</span>
              <strong>Dossiê de agente</strong>
              <dl>
                <div>
                  <dt>Nº</dt>
                  <dd>{dossierNumber}</dd>
                </div>
                <div>
                  <dt>Aberto em</dt>
                  <dd>{openedOn}</dd>
                </div>
                <div>
                  <dt>Responsável</dt>
                  <dd>{player || '—'}</dd>
                </div>
              </dl>
            </div>
            <span className="dc-cover-stamp" aria-hidden="true">
              Confidencial
            </span>
            <p>Seis páginas separam você do seu agente. Abra a pasta e preencha cada uma.</p>
            <div className="dc-cover-actions">
              <button
                ref={openButton}
                type="button"
                className="btn btn-accent"
                disabled={folder === 'opening'}
                onClick={() => setFolder('opening')}
              >
                <FolderOpen size={16} /> Abrir dossiê
              </button>
              <button type="button" className="btn btn-outline" onClick={cancel} disabled={folder === 'opening'}>
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}
      <div className="dc-folder" inert={!isOpen}>
        <div className="creator-header dc-header">
          <div>
            <div className="eyebrow">
              NOVO PERSONAGEM · DOSSIÊ Nº {dossierNumber} · PÁGINA {step + 1} DE {STEPS.length}
            </div>
            <h2 ref={heading} tabIndex={-1}>
              {STEPS[step]}
            </h2>
            <p className="dc-step-note">{STEP_NOTES[step]}</p>
          </div>
          <button type="button" className="btn btn-outline" disabled={busy} onClick={cancel}>
            Cancelar
          </button>
        </div>
        <ol className="creator-steps dc-tabs" aria-label="Etapas da criação">
          {STEPS.map((name, i) => (
            <li
              key={name}
              aria-current={step === i ? 'step' : undefined}
              className={i < step ? 'completed' : i > step ? 'upcoming' : ''}
            >
              {i < step && !filed ? (
                <button type="button" onClick={() => goTo(i)} aria-label={`Voltar para ${name}`}>
                  <span>
                    <Check size={13} />
                  </span>
                  <em>{name}</em>
                </button>
              ) : (
                <div>
                  <span>{i < step ? <Check size={13} /> : i + 1}</span>
                  <em>{name}</em>
                </div>
              )}
            </li>
          ))}
        </ol>
        <div className="dc-spread" data-step={step}>
          <form onSubmit={submit} ref={form} className="dc-sheet" data-direction={direction}>
            <fieldset disabled={busy || Boolean(submitted.current)}>
              <div hidden={step !== 0} className="dc-page">
                <p>
                  Todos os atributos começam em 1. Distribua 4 pontos; o limite inicial é 3 por atributo. Se quiser,
                  reduza um atributo para 0 e ganhe 1 ponto extra.
                </p>
                <div className={`point-counter ${budget.valid ? '' : 'invalid'}`} role="status">
                  <strong>{budget.remaining}</strong> pontos restantes
                  <span className="dc-tokens" aria-hidden="true">
                    {Array.from({length: Math.max(0, budget.remaining) + spent}, (_, i) => (
                      <i key={i} className={i < Math.max(0, budget.remaining) ? 'is-free' : ''} />
                    ))}
                  </span>
                </div>
                <div className="creator-attributes">
                  {ATTRIBUTES.map(([key, abbr, name]) => {
                    const value = sheet.attributes[key].base
                    return (
                      <div key={key} data-value={value}>
                        <span>{abbr}</span>
                        <strong key={value} className="dc-bump">
                          {value}
                        </strong>
                        <small>{name}</small>
                        <span className="dc-pips" aria-hidden="true">
                          {[1, 2, 3].map(pip => (
                            <i key={pip} className={pip <= value ? 'is-on' : ''} />
                          ))}
                        </span>
                        <div>
                          <button
                            type="button"
                            className="icon-action"
                            aria-label={`Reduzir ${name}`}
                            disabled={
                              value <= (sheet.modules.creation_v1.allow_zero ? 0 : 1) ||
                              (value === 1 && ATTRIBUTES.some(([k]) => sheet.attributes[k].base === 0))
                            }
                            onClick={() =>
                              change(d => {
                                d.sheet_data.attributes[key].base--
                              })
                            }
                          >
                            −
                          </button>
                          <button
                            type="button"
                            className="icon-action"
                            aria-label={`Aumentar ${name}`}
                            disabled={value >= 3 || budget.remaining <= 0}
                            onClick={() =>
                              change(d => {
                                d.sheet_data.attributes[key].base++
                              })
                            }
                          >
                            +
                          </button>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
              <div hidden={step !== 1} className="dc-page">
                <p>Quem você era antes do paranormal? Sua origem concede duas perícias treinadas.</p>
                <OfficialOriginPicker sheet={sheet} change={change} />
              </div>
              <div hidden={step !== 2} className="dc-page">
                <div className="class-cards" role="group" aria-label="Escolher classe">
                  {Object.entries(CLASSES).map(([key, label]) => {
                    const [Icon, title, description] = CLASS_INFO[key],
                      preview = structuredClone(sheet)
                    preview.identity.class = {id: key, version: 'manual-1', label}
                    return (
                      <button
                        type="button"
                        key={key}
                        className="class-card"
                        data-tint={key}
                        aria-pressed={classId === key}
                        onClick={() =>
                          change(d => {
                            if (d.sheet_data.identity.class?.id !== key) {
                              d.sheet_data.modules.initial_training_v1 = {
                                combat_style: '',
                                combat_resistance: '',
                                free_skills: '[]',
                              }
                              delete d.sheet_data.modules.survivor_specialization_v1
                            }
                            d.sheet_data.identity.class = {id: key, version: 'manual-1', label}
                          })
                        }
                      >
                        <Icon size={32} strokeWidth={1.4} />
                        <strong>{label}</strong>
                        <span>{title}</span>
                        <p>{description}</p>
                        <div className="class-resources">
                          {RESOURCES.map(([k, l]) => (
                            <span key={k}>
                              <b>{safeResource(preview, k)}</b>
                              {l}
                            </span>
                          ))}
                        </div>
                      </button>
                    )
                  })}
                </div>
                {classId === 'sobrevivente' && (
                  <div className="survivor-specializations" role="group" aria-label="Especialização inicial">
                    <h3>Especialização inicial</h3>
                    <div>
                      {Object.entries(SURVIVOR_SPECIALIZATIONS).map(([key, label]) => (
                        <button
                          type="button"
                          key={key}
                          aria-pressed={sheet.modules.survivor_specialization_v1?.id === key}
                          onClick={() =>
                            change(d => {
                              d.sheet_data.modules.survivor_specialization_v1 = {id: key}
                            })
                          }
                        >
                          <strong>{label}</strong>
                          <span>{key === 'durao' ? '+4 PV máximos' : 'Sem bônus automático'}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                <p className="hint">
                  NEX inicial {classId === 'sobrevivente' ? 0 : 5}%. Recursos calculados com seus atributos.{' '}
                  {classId === 'sobrevivente'
                    ? 'O Treinamento Especial leva de NEX 0% a 5%.'
                    : 'Habilidades e outras escolhas de classe não são concedidas automaticamente.'}
                </p>
                <CheckField
                  label={
                    classId === 'sobrevivente'
                      ? 'Usar os valores iniciais de Sobrevivente'
                      : 'Usar o perfil básico com coeficientes comunitários (revisão oficial ainda não certificada)'
                  }
                  value={accepted}
                  onChange={setAccepted}
                />
                <details>
                  <summary>Referência e conjunto de regras</summary>
                  <SelectField
                    label="Conjunto de regras"
                    value={draft.ruleset}
                    onChange={ruleset =>
                      change(d => {
                        d.ruleset = ruleset
                      })
                    }
                  >
                    <option value="base">Ordem Paranormal (base)</option>
                    <option value="base_survival">Base + Sobrevivendo ao Horror</option>
                  </SelectField>
                  {classId !== 'sobrevivente' && (
                    <a href={RESOURCE_RULE.source} target="_blank" rel="noreferrer">
                      Consultar coeficientes
                    </a>
                  )}
                  <p className="hint">PV e PE incluem VIG/PRE; SAN depende da classe.</p>
                </details>
              </div>
              <div hidden={step !== 3} className="creator-training dc-page">
                <div className="creator-training-head">
                  <p>
                    {sheet.identity.class?.label} · INT {training.intellect ?? '—'}
                  </p>
                  <strong role="status">
                    {training.remaining >= 0
                      ? `${training.remaining} escolhas restantes`
                      : `${-training.remaining} escolhas a retirar`}
                  </strong>
                </div>
                {training.classId === 'combatente' && (
                  <div className="sheet-pair">
                    <SelectField
                      label="Combate"
                      value={sheet.modules.initial_training_v1.combat_style}
                      onChange={combat_style =>
                        change(d => moduleValue(d.sheet_data, 'initial_training_v1', {combat_style}))
                      }
                    >
                      <option value="">Luta ou Pontaria</option>
                      <option value="luta">Luta</option>
                      <option value="pontaria">Pontaria</option>
                    </SelectField>
                    <SelectField
                      label="Resistência"
                      value={sheet.modules.initial_training_v1.combat_resistance}
                      onChange={combat_resistance =>
                        change(d => moduleValue(d.sheet_data, 'initial_training_v1', {combat_resistance}))
                      }
                    >
                      <option value="">Fortitude ou Reflexos</option>
                      <option value="fortitude">Fortitude</option>
                      <option value="reflexos">Reflexos</option>
                    </SelectField>
                  </div>
                )}
                {training.classId === 'ocultista' && (
                  <p className="hint">
                    Ocultismo e Vontade já estão incluídas. Se a origem conceder uma delas, você ganha uma escolha livre
                    adicional.
                  </p>
                )}
                <input
                  type="search"
                  className="form-control"
                  aria-label="Buscar perícia para treinamento"
                  placeholder="Buscar perícia…"
                  value={skillSearch}
                  onChange={e => setSkillSearch(e.target.value)}
                />
                <div className="creator-skill-list" role="group" aria-label="Perícias disponíveis">
                  {sheet.skills
                    .filter(skill =>
                      skill.name.toLocaleLowerCase('pt-BR').includes(skillSearch.toLocaleLowerCase('pt-BR'))
                    )
                    .map(skill => {
                      const fromOrigin = training.origin.includes(skill.id),
                        fixed = training.fixed.includes(skill.id),
                        selected = training.free.includes(skill.id),
                        unavailable = fromOrigin || fixed
                      return (
                        <label
                          key={skill.id}
                          className={`creator-skill${fromOrigin || fixed || selected ? ' selected' : ''}`}
                        >
                          <input
                            type="checkbox"
                            checked={fromOrigin || fixed || selected}
                            disabled={(unavailable && !selected) || (!selected && training.remaining <= 0)}
                            onChange={() =>
                              change(d => {
                                const current = JSON.parse(d.sheet_data.modules.initial_training_v1.free_skills)
                                d.sheet_data.modules.initial_training_v1.free_skills = JSON.stringify(
                                  selected ? current.filter(id => id !== skill.id) : [...current, skill.id]
                                )
                              })
                            }
                          />
                          <span>{skill.name}</span>
                          <small>{fromOrigin ? 'Origem' : fixed ? 'Classe' : selected ? 'Escolhida' : 'Livre'}</small>
                        </label>
                      )
                    })}
                </div>
              </div>
              <div hidden={step !== 4} className="dc-page dc-typed-fields">
                <div className="sheet-pair">
                  <TextField
                    label="Nome do personagem"
                    maxLength={90}
                    value={draft.name}
                    onChange={name =>
                      change(d => {
                        d.name = name
                      })
                    }
                  />
                  <TextField
                    label="Nome do jogador"
                    maxLength={120}
                    value={sheet.modules.narrative_v1.player}
                    onChange={player => change(d => moduleValue(d.sheet_data, 'narrative_v1', {player}))}
                  />
                </div>
                <TextField
                  label="Conceito"
                  maxLength={1000}
                  value={draft.concept}
                  onChange={concept =>
                    change(d => {
                      d.concept = concept
                    })
                  }
                />
                <div className="sheet-pair">
                  <TextField
                    multiline
                    label="Aparência"
                    value={sheet.identity.appearance}
                    onChange={v =>
                      change(d => {
                        d.sheet_data.identity.appearance = v
                      })
                    }
                  />
                  <TextField
                    multiline
                    label="Personalidade"
                    maxLength={2000}
                    value={sheet.modules.narrative_v1.personality}
                    onChange={personality => change(d => moduleValue(d.sheet_data, 'narrative_v1', {personality}))}
                  />
                </div>
                <TextField
                  multiline
                  label="Histórico"
                  value={sheet.identity.history}
                  onChange={v =>
                    change(d => {
                      d.sheet_data.identity.history = v
                    })
                  }
                />
                <TextField
                  multiline
                  label="Objetivo"
                  maxLength={2000}
                  value={sheet.modules.narrative_v1.objective}
                  onChange={objective => change(d => moduleValue(d.sheet_data, 'narrative_v1', {objective}))}
                />
                <TextField
                  multiline
                  label="Outras informações"
                  value={sheet.identity.notes}
                  onChange={v =>
                    change(d => {
                      d.sheet_data.identity.notes = v
                    })
                  }
                />
              </div>
              <div hidden={step !== 5} className="creation-summary dc-page">
                <h3>{draft.name}</h3>
                <p>
                  {sheet.identity.class?.label} · {sheet.identity.origin?.label} · NEX{' '}
                  {classId === 'sobrevivente' ? 0 : 5}%
                  {classId === 'sobrevivente' &&
                    ` · ${SURVIVOR_SPECIALIZATIONS[sheet.modules.survivor_specialization_v1?.id] ?? '—'}`}
                </p>
                <div className="summary-resources">
                  {RESOURCES.map(([key, label]) => (
                    <div key={key}>
                      <strong>{safeResource(sheet, key)}</strong>
                      <span>{label}</span>
                    </div>
                  ))}
                  <div>
                    <strong>{safeDefense(sheet)}</strong>
                    <span>Defesa</span>
                  </div>
                </div>
                <p>
                  Perícias da origem:{' '}
                  {[sheet.modules.origin_v1.skill_1, sheet.modules.origin_v1.skill_2]
                    .map(id => sheet.skills.find(s => s.id === id)?.name)
                    .filter(Boolean)
                    .join(' e ')}
                  .
                </p>
                <p>
                  Perícias da classe:{' '}
                  {[...new Set([...training.fixed, ...training.free])]
                    .map(id => sheet.skills.find(s => s.id === id)?.name)
                    .filter(Boolean)
                    .join(', ')}
                  .
                </p>
                {classId === 'sobrevivente' && <p>Proficiências: armas simples.</p>}
                <p className="hint">
                  A ficha será salva na sua biblioteca pessoal com os recursos atuais preenchidos. Você poderá continuar
                  editando depois.
                </p>
              </div>
            </fieldset>
            {error && (
              <div className="notice notice-error" role="alert">
                {error}
                {submitted.current && (
                  <p>
                    As escolhas estão preservadas. Conferir novamente busca esta tentativa sem repetir a inserção. Se
                    não for encontrada, confira a biblioteca antes de iniciar outra criação.
                  </p>
                )}
              </div>
            )}
            <div className="creator-footer">
              <button
                type="button"
                className="btn btn-outline"
                disabled={step === 0 || busy || Boolean(submitted.current)}
                onClick={() => goTo(step - 1)}
              >
                <ArrowLeft size={15} /> Voltar
              </button>
              <button type="submit" className="btn btn-accent" disabled={busy}>
                {busy
                  ? 'Salvando…'
                  : step === 5
                    ? submitted.current
                      ? 'Conferir criação anterior'
                      : 'Criar e abrir ficha'
                    : 'Continuar'}
                <ArrowRight size={15} />
              </button>
            </div>
          </form>
          <aside className="dc-record" aria-label="Ficha em montagem">
            <div className="dc-record-paper">
              <span className="dc-clip" aria-hidden="true" />
              <header className="dc-record-head">
                <span>Ficha de agente</span>
                <span>Nº {dossierNumber}</span>
              </header>
              <div className="dc-record-id">
                <div className="dc-photo" aria-hidden="true">
                  <span key={initials(draft.name) || 'blank'}>{initials(draft.name) || '?'}</span>
                </div>
                <dl>
                  <div>
                    <dt>Nome</dt>
                    <dd>
                      <Typed value={draft.name} />
                    </dd>
                  </div>
                  <div>
                    <dt>Jogador</dt>
                    <dd>
                      <Typed value={sheet.modules.narrative_v1.player} />
                    </dd>
                  </div>
                  <div>
                    <dt>Origem</dt>
                    <dd>
                      <Typed value={sheet.identity.origin?.label} />
                    </dd>
                  </div>
                  <div>
                    <dt>Classe · NEX</dt>
                    <dd>
                      <Typed
                        value={classId ? `${sheet.identity.class.label} · ${classId === 'sobrevivente' ? 0 : 5}%` : ''}
                      />
                    </dd>
                  </div>
                </dl>
              </div>
              {draft.concept.trim() && (
                <p className="dc-record-concept">
                  <Typed value={`“${draft.concept.trim()}”`} />
                </p>
              )}
              <div className="dc-record-wheel" aria-label="Atributos">
                <img src="/assets/sheet/attributes-wheel.webp" alt="" draggable="false" />
                {ATTRIBUTES.map(([key, abbr]) => (
                  <span
                    key={key}
                    className={`dc-wheel-value dc-wheel-${key}`}
                    aria-label={`${abbr} ${sheet.attributes[key].base}`}
                  >
                    <b key={sheet.attributes[key].base}>{sheet.attributes[key].base}</b>
                  </span>
                ))}
              </div>
              <div className="dc-record-resources">
                {RESOURCES.map(([key, label]) => (
                  <div key={key}>
                    <strong key={`${classId}-${safeResource(sheet, key)}`}>
                      {classId ? safeResource(sheet, key) : '—'}
                    </strong>
                    <span>{label}</span>
                  </div>
                ))}
                <div>
                  <strong>{safeDefense(sheet)}</strong>
                  <span>DEF</span>
                </div>
              </div>
              <div className="dc-record-skills">
                <span>Perícias treinadas</span>
                {trainedSkills.length ? (
                  <ul>
                    {trainedSkills.map(name => (
                      <li key={name}>{name}</li>
                    ))}
                  </ul>
                ) : (
                  <p>Nenhuma registrada ainda.</p>
                )}
              </div>
              {classId && (
                <span key={classId} className="dc-stamp dc-stamp-class" aria-hidden="true">
                  {sheet.identity.class.label}
                </span>
              )}
              {busy && (
                <span className="dc-stamp dc-stamp-filed" aria-hidden="true">
                  Arquivando
                </span>
              )}
            </div>
          </aside>
        </div>
      </div>
    </section>
  )
}
