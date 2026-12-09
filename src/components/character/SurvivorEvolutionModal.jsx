import {useEffect, useRef, useState} from 'react'
import {createPortal} from 'react-dom'
import {CLASSES} from '../../domain/rules/registry.js'
import {
  prepareSurvivorTransition,
  survivorTrainingPlan,
  SURVIVOR_CLASSES,
} from '../../domain/rules/survivor-transition.js'
import {sheetAffinityTheme, sheetClassTheme} from './sheet-theme.js'
import {modalPortalTarget} from '../UI.jsx'

const blank = () => ({
  class_id: '',
  combat_style: '',
  combat_resistance: '',
  training: [],
  perito: [],
  rituals: [{id: ''}, {id: ''}, {id: ''}],
})
const toggle = (ids, id) => (ids.includes(id) ? ids.filter(value => value !== id) : [...ids, id])

export default function SurvivorEvolutionModal({sheet, client, target, command, onClose, onConfirmed}) {
  const [choices, setChoices] = useState(blank),
    [catalog, setCatalog] = useState(null),
    [error, setError] = useState(''),
    [pending, setPending] = useState(false)
  const submitting = useRef(false),
    dialog = useRef(null)
  const [portal] = useState(modalPortalTarget)
  const [column, id] = Object.entries(target)[0]
  const classId = choices.class_id,
    rule = SURVIVOR_CLASSES[classId]
  const plan = survivorTrainingPlan(sheet, classId, choices.combat_style, choices.combat_resistance, choices.training)
  const change = patch => {
    command.current = null
    setError('')
    setChoices(previous => ({...previous, ...patch}))
  }
  const payload = {...choices, rituals: classId === 'ocultista' ? choices.rituals : []}
  let preview, why
  if (rule && catalog) {
    try {
      preview = prepareSurvivorTransition({sheet, choices: payload, ...catalog})
    } catch (cause) {
      why = cause.message
    }
  }

  useEffect(() => {
    let active = true
    Promise.all([
      client.from('official_abilities').select('id,family,group_name,nex,name').eq('group_name', 'classe').eq('nex', 5),
      client.from('official_rituals').select('id,name,circle,element,data').eq('circle', 1),
      client.from('content_instances').select('id,data').eq(column, id),
    ])
      .then(([abilities, rituals, instances]) => {
        if (!active) return
        if ([abilities, rituals, instances].some(result => result.error))
          throw Error('Não foi possível carregar os benefícios.')
        setCatalog({abilities: abilities.data, rituals: rituals.data, instances: instances.data})
      })
      .catch(cause => {
        if (active) setError(cause.message)
      })
    return () => {
      active = false
    }
  }, [client, column, id])
  useEffect(() => {
    const overflow = document.body.style.overflow
    if (portal === document.body) document.body.style.overflow = 'hidden'
    dialog.current?.focus()
    const cancel = event => {
      if (event.key === 'Escape') {
        event.preventDefault()
        if (!submitting.current) onClose()
      }
    }
    document.addEventListener('keydown', cancel)
    return () => {
      if (portal === document.body) document.body.style.overflow = overflow
      document.removeEventListener('keydown', cancel)
    }
  }, [onClose, portal])

  async function confirm() {
    if (!preview || submitting.current) return
    submitting.current = true
    setPending(true)
    setError('')
    const commandId = command.current ?? crypto.randomUUID()
    command.current = commandId
    try {
      const {data, error: failure} = await client.functions.invoke('character-progression', {
        body: {command_id: commandId, ...target, target_nex: 5, choices: payload},
      })
      if (failure) throw failure
      if (!data?.id) throw Error('Confirmação indisponível. Confira o histórico da ficha.')
      await onConfirmed()
      command.current = null
    } catch (cause) {
      let message = cause.message
      try {
        message = (await cause.context?.json?.())?.error ?? message
      } catch {}
      setError(message)
    } finally {
      submitting.current = false
      setPending(false)
    }
  }
  const skillChoices = (key, label, skills, count) => (
    <fieldset className="nex-training">
      <legend>
        {label} · {choices[key].length}/{count}
      </legend>
      <div>
        {skills.map(skill => (
          <label key={skill.id}>
            <input
              type="checkbox"
              checked={choices[key].includes(skill.id)}
              disabled={!choices[key].includes(skill.id) && choices[key].length >= count}
              onChange={() =>
                change({[key]: toggle(choices[key], skill.id), ...(key === 'training' ? {perito: []} : null)})
              }
            />
            {skill.name}
          </label>
        ))}
      </div>
    </fieldset>
  )
  const setRitual = (index, patch) =>
    change({rituals: choices.rituals.map((ritual, i) => (i === index ? {...ritual, ...patch} : ritual))})
  return createPortal(
    <div
      className="nex-modal-backdrop sheet-dossier"
      data-affinity={sheetAffinityTheme(sheet)}
      data-class={sheetClassTheme(sheet)}
    >
      <section
        ref={dialog}
        tabIndex={-1}
        className="nex-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="survivor-evolution-title"
      >
        <header>
          <div>
            <small>TREINAMENTO ESPECIAL</small>
            <h2 id="survivor-evolution-title">NEX 0% → 5%</h2>
          </div>
          <button
            type="button"
            className="icon-action"
            disabled={pending}
            onClick={onClose}
            aria-label="Cancelar evolução"
          >
            ×
          </button>
        </header>
        <div className="nex-modal-body">
          <fieldset disabled={pending}>
            <legend>Nova classe</legend>
            <div className="class-cards">
              {Object.entries(SURVIVOR_CLASSES).map(([key, entry]) => (
                <button
                  type="button"
                  key={key}
                  className="class-card"
                  aria-pressed={classId === key}
                  onClick={() => change({...blank(), class_id: key})}
                >
                  <strong>{CLASSES[key]}</strong>
                  <span>{entry.description}</span>
                </button>
              ))}
            </div>
            {rule && (
              <>
                <p>Sobrevivente → {CLASSES[classId]}</p>
                <p>Habilidades: {rule.abilities}</p>
                {rule.proficiencies.length > 0 && <p>Proficiências: {rule.proficiencies.join(', ')}</p>}
                <div className="nex-gains">
                  {Object.entries(rule.gains).map(([key, gain]) => {
                    const resource = preview?.resources[key]
                    return (
                      <div key={key} className={`nex-gain-${key} nex-transition-gain`}>
                        <div>
                          <span>{{pv: 'PV', pe: 'PE', sanidade: 'SAN'}[key]}</span>
                          <strong>+{gain}</strong>
                        </div>
                        {resource && (
                          <small>
                            <span>
                              Máx. {resource.before ?? '—'} → {resource.after ?? '—'}
                            </span>
                            <span>
                              Atual {resource.current ?? '—'} → {resource.currentAfter ?? '—'}
                            </span>
                          </small>
                        )}
                      </div>
                    )
                  })}
                </div>
                {classId === 'combatente' && (
                  <div className="sheet-pair">
                    <label>
                      Combate
                      <select
                        value={choices.combat_style}
                        onChange={event => change({combat_style: event.target.value, training: []})}
                      >
                        <option value="">Selecione</option>
                        <option value="luta">Luta</option>
                        <option value="pontaria">Pontaria</option>
                      </select>
                    </label>
                    <label>
                      Resistência
                      <select
                        value={choices.combat_resistance}
                        onChange={event => change({combat_resistance: event.target.value, training: []})}
                      >
                        <option value="">Selecione</option>
                        <option value="fortitude">Fortitude</option>
                        <option value="reflexos">Reflexos</option>
                      </select>
                    </label>
                  </div>
                )}
                {classId === 'ocultista' && <p>Perícias de classe: Ocultismo e Vontade.</p>}
                {plan.freeCount > 0 && skillChoices('training', 'Perícias livres', plan.available, plan.freeCount)}
                {classId === 'especialista' && skillChoices('perito', 'Perícias de Perito', plan.perito, 2)}
                {classId === 'ocultista' &&
                  catalog &&
                  choices.rituals.map((choice, index) => {
                    const ritual = catalog.rituals.find(row => row.id === choice.id)
                    return (
                      <div className="nex-ritual" key={index}>
                        <label>
                          Ritual de 1º círculo ({index + 1}/3)
                          <select
                            value={choice.id}
                            onChange={event => setRitual(index, {id: event.target.value, element: ''})}
                          >
                            <option value="">Selecione</option>
                            {catalog.rituals
                              .filter(row => row.element !== 'Medo')
                              .map(row => (
                                <option key={row.id} value={row.id}>
                                  {row.name}
                                </option>
                              ))}
                          </select>
                        </label>
                        {ritual?.element === 'Varia' && (
                          <label>
                            Elemento
                            <select
                              value={choice.element ?? ''}
                              onChange={event => setRitual(index, {element: event.target.value})}
                            >
                              <option value="">Selecione</option>
                              {ritual.data.elementos?.map(value => (
                                <option key={value}>{value}</option>
                              ))}
                            </select>
                          </label>
                        )}
                      </div>
                    )
                  })}
                {preview && (
                  <p>
                    Treinamento:{' '}
                    {preview.training.map(id => sheet.skills.find(skill => skill.id === id)?.name).join(', ')}.
                  </p>
                )}
              </>
            )}
            {!catalog && !error && <p role="status">Carregando benefícios…</p>}
            {why && (
              <p className="hint" role="status">
                {why}
              </p>
            )}
            {error && (
              <p className="notice notice-error" role="alert">
                {error}
              </p>
            )}
          </fieldset>
        </div>
        <footer>
          <button type="button" className="btn btn-outline" disabled={pending} onClick={onClose}>
            Cancelar
          </button>
          <button
            type="button"
            className="btn btn-accent"
            disabled={!preview || pending}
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
