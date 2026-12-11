import test from 'node:test'
import assert from 'node:assert/strict'
import {saveSceneNote} from '../src/lib/scene-notes.js'

function fakeClient(rows, {conflictOnce = false} = {}) {
  const calls = []
  return {
    calls,
    from(table) {
      assert.equal(table, 'tabletop_scene_notes')
      return {
        update(patch) {
          return {
            eq(_column, sceneId) {
              const hit = rows.filter(row => row.scene_id === sceneId)
              hit.forEach(row => Object.assign(row, patch))
              calls.push('update')
              const out = Promise.resolve({data: hit.map(row => ({scene_id: row.scene_id})), error: null})
              out.select = () => out
              return out
            },
          }
        },
        insert(row) {
          calls.push('insert')
          if (conflictOnce) {
            conflictOnce = false
            rows.push({...row, body: 'outra aba'})
            return Promise.resolve({error: {code: '23505'}})
          }
          rows.push({...row})
          return Promise.resolve({error: null})
        },
        upsert() {
          throw new Error('upsert reescreve scene_id e o banco recusa')
        },
      }
    },
  }
}

test('nota nova é inserida; nota existente só tem o texto atualizado', async () => {
  const rows = []
  const client = fakeClient(rows)
  assert.equal((await saveSceneNote(client, 's1', 'primeira')).error, null)
  assert.deepEqual(rows, [{scene_id: 's1', body: 'primeira'}])
  assert.equal((await saveSceneNote(client, 's1', 'segunda')).error, null)
  assert.deepEqual(rows, [{scene_id: 's1', body: 'segunda'}])
  assert.deepEqual(client.calls, ['update', 'insert', 'update'])
})

test('se outra aba criou a nota no meio, atualiza em vez de falhar', async () => {
  const rows = []
  const client = fakeClient(rows, {conflictOnce: true})
  assert.equal((await saveSceneNote(client, 's2', 'minha')).error, null)
  assert.deepEqual(rows, [{scene_id: 's2', body: 'minha'}])
})
