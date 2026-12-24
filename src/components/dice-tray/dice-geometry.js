// Sólidos dos dados: vértices, faces, onde cada valor fica e as rotações que deixam o sólido igual a si mesmo.
// Eixo z aponta para a câmera, que olha a bandeja de cima.
import {Matrix4, Quaternion, Vector3} from 'three'

const UP = new Vector3(0, 0, 1)
const PHI = (1 + Math.sqrt(5)) / 2
const signs = [-1, 1]
const cyclic = list =>
  list.flatMap(([a, b, c]) => [
    [a, b, c],
    [b, c, a],
    [c, a, b],
  ])

function points(sides) {
  if (sides === 4)
    return [
      [1, 1, 1],
      [1, -1, -1],
      [-1, 1, -1],
      [-1, -1, 1],
    ]
  if (sides === 6 || sides === 3) return signs.flatMap(x => signs.flatMap(y => signs.map(z => [x, y, z])))
  if (sides === 8)
    return cyclic([
      [1, 0, 0],
      [-1, 0, 0],
    ])
  if (sides === 10) {
    // Trapezoedro: a altura do anel é a única que deixa cada face, em forma de pipa, plana.
    const c = Math.cos(Math.PI / 5),
      top = 0.96,
      ring = top / (1 + (2 * c) / (1 - c))
    return [
      [0, 0, top],
      [0, 0, -top],
      ...Array.from({length: 10}, (_, k) => [
        Math.cos((k * Math.PI) / 5),
        Math.sin((k * Math.PI) / 5),
        k % 2 ? ring : -ring,
      ]),
    ]
  }
  if (sides === 12)
    return [
      ...signs.flatMap(x => signs.flatMap(y => signs.map(z => [x, y, z]))),
      ...cyclic(signs.flatMap(a => signs.map(b => [0, a / PHI, b * PHI]))),
    ]
  if (sides === 20) return cyclic(signs.flatMap(a => signs.map(b => [0, a, b * PHI])))
  throw Error('Dado sem malha.')
}
const SIZE = {3: 0.98, 4: 1.12, 6: 0.98, 8: 1.02, 10: 1.02, 12: 1.02, 20: 1.08}

function hull(vertices) {
  const faces = []
  for (let a = 0; a < vertices.length; a++)
    for (let b = a + 1; b < vertices.length; b++)
      for (let c = b + 1; c < vertices.length; c++) {
        const normal = vertices[b].clone().sub(vertices[a]).cross(vertices[c].clone().sub(vertices[a]))
        if (normal.length() < 1e-6) continue
        normal.normalize()
        let distance = normal.dot(vertices[a])
        if (distance < 0) (normal.negate(), (distance = -distance))
        if (vertices.some(v => normal.dot(v) > distance + 1e-5)) continue
        if (faces.some(face => face.normal.dot(normal) > 1 - 1e-6)) continue
        const indices = vertices.map((_, i) => i).filter(i => Math.abs(normal.dot(vertices[i]) - distance) < 1e-5)
        const center = indices.reduce((sum, i) => sum.add(vertices[i]), new Vector3()).divideScalar(indices.length)
        const u = vertices[indices[0]].clone().sub(center).normalize(),
          w = normal.clone().cross(u)
        const angle = i => {
          const d = vertices[i].clone().sub(center)
          return Math.atan2(d.dot(w), d.dot(u))
        }
        indices.sort((i, j) => angle(i) - angle(j))
        faces.push({normal, distance, center, indices})
      }
  return faces
}

const frame = (a, b) => {
  const x = a.clone().normalize(),
    z = x.clone().cross(b).normalize()
  return new Matrix4().makeBasis(x, z.clone().cross(x), z)
}

function rotations(vertices) {
  const a = vertices[0],
    b = vertices.slice(1).find(v => Math.abs(v.clone().normalize().dot(a.clone().normalize())) < 0.999)
  const base = frame(a, b).transpose(),
    found = []
  for (const c of vertices)
    for (const d of vertices) {
      if (Math.abs(c.length() - a.length()) > 1e-6 || Math.abs(d.length() - b.length()) > 1e-6) continue
      if (Math.abs(c.dot(d) - a.dot(b)) > 1e-6) continue
      const turn = new Quaternion().setFromRotationMatrix(frame(c, d).multiply(base))
      const fits = vertices.every(v => {
        const moved = v.clone().applyQuaternion(turn)
        return vertices.some(w => w.distanceTo(moved) < 1e-5)
      })
      if (fits && !found.some(q => Math.abs(q.dot(turn)) > 1 - 1e-8)) found.push(turn)
    }
  return found
}

