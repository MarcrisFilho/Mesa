// Bandeja 3D: câmera fixa de cima, seis dados e o laço de desenho, que só existe enquanto algo se mexe.
import {
  BufferGeometry,
  CanvasTexture,
  Color,
  DirectionalLight,
  EdgesGeometry,
  ExtrudeGeometry,
  Float32BufferAttribute,
  Group,
  HemisphereLight,
  LineBasicMaterial,
  LineLoop,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PCFSoftShadowMap,
  Path,
  PerspectiveCamera,
  Quaternion,
  RingGeometry,
  Scene,
  Shape,
  ShapeGeometry,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
} from 'three'
import {BATCH} from './batch.js'
import {alignment, dieModel, levelled, reading, upright} from './dice-geometry.js'
import {
  APOTHEM,
  diceScale,
  FRAME,
  gathered,
  HOLD_HEIGHT,
  insideHexagon,
  random,
  resting,
  simulate,
} from './dice-physics.js'
import {diceColors} from './dice-colors.js'

const EYE = 25
const RIM = 0.85
const FONT = '"Barlow Condensed", "Arial Narrow", Arial, sans-serif'
const BLEND = 170 // ms para levar o número oficial para a face que vai parar em cima
const LIFT = 230
const MAX_BATCHES = 3
const HARD_HIT = 16 // força da batida que soa no volume cheio
const ease = t => 1 - (1 - Math.min(1, Math.max(0, t))) ** 3
const smooth = t => {
  const x = Math.min(1, Math.max(0, t))
  return x * x * (3 - 2 * x)
}
const hexagon = apothem =>
  Array.from({length: 6}, (_, i) => {
    const radius = apothem / Math.cos(Math.PI / 6)
    return [Math.cos((i * Math.PI) / 3) * radius, Math.sin((i * Math.PI) / 3) * radius]
  })
const outline = (Kind, apothem) => {
  const path = new Kind()
  hexagon(apothem).forEach(([x, y], i) => (i ? path.lineTo(x, y) : path.moveTo(x, y)))
  path.closePath()
  return path
}

// Uma célula por face, com fundo, borda clara e o número na posição do sólido.
function skin(model, colors) {
  const count = model.faces.length,
    cols = Math.ceil(Math.sqrt(count)),
    rows = Math.ceil(count / cols),
    cell = count > 12 ? 170 : 220
  const canvas = document.createElement('canvas')
  canvas.width = cols * cell
  canvas.height = rows * cell
  const pen = canvas.getContext('2d')
  const position = [],
    uv = []
  model.faces.forEach((face, index) => {
    const reach = Math.max(...face.indices.map(i => model.vertices[i].distanceTo(face.center)))
    const up = face.labels[0].up,
      right = up.clone().cross(face.normal)
    const ox = ((index % cols) + 0.5) * cell,
      oy = (Math.floor(index / cols) + 0.5) * cell,
      unit = (cell * 0.485) / reach
    const spot = point => {
      const d = point.clone().sub(face.center)
      return [ox + d.dot(right) * unit, oy - d.dot(up) * unit]
    }
    const corners = face.indices.map(i => spot(model.vertices[i]))
    pen.save()
    pen.beginPath()
    pen.rect(ox - cell / 2, oy - cell / 2, cell, cell)
    pen.clip()
    const wash = pen.createRadialGradient(ox, oy, 0, ox, oy, cell * 0.5)
    wash.addColorStop(0, colors.face)
    wash.addColorStop(0.62, colors.face)
    wash.addColorStop(1, colors.light)
    pen.fillStyle = wash
    pen.fillRect(ox - cell / 2, oy - cell / 2, cell, cell)
    pen.beginPath()
    corners.forEach(([x, y], i) => (i ? pen.lineTo(x, y) : pen.moveTo(x, y)))
    pen.closePath()
    pen.strokeStyle = colors.edge
    pen.globalAlpha = 0.5
    pen.lineWidth = cell * 0.035
    pen.stroke()
    pen.globalAlpha = 1
    for (const label of face.labels) {
      const [x, y] = spot(label.at),
        size = label.size * 2 * unit * model.radius * (label.text.length > 1 ? 0.86 : 1)
      pen.save()
      pen.translate(x, y)
      pen.rotate(Math.atan2(label.up.dot(right), label.up.dot(up)))
      pen.font = `700 ${size}px ${FONT}`
      pen.textAlign = 'center'
      pen.textBaseline = 'alphabetic'
      const box = pen.measureText(label.text)
      const middle = (box.actualBoundingBoxAscent - box.actualBoundingBoxDescent) / 2
      pen.fillStyle = colors.ink
      pen.fillText(label.text, 0, middle)
      if (label.mark) pen.fillRect(-size * 0.2, middle + size * 0.09, size * 0.4, size * 0.075)
      pen.restore()
    }
    pen.restore()
    const put = (point, [x, y]) => {
      position.push(point.x, point.y, point.z)
      uv.push(x / canvas.width, 1 - y / canvas.height)
    }
    face.indices.forEach((from, i) => {
      const next = (i + 1) % face.indices.length
      put(face.center, [ox, oy])
      put(model.vertices[from], corners[i])
      put(model.vertices[face.indices[next]], corners[next])
    })
  })
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(position, 3))
  geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2))
  geometry.computeVertexNormals()
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  texture.anisotropy = 4
  return {geometry, texture, edges: new EdgesGeometry(geometry, 10)}
}

