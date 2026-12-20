// Documentos de "Último embarque". Tudo original e fictício.
export const CASE_TITLE = 'Último embarque'
export const MATCH_TIME = '23:17'
export const RADIO_LINE = '“São 23:17.”'

export const ARRIVALS = [
  {time: '22:50', train: '02', platform: 2},
  {time: '23:17', train: '06', platform: 4},
  {time: '23:41', train: '11', platform: 1},
]
export const PLATFORMS = [1, 2, 4]
export const RIGHT_PLATFORM = 4

export const TICKET_TEXT = [
  'FERROVIA NORTE',
  'Trem 06',
  'Embarque 23:17',
  'Destino ilegível: a tinta borrou e a ponta foi arrancada.',
].join('\n')
export const REGISTER_TEXT = [
  'ESTAÇÃO NORTE',
  'CHEGADAS',
  ...ARRIVALS.map(row => `${row.time}  Trem ${row.train}  Plataforma ${row.platform}`),
].join('\n')

export const SUGGESTED_HYPOTHESIS = 'O bilhete e o registro falam da mesma viagem.'

// Medidas do desenho, em pontos do próprio SVG.
export const SIZES = {ticket: {w: 900, h: 520}, register: {w: 800, h: 1040}}

// Mapa da sala do chefe: 12 x 8 quadrados de 100 pontos.
export const MAP = {width: 1200, height: 800, square: 100}
export const START = {x: 0.1667, y: 0.6875}
export const DESK = {x: 0.7083, y: 0.5625}
const REACH = 190
export const nearDesk = ({x, y}) => Math.hypot((x - DESK.x) * MAP.width, (y - DESK.y) * MAP.height) <= REACH
