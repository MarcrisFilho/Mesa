import test from 'node:test'
import assert from 'node:assert/strict'
import {createSessionSheetWriters} from '../src/lib/session-sheet-writers.js'
import {RevisionConflict} from '../src/lib/character-repository.js'

const row = {id: 'sheet-1', revision: 1, data: {description: 'original'}}
const options = save => ({
  row,
  draft: row.data,
  save,
  prepare: data => ({data}),
  adapt: saved => saved.data,
  delay: 60000,
})
const saved = (prior, payload) => ({...prior, ...payload, revision: prior.revision + 1})
const key = ['content_instances', row.id]
const edit = (writer, description) =>
  writer.edit(draft => {
    draft.description = description
  })

test('fechar e reabrir durante gravação mantém o mesmo rascunho, inclusive com edições rápidas', async () => {
  const session = createSessionSheetWriters()
  const calls = []
  let release
  const gate = new Promise(resolve => {
    release = resolve
  })
  const config = options(async (prior, payload) => {
    calls.push([prior.revision, payload.data.description])
    if (prior.revision === 1) await gate
    return saved(prior, payload)
  })
  const entry = session.acquire('account', key, config)
  const unmount = entry.subscribe(() => {})
  edit(entry.writer, 'primeira edição')
  const writing = entry.writer.pump()
  unmount()
  assert.equal(session.hasPending(), true)
  const reopened = session.acquire('account', key, config)
  assert.equal(reopened.writer, entry.writer)
  assert.equal(reopened.writer.draft.description, 'primeira edição')
  edit(reopened.writer, 'intermediária')
  edit(reopened.writer, 'versão mais recente')
  release()
  await writing
  await reopened.writer.flush()
  assert.deepEqual(calls, [
    [1, 'primeira edição'],
    [2, 'versão mais recente'],
  ])
  assert.equal(reopened.writer.base.data.description, 'versão mais recente')
  assert.equal(session.hasPending(), false)
  session.close('account')
})

test('fila desmontada preserva falha de rede, permite retry e não grava valores idênticos', async () => {
  const session = createSessionSheetWriters()
  let calls = 0
  const {writer, subscribe} = session.acquire(
    'account',
    key,
    options(async (prior, payload) => {
      if (++calls === 1) throw new Error('Sem conexão')
      return saved(prior, payload)
    })
  )
  const unmount = subscribe(() => {})
  edit(writer, 'pendente')
  unmount()
  await assert.rejects(writer.flush(), /Sem conexão/)
  assert.equal(session.failed('account').length, 1)
  session.retry('account')
  await writer.flush()
  edit(writer, 'pendente')
  await writer.flush()
  assert.equal(calls, 2)
  assert.equal(session.failed('account').length, 0)
  session.close('account')
})

test('respostas atrasadas, conflito de revisão e rascunhos nunca cruzam contas ou fichas', async () => {
  const session = createSessionSheetWriters(),
    writes = []
  let release
  const gate = new Promise(resolve => {
    release = resolve
  })
  const alice = session.acquire(
    'alice',
    key,
    options(async (prior, payload) => {
      await gate
      writes.push('alice')
      return saved(prior, payload)
    })
  ).writer
  const another = session.acquire('alice', ['content_instances', 'sheet-2'], options(saved)).writer
  edit(alice, 'rascunho privado')
  const inflight = alice.pump()
  edit(alice, 'jamais reenviar')
  session.close('alice')
  const bob = session.acquire(
    'bob',
    key,
    options(async () => {
      throw new RevisionConflict()
    })
  ).writer
  assert.equal(another.draft.description, 'original')
  assert.equal(bob.draft.description, 'original')
  edit(bob, 'edição concorrente')
  await assert.rejects(bob.flush(), /outra aba/)
  release()
  await inflight
  assert.deepEqual(writes, ['alice'])
  assert.equal(bob.conflict, true)
  assert.equal(bob.draft.description, 'edição concorrente')
  assert.equal(bob.base.revision, 1)
  assert.equal(alice.base.revision, 1)
  session.close('bob')
})