function floorArt() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 768
  const pen = canvas.getContext('2d'),
    c = 384
  const light = pen.createRadialGradient(c, c * 0.9, 20, c, c, 384)
  light.addColorStop(0, '#2b2826')
  light.addColorStop(1, '#141211')
  pen.fillStyle = light
  pen.fillRect(0, 0, 768, 768)
  pen.strokeStyle = '#b6a78b'
  const ring = (radius, width, alpha, dash = []) => {
    pen.globalAlpha = alpha
    pen.lineWidth = width
    pen.setLineDash(dash)
    pen.beginPath()
    pen.arc(c, c, radius, 0, Math.PI * 2)
    pen.stroke()
  }
  ring(205, 1.5, 0.22)
  ring(228, 1, 0.16, [3, 9])
  ring(120, 1, 0.12)
  pen.setLineDash([])
  pen.globalAlpha = 0.18
  for (let i = 0; i < 36; i++) {
    const a = (i * Math.PI) / 18,
      from = i % 3 ? 210 : 205,
      to = i % 3 ? 216 : 222
    pen.beginPath()
    pen.moveTo(c + Math.cos(a) * from, c + Math.sin(a) * from)
    pen.lineTo(c + Math.cos(a) * to, c + Math.sin(a) * to)
    pen.stroke()
  }
  // As três barras da marca MESA.
  pen.globalAlpha = 0.34
  pen.fillStyle = '#8f2929'
  for (let i = -1; i <= 1; i++) {
    pen.beginPath()
    pen.moveTo(c + i * 38 - 22, c + 52)
    pen.lineTo(c + i * 38 - 4, c + 52)
    pen.lineTo(c + i * 38 + 24, c - 52)
    pen.lineTo(c + i * 38 + 6, c - 52)
    pen.fill()
  }
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  return texture
}

function badge(text) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 128
  const pen = canvas.getContext('2d')
  pen.fillStyle = '#fff6ea'
  pen.strokeStyle = '#1a1210'
  pen.lineWidth = 8
  pen.beginPath()
  pen.arc(64, 64, 54, 0, Math.PI * 2)
  pen.fill()
  pen.stroke()
  pen.fillStyle = '#7d1720'
  pen.font = `700 88px ${FONT}`
  pen.textAlign = 'center'
  pen.textBaseline = 'middle'
  pen.fillText(text, 64, 70)
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  return texture
}

/**
 * onHit(força de 0 a 1): um dado bateu na bandeja ou em outro.
 * onLanded(): os dados pararam com as faces oficiais para cima.
 * onProblem(): sem WebGL. onSlow(): aparelho não acompanha.
 */
