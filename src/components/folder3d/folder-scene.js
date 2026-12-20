/*
 * Cena da pasta em Three.js puro. Este módulo só entra por import() dinâmico.
 * Desenha sob demanda: sem animação em curso, nenhum quadro é pedido.
 */
import {
  AgXToneMapping,
  AnimationMixer,
  CanvasTexture,
  Color,
  DirectionalLight,
  Group,
  HemisphereLight,
  Mesh,
  OrthographicCamera,
  PCFShadowMap,
  Scene,
  SRGBColorSpace,
  WebGLRenderer,
} from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {MAX_DPR, MAX_TILT, clipTime, smooth, stepFolder, stepTilt} from './folder-motion.js'

const MODEL = '/assets/pasta/mesa-pasta-v1.glb'
// Câmera medida sobre os pôsteres do kit: a troca imagem → 3D não salta.
const AZIMUTH = (33.3 * Math.PI) / 180
const ELEVATION = (61 * Math.PI) / 180
const CLOSED = {half: 2.639, x: 0, z: 0}
const OPENED = {half: 3.797, x: -1.387, z: 0}
const INK = '#26221c'

let current = null

export async function createFolderScene(canvas, {label, open, onReady, onLost}) {
  // Uma prévia 3D por vez: a anterior volta para a imagem.
  current?.yield()
  let disposed = false
  let frame = 0
  let last = 0
  let state = {progress: open ? 1 : 0, open, swap: false, moving: false}
  const tilt = {x: 0, z: 0, toX: 0, toZ: 0}

  const renderer = new WebGLRenderer({canvas, alpha: true, antialias: true, powerPreference: 'low-power'})
  renderer.outputColorSpace = SRGBColorSpace
  // Mesma curva de cor dos pôsteres do kit.
  renderer.toneMapping = AgXToneMapping
  renderer.toneMappingExposure = 1
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = PCFShadowMap
  const scene = new Scene()
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 40)
  const rig = new Group()
  scene.add(rig)
  scene.add(new HemisphereLight(new Color('#ffffff'), new Color('#6b5f52'), 3.4))
  const key = new DirectionalLight(new Color('#fff3ee'), 2.6)
  key.position.set(-3.2, 8, 2.2)
  key.castShadow = true
  key.shadow.mapSize.set(1024, 1024)
  key.shadow.radius = 5
  key.shadow.normalBias = 0.03
  Object.assign(key.shadow.camera, {left: -5, right: 3, top: 4, bottom: -4, near: 1, far: 18})
  scene.add(key)

  let mixer = null
  let action = null
  let gltf = null
  const papers = {}
  const textures = []

  const self = {
    setLabel(next) {
      if (!disposed && mixer) {
        paintCover(papers.cover, next)
        paintSheet(papers.sheet, next)
        request()
      }
      label = next
    },
    // Outro personagem: o nome troca na hora e a pasta refaz a abertura.
    swap(next, nextOpen) {
      self.setLabel(next)
      state = {...state, open: nextOpen, swap: state.progress > 0.02}
      request()
    },
    setOpen(value) {
      state = {...state, open: value, swap: false}
      request()
    },
    setPointer(x, y) {
      tilt.toZ = -x * MAX_TILT
      tilt.toX = y * MAX_TILT
      request()
    },
    resize() {
      const size = Math.max(1, Math.round(canvas.clientWidth))
      renderer.setPixelRatio(Math.min(globalThis.devicePixelRatio || 1, MAX_DPR))
      renderer.setSize(size, size, false)
      request()
    },
    info: () => ({...renderer.info.memory, calls: renderer.info.render.calls, frames: renderer.info.render.frame}),
    yield() {
      self.dispose()
      onLost?.()
    },
    dispose() {
      if (disposed) return
      disposed = true
      if (current === self) current = null
      cancelAnimationFrame(frame)
      canvas.removeEventListener('webglcontextlost', lost)
      mixer?.stopAllAction()
      gltf?.scene.traverse(node => {
        if (!(node instanceof Mesh)) return
        node.geometry.dispose()
        node.material.map?.dispose()
        node.material.dispose()
      })
      textures.forEach(texture => texture.dispose())
      key.shadow.map?.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
    },
  }
  current = self

  function lost(event) {
    event.preventDefault()
    self.yield()
  }
  canvas.addEventListener('webglcontextlost', lost)

  function request() {
    if (!frame && !disposed && mixer) frame = requestAnimationFrame(draw)
  }
  function draw(now) {
    frame = 0
    const elapsed = last ? Math.min(48, now - last) : 16
    state = {...state, ...stepFolder(state, elapsed)}
    tilt.x = stepTilt(tilt.x, tilt.toX, elapsed)
    tilt.z = stepTilt(tilt.z, tilt.toZ, elapsed)
    place()
    renderer.render(scene, camera)
    const moving = state.moving || tilt.x !== tilt.toX || tilt.z !== tilt.toZ
    last = moving ? now : 0
    if (moving) request()
  }
  function place() {
    action.time = clipTime(state.progress)
    mixer.update(0)
    const k = smooth(state.progress)
    const half = CLOSED.half + (OPENED.half - CLOSED.half) * k
    const x = CLOSED.x + (OPENED.x - CLOSED.x) * k
    camera.left = camera.bottom = -half
    camera.right = camera.top = half
    camera.position.set(
      x + 12 * Math.cos(ELEVATION) * Math.sin(AZIMUTH),
      0.12 + 12 * Math.sin(ELEVATION),
      12 * Math.cos(ELEVATION) * Math.cos(AZIMUTH)
    )
    camera.lookAt(x, 0.12, 0)
    camera.updateProjectionMatrix()
    rig.rotation.set(tilt.x, 0, tilt.z)
  }

  try {
    const [loaded] = await Promise.all([
      new GLTFLoader().loadAsync(MODEL),
      document.fonts?.load("600 48px 'IBM Plex Mono'").catch(() => {}),
    ])
    gltf = loaded
    if (disposed) {
      gltf.scene.traverse(node => {
        node.geometry?.dispose()
        node.material?.map?.dispose()
        node.material?.dispose()
      })
      return self
    }
    gltf.scene.traverse(node => {
      if (!(node instanceof Mesh)) return
      node.castShadow = node.receiveShadow = true
      const {material} = node
      if (material.map) material.map.anisotropy = 4
      // Sem mapa de ambiente, metal puro ficaria preto: aço fosco sob luz de estúdio.
      if (material.name === 'Steel') {
        material.metalness = 0.1
        material.roughness = 0.4
        material.color.set('#d9d4c8')
      }
      if (material.name === 'Red') material.color.set('#8a1f1a')
      if (material.name === 'cover' || material.name === 'sheet') papers[material.name] ??= paperCanvas(material)
    })
    textures.push(...Object.values(papers).map(paper => paper.texture))
    rig.add(gltf.scene)
    mixer = new AnimationMixer(gltf.scene)
    action = mixer.clipAction(gltf.animations.find(clip => clip.name === 'OpenFolder') ?? gltf.animations[0])
    // O tempo do clipe é nosso: a ação fica pausada e só recebe a posição de cada quadro.
    action.play()
    action.paused = true
    paintCover(papers.cover, label)
    paintSheet(papers.sheet, label)
    self.resize()
    place()
    renderer.render(scene, camera)
    // Só troca o pôster depois de um quadro válido na tela.
    if (!renderer.getContext().isContextLost()) onReady?.()
    request()
  } catch (error) {
    self.dispose()
    throw error
  }
  return self
}

