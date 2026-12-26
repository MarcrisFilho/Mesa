// Simulação da queda, calculada de uma vez e só reproduzida depois. A força da mão muda a trajetória,
// nunca o valor: quem escolhe a face é o servidor, e a malha gira por simetria (ver dice-geometry.js).
import {Body, ContactMaterial, ConvexPolyhedron, Material, Plane, SAPBroadphase, Vec3, World} from 'cannon-es'
import {Quaternion, Vector3} from 'three'
import {dieModel, levelled, reading} from './dice-geometry.js'

export const APOTHEM = 5 // do centro à parede do hexágono
export const HOLD_HEIGHT = 3.4
export const STEP = 1 / 120
export const FRAME = STEP * 2
const GRAVITY = 58
const LIMIT_SECONDS = 4.2
const HIT_GAP = 0.022 // batidas mais próximas que isto soam como uma só
const ATTEMPTS = 5
// Paredes do hexágono com pontas para os lados: as normais ficam em 30°, 90°, 150°...
export const WALLS = Array.from({length: 6}, (_, i) => {
  const angle = Math.PI / 6 + (i * Math.PI) / 3
  return [Math.cos(angle), Math.sin(angle)]
})

export function random(seed) {
  let t = seed >>> 0
  return () => {
    t = (t + 0x6d2b79f5) >>> 0
    let r = Math.imul(t ^ (t >>> 15), 1 | t)
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r
    return ((r ^ (r >>> 14)) >>> 0) / 2 ** 32
  }
}

// Mais dados, dados menores: todos cabem deitados e com espaço para ler. Acima disto, viram lotes.
export const diceScale = count => (count <= 5 ? 1 : count <= 8 ? 0.82 : 0.64)

export function insideHexagon(x, y, margin = 0) {
  let point = [x, y]
  for (let pass = 0; pass < 2; pass++)
    for (const [nx, ny] of WALLS) {
      const over = point[0] * nx + point[1] * ny - (APOTHEM - margin)
      if (over > 0) point = [point[0] - nx * over, point[1] - ny * over]
    }
  return point
}

const shapes = new Map()
function shapeOf(sides, scale) {
  const key = `${sides}:${scale}`
  if (!shapes.has(key)) {
    const model = dieModel(sides)
    const edges = [],
      axes = []
    const unique = (list, vector) => {
      if (!list.some(other => Math.abs(other.dot(vector)) > 1 - 1e-6)) list.push(vector)
    }
    for (const {indices, normal} of model.faces) {
      unique(axes, normal)
      indices.forEach((from, i) =>
        unique(edges, model.vertices[indices[(i + 1) % indices.length]].clone().sub(model.vertices[from]).normalize())
      )
    }
    const shape = new ConvexPolyhedron({
      vertices: model.vertices.map(v => new Vec3(v.x * scale, v.y * scale, v.z * scale)),
      faces: model.faces.map(face => [...face.indices]),
      normals: model.faces.map(({normal}) => new Vec3(normal.x, normal.y, normal.z)),
    })
    // Direções repetidas (faces e arestas paralelas) só repetem o mesmo teste de colisão.
    shape.uniqueEdges = edges.map(v => new Vec3(v.x, v.y, v.z))
    shape.uniqueAxes = axes.map(v => new Vec3(v.x, v.y, v.z))
    shapes.set(key, shape)
  }
  return shapes.get(key)
}

/** Dados reunidos sob a mão: afastamento de cada um em relação ao ponteiro. */
export function gathered(count, scale) {
  return Array.from({length: count}, (_, i) => {
    const angle = i * 2.39996,
      radius = count === 1 ? 0 : 1.12 * scale * Math.sqrt(i + 0.55)
    return new Vector3(Math.cos(angle) * radius, Math.sin(angle) * radius, (i % 3) * 0.5 * scale)
  })
}

/** Dados em repouso, antes de jogar. */
export function resting(dice, scale) {
  const count = dice.length
  const spots = []
  if (count === 1) spots.push([0, 0])
  else if (count <= 6) {
    const radius = count === 2 ? 1.25 : count === 3 ? 1.45 : count === 4 ? 1.75 : 2.35
    const ring = count === 6 ? 5 : count
    for (let i = 0; i < ring; i++) {
      const angle = Math.PI / 2 + (i * 2 * Math.PI) / ring
      spots.push([Math.cos(angle) * radius, Math.sin(angle) * radius])
    }
    if (count === 6) spots.push([0, 0])
  } else {
    const gap = 2.3 * scale
    const cells = []
    for (let row = -4; row <= 4; row++)
      for (let col = -5; col <= 5; col++) cells.push([(col + (row % 2 ? 0.5 : 0)) * gap, row * gap * 0.88])
    cells.sort((a, b) => Math.hypot(...a) - Math.hypot(...b))
    spots.push(...cells.slice(0, count))
  }
  return dice.map((die, i) => {
    const model = dieModel(die.sides),
      turn = random(i * 97 + die.sides * 13 + 7)
    const tumble = new Quaternion(turn() - 0.5, turn() - 0.5, turn() - 0.5, turn() - 0.5).normalize()
    return {
      position: new Vector3(spots[i][0], spots[i][1], model.height * scale),
      quaternion: levelled(model, tumble),
    }
  })
}

