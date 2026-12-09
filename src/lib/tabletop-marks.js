// Funções puras das marcações do Tabletop: desenho à mão livre, áreas de efeito,
// laser, barra personalizável e tour. Nada aqui usa rede.

export const MARK_COLORS = [
  ['tinta', '#f1e6cf', 'Papel'],
  ['ambar', '#e3b15c', 'Âmbar'],
  ['verde', '#9cc46b', 'Verde'],
  ['azul', '#7fa9dc', 'Azul'],
  ['lilas', '#b9a0e0', 'Lilás'],
]
export const AREA_SHAPES = [
  ['circle', 'Círculo'],
  ['cone', 'Cone'],
  ['line', 'Linha'],
]
export const MAX_MARKS = 150
export const MAX_STROKE_POINTS = 240
const COLOR_KEYS = new Set(MARK_COLORS.map(([key]) => key))
const SHAPE_KEYS = new Set(AREA_SHAPES.map(([key]) => key))
/** Cone com largura igual ao comprimento na ponta (cerca de 53°). */
export const CONE_HALF_ANGLE = Math.atan(0.5)

export const colorValue = key => (MARK_COLORS.find(([item]) => item === key) ?? MARK_COLORS[0])[1]
const unit = value => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1
const round = value => Math.round(value * 10000) / 10000
const cleanPoint = point =>
  Array.isArray(point) && unit(point[0]) && unit(point[1]) ? [round(point[0]), round(point[1])] : null
const cleanId = value => (typeof value === 'string' && /^[\w:.-]{1,80}$/.test(value) ? value : '')

/** Simplifica um traço (Ramer–Douglas–Peucker) para mandar poucos pontos pela rede. */
export function simplifyStroke(points, tolerance = 0.0015) {
  if (!Array.isArray(points) || points.length < 3) return points ?? []
  const keep = new Uint8Array(points.length)
  keep[0] = keep[points.length - 1] = 1
  const stack = [[0, points.length - 1]]
  while (stack.length) {
    const [first, last] = stack.pop()
    const [ax, ay] = points[first],
      [bx, by] = points[last]
    const length = Math.hypot(bx - ax, by - ay) || 1e-9
    let farthest = -1,
      distance = 0
    for (let index = first + 1; index < last; index++) {
      const [px, py] = points[index]
      const current = Math.abs((bx - ax) * (ay - py) - (ax - px) * (by - ay)) / length
      if (current > distance) {
        distance = current
        farthest = index
      }
    }
    if (farthest > 0 && distance > tolerance) {
      keep[farthest] = 1
      stack.push([first, farthest], [farthest, last])
    }
  }
  return points.filter((_, index) => keep[index])
}

/** Valida uma marcação recebida (de outra pessoa ou do armazenamento local). */
export function cleanMark(mark) {
  if (!mark || typeof mark !== 'object') return null
  const id = cleanId(mark.id),
    by = cleanId(mark.by)
  if (!id || !by) return null
  const color = COLOR_KEYS.has(mark.color) ? mark.color : MARK_COLORS[0][0]
  if (mark.kind === 'draw') {
    if (!Array.isArray(mark.points)) return null
    const points = mark.points.slice(0, MAX_STROKE_POINTS).map(cleanPoint)
    if (points.length < 2 || points.some(point => !point)) return null
    return {id, by, kind: 'draw', color, points}
  }
  if (mark.kind === 'area') {
    const from = cleanPoint(mark.from),
      to = cleanPoint(mark.to)
    if (!SHAPE_KEYS.has(mark.shape) || !from || !to) return null
    return {id, by, kind: 'area', color, shape: mark.shape, from, to}
  }
  return null
}

export const cleanMarks = list => (Array.isArray(list) ? list : []).map(cleanMark).filter(Boolean).slice(-MAX_MARKS)

/** Junta uma marcação nova sem repetir id e sem passar do limite. */
export const addMark = (marks, mark) => [...marks.filter(item => item.id !== mark.id), mark].slice(-MAX_MARKS)

/** Quem pode apagar: o autor da marcação ou o mestre. */
export const canErase = (mark, userId, master) => Boolean(mark) && (master || mark.by === userId)

/** Última marcação da pessoa (para o "desfazer"). */
export const lastMarkOf = (marks, userId) => [...marks].reverse().find(mark => mark.by === userId) ?? null

/** Divide a lista em lotes pequenos para caber numa mensagem de broadcast. */
export function chunkMarks(marks, size = 20) {
  const chunks = []
  for (let index = 0; index < marks.length; index += size) chunks.push(marks.slice(index, index + size))
  return chunks
}

/** Geometria da área em pixels do mapa: forma SVG, comprimento e rótulo. */
export function areaGeometry(mark, scene, squareSize) {
  const ax = mark.from[0] * scene.width,
    ay = mark.from[1] * scene.height,
    bx = mark.to[0] * scene.width,
    by = mark.to[1] * scene.height
  const length = Math.hypot(bx - ax, by - ay)
  const square = Math.max(1, squareSize)
  const meters = (length / square) * 1.5
  const angle = Math.atan2(by - ay, bx - ax)
  const label = (AREA_SHAPES.find(([key]) => key === mark.shape)?.[1] ?? '') + ' · ' + metersLabel(meters)
  if (mark.shape === 'circle') return {kind: 'circle', cx: ax, cy: ay, r: length, length, meters, label}
  if (mark.shape === 'cone') {
    const spread = length / Math.cos(CONE_HALF_ANGLE)
    const left = [ax + spread * Math.cos(angle - CONE_HALF_ANGLE), ay + spread * Math.sin(angle - CONE_HALF_ANGLE)]
    const right = [ax + spread * Math.cos(angle + CONE_HALF_ANGLE), ay + spread * Math.sin(angle + CONE_HALF_ANGLE)]
    return {kind: 'polygon', points: [[ax, ay], left, right], length, meters, label}
  }
  const half = square / 2,
    nx = -Math.sin(angle) * half,
    ny = Math.cos(angle) * half
  return {
    kind: 'polygon',
    points: [
      [ax + nx, ay + ny],
      [bx + nx, by + ny],
      [bx - nx, by - ny],
      [ax - nx, ay - ny],
    ],
    length,
    meters,
    label,
  }
}
function metersLabel(meters) {
  return meters.toLocaleString('pt-BR', {maximumFractionDigits: 1, minimumFractionDigits: 0}) + ' m'
}

