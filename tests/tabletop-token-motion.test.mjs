import test from 'node:test'
import assert from 'node:assert/strict'
import {
  isTokenDrag,
  mergeTokenSnapshot,
  persistTokenMove,
  persistTokenTransform,
  tokenGesturePatch,
} from '../src/lib/tabletop-token-motion.js'

const token = {id: 'token', revision: 3, x: 0.2, y: 0.3, size: 1}
const origin = {x: 0.2, y: 0.3},
  destination = {x: 0.7, y: 0.8}
const changed = {message: 'Token revision changed'}
function fake(responses, latest) {
  const calls = []
  return {
    calls,
    client: {
      rpc: async (name, args) => {
        calls.push({name, args})
        return responses.shift()
      },
      from: () => ({select: () => ({eq: () => ({maybeSingle: async () => ({data: latest.shift(), error: null})})})}),
    },
  }
}

test('movimento envia só a posição final e aceita resposta do servidor', async () => {
  const {client, calls} = fake([{data: {...token, revision: 4, x: 0.7, y: 0.8}, error: null}], [])
  const result = await persistTokenMove(client, token, origin, destination, 'command')
  assert.equal(result.conflict, false)
  assert.equal(result.row.x, 0.7)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].args.p_x, 0.7)
})

test('revisão de outra propriedade permite repetir sem perder posição', async () => {
  const latest = {...token, revision: 4, size: 1.4}
  const {client, calls} = fake(
    [
      {data: null, error: changed},
      {data: {...latest, revision: 5, x: 0.7, y: 0.8}, error: null},
    ],
    [latest]
  )
  const result = await persistTokenMove(client, token, origin, destination, 'command')
  assert.equal(result.conflict, false)
  assert.equal(result.row.size, 1.4)
  assert.deepEqual(
    calls.map(call => call.args.p_revision),
    [3, 4]
  )
  assert.equal(calls[0].args.p_command, calls[1].args.p_command)
})

test('movimento concorrente mantém posição remota sem sobrescrever', async () => {
  const latest = {...token, revision: 4, x: 0.4, y: 0.5}
  const {client, calls} = fake([{data: null, error: changed}], [latest])
  const result = await persistTokenMove(client, token, origin, destination, 'command')
  assert.equal(result.conflict, true)
  assert.equal(result.row.x, 0.4)
  assert.equal(calls.length, 1)
})

test('gestos usam cinco pixels de tela e preservam o ponto de pega em diferentes zooms', () => {
  const bounds = {left: 110, top: 50, width: 800, height: 400}
  const start = {mode: 'move', startX: 260, startY: 150, bounds, origin: {x: 0.2, y: 0.3}}
  assert.equal(isTokenDrag(2, 3), false)
  assert.equal(isTokenDrag(3, 4), true)
  assert.deepEqual(tokenGesturePatch(start, 340, 190), {x: 0.30000000000000004, y: 0.4})
  assert.deepEqual(
    tokenGesturePatch({...start, bounds: {...bounds, width: 400, height: 200}}, 300, 170),
    tokenGesturePatch(start, 340, 190)
  )
  assert.deepEqual(tokenGesturePatch(start, 1, 700), {x: 0, y: 1})
})

test('cantos redimensionam na diagonal, com centro fixo e limites, e rotação usa o ângulo real', () => {
  const gesture = {
    origin: {x: 0.5, y: 0.5, size: 1, rotation: 350},
    bounds: {left: 0, top: 0, width: 400, height: 400},
    startX: 215,
    startY: 215,
    mode: 'resize',
    corner: [1, 1],
    zoom: 0.5,
    base: 60,
  }
  assert.equal(tokenGesturePatch(gesture, 222.5, 222.5).size, 1.5)
  assert.equal(tokenGesturePatch({...gesture, zoom: 2}, 245, 245).size, 1.5)
  assert.equal(tokenGesturePatch(gesture, 800, 800).size, 3)
  assert.equal(tokenGesturePatch(gesture, 100, 100).size, 0.4)
  const rotation = {...gesture, mode: 'rotate', startX: 200, startY: 160}
  assert.ok(Math.abs(tokenGesturePatch(rotation, 240, 160).rotation - 35) < 1e-8)
})

test('espelhamento envia apenas o campo alterado e pode ser desfeito sem sobrescrever a posição remota', async () => {
  const latest = {...token, revision: 4, x: 0.9, flipped: true}
  const updated = {...latest, revision: 5, flipped: false}
  const {client, calls} = fake(
    [
      {data: null, error: changed},
      {data: updated, error: null},
    ],
    [latest]
  )
  const response = await persistTokenTransform(client, token, {...token, flipped: true}, {flipped: false})
  assert.deepEqual(response, {row: updated, conflict: false})
  assert.equal(calls[0].name, 'transform_tabletop_token')
  assert.deepEqual(calls[1].args, {p_token: token.id, p_revision: 4, p_size: null, p_rotation: null, p_flipped: false})
})

test('snapshot atrasado não sobrescreve transformação recente nem restaura token removido', () => {
  const prior = [token, {id: 'deleted', revision: 1}]
  const updated = {...token, revision: 4, rotation: 123.4, flipped: true}
  const created = {id: 'created', revision: 1}
  assert.deepEqual(
    mergeTokenSnapshot(
      prior,
      [updated],
      new Map([
        ['deleted', null],
        ['created', created],
      ])
    ),
    [updated, created]
  )
})