function attempt(dice, scale, seed) {
  const chance = random(seed)
  const world = new World({gravity: new Vec3(0, 0, -GRAVITY)})
  world.broadphase = new SAPBroadphase(world)
  world.solver.iterations = 14
  world.allowSleep = false
  const solid = new Material('solid'),
    die = new Material('die')
  world.addContactMaterial(new ContactMaterial(solid, die, {friction: 0.22, restitution: 0.42}))
  world.addContactMaterial(new ContactMaterial(die, die, {friction: 0.05, restitution: 0.5}))
  const plane = (position, normal) => {
    const body = new Body({mass: 0, material: solid, shape: new Plane(), position})
    body.quaternion.setFromVectors(new Vec3(0, 0, 1), normal)
    world.addBody(body)
    return body
  }
  const floor = plane(new Vec3(), new Vec3(0, 0, 1))
  // Planos infinitos: não existe "atrás da parede" para um dado rápido escapar.
  for (const [x, y] of WALLS) plane(new Vec3(x * APOTHEM, y * APOTHEM, 0), new Vec3(-x, -y, 0))
  const bodies = dice.map(({sides, position, quaternion, velocity, spin}) => {
    const body = new Body({
      mass: 1,
      material: die,
      shape: shapeOf(sides, scale),
      linearDamping: 0.12,
      angularDamping: 0.16,
    })
    body.position.set(position.x, position.y, position.z)
    body.quaternion.set(quaternion.x, quaternion.y, quaternion.z, quaternion.w)
    const jitter = () => (chance() - 0.5) * 2
    body.velocity.set(velocity.x + jitter() * 2.4, velocity.y + jitter() * 2.4, velocity.z + jitter() * 1.2)
    body.angularVelocity.set(spin.x + jitter() * 9, spin.y + jitter() * 9, spin.z + jitter() * 6)
    world.addBody(body)
    return body
  })
  // Batidas para o som: instante e força. Só escuta, não muda a trajetória.
  const hits = []
  for (const body of bodies)
    body.addEventListener('collide', ({contact: touch}) => {
      const force = Math.abs(touch.getImpactVelocityAlongNormal()),
        time = steps * STEP
      if (force < 1.4) return
      const last = hits.at(-1)
      if (last && time - last.time < HIT_GAP) last.force = Math.max(last.force, force)
      else hits.push({time, force})
    })
  const frames = []
  let still = 0,
    contact = Infinity,
    steps = 0
  const record = () => {
    const data = new Float32Array(bodies.length * 7)
    bodies.forEach(({position: p, quaternion: q}, i) => data.set([p.x, p.y, p.z, q.x, q.y, q.z, q.w], i * 7))
    frames.push(data)
  }
  record()
  // Quase parado e torto, o dado recebe um empurrão leve: tomba para a face mais próxima ou desce de
  // cima do vizinho. Devolve true quando já está deitado no chão.
  const help = (body, i) => {
    const model = dieModel(dice[i].sides),
      {x, y, z, w} = body.quaternion
    const turn = new Quaternion(x, y, z, w),
      {index, level} = reading(model, turn)
    const high = body.position.z - model.height * scale
    if (level > 0.997 && high < 0.06 * scale) return true
    const direction = model.slots[index].direction.clone().applyQuaternion(turn)
    const pull = 26 * scale * scale
    body.torque.x += direction.y * pull
    body.torque.y -= direction.x * pull
    if (high > 0.12 * scale) {
      let near = null,
        gap = Infinity
      for (const other of bodies) {
        const distance = Math.hypot(other.position.x - body.position.x, other.position.y - body.position.y)
        if (other !== body && other.position.z < body.position.z && distance < gap) ((gap = distance), (near = other))
      }
      if (near && gap < 2.4 * scale) {
        // Junto da parede, foge para o centro em vez de insistir contra ela.
        const dx = body.position.x - near.position.x - body.position.x * 0.12,
          dy = body.position.y - near.position.y - body.position.y * 0.12,
          size = Math.hypot(dx, dy) || 1
        body.force.x += (dx / size) * 30
        body.force.y += (dy / size) * 30
      }
    }
    return false
  }
  const advance = () => {
    world.step(STEP)
    steps++
    const time = steps * STEP
    if (steps % 2 === 0) record()
    if (contact === Infinity && world.contacts.some(({bi, bj}) => bi === floor || bj === floor)) contact = time
    // O atrito cresce com o tempo, para ninguém esperar um dado girando sozinho.
    if (time > 1.2) for (const body of bodies) ((body.angularDamping = 0.45), (body.linearDamping = 0.35))
    let quiet = true
    bodies.forEach((body, i) => {
      const slow = body.velocity.lengthSquared() < 0.05 && body.angularVelocity.lengthSquared() < 0.09
      if (time > 0.8 && body.velocity.lengthSquared() < 6 && !help(body, i)) quiet = false
      if (!slow) quiet = false
    })
    still = quiet ? still + 1 : 0
    return still > 14 || time > LIMIT_SECONDS
  }
  const finish = () => {
    const resting = bodies.map(({position: p, quaternion: q}, i) => {
      const model = dieModel(dice[i].sides),
        quaternion = new Quaternion(q.x, q.y, q.z, q.w)
      const {level} = reading(model, quaternion)
      const [x, y] = insideHexagon(p.x, p.y, model.height * scale * 0.9)
      // Torto, encostado em outro ou em cima dele: a leitura não serve.
      const flat = level > 0.995 && Math.abs(p.z - model.height * scale) < 0.09 * scale
      const inside = Math.hypot(x - p.x, y - p.y) < 0.12
      return {flat, inside}
    })
    return {
      frames,
      hits,
      contact: Math.min(contact, steps * STEP),
      bad: resting.filter(die => !die.flat || !die.inside).length,
    }
  }
  return {advance, finish}
}

