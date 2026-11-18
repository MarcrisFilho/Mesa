const shells={
 4:'M32 8 59 55H5Z',
 6:'M10 10H54V54H10Z',
 8:'M32 5 59 32 32 59 5 32Z',
 10:'M4 32 32 14 60 32 32 50Z',
 12:'M32 5 47 10 57 23 57 41 47 54 32 59 17 54 7 41 7 23 17 10Z',
 20:'M32 4 53 16 60 44 32 60 4 44 11 16Z',
 100:'M32 5 49 10 59 24 59 40 49 54 32 59 15 54 5 40 5 24 15 10Z',
}

export default function DiceGlyph({sides,size=54}){
 return <svg className="tt-die-svg" width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" focusable="false">
  <path className="tt-die-shell" d={shells[sides]??shells[20]}/>
  {sides===20&&<path className="tt-die-detail" d="M32 4 32 23 11 16 M32 23 53 16 M32 23 60 44 32 60 4 44 32 23 M4 44 11 16 M60 44 53 16"/>}
  {sides===100&&<text className="tt-die-number" x="32" y="38" textAnchor="middle">100</text>}
 </svg>
}
