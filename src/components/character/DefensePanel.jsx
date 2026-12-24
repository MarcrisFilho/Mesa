import {useMemo} from 'react'
import {Plus, Settings2, Trash2} from 'lucide-react'
import {combatIndicators} from './combat-indicators.js'
import {collectEffectSources, effectContext} from '../../domain/effects/sources.js'
import {resolveEffects} from '../../domain/effects/engine.js'
import {CheckField, NumberField, TextField, moduleValue} from './Fields'
import {paranormalDifficulty} from '../../domain/rules/character-calculations.js'
import {SHEET_OVERRIDE_LABELS, SHEET_OVERRIDE_MODULE} from '../../domain/rules/sheet-overrides.js'
import OverrideField, {writeOverride} from './OverrideField.jsx'

// `section` separa Defesas e Resistências em blocos próprios (layouts da ficha).
export default function DefensePanel({sheet, calculationKey = sheet, change, instances = [], section = 'all'}) {
  const {values, sources, context} = useMemo(
    () => ({
      values: combatIndicators(sheet, instances),
      sources: collectEffectSources(sheet, instances),
      context: effectContext(sheet),
    }),
    [calculationKey]
  )
  const resistanceKeys = [
    ...new Set([
      ...Object.keys(sheet.combat.resistances ?? {}),
      ...sources.filter(source => source.effect?.target?.kind === 'resistance').map(source => source.effect.target.key),
    ]),
  ]
  const set = (key, value) =>
    change(d => {
      d.sheet_data.combat[key] = value
    })
  const derived = (kind, key, base) =>
    typeof base === 'number'
      ? resolveEffects({base, target: {kind, key}, rules: sheet.rules, sources, context}).value
      : null
  const difficulty = useMemo(() => paranormalDifficulty(sheet, instances), [calculationKey])
  const resistances = (
    <>
      {resistanceKeys.map(key => {
        const manual = Object.hasOwn(sheet.combat.resistances ?? {}, key),
          value = sheet.combat.resistances?.[key] ?? 0
        return (
          <div className="sheet-inline" key={key}>
            {manual ? (
              <>
                <NumberField
                  label={key}
                  value={value}
                  onChange={next => set('resistances', {...sheet.combat.resistances, [key]: next ?? 0})}
                />
                <button
                  type="button"
                  className="icon-action"
                  title={`Remover resistência ${key}`}
                  aria-label={`Remover resistência ${key}`}
                  onClick={() =>
                    change(d => {
                      delete d.sheet_data.combat.resistances[key]
                    })
                  }
                >
                  <Trash2 size={15} />
                </button>
              </>
            ) : (
              <span>{key}</span>
            )}
            <span>Efetivo: {derived('resistance', key, value) ?? '—'}</span>
          </div>
        )
      })}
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
    </>
  )
  if (section === 'resistances')
    return (
      <section className="sheet-section defense-panel">
        <div className="section-heading-inline">
          <h2>Resistências</h2>
        </div>
        <div className="combat-resistances">{resistances}</div>
      </section>
    )
  return (
    <section className="sheet-section defense-panel">
      <div className="section-heading-inline">
        <h2>Defesas</h2>
        <details className="combat-settings section-settings">
          <summary aria-label="Configurar defesa e proteções" title="Configurar defesa e proteções">
            <Settings2 size={16} />
          </summary>
          <div className="section-settings-content">
            <CheckField
              label="Defesa automática"
              value={sheet.modules.combat_config?.automatic_defense}
              onChange={value => change(d => moduleValue(d.sheet_data, 'combat_config', {automatic_defense: value}))}
            />
            <NumberField
              label="Defesa manual"
              disabled={Boolean(sheet.modules.combat_config?.automatic_defense)}
              value={sheet.combat.defense}
              onChange={value => set('defense', value)}
            />
            <NumberField
              label="Ajuste da Defesa"
              value={sheet.modules.combat_config?.defense_adjustment ?? 0}
              onChange={value =>
                change(d => moduleValue(d.sheet_data, 'combat_config', {defense_adjustment: value ?? 0}))
              }
            />
            <div className="sheet-pair">
              <NumberField
                label="Bloqueio manual"
                value={sheet.combat.block}
                min={0}
                onChange={value => set('block', value)}
              />
              <NumberField
                label="Esquiva manual"
                value={sheet.combat.dodge}
                min={0}
                onChange={value => set('dodge', value)}
              />
            </div>
            <NumberField
              label="Deslocamento (m)"
              value={sheet.combat.movement}
              min={0}
              onChange={value => set('movement', value)}
            />
            {derived('movement', 'base', sheet.combat.movement) != null && (
              <p>Deslocamento efetivo: {derived('movement', 'base', sheet.combat.movement)} m</p>
            )}
            <div className="attack-overrides">
              <p className="attack-overrides-title">
                Passar por cima do cálculo <small>Vazio usa o valor automático.</small>
              </p>
              {[
                ['defense', values.automatic.base],
                ['dodge', values.automatic.dodge],
                ['block', values.automatic.block],
              ].map(([key, automatic]) => (
                <OverrideField
                  key={key}
                  label={SHEET_OVERRIDE_LABELS[key]}
                  numeric
                  value={sheet.modules?.[SHEET_OVERRIDE_MODULE]?.[key]}
                  automatic={automatic}
                  onChange={value => change(d => writeOverride(d.sheet_data, SHEET_OVERRIDE_MODULE, key, value, true))}
                />
              ))}
            </div>
            <TextField
              multiline
              label="Proteções"
              value={sheet.combat.protections?.join('\n')}
              onChange={value => set('protections', value.split('\n'))}
            />
            <TextField
              multiline
              label="Proficiências"
              value={sheet.combat.proficiencies?.join('\n')}
              onChange={value => set('proficiencies', value.split('\n'))}
            />
          </div>
        </details>
      </div>
      <div className="combat-indicators" aria-label="Defesa e reações">
        <div>
          <span>Defesa Base</span>
          <strong
            className={values.overridden.includes('base') ? 'is-overridden' : undefined}
            title={
              values.overridden.includes('base')
                ? `Editado à mão. Original: ${values.automatic.base ?? '—'}`
                : undefined
            }
          >
            {values.base ?? '—'}
          </strong>
        </div>
        <div>
          <span>Esquiva</span>
          <strong
            className={values.overridden.includes('dodge') ? 'is-overridden' : undefined}
            title={
              values.overridden.includes('dodge')
                ? `Editado à mão. Original: ${values.automatic.dodge ?? '—'}`
                : undefined
            }
          >
            {values.dodge ?? '—'}
          </strong>
        </div>
        <div>
          <span>Bloqueio · RD</span>
          <strong
            className={values.overridden.includes('block') ? 'is-overridden' : undefined}
            title={
              values.overridden.includes('block')
                ? `Editado à mão. Original: ${values.automatic.block ?? '—'}`
                : undefined
            }
          >
            {values.block}
          </strong>
        </div>
      </div>
      {difficulty.adjustment > 0 && (
        <p className="hint">
          Potência +{difficulty.adjustment} na DT de habilidades, poderes e rituais
          {difficulty.total !== null && ` · DT PRE ${difficulty.total}`}.
        </p>
      )}
      {section === 'all' && (
        <details className="combat-resistances">
          <summary>Resistências</summary>
          {resistances}
        </details>
      )}
    </section>
  )
}
