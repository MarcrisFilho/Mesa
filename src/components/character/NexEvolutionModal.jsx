import {useEffect, useMemo, useRef, useState} from 'react'
import {createPortal} from 'react-dom'
import {sheetAffinityTheme, sheetClassTheme} from './sheet-theme.js'
import {previewNexProgression} from '../../domain/rules/progression.js'
import {
  advancementRequirements,
  advancementRitualSlots,
  applyNexAdvancement,
  fixedClassAbilities,
} from '../../domain/rules/nex-advancement.js'
import {PARANORMAL_ELEMENTS} from '../../domain/rules/official-ability.js'
import {originTraining} from '../../domain/rules/origin.js'
import {ATTRIBUTES} from '../../domain/rules/registry.js'
import {modalPortalTarget} from '../UI.jsx'

const empty = {ability: null, attribute: '', training: [], versatility: null, rituals: [], affinity_element: ''}
const targetId = target => Object.entries(target)[0]
const normalizeRituals = (previous, slots) =>
  slots.map((slot, index) =>
    slot.kind === 'fixed' || slot.kind === 'lamina'
      ? {
          id: slot.ritualId,
          element:
            slot.kind === 'fixed'
              ? 'Medo'
              : previous[index]?.id === slot.ritualId
                ? (previous[index].element ?? '')
                : '',
        }
      : (previous[index] ?? {id: '', element: ''})
  )

