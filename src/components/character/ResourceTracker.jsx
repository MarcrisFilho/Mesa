import {useMemo, useRef, useState} from 'react'
import {Heart, Flame, Brain, Settings2, Plus} from 'lucide-react'
import {calculateResource} from '../../domain/rules/character-calculations'
import {resourcePercent} from '../../domain/rules/resource-bar.js'
import {ATTRIBUTES} from '../../domain/rules/registry'
import {CheckField, NumberField, SelectField, TextField, moduleValue} from './Fields'
import MasterResource from '../tabletop/MasterResource.jsx'
import {manifest} from '../../brand/motion.js'
import {sheetAffinityTheme} from './sheet-theme.js'
const standardKeys = ['pv', 'pe', 'sanidade']
const standardLabels = {pv: 'PV', pe: 'PE', sanidade: 'SAN'}
export default function ResourceTracker({
  sheet,
  calculationKey = sheet,
  change,
  report,
  instances = [],
  onAction,
  displayValues = {},
  actionEnabled = false,
  configEditable = false,
  compact = false,
}) {
  const [amounts, setAmounts] = useState({}),
    [targets, setTargets] = useState({}),
    [newKey, setNewKey] = useState(''),
    [reason, setReason] = useState({})
  const rows = useRef({})
  const submit = (key, delta, why, onConfirmed) => {
    if (!actionEnabled || !Number.isFinite(delta) || delta === 0) return
    try {
      onAction(key, delta, why)
      // Dano e perda de sanidade: a cor do elemento invade a linha do recurso por um instante.
      if (delta < 0 && (key === 'pv' || key === 'sanidade')) {
        const affinity = sheetAffinityTheme(sheet)
        manifest(rows.current[key], affinity === 'neutral' ? 'evidencia' : affinity)
      }
      onConfirmed?.()
    } catch (e) {
      report(e.message)
    }
  }
  const keys = compact
    ? standardKeys.filter(key => sheet.resources[key]?.max != null || sheet.resources[key]?.current != null)
    : [...new Set([...standardKeys, ...Object.keys(sheet.resources)])]
  const calculations = useMemo(
    () => Object.fromEntries(keys.map(key => [key, calculateResource(sheet, key, instances)])),
    [calculationKey]
  )
  const configure = (key, patch) =>
    change(d => {
      const resource = d.sheet_data.resources[key] ?? {current: null, max: null}
      d.sheet_data.resources[key] = resource
      moduleValue(d.sheet_data, `resource_${key}`, {
        manual_base: resource.max,
        ...d.sheet_data.modules[`resource_${key}`],
        ...patch,
      })
    })
  const update = (key, patch) =>
    change(d => {
      d.sheet_data.resources[key] = {current: null, max: null, ...d.sheet_data.resources[key], ...patch}
    })
  function apply(key, delta, absolute = false) {
    if (absolute) {
      const current = displayValues[key] ?? sheet.resources[key]?.current
      if (!Number.isFinite(current) || !Number.isFinite(delta))
        return report('Defina valores numéricos para o recurso.')
      const target = delta
      delta -= current
      submit(key, delta, reason[key] ?? 'Definir valor atual', () =>
        setTargets(previous => {
          if (previous[key] !== target) return previous
          const next = {...previous}
          delete next[key]
          return next
        })
      )
      return
    }
    submit(key, delta, reason[key] ?? 'Ajuste de recurso')
  }
  if (compact)
    return (
      <section className="tt-master-resources" aria-label="Recursos da ficha">
        {keys.length ? (
          keys.map(key => (
            <MasterResource
              key={key}
              resource={key}
              label={standardLabels[key]}
              current={displayValues[key] ?? sheet.resources[key]?.current}
              max={calculations[key].effective}
              enabled={actionEnabled}
              onDelta={delta => apply(key, delta)}
            />
          ))
        ) : (
          <p className="hint">Sem recursos configurados.</p>
        )}
      </section>
    )
  return (
    <section className="sheet-section resources-panel">
      <div className="section-heading-inline">
        <h2>Recursos</h2>
        <details className="resource-additional section-settings">
          <summary aria-label="Configurar recursos adicionais" title="Configurar recursos adicionais">
            <Settings2 size={16} aria-hidden="true" />
          </summary>
          <div className="section-settings-content">
            <h3>Recursos adicionais</h3>
            <TextField
              label="Identificador (letras minúsculas e _)"
              value={newKey}
              maxLength={40}
              disabled={!configEditable}
              onChange={setNewKey}
            />
            <button
              type="button"
              className="btn btn-outline"
              disabled={!configEditable}
              onClick={() => {
                if (
                  !/^[a-z][a-z0-9_]{0,39}$/.test(newKey) ||
                  ['constructor', 'prototype', '__proto__'].includes(newKey) ||
                  Object.hasOwn(sheet.resources, newKey)
                )
                  return report('Identificador inválido ou já utilizado.')
                update(newKey, {current: null, max: null})
                setNewKey('')
              }}
            >
              <Plus size={14} aria-hidden="true" /> Adicionar recurso
            </button>
          </div>
        </details>
      </div>
      {keys.map(key => {
        const r = sheet.resources[key] ?? {},
          c = sheet.modules[`resource_${key}`] ?? {},
          calc = calculations[key],
          exact = Object.hasOwn(amounts, key) ? amounts[key] : 1,
          target = targets[key],
          current = displayValues[key] ?? r.current
        return (
          <div
            className={`resource-tracker resource-${key} ${['pv', 'pe', 'sanidade'].includes(key) ? '' : 'resource-extra'}`}
            key={key}
            ref={el => {
              rows.current[key] = el
            }}
          >
            <div className="resource-title">
              <strong>
                {key === 'pv' ? (
                  <Heart size={16} />
                ) : key === 'pe' ? (
                  <Flame size={16} />
                ) : key === 'sanidade' ? (
                  <Brain size={16} />
                ) : null}{' '}
                {r.label || ({pv: 'PV', pe: 'PE', sanidade: 'SAN'}[key] ?? key)}
              </strong>
              <span>
                <b key={String(current)}>{current ?? '—'}</b>
                <small> / {calc.effective ?? '—'}</small>
              </span>
            </div>
            <div
              className="resource-bar"
              role="progressbar"
              aria-label={r.label || key}
              aria-valuenow={Number.isFinite(current) ? current : undefined}
              aria-valuemin={0}
              aria-valuemax={Number.isFinite(calc.effective) ? Math.max(0, calc.effective) : undefined}
            >
              <div className="resource-bar-fill" style={{width: `${resourcePercent(current, calc.effective)}%`}} />
            </div>
            <div className="resource-quick">
              {[-5, -1, 1, 5].map(delta => (
                <button
                  type="button"
                  key={delta}
                  title={`${delta < 0 ? 'Diminuir' : 'Aumentar'} ${Math.abs(delta)}`}
                  aria-label={`${delta < 0 ? 'Diminuir' : 'Aumentar'} ${Math.abs(delta)} ${key}`}
                  disabled={!actionEnabled || !Number.isFinite(current) || !Number.isFinite(calc.effective)}
                  onClick={() => submit(key, delta, delta < 0 ? 'Redução rápida' : 'Recuperação rápida')}
                >
                  {delta > 0 ? `+${delta}` : delta}
                </button>
              ))}
            </div>
            <details className="resource-settings">
              <summary aria-label={`Configurar ${r.label || key}`} title={`Configurar ${r.label || key}`}>
                <Settings2 size={15} aria-hidden="true" />
              </summary>
              <div className="resource-settings-content">
                <h3>{r.label || key}</h3>
                <NumberField
                  label={`Quantidade ${key}`}
                  value={exact}
                  min={0}
                  onChange={v => setAmounts(a => ({...a, [key]: v}))}
                />
                <TextField
                  label="Motivo"
                  maxLength={240}
                  value={reason[key] ?? ''}
                  onChange={v => setReason(a => ({...a, [key]: v}))}
                />
                <div className="btn-row">
                  <button
                    type="button"
                    disabled={!actionEnabled || !Number.isInteger(exact) || exact <= 0 || exact > 1000000}
                    onClick={() => apply(key, -exact)}
                  >
                    Diminuir
                  </button>
                  <button
                    type="button"
                    disabled={!actionEnabled || !Number.isInteger(exact) || exact <= 0 || exact > 1000000}
                    onClick={() => apply(key, exact)}
                  >
                    Recuperar
                  </button>
                </div>
                <div>
                  <NumberField
                    label={`${key} atual desejado`}
                    value={targets[key] ?? current}
                    disabled={!actionEnabled}
                    onChange={v => setTargets(previous => ({...previous, [key]: v}))}
                  />
                  <button
                    type="button"
                    className="btn btn-outline"
                    disabled={
                      !actionEnabled ||
                      !Number.isInteger(target) ||
                      !Number.isInteger(target - current) ||
                      target < 0 ||
                      target > Math.max(current, calc.effective) ||
                      target === current ||
                      Math.abs(target - current) > 1000000
                    }
                    onClick={() => apply(key, target, true)}
                  >
                    Definir atual
                  </button>
                </div>
                <fieldset disabled={!configEditable}>
                  <div className="sheet-pair">
                    <NumberField
                      label={`${key} temporário`}
                      value={r.temporary}
                      min={0}
                      onChange={v => update(key, {temporary: v})}
                    />
                  </div>
                  <SelectField
                    label="Modo do máximo"
                    value={c.mode ?? 'manual'}
                    onChange={v => configure(key, {mode: v})}
                  >
                    <option value="manual">Manual</option>
                    <option value="automatic">
                      {sheet.identity?.class?.id === 'sobrevivente'
                        ? 'Sobrevivente · valores iniciais'
                        : 'Classe · referência comunitária'}
                    </option>
                    <option value="custom">Fórmula personalizada</option>
                  </SelectField>
                  {(c.mode ?? 'manual') === 'manual' && (
                    <NumberField
                      label="Máximo-base manual"
                      value={Object.hasOwn(c, 'manual_base') ? c.manual_base : r.max}
                      min={0}
                      onChange={v => configure(key, {manual_base: v})}
                    />
                  )}
                  {c.mode === 'custom' && (
                    <>
                      <div className="sheet-pair">
                        <NumberField label="Inicial" value={c.initial} onChange={v => configure(key, {initial: v})} />
                        <NumberField
                          label="Ganho por avanço"
                          value={c.gain}
                          onChange={v => configure(key, {gain: v})}
                        />
                      </div>
                      <SelectField
                        label="Atributo adicional"
                        value={c.attribute ?? ''}
                        onChange={v => configure(key, {attribute: v})}
                      >
                        <option value="">Nenhum</option>
                        {ATTRIBUTES.map(([k, , n]) => (
                          <option key={k} value={k}>
                            {n}
                          </option>
                        ))}
                      </SelectField>
                      <CheckField
                        label="Somar atributo em cada etapa (retroativo)"
                        value={c.attribute_per_step}
                        onChange={v => configure(key, {attribute_per_step: v})}
                      />
                    </>
                  )}
                  <NumberField
                    label="Ajuste manual no máximo"
                    value={c.adjustment ?? 0}
                    onChange={v => configure(key, {adjustment: v ?? 0})}
                  />
                  <dl className="calculation">
                    <dt>Inicial</dt>
                    <dd>{calc.initial ?? '—'}</dd>
                    <dt>Ganhos</dt>
                    <dd>{calc.growth}</dd>
                    <dt>Atributos</dt>
                    <dd>{calc.attribute}</dd>
                    {calc.specializationBonus > 0 && (
                      <>
                        <dt>Durão</dt>
                        <dd>+{calc.specializationBonus}</dd>
                      </>
                    )}
                    <dt>Base calculada</dt>
                    <dd>{calc.calculated ?? '—'}</dd>
                    <dt>Ajuste</dt>
                    <dd>{calc.adjustment}</dd>
                    <dt>Efetivo</dt>
                    <dd>{calc.effective ?? '—'}</dd>
                  </dl>
                  {calc.resolution?.applied.map((e, i) => (
                    <p className="hint" key={i}>
                      {e.sourceName}: {e.operation} {e.value}
                    </p>
                  ))}
                  {calc.reason && <p className="hint">{calc.reason}</p>}
                  <CheckField
                    label="Permitir atual negativo (exceção)"
                    value={c.allow_negative}
                    onChange={v => configure(key, {allow_negative: v})}
                  />
                  <CheckField
                    label="Limitar atual ao máximo ao salvar"
                    value={c.limit_current}
                    onChange={v => configure(key, {limit_current: v})}
                  />
                  {r.current > calc.effective && calc.effective !== null && (
                    <p className="hint">
                      Atual acima do máximo.{' '}
                      {c.limit_current ? 'Será reduzido ao salvar.' : 'Preservado até ajuste explícito.'}
                    </p>
                  )}
                  <TextField
                    label="Observações do recurso"
                    value={c.notes}
                    maxLength={2000}
                    onChange={v => configure(key, {notes: v})}
                  />
                </fieldset>
              </div>
            </details>
          </div>
        )
      })}
    </section>
  )
}
