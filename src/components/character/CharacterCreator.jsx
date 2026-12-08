import {useEffect, useRef, useState} from 'react'
import {Swords, Compass, Flame, Shield, ArrowRight, ArrowLeft, Check} from 'lucide-react'
import {creationDraft, attributeBudget, creationErrors, finishCreation} from '../../domain/character-creation'
import {ATTRIBUTES, CLASSES, RESOURCE_RULE} from '../../domain/rules/registry'
import {calculateResource, defense} from '../../domain/rules/character-calculations'
import {TextField, CheckField, SelectField, moduleValue} from './Fields'
import {initialTrainingPlan} from '../../domain/rules/initial-training.js'
import {SURVIVOR_SPECIALIZATIONS} from '../../domain/rules/survivor-specialization.js'
import OfficialOriginPicker from './OfficialOriginPicker'
import './character-sheet.css'
const STEPS = ['Atributos', 'Origem', 'Classe', 'Perícias Treinadas', 'Toques finais', 'Sua ficha']
const CLASS_INFO = {
  combatente: [Swords, 'Na linha de frente', 'Mais vitalidade para enfrentar ameaças.'],
  especialista: [Compass, 'Conhecimento em ação', 'Versatilidade para investigar e resolver problemas.'],
  ocultista: [Flame, 'Além do desconhecido', 'Mais esforço e sanidade para lidar com o paranormal.'],
  sobrevivente: [Shield, 'Resistir ao horror', 'Armas simples · 1 + INT perícias treinadas.'],
}
export default function CharacterCreator({player, onCreate, onCancel}) {
  const [draft, setDraft] = useState(() => creationDraft(player)),
    [step, setStep] = useState(0),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [accepted, setAccepted] = useState(false),
    [skillSearch, setSkillSearch] = useState('')
  const requestId = useRef(crypto.randomUUID()),
    attempted = useRef(false),
    lock = useRef(false),
    heading = useRef(null),
    form = useRef(null),
    dirty = useRef(false),
    submitted = useRef(null)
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
    training = initialTrainingPlan(sheet)
  useEffect(() => {
    heading.current?.focus()
  }, [step])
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
  function next() {
    const errors = creationErrors(draft, step)
    if (step === 2 && !accepted) errors.push('Confirme o perfil de regras para preparar os recursos.')
    if (errors.length) {
      setError(errors.join(' '))
      return
    }
    setError('')
    setStep(s => s + 1)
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
  return (
    <section className="full-sheet character-creator">
      <div className="creator-header">
        <div>
          <div className="eyebrow">NOVO PERSONAGEM</div>
          <h2 ref={heading} tabIndex={-1}>
            {STEPS[step]}
          </h2>
        </div>
        <button
          type="button"
          className="btn btn-outline"
          disabled={busy}
          onClick={() => {
            if (!dirty.current || window.confirm('Descartar a criação em andamento?')) onCancel()
          }}
        >
          Cancelar
        </button>
      </div>
      <ol className="creator-steps" aria-label="Etapas da criação">
        {STEPS.map((name, i) => (
          <li key={name} aria-current={step === i ? 'step' : undefined} className={i < step ? 'completed' : ''}>
            <span>{i < step ? <Check size={13} /> : i + 1}</span>
            {name}
          </li>
        ))}
      </ol>
      <form onSubmit={submit} ref={form}>
        <fieldset disabled={busy || Boolean(submitted.current)}>
          <div hidden={step !== 0}>
            <p>Todos os atributos começam em 1. Distribua 4 pontos; o limite inicial é 3 por atributo.</p>
            <div className={`point-counter ${budget.valid ? '' : 'invalid'}`} role="status">
              <strong>{budget.remaining}</strong> pontos restantes
            </div>
            <div className="creator-attributes">
              {ATTRIBUTES.map(([key, abbr, name]) => (
                <div key={key}>
                  <span>{abbr}</span>
                  <strong>{sheet.attributes[key].base}</strong>
                  <small>{name}</small>
                  <div>
                    <button
                      type="button"
                      className="icon-action"
                      aria-label={`Reduzir ${name}`}
                      disabled={
                        sheet.attributes[key].base <= (sheet.modules.creation_v1.allow_zero ? 0 : 1) ||
                        (sheet.attributes[key].base === 1 && ATTRIBUTES.some(([k]) => sheet.attributes[k].base === 0))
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
                      disabled={sheet.attributes[key].base >= 3 || budget.remaining <= 0}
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
              ))}
            </div>
            <CheckField
              label="Permitir reduzir um atributo para 0 e ganhar 1 ponto"
              value={sheet.modules.creation_v1.allow_zero}
              onChange={allow_zero => change(d => moduleValue(d.sheet_data, 'creation_v1', {allow_zero}))}
            />
            <p className="hint">
              Perfil MESA de criação: 4 pontos, máximo 3, uma redução opcional. Não altera atributos de personagens já
              existentes.
            </p>
          </div>
          <div hidden={step !== 1}>
            <p>Quem você era antes do paranormal? Sua origem concede duas perícias treinadas.</p>
            <OfficialOriginPicker sheet={sheet} change={change} />
          </div>
          <div hidden={step !== 2}>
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
                    aria-pressed={sheet.identity.class?.id === key}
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
                      {[
                        ['pv', 'PV'],
                        ['pe', 'PE'],
                        ['sanidade', 'SAN'],
                      ].map(([k, l]) => (
                        <span key={k}>
                          <b>{calculateResource(preview, k).effective}</b>
                          {l}
                        </span>
                      ))}
                    </div>
                  </button>
                )
              })}
            </div>
            {sheet.identity.class?.id === 'sobrevivente' && (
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
              NEX inicial {sheet.identity.class?.id === 'sobrevivente' ? 0 : 5}%. Recursos calculados com seus
              atributos.{' '}
              {sheet.identity.class?.id === 'sobrevivente'
                ? 'O Treinamento Especial leva de NEX 0% a 5%.'
                : 'Habilidades e outras escolhas de classe não são concedidas automaticamente.'}
            </p>
            <CheckField
              label={
                sheet.identity.class?.id === 'sobrevivente'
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
              {sheet.identity.class?.id !== 'sobrevivente' && (
                <a href={RESOURCE_RULE.source} target="_blank" rel="noreferrer">
                  Consultar coeficientes
                </a>
              )}
              <p className="hint">PV e PE incluem VIG/PRE; SAN depende da classe.</p>
            </details>
          </div>
          <div hidden={step !== 3} className="creator-training">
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
                .filter(skill => skill.name.toLocaleLowerCase('pt-BR').includes(skillSearch.toLocaleLowerCase('pt-BR')))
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
          <div hidden={step !== 4}>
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
          <div hidden={step !== 5} className="creation-summary">
            <h3>{draft.name}</h3>
            <p>
              {sheet.identity.class?.label} · {sheet.identity.origin?.label} · NEX{' '}
              {sheet.identity.class?.id === 'sobrevivente' ? 0 : 5}%
              {sheet.identity.class?.id === 'sobrevivente' &&
                ` · ${SURVIVOR_SPECIALIZATIONS[sheet.modules.survivor_specialization_v1?.id] ?? '—'}`}
            </p>
            <div className="summary-resources">
              {[
                ['pv', 'PV'],
                ['pe', 'PE'],
                ['sanidade', 'SAN'],
              ].map(([key, label]) => (
                <div key={key}>
                  <strong>{calculateResource(sheet, key).effective ?? '—'}</strong>
                  <span>{label}</span>
                </div>
              ))}
              <div>
                <strong>{defense(sheet).total ?? '—'}</strong>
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
            {sheet.identity.class?.id === 'sobrevivente' && <p>Proficiências: armas simples.</p>}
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
                As escolhas estão preservadas. Conferir novamente busca esta tentativa sem repetir a inserção. Se não
                for encontrada, confira a biblioteca antes de iniciar outra criação.
              </p>
            )}
          </div>
        )}
        <div className="creator-footer">
          <button
            type="button"
            className="btn btn-outline"
            disabled={step === 0 || busy || Boolean(submitted.current)}
            onClick={() => {
              setError('')
              setStep(s => s - 1)
            }}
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
    </section>
  )
}
