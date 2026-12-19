import {useEffect, useState} from 'react'
import {INK, INK_LABEL} from './looks.js'

// Campo que grava ao sair ou com Enter, não a cada tecla.
export function Field({label, value, onSave, multiline, limit = 300, disabled, placeholder, rows = 3}) {
  const saved = value ?? ''
  const [draft, setDraft] = useState(saved)
  useEffect(() => setDraft(saved), [saved])
  const Tag = multiline ? 'textarea' : 'input'
  return (
    <label className="mural-field">
      <span>{label}</span>
      <Tag
        value={draft}
        maxLength={limit}
        disabled={disabled}
        placeholder={placeholder}
        rows={multiline ? rows : undefined}
        onChange={event => setDraft(event.target.value)}
        onBlur={() => draft.trim() !== saved && onSave(draft.trim())}
        onKeyDown={event => {
          if (event.key === 'Enter' && (!multiline || event.ctrlKey)) event.currentTarget.blur()
          if (event.key === 'Escape' && draft !== saved) {
            event.preventDefault()
            event.stopPropagation()
            setDraft(saved)
          }
        }}
      />
    </label>
  )
}
// options: objeto {id: texto} ou lista [[id, texto]].
export const Choice = ({label, value, options, onChange, disabled}) => (
  <label className="mural-field">
    <span>{label}</span>
    <select value={value ?? ''} disabled={disabled} onChange={event => onChange(event.target.value)}>
      {(Array.isArray(options) ? options : Object.entries(options)).map(([id, text]) => (
        <option key={id} value={id}>
          {text}
        </option>
      ))}
    </select>
  </label>
)
export const Check = ({label, checked, onChange, disabled}) => (
  <label className="mural-check">
    <input type="checkbox" checked={checked} disabled={disabled} onChange={event => onChange(event.target.checked)} />
    {label}
  </label>
)
export const Inks = ({value, onChange, disabled, label = 'Cor'}) => (
  <div className="mural-field" role="group" aria-label={label}>
    <span>{label}</span>
    <div className="mural-inks">
      {Object.entries(INK).map(([name, color]) => (
        <button
          key={name}
          type="button"
          disabled={disabled}
          aria-label={INK_LABEL[name]}
          title={INK_LABEL[name]}
          aria-pressed={value === name}
          style={{'--ink': color}}
          onClick={() => onChange(name)}
        />
      ))}
    </div>
  </div>
)