/* Cópia local da textura: cada cena pinta a sua, nada é compartilhado entre personagens. */
function paperCanvas(material) {
  const original = material.map
  const {width, height} = original.image
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  texture.flipY = original.flipY
  texture.anisotropy = 4
  texture.channel = original.channel
  material.map = texture
  original.dispose()
  return {canvas, texture, image: original.image}
}
function blank({canvas, image}) {
  const context = canvas.getContext('2d')
  context.drawImage(image, 0, 0)
  context.fillStyle = INK
  context.textBaseline = 'alphabetic'
  return context
}
function fitText(context, text, x, y, width, size, weight = 600) {
  let px = size
  do {
    context.font = `${weight} ${px}px 'IBM Plex Mono', monospace`
    px -= 2
  } while (context.measureText(text).width > width && px > 20)
  let shown = text
  while (shown.length > 1 && context.measureText(shown).width > width) shown = `${shown.slice(0, -2).trimEnd()}…`
  context.fillText(shown, x, y)
}
function paintCover(paper, label) {
  if (!paper) return
  const context = blank(paper)
  if (label?.name) fitText(context, label.name, 138, 634, 680, 60)
  paper.texture.needsUpdate = true
}
function paintSheet(paper, label) {
  if (!paper) return
  const context = blank(paper)
  if (label?.name) fitText(context, label.name, 412, 340, 470, 38)
  if (label?.role) fitText(context, label.role, 412, 456, 470, 32, 500)
  paper.texture.needsUpdate = true
}
