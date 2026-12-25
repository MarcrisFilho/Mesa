import {useMemo, useRef, useState} from 'react'
import {flushSync} from 'react-dom'
import DiceGlyph from './DiceGlyph.jsx'
import GradeMenu from './GradeMenu.jsx'
import {ChevronDown, Settings2, Plus} from 'lucide-react'
import {basicSkills} from '../../domain/character-sheet'
import {ATTRIBUTES, TRAINING, RULE_SOURCES} from '../../domain/rules/registry'
import {skillTotal} from '../../domain/rules/character-calculations'
import {applicableOriginEffects, originTraining} from '../../domain/rules/origin'
import {NumberField, SelectField, TextField, moduleValue} from './Fields'
import {equipmentTestContexts, normalizeForEquipmentSkill} from '../../domain/rules/equipment-effects.js'
import {beginRollTrace} from '../../lib/roll-latency.js'
export default function SkillsTable({
  sheet,
  calculationKey = sheet,
  change,
  editable,
  instances = [],
  client,
  target,
  campaignId,
  rollVisibility,
  beforeRoll,
  onRoll,
  onPrepare,
}) {
  const [search, setSearch] = useState(''),
    [expanded, setExpanded] = useState({}),
    [rolling, setRolling] = useState(''),
    [contexts, setContexts] = useState({}),
    [error, setError] = useState(''),
    [grading, setGrading] = useState(null) // {id, anchor}
  const gradeClosed = useRef({})
  const lock = useRef(false),
    commands = useRef({})
  const update = (id, patch) =>
    change(d => {
      Object.assign(
        d.sheet_data.skills.find(s => s.id === id),
        patch
      )
    })
  async function roll(skill) {
    if (lock.current) return
    if (onPrepare) {
      onPrepare('skill', {id: skill.id, name: skill.name, contexts: contexts[skill.id] ?? []})
      return
    }
    lock.current = true
    const visibility = rollVisibility ?? (campaignId ? 'campaign' : 'personal'),
      commandKey = `${skill.id}:${visibility}`
    const commandId = commands.current[commandKey] ?? crypto.randomUUID()
    commands.current[commandKey] = commandId
    const trace = beginRollTrace(commandId)
    flushSync(() => {
      setRolling(skill.id)
      setError('')
      onRoll?.({pending: true, name: skill.name, type: 'skill'})
    })
    trace.visual()
    try {
      await beforeRoll?.()
      trace.request()
      const {data, error, response} = await client.functions.invoke('dice-roll', {
        body: {
          command_id: commandId,
          type: 'skill',
          ...target,
          campaign_id: campaignId ?? undefined,
          visibility,
          skill_id: skill.id,
          contexts: contexts[skill.id] ?? [],
        },
      })
      trace.confirmed(response)
      if (error) throw error
      if (!data?.result) throw Error('Resultado não confirmado.')
      delete commands.current[commandKey]
      flushSync(() => onRoll?.({roll: data}))
      trace.rendered()
    } catch (e) {
      const message = e.message || 'Rolagem indisponível. Consulte o histórico antes de repetir.'
      setError(message)
      onRoll?.({error: message})
    } finally {
      setRolling('')
      lock.current = false
    }
  }
  // Tocar no mesmo grau com a janelinha aberta só a fecha: o navegador já a fechou no pressionar.
  const openGrade = (id, anchor) => {
    const {id: last, at} = gradeClosed.current
    if (last === id && performance.now() - at < 400) return
    setGrading({id, anchor})
  }
  const closeGrade = id => {
    gradeClosed.current = {id, at: performance.now()}
    setGrading(current => (current?.id === id ? null : current))
  }
  const graded = grading && sheet.skills.find(skill => skill.id === grading.id)
  const visible = sheet.skills.filter(s =>
    s.name.toLocaleLowerCase('pt-BR').includes(search.toLocaleLowerCase('pt-BR'))
  )
  const equipmentContexts = useMemo(
    () =>
      Object.fromEntries(
        sheet.skills.map(skill => [
          skill.id,
          instances.flatMap(instance => equipmentTestContexts(sheet, instance, skill)),
        ])
      ),
    [calculationKey]
  )
  const calculations = useMemo(
    () =>
      Object.fromEntries(
        sheet.skills.map(skill => [skill.id, skillTotal(sheet, skill, contexts[skill.id] ?? [], instances)])
      ),
    [calculationKey, contexts]
  )
  return (
    <section className="sheet-section skills-panel">
      <div className="section-heading-inline">
        <h2>
          Perícias <small>({sheet.skills.length})</small>
        </h2>
        <details className="skill-settings">
          <summary aria-label="Configurar lista de perícias">
            <Settings2 size={16} />
          </summary>
          <fieldset disabled={!editable}>
            <SelectField
              label="Bônus de treinamento"
              value={sheet.modules.mesa_editor_v1?.skill_rules ?? 'manual'}
              onChange={v => change(d => moduleValue(d.sheet_data, 'mesa_editor_v1', {skill_rules: v}))}
            >
              <option value="manual">Manual · usar bônus-base</option>
              <option value="community-training-2026-11">0 / 5 / 10 / 15 · referência comunitária</option>
            </SelectField>
            <div className="btn-row">
              <button
                type="button"
                className="btn btn-outline"
                onClick={() =>
                  change(d => {
                    d.sheet_data.skills = basicSkills(d.sheet_data.skills)
                  })
                }
              >
                Adicionar lista básica
              </button>
              <button
                type="button"
                className="btn btn-outline"
                onClick={() =>
                  change(d => {
                    d.sheet_data.skills.push({
                      id: `skill_${crypto.randomUUID().replaceAll('-', '')}`,
                      name: 'Nova perícia',
                      attribute: 'intellect',
                      training: 'untrained',
                      bonus: 0,
                      penalty: 0,
                      modifiers: [],
                    })
                  })
                }
              >
                <Plus size={13} /> Personalizada
              </button>
            </div>
          </fieldset>
          <p className="hint">
            Rolagem: maior d20 por ponto de atributo; atributo 0 usa o menor de 2d20. Efeitos declarativos válidos usam
            o mesmo cálculo exibido.
          </p>
          <a className="hint" href={RULE_SOURCES.sheet} target="_blank" rel="noreferrer">
            Referência da lista básica
          </a>
        </details>
      </div>
      <input
        type="search"
        className="form-control skill-search"
        aria-label="Buscar perícia"
        placeholder="Buscar perícia…"
        value={search}
        onChange={e => setSearch(e.target.value)}
      />
      {error && (
        <p role="alert" className="notice notice-error">
          {error}
        </p>
      )}
      <div className="skills-column-head" aria-hidden="true">
        <span>Perícia</span>
        <span>Atr.</span>
        <span>Bônus</span>
        <span>Grau</span>
        <span />
      </div>
      {visible.map(skill => {
        const calc = calculations[skill.id],
          trained = originTraining(sheet, skill) || skill.training !== 'untrained',
          open = Boolean(expanded[skill.id]),
          conditional = applicableOriginEffects(sheet, skill).filter(e => e.context)
        const choices = equipmentContexts[skill.id] ?? [],
          selected = contexts[skill.id]?.find(id => id.startsWith('equipment:')) ?? ''
        const grade = trained && skill.training === 'untrained' ? 'trained' : skill.training
        const gradeName = TRAINING[grade]?.[0] ?? grade
        const abbr = ATTRIBUTES.find(([key]) => key === skill.attribute)?.[1] ?? '?'
        return (
          <div className={`skill-item training-${grade}`} key={skill.id}>
            <div className="skill-compact">
              <span
                role="img"
                className={`training-dot ${trained ? 'is-trained' : ''}`}
                title={
                  originTraining(sheet, skill)
                    ? 'Treinada pela origem'
                    : (TRAINING[skill.training]?.[0] ?? skill.training)
                }
                aria-label={trained ? 'Perícia treinada' : 'Perícia não treinada'}
              />
              <button
                type="button"
                className="skill-name"
                title={`Rolar ${skill.name}`}
                disabled={Boolean(rolling)}
                onClick={() => roll(skill)}
              >
                {skill.name}
              </button>
              <span className="attribute-tag">{abbr}</span>
              <output
                className={`skill-value bonus-${calc.total === 5 ? 'five' : calc.total === 10 ? 'ten' : calc.total === 15 ? 'fifteen' : 'other'}`}
                aria-label={`Bônus final de ${skill.name}`}
              >
                {calc.total >= 0 ? '+' : ''}
                {calc.total}
              </output>
              {editable ? (
                <button
                  type="button"
                  className={`skill-grade grade-${grade}`}
                  title="Trocar o grau de treinamento"
                  aria-label={`Grau de ${skill.name}: ${gradeName}. Trocar`}
                  aria-haspopup="menu"
                  aria-expanded={grading?.id === skill.id}
                  onClick={event => openGrade(skill.id, event.currentTarget)}
                >
                  {gradeName}
                </button>
              ) : (
                <span className={`skill-grade grade-${grade}`} title={`Grau de treinamento: ${gradeName}`}>
                  {gradeName}
                </span>
              )}
              <button
                type="button"
                className={`icon-action dice-action ${rolling === skill.id ? 'is-rolling' : ''}`}
                disabled={Boolean(rolling)}
                aria-label={`Rolar ${skill.name}`}
                onClick={() => roll(skill)}
              >
                <DiceGlyph sides={20} size={18} />
              </button>
              <button
                type="button"
                className="icon-action expand-skill"
                aria-label={`Configurar ${skill.name}`}
                aria-expanded={open}
                aria-controls={`skill-${skill.id}`}
                onClick={() => setExpanded(v => ({...v, [skill.id]: !open}))}
              >
                <ChevronDown size={16} />
              </button>
            </div>
            <div className="skill-advanced" id={`skill-${skill.id}`} hidden={!open}>
              <fieldset disabled={!editable}>
                <TextField
                  label="Nome da perícia"
                  value={skill.name}
                  maxLength={120}
                  onChange={v => update(skill.id, {name: v})}
                />
                <div className="sheet-pair">
                  <SelectField
                    label={`Atributo de ${skill.name}`}
                    value={skill.attribute}
                    onChange={v => update(skill.id, {attribute: v})}
                  >
                    {ATTRIBUTES.map(([k, a]) => (
                      <option key={k} value={k}>
                        {a}
                      </option>
                    ))}
                    {!ATTRIBUTES.some(([k]) => k === skill.attribute) && (
                      <option value={skill.attribute}>{skill.attribute}</option>
                    )}
                  </SelectField>
                  <SelectField
                    label={`Treino de ${skill.name}`}
                    value={skill.training}
                    onChange={v => update(skill.id, {training: v})}
                  >
                    {Object.entries(TRAINING).map(([k, [name]]) => (
                      <option key={k} value={k}>
                        {name}
                      </option>
                    ))}
                    {!TRAINING[skill.training] && <option value={skill.training}>{skill.training}</option>}
                  </SelectField>
                </div>
                <div className="sheet-triple">
                  <NumberField label="Base" value={skill.bonus} onChange={v => update(skill.id, {bonus: v ?? 0})} />
                  <NumberField
                    label="Bônus manual"
                    value={calc.manual}
                    onChange={v => change(d => moduleValue(d.sheet_data, 'skill_adjustments', {[skill.id]: v ?? 0}))}
                  />
                  <NumberField
                    label="Penalidade"
                    min={0}
                    value={skill.penalty}
                    onChange={v => update(skill.id, {penalty: v ?? 0})}
                  />
                </div>
                <TextField
                  multiline
                  label="Observações mecânicas"
                  maxLength={2000}
                  value={sheet.modules.skill_notes?.[skill.id]}
                  onChange={v => change(d => moduleValue(d.sheet_data, 'skill_notes', {[skill.id]: v}))}
                />
              </fieldset>
              <p className="skill-formula">
                Treino {calc.training} + base {skill.bonus} + manual {calc.manual} − penalidade {skill.penalty}; efeitos{' '}
                {calc.resolution.applied.map(e => `${e.sourceName} ${e.operation} ${e.value}`).join(', ') || 'nenhum'} ={' '}
                <strong>{calc.total}</strong>
              </p>
              <details>
                <summary>Detalhes do cálculo</summary>
                {calc.resolution.applied.map((e, i) => (
                  <p className="hint" key={i}>
                    {e.sourceName} ({e.sourceType}): {e.operation} {e.value} · {e.stacking}
                  </p>
                ))}
                {calc.resolution.ignored
                  .filter(e => e.reason !== 'Alvo diferente.')
                  .map((e, i) => (
                    <p className="hint" key={i}>
                      Ignorado: {e.sourceName} · {e.reason}
                    </p>
                  ))}
              </details>
              {originTraining(sheet, skill) && (
                <p className="hint">Treinamento concedido pela origem: {sheet.identity.origin?.label}.</p>
              )}
              {calc.sources.map(e => (
                <p className="hint" key={e.id}>
                  Origem: {e.value >= 0 ? '+' : ''}
                  {e.value} em {e.kind === 'skill' ? skill.name : `testes de ${abbr}`}.
                </p>
              ))}
              {conditional.length > 0 && (
                <fieldset className="roll-context">
                  <legend>Aplicar na próxima rolagem</legend>
                  {conditional.map(e => (
                    <label className="sheet-check" key={e.id}>
                      <input
                        type="checkbox"
                        checked={(contexts[skill.id] ?? []).includes(e.id)}
                        onChange={event =>
                          setContexts(c => ({
                            ...c,
                            [skill.id]: event.target.checked
                              ? [...(c[skill.id] ?? []), e.id]
                              : (c[skill.id] ?? []).filter(id => id !== e.id),
                          }))
                        }
                      />
                      {e.context} ({e.value >= 0 ? '+' : ''}
                      {e.value})
                    </label>
                  ))}
                </fieldset>
              )}
              {choices.length > 0 && (
                <SelectField
                  label="Circunstância de equipamento"
                  value={selected}
                  onChange={value =>
                    setContexts(current => ({
                      ...current,
                      [skill.id]: [
                        ...(current[skill.id] ?? []).filter(id => !id.startsWith('equipment:')),
                        ...(value ? [value] : []),
                      ],
                    }))
                  }
                >
                  <option value="">Nenhuma</option>
                  {choices.map(choice => (
                    <option key={choice.id} value={choice.id}>
                      {choice.label}
                    </option>
                  ))}
                </SelectField>
              )}
              {editable && choices.some(choice => choice.id.startsWith('equipment:kit:')) && (
                <NumberField
                  label="Parcela da penalidade por falta de kit"
                  min={0}
                  max={5}
                  value={sheet.modules.equipment_test_config?.['kit_penalty_' + skill.id] ?? 0}
                  onChange={value =>
                    change(d =>
                      moduleValue(d.sheet_data, 'equipment_test_config', {['kit_penalty_' + skill.id]: value ?? 0})
                    )
                  }
                />
              )}
              {editable && normalizeForEquipmentSkill(skill, 'furtividade') && (
                <NumberField
                  label="Parcela da penalidade de carga"
                  min={0}
                  value={sheet.modules.equipment_test_config?.stealth_load_penalty ?? 0}
                  onChange={value =>
                    change(d => moduleValue(d.sheet_data, 'equipment_test_config', {stealth_load_penalty: value ?? 0}))
                  }
                />
              )}
              {skill.modifiers.length > 0 && (
                <details>
                  <summary>Modificadores registrados ({skill.modifiers.length})</summary>
                  {skill.modifiers.map((m, i) => (
                    <p className="hint" key={i}>
                      {m.source?.label ?? m.source?.id}: {m.operation} {m.value ?? ''}
                    </p>
                  ))}
                </details>
              )}
            </div>
          </div>
        )
      })}
      {editable && graded && (
        <GradeMenu
          key={graded.id}
          anchor={grading.anchor}
          name={graded.name}
          value={originTraining(sheet, graded) && graded.training === 'untrained' ? 'trained' : graded.training}
          fromOrigin={Boolean(originTraining(sheet, graded))}
          bonuses={sheet.modules.mesa_editor_v1?.skill_rules === 'community-training-2026-11'}
          onChoose={training => {
            if (training !== graded.training) update(graded.id, {training})
            setGrading(null)
          }}
          onClose={() => closeGrade(graded.id)}
        />
      )}
      {!visible.length && (
        <p className="hint">
          {sheet.skills.length ? 'Nenhuma perícia encontrada.' : 'Adicione perícias nas configurações da lista.'}
        </p>
      )}
    </section>
  )
}
