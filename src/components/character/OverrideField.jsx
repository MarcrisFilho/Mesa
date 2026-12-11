import {RotateCcw} from 'lucide-react'
import {
  ATTACK_OVERRIDE_LABELS,
  ATTACK_OVERRIDE_MODULE,
  attackAutomaticValues,
  attackOverrideKey,
} from '../../domain/rules/sheet-overrides.js'

const blank = value => value === undefined || value === null || String(value).trim() === ''

// Campo que passa por cima de um valor calculado. Vazio = automático.
export default function OverrideField({label, value, automatic, onChange, numeric = false, invalid = false}) {
  const edited = !blank(value)
  return (
    <label className={`override-field${edited ? ' is-overridden' : ''}${invalid ? ' is-invalid' : ''}`}>
      <span className="override-label">
        {label}
        {edited && <em className="override-badge">{invalid ? 'inválido' : 'editado'}</em>}
      </span>
      <span className="override-input">
        <input
          className="form-control"
          inputMode={numeric ? 'numeric' : undefined}
          value={value ?? ''}
          maxLength={200}
          placeholder={blank(automatic) ? 'Automático' : `Automático: ${automatic}`}
          onChange={event => onChange(event.target.value)}
        />
        {edited && (
          <button
            type="button"
            className="icon-action"
            title="Voltar ao valor automático"
            aria-label={`Voltar ${label} ao valor automático`}
            onClick={() => onChange('')}
          >
            <RotateCcw size={14} />
          </button>
        )}
      </span>
    </label>
  )
}

// Grava o valor digitado num módulo plano da ficha; texto vazio apaga.
export function writeOverride(sheetData, module, key, raw, numeric = false) {
  const text = String(raw ?? '')
  const values = {...sheetData.modules[module]}
  if (!text.trim()) delete values[key]
  else values[key] = numeric && /^-?\d{1,4}$/.test(text.trim()) ? Number(text.trim()) : text.slice(0, 200)
  if (Object.keys(values).length) sheetData.modules[module] = values
  else delete sheetData.modules[module]
}

const numericAttackField = field => ['critical_threshold', 'critical_multiplier', 'attack_bonus'].includes(field)

// Campos para passar por cima do dano, crítico, alcance etc. de um ataque.
export function AttackOverrideFields({attack, sheet, change, title = 'Editar valores'}) {
  if (!attack || !change) return null
  const automatic = attackAutomaticValues(attack)
  const stored = sheet.modules?.[ATTACK_OVERRIDE_MODULE] ?? {}
  return (
    <div className="attack-overrides">
      <p className="attack-overrides-title">
        {title} <small>Vazio usa o cálculo automático.</small>
      </p>
      {Object.entries(ATTACK_OVERRIDE_LABELS).map(([field, label]) => (
        <OverrideField
          key={field}
          label={label}
          numeric={numericAttackField(field)}
          value={stored[attackOverrideKey(attack.id, field)]}
          automatic={automatic[field]}
          invalid={Boolean(attack.overrides?.invalid?.includes(field))}
          onChange={value =>
            change(d =>
              writeOverride(
                d.sheet_data,
                ATTACK_OVERRIDE_MODULE,
                attackOverrideKey(attack.id, field),
                value,
                numericAttackField(field)
              )
            )
          }
        />
      ))}
      {Boolean(attack.overrides?.invalid?.length) && (
        <p className="equipment-warning">
          Valor inválido em {attack.overrides.invalid.map(field => ATTACK_OVERRIDE_LABELS[field]).join(', ')}: a ficha
          segue usando o automático. Dano aceita algo como 2d10+1d8+5.
        </p>
      )}
    </div>
  )
}