export default function NexEvolutionModal({sheet, client, target, next, command, onClose, onConfirmed}) {
  const [rows, setRows] = useState([]),
    [rituals, setRituals] = useState([]),
    [instances, setInstances] = useState([]),
    [events, setEvents] = useState([])
  const [loading, setLoading] = useState(true),
    [loadError, setLoadError] = useState(''),
    [error, setError] = useState(''),
    [pending, setPending] = useState(false)
  const dialogRef = useRef(null)
  const [portal] = useState(modalPortalTarget)
  const [choices, setChoices] = useState(empty)
  const requirementResult = useMemo(() => {
    try {
      return {value: advancementRequirements(sheet, next), error: ''}
    } catch (cause) {
      return {value: null, error: cause.message}
    }
  }, [sheet, next])
  const required = requirementResult.value ?? {
    classId: '',
    label: '',
    stage: null,
    attribute: false,
    trainingCount: 0,
    versatility: false,
    ritual: false,
  }
  const previewResult = useMemo(() => {
    try {
      return {value: previewNexProgression(sheet, next), error: ''}
    } catch (cause) {
      return {value: null, error: cause.message}
    }
  }, [sheet, next])
  const preview = previewResult.value
  const [column, id] = targetId(target)
  const priorTrail = events
    .map(event => event.snapshot?.ability_selection)
    .find(choice => choice?.kind === 'trail' && choice.nex === 10)
  const chosenTrail =
    required.stage === 'trail' ? rows.find(row => row.id === choices.ability?.id)?.track : priorTrail?.trail
  const secondaryTrail =
    choices.versatility?.kind === 'trail'
      ? rows.find(row => row.id === choices.versatility.id)?.track
      : events
          .map(event => event.snapshot?.versatility_selection)
          .find(choice => choice?.kind === 'trail' && choice.nex === 50)?.trail
  const slots = advancementRitualSlots(sheet, next, chosenTrail, choices.rituals[0]?.id, instances, secondaryTrail)
  const ritualChoices = normalizeRituals(choices.rituals, slots)
  const payloadChoices = {...choices, rituals: ritualChoices}
  const classPowers = rows.filter(row => row.family === required.classId && row.group_name === 'poder')
  const trailPowers = rows.filter(
    row => row.family === required.classId && row.group_name === 'trilha' && row.nex === 10
  )
  const paranormalPowers = rows.filter(row => row.family === 'paranormal')
  const knownOfficial = new Set(
    instances.filter(row => row.data?.snapshot?.type === 'ritual').map(row => row.data.snapshot.origin?.id)
  )
  const selectedPower = classPowers.find(row => row.id === choices.ability?.id)
  const versatilityPower = classPowers.find(row => row.id === choices.versatility?.id)
  const fixedTrail = rows.find(
    row =>
      row.family === required.classId && row.group_name === 'trilha' && row.track === chosenTrail && row.nex === next
  )
  const fixedClass = fixedClassAbilities(rows, required.classId, required.label)
  const trained = sheet.skills.filter(skill => {
    const grade = skill.training === 'untrained' && originTraining(sheet, skill) ? 'trained' : skill.training
    return next === 35 ? grade === 'trained' : ['trained', 'veteran'].includes(grade)
  })
  const eligibility = useMemo(() => {
    if (loading || loadError || !preview || !requirementResult.value) return null
    try {
      return {
        value: applyNexAdvancement({
          sheet,
          preview: structuredClone(preview),
          choices: payloadChoices,
          abilities: rows,
          events,
          rituals,
          instances,
        }),
        error: '',
      }
    } catch (cause) {
      return {value: null, error: cause.message}
    }
  }, [sheet, preview, choices, slots.length, loading, loadError, rows, rituals, instances, events])
  const change = patch => {
    command.current = null
    setError('')
    setChoices(value => ({...value, ...patch}))
  }

  useEffect(() => {
    let live = true
    Promise.all([
      client.from('official_abilities').select('id,family,group_name,track,element,nex,name,data'),
      client.from('official_rituals').select('id,name,circle,element,data'),
      client.from('content_instances').select('id,data').eq(column, id),
      client.from('progression_events').select('snapshot').eq(column, id),
    ])
      .then(results => {
        if (!live) return
        if (results.some(result => result.error || !result.data))
          setLoadError('Catálogos ou histórico indisponíveis. Tente novamente.')
        else {
          setRows(results[0].data)
          setRituals(results[1].data)
          setInstances(results[2].data)
          setEvents(results[3].data)
        }
        setLoading(false)
      })
      .catch(() => {
        if (live) {
          setLoadError('Falha ao carregar evolução.')
          setLoading(false)
        }
      })
    return () => {
      live = false
    }
  }, [client, column, id])
  useEffect(() => {
    const onKey = event => {
      if (event.key === 'Escape') {
        event.preventDefault()
        if (!pending) onClose()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose, pending])
  useEffect(() => {
    const prior = document.body.style.overflow
    if (portal === document.body) document.body.style.overflow = 'hidden'
    dialogRef.current?.focus()
    return () => {
      if (portal === document.body) document.body.style.overflow = prior
    }
  }, [portal])

  async function confirm() {
    if (!eligibility?.value || pending) return
    setPending(true)
    setError('')
    const commandId = command.current ?? crypto.randomUUID()
    command.current = commandId
    try {
      const {data, error: invokeError} = await client.functions.invoke('character-progression', {
        body: {
          command_id: commandId,
          ...target,
          target_nex: next,
          confirm_manual_99: next === 99,
          choices: payloadChoices,
        },
      })
      if (invokeError) throw invokeError
      if (!data?.id) throw Error('Confirmação não localizada. Consulte o histórico antes de repetir.')
      await onConfirmed()
      command.current = null
    } catch (cause) {
      let message = cause.message || 'Evolução não confirmada.'
      try {
        const detail = await cause.context?.json?.()
        if (typeof detail?.error === 'string') message = detail.error
      } catch {}
      setError(message)
    } finally {
      setPending(false)
    }
  }
  const powerSelect = (value, key) => (
    <label>
      {key === 'versatility' ? 'Poder adicional' : 'Poder de classe'}
      <select
        value={value?.id ?? ''}
        onChange={event => change({[key]: event.target.value ? {kind: 'power', id: event.target.value} : null})}
      >
        <option value="">Selecione</option>
        {classPowers.map(row => (
          <option key={row.id} value={row.id}>
            {row.name}
          </option>
        ))}
      </select>
    </label>
  )
  const powerExtras = (value, key, row) =>
    value && (
      <>
        {row?.data?.efeito && (
          <details>
            <summary>{row.name}</summary>
            <p>{row.data.efeito}</p>
            {row.data.requisitos && <p>Pré-requisitos: {row.data.requisitos}</p>}
          </details>
        )}
        {row?.name === 'Transcender' && (
          <>
            <label>
              Poder paranormal
              <select
                value={value.paranormal_id ?? ''}
                onChange={event =>
                  change({[key]: {...value, paranormal_id: event.target.value, element: '', attribute: ''}})
                }
              >
                <option value="">Selecione</option>
                {paranormalPowers.map(power => (
                  <option key={power.id} value={power.id}>
                    {power.name} · {power.element}
                  </option>
                ))}
              </select>
            </label>
            {value.paranormal_id === 'paranormal_geral_resistir_elemento' && (
              <label>
                Elemento
                <select
                  value={value.element ?? ''}
                  onChange={event => change({[key]: {...value, element: event.target.value}})}
                >
                  <option value="">Selecione</option>
                  {PARANORMAL_ELEMENTS.map(element => (
                    <option key={element}>{element}</option>
                  ))}
                </select>
              </label>
            )}
            {value.paranormal_id === 'paranormal_sangue_sangue_fervente' && (
              <label>
                Atributo
                <select
                  value={value.attribute ?? ''}
                  onChange={event => change({[key]: {...value, attribute: event.target.value}})}
                >
                  <option value="">Selecione</option>
                  <option>Agilidade</option>
                  <option>Força</option>
                </select>
              </label>
            )}
            {next > 50 && !sheet.modules.official_ability_choices_v1?.affinity_element && (
              <label>
                Elemento de Afinidade
                <select
                  value={value.affinity_element ?? ''}
                  onChange={event => change({[key]: {...value, affinity_element: event.target.value}})}
                >
                  <option value="">Escolher depois</option>
                  {PARANORMAL_ELEMENTS.map(element => (
                    <option key={element}>{element}</option>
                  ))}
                </select>
              </label>
            )}
            {sheet.modules.official_ability_choices_v1?.affinity_developed && (
              <label className="nex-inline-check">
                <input
                  type="checkbox"
                  checked={value.affinity === true}
                  onChange={event => change({[key]: {...value, affinity: event.target.checked}})}
                />
                Adquirir versão de Afinidade
              </label>
            )}
          </>
        )}
        {row?.name === 'Treinamento em Perícia' && (
          <div className="nex-training">
            <strong>Escolha duas perícias · {(value.skill_ids ?? []).length}/2</strong>
            <div>
              {sheet.skills
                .filter(skill => {
                  const grade =
                    skill.training === 'untrained' && originTraining(sheet, skill) ? 'trained' : skill.training
                  return (
                    grade === 'untrained' || (grade === 'trained' && next >= 35) || (grade === 'veteran' && next >= 70)
                  )
                })
                .map(skill => (
                  <label key={skill.id}>
                    <input
                      type="checkbox"
                      checked={(value.skill_ids ?? []).includes(skill.id)}
                      disabled={!(value.skill_ids ?? []).includes(skill.id) && (value.skill_ids ?? []).length >= 2}
                      onChange={() =>
                        change({
                          [key]: {
                            ...value,
                            skill_ids: (value.skill_ids ?? []).includes(skill.id)
                              ? value.skill_ids.filter(id => id !== skill.id)
                              : [...(value.skill_ids ?? []), skill.id],
                          },
                        })
                      }
                    />
                    {skill.name}
                  </label>
                ))}
            </div>
          </div>
        )}
        {['Especialista em Elemento', 'Mestre em Elemento'].includes(row?.name) && (
          <label>
            Elemento do poder
            <select
              value={value.element ?? ''}
              onChange={event => change({[key]: {...value, element: event.target.value}})}
            >
              <option value="">Selecione</option>
              {PARANORMAL_ELEMENTS.map(element => (
                <option key={element}>{element}</option>
              ))}
            </select>
          </label>
        )}
        {row?.name === 'Ritual Predileto' && (
          <label>
            Ritual conhecido
            <select
              value={value.ritual_id ?? ''}
              onChange={event => change({[key]: {...value, ritual_id: event.target.value}})}
            >
              <option value="">Selecione</option>
              {instances
                .filter(instance => instance.data?.snapshot?.type === 'ritual' && instance.data.quantity > 0)
                .map(instance => (
                  <option key={instance.id} value={instance.id}>
                    {instance.data.snapshot.name}
                  </option>
                ))}
            </select>
          </label>
        )}
        {row?.name === 'Mochila de Utilidades' && (
          <label>
            Item beneficiado
            <select
              value={value.item_id ?? ''}
              onChange={event => change({[key]: {...value, item_id: event.target.value}})}
            >
              <option value="">Selecione um item (exceto armas)</option>
              {instances
                .filter(
                  instance =>
                    ['item', 'equipment'].includes(instance.data?.snapshot?.type) && instance.data.quantity > 0
                )
                .map(instance => (
                  <option key={instance.id} value={instance.id}>
                    {instance.data.snapshot.name}
                  </option>
                ))}
            </select>
          </label>
        )}
      </>
    )
  return createPortal(
    <div
      className="nex-modal-backdrop sheet-dossier"
      data-affinity={sheetAffinityTheme(sheet)}
      data-class={sheetClassTheme(sheet)}
    >
      <section
        ref={dialogRef}
        tabIndex={-1}
        className="nex-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="nex-modal-title"
      >
        <header>
          <div>
            <small>
              EVOLUÇÃO · {sheet.identity.class?.label}{' '}
              {sheet.identity.path?.label ? `· ${sheet.identity.path.label}` : ''}
            </small>
            <h2 id="nex-modal-title">
              NEX {sheet.identity.nex}% → {next}%
            </h2>
          </div>
          <button
            type="button"
            className="icon-action"
            aria-label="Cancelar evolução"
            disabled={pending}
            onClick={onClose}
          >
            ×
          </button>
        </header>
        <div className="nex-modal-body">
          <div className="nex-gains">
            {[
              ['pv', 'PV'],
              ['pe', 'PE'],
              ['sanidade', 'SAN'],
            ].map(([key, label]) => {
              const before = preview?.resources[key]?.before,
                after = eligibility?.value?.sheet.resources[key]?.max
              const gain =
                Number.isFinite(before) && Number.isFinite(after) ? after - before : preview?.resources[key]?.gain
              return (
                <div key={key} className={`nex-gain-${key}`}>
                  <span>{label}</span>
                  <strong>
                    {gain >= 0 ? '+' : ''}
                    {gain ?? '—'}
                  </strong>
                </div>
              )
            })}
          </div>
          {(previewResult.error || requirementResult.error) && (
            <p role="alert" className="notice notice-error">
              {previewResult.error || requirementResult.error}
            </p>
          )}
          <p className="hint">{required.label}</p>
          {loading && <p role="status">Carregando benefícios…</p>}
          {loadError && (
            <p role="alert" className="notice notice-error">
              {loadError}
            </p>
          )}
          {!loading && !loadError && (
            <>
              {required.stage === 'trail' && (
                <label>
                  Trilha
                  <select
                    value={choices.ability?.id ?? ''}
                    onChange={event =>
                      change({
                        ability: event.target.value ? {kind: 'trail', id: event.target.value} : null,
                        rituals: [],
                      })
                    }
                  >
                    <option value="">Selecione</option>
                    {trailPowers.map(row => (
                      <option key={row.id} value={row.id}>
                        {row.track} · {row.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {required.stage === 'trail' && choices.ability && (
                <details>
                  <summary>{rows.find(row => row.id === choices.ability.id)?.name}</summary>
                  <p>{rows.find(row => row.id === choices.ability.id)?.data?.efeito}</p>
                </details>
              )}
              {required.stage === 'power' && (
                <>
                  {powerSelect(choices.ability, 'ability')}
                  {powerExtras(choices.ability, 'ability', selectedPower)}
                </>
              )}
              {required.attribute && (
                <label>
                  Aumento de atributo
                  <select value={choices.attribute} onChange={event => change({attribute: event.target.value})}>
                    <option value="">Selecione</option>
                    {ATTRIBUTES.map(([key, abbreviation, name]) => (
                      <option key={key} value={key} disabled={sheet.attributes[key]?.base >= 5}>
                        {abbreviation} · {name} ({sheet.attributes[key]?.base ?? 0} →{' '}
                        {(sheet.attributes[key]?.base ?? 0) + 1})
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {required.trainingCount > 0 && (
                <div className="nex-training">
                  <strong>
                    Grau de treinamento · {choices.training.length}/{required.trainingCount}
                  </strong>
                  <div>
                    {trained.map(skill => (
                      <label key={skill.id}>
                        <input
                          type="checkbox"
                          checked={choices.training.includes(skill.id)}
                          disabled={
                            !choices.training.includes(skill.id) && choices.training.length >= required.trainingCount
                          }
                          onChange={() =>
                            change({
                              training: choices.training.includes(skill.id)
                                ? choices.training.filter(id => id !== skill.id)
                                : [...choices.training, skill.id],
                            })
                          }
                        />
                        {skill.name} · {skill.training === 'veteran' ? 'Expert' : 'Veterano'}
                      </label>
                    ))}
                  </div>
                </div>
              )}
              {required.versatility && (
                <>
                  <label>
                    Versatilidade
                    <select
                      value={choices.versatility ? `${choices.versatility.kind}:${choices.versatility.id}` : ''}
                      onChange={event => {
                        const [kind, id] = event.target.value.split(':')
                        change({versatility: id ? {kind, id} : null, rituals: []})
                      }}
                    >
                      <option value="">Selecione</option>
                      <optgroup label="Poder da classe">
                        {classPowers.map(row => (
                          <option key={row.id} value={`power:${row.id}`}>
                            {row.name}
                          </option>
                        ))}
                      </optgroup>
                      <optgroup label="Primeira habilidade de outra trilha">
                        {trailPowers
                          .filter(row => row.track !== sheet.identity.path?.label)
                          .map(row => (
                            <option key={row.id} value={`trail:${row.id}`}>
                              {row.track} · {row.name}
                            </option>
                          ))}
                      </optgroup>
                    </select>
                  </label>
                  {powerExtras(choices.versatility, 'versatility', versatilityPower)}
                  {choices.versatility?.kind === 'trail' && (
                    <details>
                      <summary>{rows.find(row => row.id === choices.versatility.id)?.name}</summary>
                      <p>{rows.find(row => row.id === choices.versatility.id)?.data?.efeito}</p>
                    </details>
                  )}
                </>
              )}
              {next === 50 && (
                <label>
                  Afinidade futura (opcional)
                  <select
                    value={choices.affinity_element}
                    onChange={event => change({affinity_element: event.target.value})}
                  >
                    <option value="">Escolher depois</option>
                    {PARANORMAL_ELEMENTS.map(element => (
                      <option key={element}>{element}</option>
                    ))}
                  </select>
                </label>
              )}
              {fixedTrail && (
                <details open>
                  <summary>Habilidade da trilha: {fixedTrail.name}</summary>
                  <p>{fixedTrail.data?.efeito}</p>
                </details>
              )}
              {fixedClass.map(row => (
                <details key={row.id}>
                  <summary>Habilidade da classe: {row.name}</summary>
                  <p>{row.data?.efeito}</p>
                </details>
              ))}
              {required.label.includes('Engenhosidade') && (
                <details>
                  <summary>Habilidade da classe: Engenhosidade</summary>
                  <p>Descrição mecânica ainda não cadastrada no catálogo. A aplicação do efeito permanece manual.</p>
                </details>
              )}
              {slots.map((slot, index) => {
                const value = ritualChoices[index],
                  candidates = rituals.filter(
                    row =>
                      row.circle <= slot.circle &&
                      (slot.kind === 'fixed' || row.element !== 'Medo') &&
                      (!slot.ritualId || row.id === slot.ritualId) &&
                      (slot.kind !== 'normal' ||
                        row.element === 'Varia' ||
                        !knownOfficial.has(`official-ritual:${row.id}`))
                  )
                const ritual = rituals.find(row => row.id === value?.id)
                return (
                  <div className="nex-ritual" key={`${slot.kind}-${index}`}>
                    <label>
                      {slot.kind === 'graduado'
                        ? 'Ritual adicional · Graduado'
                        : slot.kind === 'lamina'
                          ? 'Ritual da Lâmina Paranormal'
                          : slot.kind === 'fixed'
                            ? 'Ritual da trilha'
                            : 'Novo ritual'}
                      <select
                        value={value?.id ?? ''}
                        disabled={slot.kind === 'fixed' || slot.kind === 'lamina'}
                        onChange={event => {
                          const updated = [...ritualChoices]
                          updated[index] = {id: event.target.value, element: ''}
                          change({rituals: updated})
                        }}
                      >
                        <option value="">Selecione</option>
                        {candidates.map(row => (
                          <option key={row.id} value={row.id}>
                            {row.name} · {row.circle}º círculo
                          </option>
                        ))}
                      </select>
                    </label>
                    {ritual?.element === 'Varia' && (
                      <label>
                        Elemento
                        <select
                          value={value.element ?? ''}
                          onChange={event => {
                            const updated = [...ritualChoices]
                            updated[index] = {...value, element: event.target.value}
                            change({rituals: updated})
                          }}
                        >
                          <option value="">Selecione</option>
                          {ritual.data.elementos?.map(element => (
                            <option key={element}>{element}</option>
                          ))}
                        </select>
                      </label>
                    )}
                    {ritual && (
                      <details>
                        <summary>Descrição de {ritual.name}</summary>
                        <p>{ritual.data?.descricao ?? ritual.data?.resumo}</p>
                      </details>
                    )}
                  </div>
                )
              })}
              {eligibility?.error && (
                <p className="hint" role="status">
                  {eligibility.error}
                </p>
              )}
            </>
          )}
          {error && (
            <p className="notice notice-error" role="alert">
              {error}
            </p>
          )}
        </div>
        <footer>
          <button type="button" className="btn btn-outline" disabled={pending} onClick={onClose}>
            Cancelar
          </button>
          <button
            type="button"
            className="btn btn-accent"
            disabled={pending || !eligibility?.value}
            onClick={() => void confirm()}
          >
            {pending ? 'Confirmando…' : 'Confirmar evolução'}
          </button>
        </footer>
      </section>
    </div>,
    portal
  )
}
