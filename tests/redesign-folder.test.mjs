import assert from 'node:assert/strict'
import {readFile, stat} from 'node:fs/promises'
import test from 'node:test'
import {
  CLIP_END,
  CLIP_START,
  MAX_DPR,
  MAX_TILT,
  OPEN_MS,
  canUse3D,
  clipTime,
  stepFolder,
  stepTilt,
} from '../src/components/folder3d/folder-motion.js'
import {
  affinityLabel,
  groupsOf,
  initialsOf,
  recallVisit,
  rememberVisit,
  shelve,
} from '../src/components/library/shelf-state.js'

const file = path => new URL('../' + path, import.meta.url)
const run = (state, frames, ms = 16) => {
  let value = state
  for (let n = 0; n < frames; n++) value = stepFolder(value, ms)
  return value
}

test('a pasta abre e fecha em 600 ms e para de pedir quadros', () => {
  const half = stepFolder({progress: 0, open: true, swap: false}, OPEN_MS / 2)
  assert.equal(half.progress, 0.5)
  assert.equal(half.moving, true)
  const done = stepFolder(half, OPEN_MS / 2)
  assert.deepEqual([done.progress, done.moving], [1, false])
  assert.equal(stepFolder({...done, open: false}, OPEN_MS).progress, 0)
  assert.equal(clipTime(0), CLIP_START)
  assert.equal(clipTime(2), CLIP_END)
})

test('inverter no meio parte da posição atual e trocar de personagem passa pela pasta fechada', () => {
  const half = run({progress: 0, open: true, swap: false}, 10)
  const back = stepFolder({...half, open: false}, 16)
  assert.ok(back.progress < half.progress && back.progress > 0)
  let state = {progress: 1, open: true, swap: true},
    lowest = 1
  for (let n = 0; n < 200 && (n === 0 || state.moving); n++) {
    state = stepFolder(state, 16)
    lowest = Math.min(lowest, state.progress)
  }
  assert.equal(lowest, 0)
  assert.deepEqual([state.progress, state.swap, state.moving], [1, false, false])
})

test('inclinação nunca passa de 3 graus e a resolução é limitada', () => {
  let tilt = 0
  for (let n = 0; n < 60; n++) tilt = stepTilt(tilt, 9, 16)
  assert.equal(tilt, MAX_TILT)
  assert.ok(MAX_TILT <= (3 * Math.PI) / 180 && MAX_DPR <= 1.5)
})

test('3D fica de fora com movimento reduzido, economia de dados, aparelho fraco ou sem WebGL2', () => {
  const device = (patch = {}, reduce = false) => ({
    matchMedia: () => ({matches: reduce}),
    navigator: {deviceMemory: 8, hardwareConcurrency: 8},
    WebGL2RenderingContext: class {},
    ...patch,
  })
  assert.equal(canUse3D(device()), true)
  assert.equal(canUse3D(device({}, true)), false)
  assert.equal(canUse3D(device({navigator: {connection: {saveData: true}}})), false)
  assert.equal(canUse3D(device({navigator: {deviceMemory: 2}})), false)
  assert.equal(canUse3D(device({WebGL2RenderingContext: undefined})), false)
})

test('coleção filtra sem acento, ordena sem alterar a lista e separa a lembrança por conta', () => {
  const rows = [
    {id: 1, name: 'Íris', class_id: 'ocultista', nex: 10},
    {id: 2, name: 'Bruno', class_id: 'combatente', nex: 40},
    {id: 3, name: 'Ana', class_id: null, nex: null},
  ]
  assert.deepEqual(
    shelve(rows, {search: 'iris'}).map(r => r.id),
    [1]
  )
  assert.deepEqual(
    shelve(rows, {group: 'none'}).map(r => r.id),
    [3]
  )
  assert.deepEqual(
    shelve(rows, {order: 'name'}).map(r => r.id),
    [3, 2, 1]
  )
  assert.deepEqual(
    shelve(rows, {order: 'nex'}).map(r => r.id),
    [2, 1, 3]
  )
  assert.deepEqual(
    rows.map(r => r.id),
    [1, 2, 3]
  )
  assert.deepEqual(groupsOf(rows), ['combatente', 'ocultista', 'none'])
  rememberVisit('conta-a', {search: 'iris', scroll: 300})
  assert.equal(recallVisit('conta-a').scroll, 300)
  assert.equal(recallVisit('conta-b').search, '')
})

test('a página inicial não importa o motor 3D nem a demonstração', async () => {
  for (const path of [
    'src/pages/LandingPage.jsx',
    'src/pages/AuthPage.jsx',
    'src/components/DemoLink.jsx',
    'src/components/folder3d/FolderStage.jsx',
    'src/components/library/CharacterShelf.jsx',
  ]) {
    const code = await readFile(file(path), 'utf8')
    assert.doesNotMatch(code, /^import .*(three|folder-scene|\/demo\/)/m, path)
  }
})

test('arquivos da pasta cabem no orçamento', async () => {
  const limits = {
    'mesa-pasta-v1.glb': 520_000,
    'pasta-fechada-v1.webp': 90_000,
    'pasta-aberta-v1.webp': 90_000,
    'pasta-mini-v1.webp': 8_000,
    'pasta-capa-v4.webp': 60_000,
    'cena-tabletop-v1.webp': 100_000,
    'cena-ficha-v1.webp': 100_000,
    'cena-mural-v1.webp': 100_000,
  }
  for (const [name, limit] of Object.entries(limits))
    assert.ok((await stat(file('public/assets/pasta/' + name))).size <= limit, name)
})

test('capa da pasta: iniciais e afinidade só quando registrada', () => {
  assert.equal(initialsOf('Helena Veríssimo'), 'HV')
  assert.equal(initialsOf('Sr. Veríssimo'), 'SV')
  assert.equal(initialsOf('Agente 05'), 'A')
  assert.equal(initialsOf('  '), '?')
  assert.equal(affinityLabel({affinity: 'energia'}).label, 'Energia')
  assert.equal(affinityLabel({affinity: null}), null)
  assert.equal(affinityLabel({}), null)
})
