import test from 'node:test'
import assert from 'node:assert/strict'
import {clampZoom, mapPoint, wheelCamera, zoomCameraAt} from '../src/lib/tabletop-camera.js'

const viewport = {left: 100, top: 40, width: 900, height: 600}
const mapRect = (camera, width = 720, height = 450) => ({
  left: viewport.left + viewport.width / 2 + camera.x - (width * camera.zoom) / 2,
  top: viewport.top + viewport.height / 2 + camera.y - (height * camera.zoom) / 2,
  width: width * camera.zoom,
  height: height * camera.zoom,
})
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-10, `${actual} ≠ ${expected}`)

test('zoom com scroll mantém o ponto sob o cursor e respeita os limites', () => {
  const cursor = {x: 360, y: 210},
    start = {zoom: 1, x: 35, y: -20}
  const before = mapPoint(cursor.x, cursor.y, mapRect(start))
  const closer = wheelCamera(start, {deltaY: -120, deltaMode: 0, clientX: cursor.x, clientY: cursor.y}, viewport)
  assert.ok(closer.zoom > start.zoom)
  const farther = wheelCamera(start, {deltaY: 120, deltaMode: 0, clientX: cursor.x, clientY: cursor.y}, viewport)
  assert.ok(farther.zoom < start.zoom)
  for (const next of [closer, farther]) {
    const after = mapPoint(cursor.x, cursor.y, mapRect(next))
    close(after.x, before.x)
    close(after.y, before.y)
  }
  assert.equal(clampZoom(0.01), 0.25)
  assert.equal(clampZoom(99), 3)
  assert.equal(
    wheelCamera({zoom: 3, x: 4, y: 5}, {deltaY: -500, deltaMode: 0, clientX: cursor.x, clientY: cursor.y}, viewport)
      .zoom,
    3
  )
})

test('coordenadas do token permanecem normalizadas ao mover e aproximar o mapa', () => {
  const screen = {x: 570, y: 420},
    camera = {zoom: 0.55, x: -70, y: 35}
  const point = mapPoint(screen.x, screen.y, mapRect(camera))
  const zoomed = zoomCameraAt(camera, 2.2, screen.x, screen.y, viewport)
  const after = mapPoint(screen.x, screen.y, mapRect(zoomed))
  close(after.x, point.x)
  close(after.y, point.y)
  const moved = mapPoint(screen.x + 20, screen.y - 15, mapRect(zoomed))
  close(moved.x - point.x, 20 / mapRect(zoomed).width)
  close(moved.y - point.y, -15 / mapRect(zoomed).height)
})
