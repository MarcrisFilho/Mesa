import test from 'node:test'
import assert from 'node:assert/strict'
import {captureLocalSql} from '../scripts/lib/action-audit-sql.mjs'

test('edição de título com 16 participantes altera só o encontro e mantém a edição de composição autorizada', async () => {
  const {samples} = await captureLocalSql({phase1: 'after'})
  const title = samples.find(sample => sample.id === 'combat-edit')
  const writes = Object.entries(title.tableDeltas).filter(
    ([, delta]) => delta.n_tup_ins || delta.n_tup_upd || delta.n_tup_del
  )
  assert.deepEqual(
    writes.map(([table, delta]) => [table, delta.n_tup_ins ?? 0, delta.n_tup_upd ?? 0, delta.n_tup_del ?? 0]),
    [['public.campaign_encounters', 0, 1, 0]]
  )
  const noop = samples.find(sample => sample.id === 'combat-edit-noop')
  assert.ok(Object.values(noop.tableDeltas).every(delta => !delta.n_tup_ins && !delta.n_tup_upd && !delta.n_tup_del))
  const composition = samples.find(sample => sample.id === 'combat-edit-composition')
  assert.equal(composition.tableDeltas['public.encounter_participants'].n_tup_ins, 16)
})
