export const MIN_ZOOM = 0.25
export const MAX_ZOOM = 3

export const clampZoom = value => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value))

export function zoomCameraAt(camera, requested, clientX, clientY, viewport) {
  const zoom = clampZoom(requested)
  const previous = clampZoom(camera.zoom)
  if (zoom === previous) return {...camera, zoom}
  const anchorX = clientX - (viewport.left + viewport.width / 2)
  const anchorY = clientY - (viewport.top + viewport.height / 2)
  const ratio = zoom / previous
  return {zoom, x: anchorX - (anchorX - camera.x) * ratio, y: anchorY - (anchorY - camera.y) * ratio}
}

export function wheelCamera(camera, event, viewport) {
  const pixels = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewport.height : 1)
  const step = Math.max(-240, Math.min(240, pixels))
  return zoomCameraAt(camera, camera.zoom * Math.exp(-step * 0.0015), event.clientX, event.clientY, viewport)
}

export function mapPoint(clientX, clientY, world) {
  return {
    x: Math.max(0, Math.min(1, (clientX - world.left) / world.width)),
    y: Math.max(0, Math.min(1, (clientY - world.top) / world.height)),
  }
}
