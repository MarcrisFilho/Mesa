export const MIN_ZOOM = 0.25
export const MAX_ZOOM = 3

// No celular o mapa inteiro cabe em poucos centímetros: a pessoa precisa chegar mais perto.
export const HANDHELD_MAX_ZOOM = 6

export const clampZoom = (value, max = MAX_ZOOM) => Math.min(max, Math.max(MIN_ZOOM, value))

export function zoomCameraAt(camera, requested, clientX, clientY, viewport, max = MAX_ZOOM) {
  const zoom = clampZoom(requested, max)
  const previous = clampZoom(camera.zoom, max)
  if (zoom === previous) return {...camera, zoom}
  const anchorX = clientX - (viewport.left + viewport.width / 2)
  const anchorY = clientY - (viewport.top + viewport.height / 2)
  const ratio = zoom / previous
  return {zoom, x: anchorX - (anchorX - camera.x) * ratio, y: anchorY - (anchorY - camera.y) * ratio}
}

export function wheelCamera(camera, event, viewport, max = MAX_ZOOM) {
  const pixels = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewport.height : 1)
  const step = Math.max(-240, Math.min(240, pixels))
  return zoomCameraAt(camera, camera.zoom * Math.exp(-step * 0.0015), event.clientX, event.clientY, viewport, max)
}

export function mapPoint(clientX, clientY, world) {
  return {
    x: Math.max(0, Math.min(1, (clientX - world.left) / world.width)),
    y: Math.max(0, Math.min(1, (clientY - world.top) / world.height)),
  }
}

const spread = ([a, b]) => Math.max(1, Math.hypot(a.x - b.x, a.y - b.y))
const middle = ([a, b]) => ({x: (a.x + b.x) / 2, y: (a.y + b.y) / 2})

// Dois dedos: o ponto do mapa que estava entre eles continua entre eles, com zoom e arrasto juntos.
export function pinchCamera(camera, from, to, viewport, max = MAX_ZOOM) {
  const start = middle(from),
    now = middle(to)
  const zoomed = zoomCameraAt(camera, (camera.zoom * spread(to)) / spread(from), start.x, start.y, viewport, max)
  return {...zoomed, x: zoomed.x + now.x - start.x, y: zoomed.y + now.y - start.y}
}