function build(sides) {
  let vertices = points(sides).map(p => new Vector3(...p))
  const radius = Math.max(...vertices.map(v => v.length()))
  vertices = vertices.map(v => v.multiplyScalar(SIZE[sides] / radius))
  const faces = hull(vertices)
  let slots
  if (sides === 4) {
    // O d4 para com uma ponta para cima: o valor é o do vértice, repetido junto dele nas três faces.
    slots = vertices.map((v, i) => ({value: i + 1, direction: v.clone().normalize(), textUp: null, vertex: i}))
    for (const face of faces)
      face.labels = face.indices.map(i => {
        const up = vertices[i].clone().sub(face.center)
        return {text: String(i + 1), at: face.center.clone().addScaledVector(up, 0.5), up: up.normalize(), size: 0.36}
      })
  } else {
    const count = faces.length,
      value = new Array(count)
    let low = 1
    // Faces opostas somam sempre o mesmo, como num dado de verdade.
    for (let i = 0; i < count; i++) {
      if (value[i]) continue
      const j = faces.findIndex(face => face.normal.dot(faces[i].normal) < -1 + 1e-6)
      const flip = low % 2 === 0
      value[i] = flip ? count + 1 - low : low
      value[j] = count + 1 - value[i]
      low++
    }
    slots = faces.map((face, i) => {
      const number = sides === 3 ? Math.min(value[i], 7 - value[i]) : value[i]
      const up = vertices[face.indices[0]].clone().sub(face.center).normalize()
      if (sides === 6 || sides === 3) up.add(vertices[face.indices[1]].clone().sub(face.center).normalize()).normalize()
      if (sides === 10) {
        // A ponta da pipa, no polo do dado, é o alto do número.
        const pole = face.indices.find(k => Math.hypot(vertices[k].x, vertices[k].y) < 1e-6)
        up.copy(vertices[pole]).sub(face.center).normalize()
      }
      const text = String(number)
      const mark = number === 6 || number === 9 // o traço embaixo separa o 6 do 9
      const size = {3: 0.86, 6: 0.86, 8: 0.54, 10: 0.5, 12: 0.52, 20: 0.35}[sides]
      face.labels = [{text, mark, at: face.center.clone(), up: up.clone(), size}]
      return {value: number, direction: face.normal.clone(), textUp: up.clone()}
    })
  }
  return {
    sides,
    vertices,
    faces,
    slots,
    rotations: rotations(vertices),
    radius: SIZE[sides],
    height: faces[0].distance, // do centro ao chão, com uma face apoiada
  }
}
const cache = new Map()
export function dieModel(sides) {
  if (!cache.has(sides)) cache.set(sides, build(sides))
  return cache.get(sides)
}

// Qual valor está para cima nesta orientação, e quão nivelado ele está (1 = perfeito).
export function reading(model, quaternion) {
  let best = -1,
    level = -2
  model.slots.forEach((slot, index) => {
    const z = slot.direction.clone().applyQuaternion(quaternion).z
    if (z > level) ((level = z), (best = index))
  })
  return {index: best, value: model.slots[best].value, level}
}

/**
 * Rotação da malha dentro do próprio corpo que leva `value` para cima no fim da trajetória.
 * Como ela é uma simetria do sólido, a física vale igual para qualquer valor. Entre as que servem,
 * fica a que deixa o número mais de pé para quem olha.
 */
export function alignment(model, finalQuaternion, value) {
  const top = model.slots[reading(model, finalQuaternion).index].direction
  let best = null,
    score = -2
  for (const slot of model.slots) {
    if (slot.value !== value) continue
    for (const turn of model.rotations) {
      if (slot.direction.clone().applyQuaternion(turn).dot(top) < 1 - 1e-5) continue
      const upright = slot.textUp
        ? slot.textUp.clone().applyQuaternion(turn).applyQuaternion(finalQuaternion).y
        : -Math.abs(1 - Math.abs(turn.w))
      if (upright > score) ((score = upright), (best = turn))
    }
  }
  if (!best) throw Error('Valor inexistente neste dado.')
  return best.clone()
}

// Deita a face que já está mais para cima, com o menor giro possível.
export function levelled(model, quaternion) {
  const direction = model.slots[reading(model, quaternion).index].direction.clone().applyQuaternion(quaternion)
  return new Quaternion().setFromUnitVectors(direction, UP).multiply(quaternion)
}

// Gira em torno da vertical até o número de cima ficar de pé, com um desvio pequeno para não parecer carimbo.
export function upright(model, quaternion, tilt = 0) {
  const slot = model.slots[reading(model, quaternion).index]
  if (!slot.textUp) return quaternion
  const up = slot.textUp.clone().applyQuaternion(quaternion)
  const turn = Math.PI / 2 - Math.atan2(up.y, up.x) + tilt
  return new Quaternion().setFromAxisAngle(UP, turn).multiply(quaternion)
}
