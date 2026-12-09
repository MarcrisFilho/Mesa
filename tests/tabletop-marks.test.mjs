import test from 'node:test'
import assert from 'node:assert/strict'
import {
  DEFAULT_TOOLBAR,
  MAX_MARKS,
  addMark,
  areaGeometry,
  canErase,
  chunkMarks,
  cleanMark,
  cleanMarks,
  lastMarkOf,
  personColor,
  simplifyStroke,
  toggleTool,
  tourSteps,
} from '../src/lib/tabletop-marks.js'

const scene = {width: 1000, height: 500}

test('simplifyStroke tira pontos alinhados e mantém as pontas', () => {
  const line = Array.from({length: 50}, (_, index) => [index / 100, 0.2])
  assert.deepEqual(simplifyStroke(line), [line[0], line[49]])
  const corner = [
    [0, 0],
    [0.25, 0],
    [0.5, 0],
    [0.5, 0.25],
    [0.5, 0.5],
  ]
  assert.deepEqual(simplifyStroke(corner), [
    [0, 0],
    [0.5, 0],
    [0.5, 0.5],
  ])
})

test('cleanMark aceita desenho e área válidos e recusa o resto', () => {
  const draw = cleanMark({
    id: 'a1',
    by: 'u1',
    kind: 'draw',
    color: 'azul',
    points: [
      [0.1, 0.1],
      [0.123456, 0.2],
    ],
  })
  assert.deepEqual(draw, {
    id: 'a1',
    by: 'u1',
    kind: 'draw',
    color: 'azul',
    points: [
      [0.1, 0.1],
      [0.1235, 0.2],
    ],
  })
  assert.equal(
    cleanMark({
      id: 'a1',
      by: 'u1',
      kind: 'draw',
      points: [
        [0.1, 0.1],
        [2, 0.2],
      ],
    }),
    null
  )
  assert.equal(cleanMark({id: 'a1', by: 'u1', kind: 'draw', points: [[0.1, 0.1]]}), null)
  assert.equal(
    cleanMark({
      id: '<b>',
      by: 'u1',
      kind: 'draw',
      points: [
        [0, 0],
        [1, 1],
      ],
    }),
    null
  )
  const area = cleanMark({
    id: 'b',
    by: 'u2',
    kind: 'area',
    shape: 'cone',
    color: 'vermelho',
    from: [0, 0],
    to: [0.5, 0.5],
  })
  assert.equal(area.color, 'tinta')
  assert.equal(cleanMark({id: 'b', by: 'u2', kind: 'area', shape: 'quadrado', from: [0, 0], to: [1, 1]}), null)
  assert.equal(
    cleanMarks(
      Array.from({length: MAX_MARKS + 5}, (_, i) => ({
        id: 'm' + i,
        by: 'u',
        kind: 'area',
        shape: 'circle',
        from: [0, 0],
        to: [0.1, 0.1],
      }))
    ).length,
    MAX_MARKS
  )
})

test('apagar, desfazer e lotes respeitam autor e mestre', () => {
  const marks = [
    {id: '1', by: 'a'},
    {id: '2', by: 'b'},
    {id: '3', by: 'a'},
  ]
  assert.equal(canErase(marks[1], 'a', false), false)
  assert.equal(canErase(marks[1], 'a', true), true)
  assert.equal(lastMarkOf(marks, 'a').id, '3')
  assert.equal(lastMarkOf(marks, 'c'), null)
  assert.deepEqual(
    addMark(marks, {id: '2', by: 'b', x: 1}).map(m => m.id),
    ['1', '3', '2']
  )
  assert.deepEqual(
    chunkMarks(marks, 2).map(c => c.length),
    [2, 1]
  )
})

test('áreas medem pelo quadrado da régua (1 quadrado = 1,5 m)', () => {
  const circle = areaGeometry({shape: 'circle', from: [0.1, 0.5], to: [0.24, 0.5]}, scene, 70)
  assert.equal(circle.kind, 'circle')
  assert.equal(Math.round(circle.r), 140)
  assert.equal(circle.meters, 3)
  assert.equal(circle.label, 'Círculo · 3 m')
  const cone = areaGeometry({shape: 'cone', from: [0, 0.5], to: [0.1, 0.5]}, scene, 50)
  assert.equal(cone.points.length, 3)
  const [, left, right] = cone.points
  assert.ok(Math.abs(left[0] - 100) < 1e-6 && Math.abs(right[0] - 100) < 1e-6)
  assert.ok(Math.abs(Math.abs(left[1] - right[1]) - 100) < 1e-6, 'largura igual ao comprimento')
  const line = areaGeometry({shape: 'line', from: [0, 0.5], to: [0.2, 0.5]}, scene, 60)
  assert.equal(line.points.length, 4)
  assert.equal(Math.abs(line.points[0][1] - line.points[3][1]), 60)
  assert.equal(line.label, 'Linha · 5 m')
})

test('barra personalizável e tour mostram só o que existe', () => {
  assert.deepEqual(toggleTool(DEFAULT_TOOLBAR, 'laser').includes('laser'), false)
  assert.deepEqual(toggleTool(['zoom'], 'measure'), ['measure', 'zoom'])
  const player = tourSteps(false, new Set(['rail-left', 'tool-select', 'tool-custom', 'master-launch']))
  assert.deepEqual(
    player.map(step => step.target),
    ['rail-left', 'tool-select', 'tool-custom']
  )
  assert.ok(tourSteps(true).some(step => step.target === 'master-launch'))
  assert.notEqual(personColor('x'), 'tinta')
  assert.equal(personColor('abc'), personColor('abc'))
})
