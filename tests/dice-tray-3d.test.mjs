import assert from 'node:assert/strict'
import test from 'node:test'
import {Quaternion, Vector3} from 'three'
import {alignment, dieModel, levelled, reading} from '../src/components/dice-tray/dice-geometry.js'
import {
  APOTHEM,
  diceScale,
  gathered,
  HOLD_HEIGHT,
  insideHexagon,
  random,
  resting,
  simulateNow,
  WALLS,
} from '../src/components/dice-tray/dice-physics.js'
import {createGesture} from '../src/domain/dice/gesture.js'

const SIDES = [3, 4, 6, 8, 10, 12, 20]
const turned = next => new Quaternion(next() - 0.5, next() - 0.5, next() - 0.5, next() - 0.5).normalize()

test('cada dado tem as faces certas, uma vez cada', () => {
  for (const sides of SIDES) {
    const model = dieModel(sides)
    const values = model.slots.map(slot => slot.value).sort((a, b) => a - b)
    if (sides === 3) assert.deepEqual(values, [1, 1, 2, 2, 3, 3])
    else
      assert.deepEqual(
        values,
        Array.from({length: sides}, (_, i) => i + 1)
      )
  }
  // O número pintado em cada face é o valor que ela representa; no d4, o da ponta mais próxima.
  for (const sides of SIDES) {
    const {slots, faces, vertices} = dieModel(sides)
    if (sides === 4)
      for (const label of faces.flatMap(face => face.labels)) {
        const near = vertices.reduce((a, b) => (a.distanceTo(label.at) < b.distanceTo(label.at) ? a : b))
        const slot = slots.find(item => item.direction.distanceTo(near.clone().normalize()) < 1e-6)
        assert.equal(label.text, String(slot.value))
      }
    else
      for (const face of faces)
        assert.equal(face.labels[0].text, String(slots.find(slot => slot.direction.dot(face.normal) > 1 - 1e-6).value))
  }
  // Faces opostas somam o mesmo, e só o 6 e o 9 têm o traço.
  for (const sides of [6, 8, 10, 12, 20]) {
    const {slots, faces} = dieModel(sides)
    for (const slot of slots) {
      const other = slots.find(item => item.direction.dot(slot.direction) < -1 + 1e-6)
      assert.equal(slot.value + other.value, sides + 1)
    }
    const marked = faces.flatMap(face => face.labels.filter(label => label.mark).map(label => label.text))
    assert.deepEqual(marked.sort(), sides >= 10 ? ['6', '9'] : ['6'])
  }
})

test('a face oficial fica para cima em qualquer trajetória, sem mudar o sólido', () => {
  const next = random(11)
  for (const sides of SIDES)
    for (let value = 1; value <= sides; value++)
      for (let round = 0; round < 6; round++) {
        const model = dieModel(sides),
          final = levelled(model, turned(next))
        const turn = alignment(model, final, value)
        const seen = reading(model, final.clone().multiply(turn))
        assert.equal(seen.value, value, `d${sides}`)
        assert.ok(seen.level > 1 - 1e-6)
        // Simetria: os vértices ocupam exatamente os mesmos pontos.
        for (const vertex of model.vertices) {
          const moved = vertex.clone().applyQuaternion(turn)
          assert.ok(model.vertices.some(other => other.distanceTo(moved) < 1e-5))
        }
      }
})

function thrown(list, seed, speed = 16) {
  const next = random(seed),
    scale = diceScale(list.length),
    offsets = gathered(list.length, scale),
    angle = next() * Math.PI * 2
  const velocity = new Vector3(Math.cos(angle) * speed, Math.sin(angle) * speed, 3)
  return {
    scale,
    path: simulateNow(
      list.map((sides, i) => ({
        sides,
        position: new Vector3(0, 0, HOLD_HEIGHT).add(offsets[i]),
        quaternion: turned(next),
        velocity: velocity.clone(),
        spin: new Vector3(-velocity.y, velocity.x, 0),
      })),
      {scale, seed}
    ),
  }
}