/** Cor automática de cada pessoa para o laser (sem vermelho, que é da marca). */
export function personColor(userId) {
  let hash = 0
  for (const char of String(userId ?? '')) hash = (hash * 31 + char.charCodeAt(0)) | 0
  return MARK_COLORS[1 + (Math.abs(hash) % (MARK_COLORS.length - 1))][0]
}

/* Barra personalizável: cada pessoa escolhe as ferramentas que aparecem. */
export const OPTIONAL_TOOLS = [
  ['measure', 'Medir', 'Régua em quadrados e metros.'],
  ['ping', 'Ping', 'Ponto que pisca para todos.'],
  ['laser', 'Laser', 'Apontador que some sozinho.'],
  ['area', 'Área de efeito', 'Cone, círculo ou linha.'],
  ['draw', 'Desenhar', 'Riscos à mão livre, borracha e desfazer.'],
  ['zoom', 'Zoom', 'Botões de aumentar, reduzir e ajustar.'],
]
export const TOOLBAR_KEY = 'mesa:tt-barra'
export const DEFAULT_TOOLBAR = OPTIONAL_TOOLS.map(([key]) => key)
export function readToolbar() {
  try {
    const raw = localStorage.getItem(TOOLBAR_KEY)
    if (raw === null) return DEFAULT_TOOLBAR
    const list = JSON.parse(raw)
    return Array.isArray(list) ? DEFAULT_TOOLBAR.filter(key => list.includes(key)) : DEFAULT_TOOLBAR
  } catch {
    return DEFAULT_TOOLBAR
  }
}
export function storeToolbar(list) {
  try {
    localStorage.setItem(TOOLBAR_KEY, JSON.stringify(list))
  } catch {
    // Sem armazenamento local: a escolha vale só nesta aba.
  }
}
/** Liga ou desliga uma ferramenta, mantendo a ordem padrão. */
export const toggleTool = (list, key) =>
  DEFAULT_TOOLBAR.filter(item => (item === key ? !list.includes(key) : list.includes(item)))

/** Marcações guardadas no navegador do mestre (uma lista por cena). */
const marksKey = sceneId => 'mesa:tt-marcas:' + sceneId
export function readStoredMarks(sceneId) {
  try {
    return cleanMarks(JSON.parse(localStorage.getItem(marksKey(sceneId)) ?? '[]'))
  } catch {
    return []
  }
}
export function storeMarks(sceneId, marks) {
  try {
    if (marks.length) localStorage.setItem(marksKey(sceneId), JSON.stringify(marks))
    else localStorage.removeItem(marksKey(sceneId))
  } catch {
    // Sem armazenamento local: as marcações valem só enquanto a página está aberta.
  }
}

/* Tour guiado: passos e quem vê cada um. */
export const TOUR_KEY = 'mesa:tt-tour-v1'
export const TOUR_STEPS = [
  {
    target: 'rail-left',
    title: 'Ferramentas',
    text: 'Aqui ficam as ferramentas do mapa. Passe o mouse em cada ícone para ver o que ele faz e o atalho.',
  },
  {
    target: 'tool-select',
    title: 'Mover',
    text: 'O modo normal: arraste o mapa e os tokens. A tecla Esc sempre volta para cá.',
  },
  {
    target: 'tool-measure',
    title: 'Medir',
    text: 'Arraste para medir. Cada quadrado vale 1,5 m; ajuste o tamanho do quadrado se o mapa for diferente.',
  },
  {target: 'tool-laser', title: 'Laser', text: 'Segure e arraste para apontar. Todos veem o rastro, que some sozinho.'},
  {
    target: 'tool-area',
    title: 'Área de efeito',
    text: 'Escolha cone, círculo ou linha e arraste a partir da origem. Bom para magias e explosões.',
  },
  {
    target: 'tool-draw',
    title: 'Desenhar',
    text: 'Risque à mão livre. A borracha apaga com um clique, Ctrl+Z desfaz e “Limpar” tira tudo o que é seu.',
  },
  {
    target: 'tool-custom',
    title: 'Sua barra',
    text: 'Escolha quais ferramentas aparecem. Dá para desligar as que você não usa e rever este tour.',
  },
  {
    target: 'master-launch',
    title: 'Painel do mestre',
    text: 'Abre cenas e pastas, personagens, combate e dados, cada um na sua aba. Com a cena ativa, “Trazer todos para cá” (à direita do mapa) leva a tela dos jogadores até você.',
    master: true,
  },
]
export const tourSteps = (master, available) =>
  TOUR_STEPS.filter(step => (master || !step.master) && (!available || available.has(step.target)))
export function tourSeen() {
  try {
    return localStorage.getItem(TOUR_KEY) === '1'
  } catch {
    return true
  }
}
export function markTourSeen() {
  try {
    localStorage.setItem(TOUR_KEY, '1')
  } catch {
    // Sem armazenamento local: o tour pode aparecer de novo.
  }
}
