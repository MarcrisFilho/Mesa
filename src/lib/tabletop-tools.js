// Funções puras da régua, do quadrado e do "trazer todos para cá".

export const DEFAULT_SQUARE = 70

export function readSquareSize(sceneId) {
  try {
    const value = Number(localStorage.getItem('mesa:tt-quadrado:' + sceneId))
    return Number.isFinite(value) && value >= 10 && value <= 600 ? value : DEFAULT_SQUARE
  } catch {
    return DEFAULT_SQUARE
  }
}
export function storeSquareSize(sceneId, value) {
  try {
    localStorage.setItem('mesa:tt-quadrado:' + sceneId, String(value))
  } catch {
    // Sem armazenamento local: o valor vale só nesta aba.
  }
}

/** Distância da régua em pixels do mapa, quadrados e metros (1 quadrado = 1,5 m em Ordem). */
export function rulerDistance(start, end, scene, squareSize = DEFAULT_SQUARE) {
  if (!start || !end || !scene) return null
  const dx = (end.x - start.x) * scene.width,
    dy = (end.y - start.y) * scene.height
  const pixels = Math.hypot(dx, dy)
  const squares = pixels / Math.max(1, squareSize)
  return {pixels, squares, meters: squares * 1.5}
}
const decimal = value => value.toLocaleString('pt-BR', {maximumFractionDigits: 1, minimumFractionDigits: 0})
export const rulerLabel = distance =>
  distance ? decimal(distance.squares) + ' quadrados · ' + decimal(distance.meters) + ' m' : ''

/** Centro da visão atual em coordenadas do mapa (0 a 1). */
export function viewCenter(camera, scene, fit) {
  const scale = scene.width * fit * camera.zoom,
    scaleY = scene.height * fit * camera.zoom
  if (!scale || !scaleY) return null
  return {
    x: Math.min(1, Math.max(0, 0.5 - camera.x / scale)),
    y: Math.min(1, Math.max(0, 0.5 - camera.y / scaleY)),
  }
}
/** Câmera que mostra o ponto (x, y) do mapa no centro, no zoom pedido. */
export function cameraFor(point, zoom, scene, fit) {
  return {
    zoom,
    x: (0.5 - point.x) * scene.width * fit * zoom,
    y: (0.5 - point.y) * scene.height * fit * zoom,
  }
}