test('os dados param dentro do hexágono, separados e legíveis, até no arremesso mais forte', () => {
  for (const [list, speed] of [
    [[20], 27],
    [[4, 6, 8, 10, 12, 20], 27],
    [[20, 20, 20], 0],
    [[6, 6, 6, 8, 8, 4, 12, 20], 18],
    [Array(12).fill(6), 14],
  ])
    for (let seed = 1; seed <= 3; seed++) {
      const {path, scale} = thrown(list, seed, speed)
      const last = path.frames.at(-1)
      assert.ok(path.frames.length < 60 * 8, 'para em poucos segundos')
      assert.ok(path.frames.every(f => f.every(Number.isFinite)))
      const spots = list.map((sides, i) => ({
        x: last[i * 7],
        y: last[i * 7 + 1],
        z: last[i * 7 + 2],
        model: dieModel(sides),
        q: new Quaternion(...last.slice(i * 7 + 3, i * 7 + 7)),
      }))
      spots.forEach((a, i) => {
        assert.ok(reading(a.model, a.q).level > 0.99, `d${a.model.sides} de lado`)
        assert.ok(Math.abs(a.z - a.model.height * scale) < 0.12, 'no chão, não empilhado')
        for (const wall of WALLS) assert.ok(a.x * wall[0] + a.y * wall[1] < APOTHEM, 'dentro das bordas')
        for (const b of spots.slice(i + 1))
          assert.ok(
            Math.hypot(a.x - b.x, a.y - b.y) > (a.model.height + b.model.height) * scale * 0.75,
            'sem cobrir outro'
          )
      })
    }
})

test('a mão não sai da bandeja e o repouso comporta o lote inteiro', () => {
  for (let i = 0; i < 60; i++) {
    const [x, y] = insideHexagon(Math.cos(i) * 40, Math.sin(i) * 40, 1)
    assert.ok(WALLS.every(wall => x * wall[0] + y * wall[1] <= APOTHEM - 1 + 1e-6))
  }
  for (let count = 1; count <= 12; count++) {
    const spots = resting(
      Array.from({length: count}, () => ({sides: 20})),
      diceScale(count)
    )
    spots.forEach((a, i) =>
      spots.slice(i + 1).forEach(b => assert.ok(a.position.distanceTo(b.position) > 1.5 * diceScale(count)))
    )
  }
})

test('gesto: clique parado devolve, arrastar lança uma vez e o segundo dedo é ignorado', () => {
  const gesture = createGesture()
  gesture.down({id: 1, x: 10, y: 10, time: 0})
  gesture.move({id: 1, x: 14, y: 12, time: 20})
  assert.deepEqual(gesture.up({id: 1, x: 14, y: 12, time: 5000}), {thrown: false})
  assert.equal(gesture.up({id: 1, x: 14, y: 12, time: 5001}), null)

  gesture.down({id: 1, x: 0, y: 0, time: 0})
  assert.equal(gesture.down({id: 2, x: 90, y: 0, time: 5}), false)
  assert.equal(gesture.move({id: 2, x: 300, y: 0, time: 9}), false)
  assert.equal(gesture.up({id: 2, x: 300, y: 0, time: 10}), null)
  for (let t = 10; t <= 100; t += 10) gesture.move({id: 1, x: t * 0.8, y: 0, time: t})
  const fast = gesture.up({id: 1, x: 80, y: 0, time: 100})
  assert.ok(fast.thrown && fast.vx > 600 && Math.abs(fast.vy) < 1)
  assert.equal(gesture.up({id: 1, x: 80, y: 0, time: 101}), null)
})

test('gesto: parar a mão antes de soltar tira o impulso, toque tem folga maior e cancelar não lança', () => {
  const gesture = createGesture()
  gesture.down({id: 1, x: 0, y: 0, time: 0})
  gesture.move({id: 1, x: 60, y: 0, time: 50})
  gesture.move({id: 1, x: 60, y: 0, time: 600})
  const slow = gesture.up({id: 1, x: 60, y: 0, time: 700})
  assert.ok(slow.thrown && Math.hypot(slow.vx, slow.vy) < 1)

  gesture.down({id: 1, x: 0, y: 0, time: 0, type: 'touch'})
  assert.deepEqual(gesture.up({id: 1, x: 10, y: 0, time: 50}), {thrown: false})
  gesture.down({id: 1, x: 0, y: 0, time: 0})
  gesture.move({id: 1, x: 90, y: 0, time: 50})
  gesture.cancel(1)
  assert.equal(gesture.up({id: 1, x: 90, y: 0, time: 60}), null)
})