// Último recurso: deita e afasta os dados num movimento curto, sem trocar a face de cima.
function settle(result, dice, scale) {
  const last = result.frames.at(-1)
  const targets = dice.map((die, i) => {
    const model = dieModel(die.sides),
      at = i * 7
    return {
      from: new Vector3(last[at], last[at + 1], last[at + 2]),
      turn: new Quaternion(last[at + 3], last[at + 4], last[at + 5], last[at + 6]),
      to: new Vector3(last[at], last[at + 1], model.height * scale),
      radius: model.radius * scale,
      model,
    }
  })
  for (let pass = 0; pass < 200; pass++) {
    let clean = true
    targets.forEach((a, i) => {
      for (const b of targets.slice(i + 1)) {
        const dx = b.to.x - a.to.x + (i + 1) * 1e-4,
          dy = b.to.y - a.to.y,
          gap = Math.hypot(dx, dy) || 1e-3,
          need = (a.radius + b.radius) * 0.96
        if (gap >= need) continue
        clean = false
        const push = (need - gap) / 2 / gap
        a.to.x -= dx * push
        a.to.y -= dy * push
        b.to.x += dx * push
        b.to.y += dy * push
      }
    })
    for (const {to, radius} of targets) [to.x, to.y] = insideHexagon(to.x, to.y, radius * 0.95)
    if (clean) break
  }
  const count = 16
  for (const target of targets) target.end = levelled(target.model, target.turn)
  for (let step = 1; step <= count; step++) {
    const amount = 1 - (1 - step / count) ** 3
    const data = new Float32Array(dice.length * 7)
    targets.forEach(({from, to, turn, end}, i) => {
      const p = from.clone().lerp(to, amount),
        q = turn.clone().slerp(end, amount)
      data.set([p.x, p.y, p.z, q.x, q.y, q.z, q.w], i * 7)
    })
    result.frames.push(data)
  }
  return result
}

/**
 * Trajetória inteira, em fatias: cada `next()` trabalha até `slice` ms e devolve o controle à tela.
 * dice: [{sides, position, quaternion, velocity, spin}]
 */
export function* simulate(dice, {scale, seed = 1, slice = 7, clock = () => performance.now(), budget = 900} = {}) {
  const began = clock()
  let best = null
  for (let round = 0; round < ATTEMPTS; round++) {
    const run = attempt(dice, scale, seed + round * 7919)
    let until = clock() + slice
    while (!run.advance())
      if (clock() > until) {
        yield null
        until = clock() + slice
      }
    const result = run.finish()
    if (!best || result.bad < best.bad) best = result
    if (!best.bad || clock() - began > budget) break
    yield null
  }
  if (best.bad) settle(best, dice, scale)
  return {...best, settled: best.bad > 0}
}

export function simulateNow(dice, options) {
  const run = simulate(dice, {...options, slice: Infinity})
  for (;;) {
    const {done, value} = run.next()
    if (done) return value
  }
}
