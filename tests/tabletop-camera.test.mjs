import test from 'node:test'
import assert from 'node:assert/strict'
import {
  HANDHELD_MAX_ZOOM,
  clampZoom,
  mapPoint,
  pinchCamera,
  wheelCamera,
  zoomCameraAt,
} from '../src/lib/tabletop-camera.js'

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

test('dois dedos: o ponto do mapa entre eles acompanha o gesto, dentro do limite de zoom', () => {
  const box = {left: 0, top: 0, width: 400, height: 200}
  const camera = {zoom: 1.5, x: 30, y: -10}
  const from = [
      {x: 100, y: 100},
      {x: 200, y: 100},
    ],
    to = [
      {x: 90, y: 130},
      {x: 290, y: 130},
    ]
  const next = pinchCamera(camera, from, to, box, HANDHELD_MAX_ZOOM)
  const under = (view, x, y) => [(x - 200 - view.x) / view.zoom, (y - 100 - view.y) / view.zoom]
  assert.equal(next.zoom, 3)
  const before = under(camera, 150, 100),
    after = under(next, 190, 130)
  assert.ok(Math.abs(before[0] - after[0]) < 1e-9 && Math.abs(before[1] - after[1]) < 1e-9)
  const far = [
    {x: 0, y: 100},
    {x: 5000, y: 100},
  ]
  assert.equal(pinchCamera(camera, from, far, box, HANDHELD_MAX_ZOOM).zoom, HANDHELD_MAX_ZOOM)
  assert.equal(pinchCamera(camera, from, far, box).zoom, 3)
})
