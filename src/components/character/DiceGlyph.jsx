import './dice-glyph.css'

const shells={
 4:'M32 8 59 55H5Z',
 6:'M10 10H54V54H10Z',
 8:'M32 5 59 32 32 59 5 32Z',
 10:'M4 32 32 14 60 32 32 50Z',
 12:'M32 5 47 10 57 23 57 41 47 54 32 59 17 54 7 41 7 23 17 10Z',
 20:'M32 3 48 8 60 23 60 42 47 56 32 62 17 56 4 42 4 23 16 8Z',
 100:'M32 5 49 10 59 24 59 40 49 54 32 59 15 54 5 40 5 24 15 10Z',
}

// Uma projeção triangular do icosaedro, compartilhada por seletor, histórico e resultado.
export const D20_FACETS='M32 3V15 M16 8 32 15 48 8 M4 23 16 32 16 8 M60 23 48 32 48 8 M4 42 16 32 32 49 17 56 M60 42 48 32 32 49 47 56 M32 62V49 M16 32 32 15 48 32 16 32 M16 32 32 49 48 32'

export default function DiceGlyph({sides=20,size=54,value=null,selected=false,className=''}){
 return <svg className={`dice-glyph ${selected?'is-selected ':''}${className}`.trim()} width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" focusable="false">
  <path className="dice-glyph-outline" d={shells[sides]??shells[20]}/>
  {sides===20&&<path className="dice-glyph-facets" d={D20_FACETS}/>}
  {sides===100&&value===null&&<text className="dice-glyph-value" x="32" y="38" textAnchor="middle">100</text>}
  {value!==null&&<text className="dice-glyph-value" x="32" y="39" textAnchor="middle">{value}</text>}
 </svg>
}
