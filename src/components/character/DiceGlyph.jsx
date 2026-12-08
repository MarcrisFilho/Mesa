import './dice-glyph.css'

const shells = {
  4: 'M32 8 59 55H5Z',
  6: 'M10 10H54V54H10Z',
  8: 'M32 5 59 32 32 59 5 32Z',
  10: 'M4 32 32 14 60 32 32 50Z',
  12: 'M32 5 47 10 57 23 57 41 47 54 32 59 17 54 7 41 7 23 17 10Z',
  20: 'M32 2 60 18 60 46 32 62 4 46 4 18Z',
  100: 'M32 5 49 10 59 24 59 40 49 54 32 59 15 54 5 40 5 24 15 10Z',
}

// Projeção da referência: hexágono, ápice interno e faces triangulares simétricas.
export const D20_FACETS =
  'M32 2V12 M4 18 32 12 60 18 M32 12 12 43 4 18 M32 12 52 43 60 18 M12 43H52 M4 46 12 43 32 62 M60 46 52 43 32 62'

export default function DiceGlyph({sides = 20, size = 54, value = null, selected = false, className = ''}) {
  return (
    <svg
      className={`dice-glyph ${selected ? 'is-selected ' : ''}${className}`.trim()}
      width={size}
      height={size}
      viewBox="0 0 64 64"
      aria-hidden="true"
      focusable="false"
    >
      <path className="dice-glyph-outline" d={shells[sides] ?? shells[20]} />
      {sides === 20 && <path className="dice-glyph-facets" d={D20_FACETS} />}
      {sides === 100 && value === null && (
        <text className="dice-glyph-value" x="32" y="38" textAnchor="middle">
          100
        </text>
      )}
      {value !== null && (
        <text className="dice-glyph-value" x="32" y="39" textAnchor="middle">
          {value}
        </text>
      )}
    </svg>
  )
}
