// Barra do card que só o mestre vê: diz se o jogador enxerga aquele token.
export default function TokenVisibility({name, visible, disabled, onChange}) {
  return (
    <label className={`token-visibility character-token-switch ${visible ? '' : 'is-hidden'}`}>
      <span>{visible ? 'Visível' : 'Escondido'}</span>
      <input
        type="checkbox"
        role="switch"
        aria-label={`Mostrar ${name} ao jogador`}
        checked={visible}
        disabled={disabled}
        onChange={event => onChange(event.target.checked)}
      />
    </label>
  )
}
