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
import {abilityOption, ChoiceChips, EvolutionPicker, ritualOption, trailOption} from './EvolutionPicker.jsx'
import './nex-evolution.css'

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
  // Todas as perícias abaixo de Expert aparecem; as da regra deste marco vêm primeiro.
  const gradeOf = skill => (skill.training === 'untrained' && originTraining(sheet, skill) ? 'trained' : skill.training)
  const byRule = skill => (next === 35 ? gradeOf(skill) === 'trained' : ['trained', 'veteran'].includes(gradeOf(skill)))
  const trained = sheet.skills
    .filter(skill => gradeOf(skill) !== 'expert')
    .sort((left, right) => Number(byRule(right)) - Number(byRule(left)))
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
  const extraField = (title, control) => (
    <label className="nex-extra-field">
      <span>{title}</span>
      {control}
    </label>
  )
  const powerExtras = (value, key, row) =>
    value && (
      <>
        {row?.name === 'Transcender' && (
          <>
            <EvolutionPicker
              label="Poder paranormal"
              items={paranormalPowers.map(power =>
                abilityOption(power, {group: power.element, tint: power.element?.toLocaleLowerCase('pt-BR')})
              )}
              value={value.paranormal_id ?? ''}
              onChange={item => change({[key]: {...value, paranormal_id: item?.key ?? '', element: '', attribute: ''}})}
            />
            {value.paranormal_id === 'paranormal_geral_resistir_elemento' && (
              <ChoiceChips
                label="Elemento"
                options={PARANORMAL_ELEMENTS}
                value={value.element ?? ''}
                onChange={element => change({[key]: {...value, element}})}
              />
            )}
            {value.paranormal_id === 'paranormal_sangue_sangue_fervente' && (
              <ChoiceChips
                label="Atributo"
                options={['Agilidade', 'Força']}
                value={value.attribute ?? ''}
                onChange={attribute => change({[key]: {...value, attribute}})}
              />
            )}
            {next > 50 && !sheet.modules.official_ability_choices_v1?.affinity_element && (
              <ChoiceChips
                label="Elemento de Afinidade"
                optional="Escolher depois"
                options={PARANORMAL_ELEMENTS}
                value={value.affinity_element ?? ''}
                onChange={affinity_element => change({[key]: {...value, affinity_element}})}
              />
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
                .filter(skill => gradeOf(skill) !== 'expert')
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
          <ChoiceChips
            label="Elemento do poder"
            options={PARANORMAL_ELEMENTS}
            value={value.element ?? ''}
            onChange={element => change({[key]: {...value, element}})}
          />
        )}
        {row?.name === 'Ritual Predileto' &&
          extraField(
            'Ritual conhecido',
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
          )}
        {row?.name === 'Mochila de Utilidades' &&
          extraField(
            'Item beneficiado',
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
          )}
      </>
    )
  const otherTrails = trailPowers.filter(row => row.track !== sheet.identity.path?.label)
  const versatilityItems = [
    ...classPowers.map(row => abilityOption(row, {key: `power:${row.id}`, group: 'Poder da classe'})),
    ...otherTrails.map(row => trailOption(row, {key: `trail:${row.id}`, group: 'Primeira habilidade de outra trilha'})),
  ]
  const automatic = [
    fixedTrail && {...abilityOption(fixedTrail), kind: 'Habilidade da trilha'},
    ...fixedClass.map(row => ({...abilityOption(row), kind: 'Habilidade da classe'})),
    required.label.includes('Engenhosidade') && {
      key: 'engenhosidade',
      name: 'Engenhosidade',
      kind: 'Habilidade da classe',
      text: '',
    },
  ].filter(Boolean)
  return createPortal(
    <div
      className="nex-modal-backdrop sheet-dossier"
      data-affinity={sheetAffinityTheme(sheet)}
      data-class={sheetClassTheme(sheet)}
    >
      <section
        ref={dialogRef}
        tabIndex={-1}
        className="nex-modal nex-dossier"
        role="dialog"
        aria-modal="true"
        aria-labelledby="nex-modal-title"
      >
        <span className="nex-folder-tab" aria-hidden="true">
          ARQUIVO · <b>EVOLUÇÃO</b>
        </span>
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
          {required.label && (
            <p className="nex-memo">
              <span>Nesta evolução</span>
              {required.label}
            </p>
          )}
          {loading && <p role="status">Carregando benefícios…</p>}
          {loadError && (
            <p role="alert" className="notice notice-error">
              {loadError}
            </p>
          )}
          {!loading && !loadError && (
            <>
              {required.stage === 'trail' && (
                <section className="nex-step">
                  <h3>Trilha</h3>
                  <EvolutionPicker
                    label="Escolha sua trilha"
                    items={trailPowers.map(row => trailOption(row))}
                    value={choices.ability?.id ?? ''}
                    onChange={item => change({ability: item ? {kind: 'trail', id: item.key} : null, rituals: []})}
                  />
                </section>
              )}
              {required.stage === 'power' && (
                <section className="nex-step">
                  <h3>Poder de classe</h3>
                  <EvolutionPicker
                    label={`Poderes de ${sheet.identity.class?.label ?? 'classe'}`}
                    items={classPowers.map(row => abilityOption(row))}
                    value={choices.ability?.id ?? ''}
                    onChange={item => change({ability: item ? {kind: 'power', id: item.key} : null})}
                  >
                    {powerExtras(choices.ability, 'ability', selectedPower)}
                  </EvolutionPicker>
                </section>
              )}
              {required.attribute && (
                <section className="nex-step">
                  <h3>Aumento de atributo</h3>
                  <ChoiceChips
                    label="Atributo que sobe +1"
                    options={ATTRIBUTES.map(([key, abbreviation, name]) => {
                      const base = sheet.attributes[key]?.base ?? 0
                      return {
                        value: key,
                        label: `${abbreviation} ${base} → ${base + 1}`,
                        hint: base >= 5 ? `${name} · acima de 5, fora da regra` : name,
                      }
                    })}
                    value={choices.attribute}
                    onChange={attribute => change({attribute})}
                  />
                </section>
              )}
              {required.trainingCount > 0 && (
                <section className="nex-step">
                  <h3>Grau de treinamento</h3>
                  <div className="nex-training">
                    <strong>
                      Perícias que sobem de grau · {choices.training.length}/{required.trainingCount}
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
                          {skill.name} ·{' '}
                          {gradeOf(skill) === 'veteran'
                            ? 'Expert'
                            : gradeOf(skill) === 'trained'
                              ? 'Veterano'
                              : 'Treinado'}
                          {byRule(skill) ? '' : ' · fora da regra'}
                        </label>
                      ))}
                    </div>
                  </div>
                </section>
              )}
              {required.versatility && (
                <section className="nex-step">
                  <h3>Versatilidade</h3>
                  <EvolutionPicker
                    label="Poder adicional ou habilidade de outra trilha"
                    items={versatilityItems}
                    value={choices.versatility ? `${choices.versatility.kind}:${choices.versatility.id}` : ''}
                    onChange={item => {
                      const [kind, ...rest] = item?.key.split(':') ?? []
                      change({versatility: item ? {kind, id: rest.join(':')} : null, rituals: []})
                    }}
                  >
                    {powerExtras(choices.versatility, 'versatility', versatilityPower)}
                  </EvolutionPicker>
                </section>
              )}
              {next === 50 && (
                <section className="nex-step">
                  <h3>Afinidade</h3>
                  <ChoiceChips
                    label="Afinidade futura (opcional)"
                    optional="Escolher depois"
                    options={PARANORMAL_ELEMENTS}
                    value={choices.affinity_element}
                    onChange={affinity_element => change({affinity_element})}
                  />
                </section>
              )}
              {slots.length > 0 && (
                <section className="nex-step">
                  <h3>{slots.length > 1 ? 'Rituais' : 'Ritual'}</h3>
                  {slots.map((slot, index) => {
                    const value = ritualChoices[index],
                      // Círculo e Medo só avisam: rituais acima do NEX aparecem depois.
                      candidates = rituals
                        .filter(
                          row =>
                            (!slot.ritualId || row.id === slot.ritualId) &&
                            (slot.kind !== 'normal' ||
                              row.element === 'Varia' ||
                              !knownOfficial.has(`official-ritual:${row.id}`))
                        )
                        .sort(
                          (left, right) =>
                            Number(left.circle > slot.circle || left.element === 'Medo') -
                            Number(right.circle > slot.circle || right.element === 'Medo')
                        )
                    const ritual = rituals.find(row => row.id === value?.id)
                    const locked = slot.kind === 'fixed' || slot.kind === 'lamina'
                    return (
                      <div className="nex-ritual" key={`${slot.kind}-${index}`}>
                        <EvolutionPicker
                          label={
                            slot.kind === 'graduado'
                              ? 'Ritual adicional · Graduado'
                              : slot.kind === 'lamina'
                                ? 'Ritual da Lâmina Paranormal'
                                : slot.kind === 'fixed'
                                  ? 'Ritual da trilha'
                                  : 'Novo ritual'
                          }
                          items={candidates.map(row => ritualOption(row))}
                          value={value?.id ?? ''}
                          disabled={locked}
                          lockedLabel="Da trilha"
                          onChange={item => {
                            const updated = [...ritualChoices]
                            updated[index] = {id: item?.key ?? '', element: ''}
                            change({rituals: updated})
                          }}
                        >
                          {ritual?.element === 'Varia' && (
                            <ChoiceChips
                              label="Elemento"
                              options={ritual.data.elementos ?? []}
                              value={value.element ?? ''}
                              onChange={element => {
                                const updated = [...ritualChoices]
                                updated[index] = {...value, element}
                                change({rituals: updated})
                              }}
                            />
                          )}
                        </EvolutionPicker>
                      </div>
                    )
                  })}
                </section>
              )}
              {automatic.length > 0 && (
                <section className="nex-step">
                  <h3>Recebido automaticamente</h3>
                  <div className="nex-auto">
                    {automatic.map(item => (
                      <article key={item.key} className="nex-auto-card">
                        <small>{item.kind}</small>
                        <h4>{item.name}</h4>
                        <p>
                          {item.text ||
                            'Descrição mecânica ainda não cadastrada no catálogo. A aplicação do efeito permanece manual.'}
                        </p>
                      </article>
                    ))}
                  </div>
                </section>
              )}
              {eligibility?.error && (
                <p className="nex-pending" role="status">
                  {eligibility.error}
                </p>
              )}
              {eligibility?.value?.warnings?.length > 0 && (
                <p className="nex-pending" role="status">
                  Fora da regra (não impede confirmar): {eligibility.value.warnings.join(' · ')}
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
