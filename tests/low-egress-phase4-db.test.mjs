import test from 'node:test'
import assert from 'node:assert/strict'
import {capturePhase4Sql} from '../scripts/lib/phase4-sql.mjs'

test('contextos Edge preservam RLS, revisões, repetição, iniciativa e rollback local', async () => {
  const current = await capturePhase4Sql({verify: true})
  const before = await capturePhase4Sql({before: true})
  assert.deepEqual(current.firstRolls, before.firstRolls)
  const replay = suite => suite.actions.find(row => row.action === 'dice-retry').requests
  assert.equal(replay(current).length, 2)
  assert.ok(replay(current)[1].out < replay(before)[1].out)
  const start = suite => suite.samples.find(row => row.id === 'start_encounter_v2')
  assert.equal(start(current).publishedRowChanges, start(before).publishedRowChanges)
  assert.ok(start(current).scans < start(before).scans)
})
