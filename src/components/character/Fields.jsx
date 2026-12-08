import {useEffect, useState} from 'react'
export function TextField({label, value, onChange, multiline = false, maxLength = 10000, ...props}) {
  const Component = multiline ? 'textarea' : 'input'
  return (
    <label>
      {label}
      <Component
        className="form-control"
        value={value ?? ''}
        onChange={e => onChange(e.target.value)}
        maxLength={maxLength}
        rows={multiline ? 3 : undefined}
        {...props}
      />
    </label>
  )
}
export function NumberField({label, value, onChange, min = -1000000000, max = 1000000000, step = 'any', ...props}) {
  const [text, setText] = useState(value ?? '')
  useEffect(() => {
    if (value === null || Number.isFinite(value)) setText(value ?? '')
  }, [value])
  return (
    <label>
      {label}
      <input
        className="form-control"
        type="number"
        min={min}
        max={max}
        step={step}
        value={text}
        onChange={e => {
          const raw = e.target.value
          setText(raw)
          onChange(e.target.validity.badInput ? NaN : raw === '' ? null : Number(raw))
        }}
        {...props}
      />
    </label>
  )
}
export function SelectField({label, value, onChange, children, ...props}) {
  return (
    <label>
      {label}
      <select className="form-select" value={value ?? ''} onChange={e => onChange(e.target.value)} {...props}>
        {children}
      </select>
    </label>
  )
}
export function CheckField({label, value, onChange, ...props}) {
  return (
    <label className="sheet-check">
      <input type="checkbox" checked={Boolean(value)} onChange={e => onChange(e.target.checked)} {...props} />
      {label}
    </label>
  )
}
export function moduleValue(sheet, name, patch) {
  sheet.modules[name] = {...sheet.modules[name], ...patch}
}