export function createDiceScene({
  canvas,
  onHit = () => {},
  onLanded = () => {},
  onProblem = () => {},
  onSlow = () => {},
}) {
  const renderer = new WebGLRenderer({canvas, antialias: true, alpha: true, powerPreference: 'low-power'})
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = PCFSoftShadowMap
  const scene = new Scene(),
    camera = new PerspectiveCamera(30, 1, 5, 60)
  camera.position.set(0, 0, EYE)
  scene.add(new HemisphereLight('#fff3e2', '#3b2f2c', 1.9))
  const lamp = new DirectionalLight('#fff0dc', 2.6)
  lamp.position.set(-3.6, 5.2, 13)
  lamp.castShadow = true
  lamp.shadow.mapSize.set(1024, 1024)
  Object.assign(lamp.shadow.camera, {left: -8, right: 8, top: 8, bottom: -8, near: 1, far: 26})
  lamp.shadow.radius = 5
  lamp.shadow.bias = -0.002
  scene.add(lamp)

  const owned = []
  const own = item => {
    owned.push(item)
    return item
  }
  const floorShape = own(new ShapeGeometry(outline(Shape, APOTHEM)))
  const at = floorShape.attributes.position,
    span = APOTHEM * 2.32
  for (let i = 0; i < at.count; i++) floorShape.attributes.uv.setXY(i, at.getX(i) / span + 0.5, at.getY(i) / span + 0.5)
  const floor = new Mesh(floorShape, own(new MeshStandardMaterial({map: own(floorArt()), roughness: 0.95})))
  floor.receiveShadow = true
  scene.add(floor)
  const rim = outline(Shape, APOTHEM + RIM)
  rim.holes.push(outline(Path, APOTHEM + 0.06))
  const wall = new Mesh(
    own(
      new ExtrudeGeometry(rim, {
        depth: 1.25,
        bevelEnabled: true,
        bevelSize: 0.09,
        bevelThickness: 0.12,
        bevelSegments: 2,
      })
    ),
    own(new MeshStandardMaterial({color: '#2d2a28', roughness: 0.62, metalness: 0.25}))
  )
  wall.castShadow = wall.receiveShadow = true
  scene.add(wall)
  const trim = (apothem, z, color, opacity) => {
    const line = new LineLoop(
      own(new BufferGeometry().setFromPoints(hexagon(apothem).map(([x, y]) => new Vector3(x, y, z)))),
      own(new LineBasicMaterial({color, transparent: true, opacity}))
    )
    scene.add(line)
  }
  trim(APOTHEM + 0.07, 1.4, '#b6a78b', 0.75)
  trim(APOTHEM + RIM - 0.02, 1.4, '#b6a78b', 0.28)
  trim(APOTHEM - 0.12, 0.012, '#b6a78b', 0.2)

  let theme = 'neutral'
  const skins = new Map()
  const skinOf = (sides, group) => {
    const key = `${theme}:${sides}:${group === 'damage' ? 'damage' : 'test'}`
    if (!skins.has(key)) skins.set(key, skin(dieModel(sides), diceColors(theme, group)))
    return skins.get(key)
  }
  const pool = new Group()
  scene.add(pool)

  let dice = [], // {id, sides, group, model, mesh, position, quaternion, from, to, ...}
    scale = 1,
    frameId = 0,
    disposed = false,
    held = null,
    cast = null,
    queue = [],
    lastTime = 0,
    slowFrames = 0,
    halfHeight = 6
  const pointer = new Vector3()

  function makeDie({id, sides, group}) {
    const {geometry, texture, edges} = skinOf(sides, group)
    const material = new MeshStandardMaterial({map: texture, roughness: 0.38, metalness: 0.06})
    const line = new LineBasicMaterial({
      color: diceColors(theme, group).edge,
      transparent: true,
      opacity: 0.55,
    })
    const mesh = new Mesh(geometry, material)
    mesh.castShadow = true
    mesh.receiveShadow = true
    const wire = new LineSegments(edges, line)
    wire.scale.setScalar(1.004)
    mesh.add(wire)
    pool.add(mesh)
    return {
      id,
      sides,
      group,
      model: dieModel(sides),
      mesh,
      material,
      line,
      extra: [],
      position: new Vector3(),
      quaternion: new Quaternion(),
    }
  }
  function dropDie(die) {
    pool.remove(die.mesh)
    die.material.dispose()
    die.line.dispose()
    clearMarks(die)
  }
  function clearMarks(die) {
    for (const item of die.extra) {
      pool.remove(item)
      item.material.map?.dispose()
      item.material.dispose()
      item.geometry?.isRingGeometry && item.geometry.dispose()
    }
    die.extra = []
    die.material.color.set('#ffffff')
    die.line.opacity = 0.55
  }
  const place = die => {
    die.mesh.position.copy(die.position)
    die.mesh.quaternion.copy(die.quaternion)
    die.mesh.scale.setScalar(scale)
  }

  // Leva os dados ao repouso. Os novos caem de cima; os outros só se ajeitam.
  function toRest(duration = 260) {
    const spots = resting(dice, scale)
    dice.forEach((die, i) => {
      const fresh = !die.placed
      die.placed = true
      if (fresh) {
        die.position.copy(spots[i].position).setZ(HOLD_HEIGHT + 2)
        die.quaternion
          .copy(spots[i].quaternion)
          .multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0.4, 0).normalize(), 2.2))
      }
      const end = fresh ? spots[i].quaternion : levelled(die.model, die.quaternion)
      die.tween = {
        from: die.position.clone(),
        to: spots[i].position,
        turn: die.quaternion.clone(),
        end: upright(die.model, end, ((i % 3) - 1) * 0.22),
        start: performance.now(),
        duration: fresh ? 300 : duration,
      }
    })
    wake()
  }

  // Troca só a cor: as faces têm o mesmo desenho em todos os temas.
  function paint(next) {
    if (theme === next) return
    theme = next
    for (const die of dice) {
      die.material.map = skinOf(die.sides, die.group).texture
      die.line.color.set(diceColors(theme, die.group).edge)
    }
    wake()
  }

  function setDice(list) {
    if (cast) return
    const next = list.slice(0, BATCH)
    const known = new Map(dice.map(die => [die.id, die]))
    dice = next.map(item => {
      const old = known.get(item.id)
      if (old && old.sides === item.sides && old.group === item.group) {
        known.delete(item.id)
        clearMarks(old)
        old.mesh.visible = true
        return old
      }
      return makeDie(item)
    })
    for (const die of known.values()) dropDie(die)
    scale = diceScale(dice.length)
    delete canvas.dataset.reading
    toRest()
  }

  // Ponteiro em pixels da tela para o plano em que a mão segura os dados.
  function aim(clientX, clientY, height = HOLD_HEIGHT) {
    const box = canvas.getBoundingClientRect(),
      reach = (EYE - height) / EYE
    const x = ((clientX - box.left) / box.width) * 2 - 1,
      y = 1 - ((clientY - box.top) / box.height) * 2
    return [x * halfHeight * (box.width / box.height) * reach, y * halfHeight * reach]
  }
  const perPixel = () => (halfHeight * 2) / canvas.getBoundingClientRect().height

  function pick(clientX, clientY, tolerance = 1.15) {
    const [x, y] = aim(clientX, clientY, 1)
    return dice.some(
      die => Math.hypot(die.position.x - x, die.position.y - y) < Math.max(0.75, die.model.radius * scale * tolerance)
    )
  }

  function grab(clientX, clientY) {
    if (cast || !dice.length) return
    const offsets = gathered(dice.length, scale)
    held = {
      offsets,
      // O conjunto inteiro cabe na borda: encostar na parede não junta um dado dentro do outro.
      margin: Math.min(3.4, Math.max(...offsets.map(offset => Math.hypot(offset.x, offset.y))) + scale),
      spins: dice.map((_, i) => {
        const turn = random(i * 31 + 3)
        return new Vector3(turn() - 0.5, turn() - 0.5, turn() - 0.5).normalize()
      }),
      last: null,
    }
    for (const die of dice) die.tween = null
    drag(clientX, clientY)
  }
  function drag(clientX, clientY) {
    if (!held) return
    const [x, y] = insideHexagon(...aim(clientX, clientY), held.margin)
    pointer.set(x, y, HOLD_HEIGHT)
    held.awake = performance.now()
    wake()
  }
  function letGo() {
    if (!held) return
    held = null
    toRest(320)
  }

  function carry(delta) {
    const follow = 1 - Math.exp(-delta * 16)
    const before = held.last ?? pointer.clone()
    const travel = pointer.clone().sub(before)
    held.last = before.lerp(pointer, follow)
    const speed = Math.min(26, travel.length() / Math.max(delta, 1 / 120) / 9)
    // Agitar gira: o eixo acompanha a direção da mão, com um desvio próprio de cada dado.
    const roll = new Vector3(-travel.y, travel.x, 0)
    if (roll.lengthSq() > 1e-9) roll.normalize()
    let moving = travel.length() > 0.003
    dice.forEach((die, i) => {
      const goal = pointer.clone().add(held.offsets[i])
      const [x, y] = insideHexagon(goal.x, goal.y, die.model.radius * scale * 0.9)
      goal.set(x, y, goal.z)
      if (goal.distanceTo(die.position) > 0.01) moving = true
      die.position.lerp(goal, 1 - Math.exp(-delta * (13 + (i % 4) * 2)))
      const axis = roll.clone().multiplyScalar(1.2).add(held.spins[i]).normalize()
      const turn = (0.5 + speed) * delta
      die.quaternion.premultiply(new Quaternion().setFromAxisAngle(axis, turn)).normalize()
      place(die)
    })
    // Mão parada não precisa de desenho contínuo.
    return moving || performance.now() - held.awake < 400
  }

  const official = new Map()
  let landing,
    settleThen = null
  // As faces do lançamento anterior não podem valer para o próximo: a cena é a mesma e os dados têm o mesmo nome.
  function forget() {
    clearTimeout(landing)
    official.clear()
    queue = []
    settleThen = null
  }

  // impulse: {vx, vy, power} em pixels por segundo. Sem ele, o impulso padrão do botão.
  function launch(impulse, id = 0) {
    if (cast || !dice.length) return
    const chance = random((id || Math.floor(Math.random() * 2 ** 31)) + 1)
    let vx, vy
    if (impulse) {
      vx = impulse.vx * perPixel()
      vy = -impulse.vy * perPixel()
    } else {
      const angle = Math.PI * (0.2 + chance() * 0.6)
      vx = Math.cos(angle) * 15
      vy = Math.sin(angle) * 15
    }
    const speed = Math.hypot(vx, vy),
      cap = 27
    if (speed > cap) ((vx *= cap / speed), (vy *= cap / speed))
    const offsets = gathered(dice.length, scale)
    const lifted = !held
    held = null
    const anchor = lifted ? new Vector3(-vx * 0.12, -vy * 0.12, HOLD_HEIGHT) : null
    const start = dice.map((die, i) => {
      die.tween = null
      const position = lifted ? anchor.clone().add(offsets[i]) : die.position.clone()
      const [x, y] = insideHexagon(position.x, position.y, die.model.radius * scale)
      position.set(x, y, Math.max(HOLD_HEIGHT * 0.9, position.z))
      const quaternion = lifted
        ? die.quaternion
            .clone()
            .premultiply(new Quaternion().setFromAxisAngle(new Vector3(-vy, vx, 0.01).normalize(), 2.4))
        : die.quaternion.clone()
      return {sides: die.sides, position, quaternion}
    })
    const lively = Math.min(1, Math.hypot(vx, vy) / 14)
    cast = {
      start,
      from: dice.map(die => ({position: die.position.clone(), quaternion: die.quaternion.clone()})),
      lift: lifted ? LIFT : 90,
      began: performance.now(),
      sim: simulate(
        start.map(item => ({
          ...item,
          velocity: new Vector3(vx, vy, 2 + 2.4 * lively),
          spin: new Vector3(-vy, vx, 0).multiplyScalar(0.75).add(new Vector3(0, 0, (chance() - 0.5) * 8)),
        })),
        {scale, seed: Math.floor(chance() * 2 ** 31)}
      ),
      path: null,
      time: 0,
      hit: 0,
      swirl: dice.map(() => new Quaternion()),
      axes: dice.map(() => new Vector3(chance() - 0.5, chance() - 0.5, chance() - 0.5).normalize()),
      blend: null,
    }
    slowFrames = 0
    wake()
  }

  /** O resultado oficial chegou. assigned: {id: {value, selected}}; extras: dados que só o resultado tem. */
  function resolve({assigned, extras = [], overflow = [], selection = 'all'}) {
    official.clear()
    for (const [id, die] of Object.entries(assigned)) official.set(id, die)
    queue = []
    for (const die of dice) if (!official.has(die.id)) die.mesh.visible = false
    const waiting = [...overflow, ...extras.map((die, i) => ({...die, id: `extra:${i}`}))]
    for (const die of waiting) official.set(die.id, die)
    // Os do crítico cabem ao lado dos outros; os que passam do limite caem em novos lotes do MESMO lançamento.
    if (waiting.length && dice.length + waiting.length <= BATCH) queue.push({add: true, list: waiting})
    else
      for (let i = 0; i < waiting.length && queue.length < MAX_BATCHES - 1; i += BATCH)
        queue.push({add: false, list: waiting.slice(i, i + BATCH)})
    marks = selection !== 'all'
    if (cast) wake()
  }
  let marks = false

  function fly(now, delta) {
    if (!cast.path) {
      const {done, value} = cast.sim.next()
      if (done) cast.path = value
    }
    const lifting = (now - cast.began) / cast.lift
    if (!cast.path || lifting < 1) {
      // Subida e primeiro giro: a resposta à soltura é imediata, mesmo antes do cálculo terminar.
      const amount = smooth(lifting)
      dice.forEach((die, i) => {
        const {position, quaternion} = cast.start[i],
          from = cast.from[i]
        die.position.lerpVectors(from.position, position, amount)
        die.quaternion.slerpQuaternions(from.quaternion, quaternion, amount)
        if (lifting >= 1) swirl(i, delta)
        die.quaternion.multiply(cast.swirl[i])
        place(die)
      })
      return true
    }
    const {frames, contact} = cast.path
    const known = dice.every(die => !die.mesh.visible || official.has(die.id))
    if (known && official.size && !cast.blend) {
      const last = frames.at(-1)
      cast.blend = {
        start: now,
        from: cast.swirl.map(q => q.clone()),
        to: dice.map((die, i) =>
          die.mesh.visible
            ? alignment(
                die.model,
                new Quaternion(last[i * 7 + 3], last[i * 7 + 4], last[i * 7 + 5], last[i * 7 + 6]),
                official.get(die.id).value
              )
            : new Quaternion()
        ),
      }
    }
    const {hits} = cast.path
    const turned = cast.blend ? (now - cast.blend.start) / BLEND : 0
    const air = Math.max(0, contact - 0.04)
    // Sem resposta, os dados continuam girando no ar: nenhum chega ao chão mostrando um número provisório.
    const paused = turned < 1 && cast.time + delta >= air
    if (!paused) cast.time += Math.min(delta, 0.034)
    while (cast.hit < hits.length && hits[cast.hit].time <= cast.time) onHit(hits[cast.hit++].force / HARD_HIT)
    const exact = Math.min(frames.length - 1, cast.time / FRAME),
      base = Math.floor(exact),
      next = Math.min(frames.length - 1, base + 1),
      part = exact - base
    const a = frames[base],
      b = frames[next]
    dice.forEach((die, i) => {
      const k = i * 7
      if (cast.blend) cast.swirl[i].slerpQuaternions(cast.blend.from[i], cast.blend.to[i], smooth(turned))
      else if (paused) swirl(i, delta)
      die.position.set(a[k], a[k + 1], a[k + 2]).lerp(scratch.set(b[k], b[k + 1], b[k + 2]), part)
      die.quaternion
        .set(a[k + 3], a[k + 4], a[k + 5], a[k + 6])
        .slerp(turnTo.set(b[k + 3], b[k + 4], b[k + 5], b[k + 6]), part)
      die.quaternion.multiply(cast.swirl[i])
      place(die)
    })
    if (exact >= frames.length - 1 && turned >= 1) {
      cast = null
      nextBatch()
      return Boolean(queue.length) || dice.some(die => die.tween)
    }
    return true
  }
  const scratch = new Vector3(),
    turnTo = new Quaternion()
  const swirl = (i, delta) =>
    cast.swirl[i].multiply(new Quaternion().setFromAxisAngle(cast.axes[i], (9 + (i % 3) * 2) * delta)).normalize()

  function nextBatch() {
    const batch = queue.shift()
    if (!batch) {
      finish()
      return
    }
    if (batch.add) {
      const taken = dice
        .filter(die => die.mesh.visible)
        .map(die => ({x: die.position.x, y: die.position.y, r: die.model.radius * scale}))
      const added = batch.list.map((item, order) => {
        const die = makeDie(item)
        die.placed = true
        const spot = freeSpot(taken, die.model.radius * scale)
        taken.push({...spot, r: die.model.radius * scale})
        const turn = random(order * 71 + 5)
        const flat = levelled(
          die.model,
          new Quaternion(turn() - 0.5, turn() - 0.5, turn() - 0.5, turn() - 0.5).normalize()
        )
        const end = flat.clone().multiply(alignment(die.model, flat, item.value))
        const to = new Vector3(spot.x, spot.y, die.model.height * scale)
        die.position.copy(to).setZ(HOLD_HEIGHT + 3)
        die.quaternion.copy(end).multiply(new Quaternion().setFromAxisAngle(new Vector3(0.6, 1, 0.2).normalize(), 3))
        die.tween = {
          from: die.position.clone(),
          to,
          turn: die.quaternion.clone(),
          end,
          start: performance.now() + 120 + order * 110,
          duration: 420,
        }
        place(die)
        return die
      })
      dice = [...dice, ...added]
      settleThen = nextBatch
    } else {
      for (const die of dice) dropDie(die)
      dice = batch.list.map(makeDie)
      scale = diceScale(dice.length)
      resting(dice, scale).forEach((spot, i) => {
        dice[i].placed = true
        dice[i].position.copy(spot.position)
        dice[i].quaternion.copy(spot.quaternion)
      })
      launch(null)
    }
    wake()
  }
  function freeSpot(taken, radius) {
    let best = {x: 0, y: 0},
      room = -Infinity
    for (let x = -5; x <= 5; x += 0.35)
      for (let y = -4.4; y <= 4.4; y += 0.35) {
        const [ix, iy] = insideHexagon(x, y, radius)
        if (Math.hypot(ix - x, iy - y) > 0.01) continue
        const space =
          Math.min(3, ...taken.map(t => Math.hypot(t.x - x, t.y - y) - t.r - radius)) - Math.hypot(x, y) * 0.03
        if (space > room) ((room = space), (best = {x, y}))
      }
    return best
  }

  function finish() {
    const seen = dice.filter(die => die.mesh.visible)
    for (const die of seen) {
      const {value, selected} = official.get(die.id) ?? {}
      const kept = selected !== false
      if (marks && die.group !== 'damage') {
        if (kept) {
          const radius = die.model.radius * scale
          const ring = new Mesh(
            new RingGeometry(radius * 1.12, radius * 1.24, 40),
            new MeshBasicMaterial({color: '#f0d9a4', transparent: true, opacity: 0.95})
          )
          ring.position.set(die.position.x, die.position.y, 0.03)
          pool.add(ring)
          die.extra.push(ring)
        } else {
          die.material.color = new Color('#6b6360')
          die.line.opacity = 0.2
        }
      }
      if (die.sides === 4) {
        const sprite = new Sprite(new SpriteMaterial({map: badge(String(value)), depthTest: false}))
        sprite.scale.setScalar(0.72 * scale)
        sprite.position.set(die.position.x, die.position.y, die.model.height * scale)
        pool.add(sprite)
        die.extra.push(sprite)
      }
    }
    // Leitura da malha como ela ficou desenhada, na ordem dos dados. As bancadas conferem com o valor oficial.
    canvas.dataset.reading = seen
      .map(die => {
        const {value, level} = reading(die.model, die.quaternion)
        return `d${die.sides}=${level > 0.99 ? value : 'torto'}`
      })
      .join(' ')
    renderer.render(scene, camera)
    landing = setTimeout(() => !disposed && onLanded(), 420)
  }

  function glide(now) {
    let busy = false
    for (const die of dice) {
      if (!die.tween) continue
      const {from, to, turn, end, start, duration} = die.tween
      const t = (now - start) / duration
      die.position.lerpVectors(from, to, ease(t))
      die.quaternion.slerpQuaternions(turn, end, smooth(t))
      place(die)
      if (t >= 1) {
        die.tween = null
        if (settleThen) onHit(0.4)
      } else busy = true
    }
    if (!busy && settleThen) {
      const next = settleThen
      settleThen = null
      next()
    }
    return busy
  }

  function tick() {
    frameId = 0
    if (disposed) return
    const now = performance.now(),
      delta = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000))
    if (now - lastTime > 60 && now - lastTime < 400 && ++slowFrames === 40) onSlow()
    lastTime = now
    let busy
    if (cast) busy = fly(now, delta)
    else if (held) busy = carry(delta)
    else busy = glide(now)
    renderer.render(scene, camera)
    canvas.dataset.frames = String(Number(canvas.dataset.frames ?? 0) + 1)
    if (busy && !frameId) frameId = requestAnimationFrame(tick)
  }
  function wake() {
    if (frameId || disposed) return
    lastTime = performance.now() - 16
    frameId = requestAnimationFrame(tick)
  }

  function resize() {
    const {clientWidth: width, clientHeight: height} = canvas
    if (!width || !height) return
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1))
    renderer.setSize(width, height, false)
    camera.aspect = width / height
    const tall = APOTHEM + RIM + 0.35,
      wide = (APOTHEM + RIM) / Math.cos(Math.PI / 6) + 0.3
    halfHeight = Math.max(tall, wide / camera.aspect) * 1.04
    camera.fov = (2 * Math.atan(halfHeight / EYE) * 180) / Math.PI
    camera.updateProjectionMatrix()
    renderer.render(scene, camera)
  }
  const watcher = new ResizeObserver(resize)
  watcher.observe(canvas)
  resize()
  const lost = event => {
    event.preventDefault()
    onProblem()
  }
  canvas.addEventListener('webglcontextlost', lost)

  return {
    paint,
    setDice,
    pick,
    grab,
    drag,
    letGo,
    launch(impulse) {
      forget()
      launch(impulse)
    },
    resolve,
    // Recusado pelo servidor: os dados voltam ao repouso sem mostrar resultado.
    recall() {
      cast = null
      forget()
      toRest(420)
    },
    get flying() {
      return Boolean(cast)
    },
    dispose() {
      if (disposed) return
      disposed = true
      clearTimeout(landing)
      cancelAnimationFrame(frameId)
      watcher.disconnect()
      canvas.removeEventListener('webglcontextlost', lost)
      for (const die of dice) dropDie(die)
      for (const {geometry, texture, edges} of skins.values()) (geometry.dispose(), texture.dispose(), edges.dispose())
      for (const item of owned) item.dispose()
      lamp.shadow.map?.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
    },
  }
}
