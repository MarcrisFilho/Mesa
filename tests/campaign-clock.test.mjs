import assert from 'node:assert/strict'
import test from 'node:test'
import {
  changeMoment,
  describeMoment,
  localMoment,
  monthWeeks,
  readMoment,
  shiftMoment,
  shiftMonth,
} from '../src/domain/campaign-clock.js'
import {createCampaignClock} from '../src/lib/campaign-clock.js'

test('passar o tempo vira dia, mês e ano, inclusive em ano bissexto e antigo', () => {
  assert.equal(shiftMoment('1998-12-31T23:50:00', {minutes: 10}), '1999-01-01T00:00:00')
  assert.equal(shiftMoment('2000-02-28T12:00:00', {days: 1}), '2000-02-29T12:00:00')
  assert.equal(shiftMoment('1900-02-28T12:00:00', {days: 1}), '1900-03-01T12:00:00')
  assert.equal(shiftMoment('0045-01-01T00:00:00', {minutes: -60}), '0044-12-31T23:00:00')
  assert.equal(shiftMoment('0001-01-01T00:00:00', {days: -1}), '0001-01-01T00:00:00')
  assert.equal(shiftMoment('9999-12-31T23:59:00', {minutes: 1}), '9999-12-31T23:59:00')
})

test('trocar mês ou ano segura o dia no fim do mês e recusa ano inválido', () => {
  assert.equal(changeMoment('2024-01-31T20:00:00', {month: 2}), '2024-02-29T20:00:00')
  assert.equal(changeMoment('2024-02-29T20:00:00', {year: 1998}), '1998-02-28T20:00:00')
  assert.equal(changeMoment('2024-02-29T20:00:00', {year: 0}), '2024-02-29T20:00:00')
  assert.deepEqual(shiftMonth({year: 1998, month: 1}, -1), {year: 1997, month: 12})
  assert.deepEqual(shiftMonth({year: 1, month: 1}, -1), {year: 1, month: 1})
})

test('calendário e textos em português', () => {
  const weeks = monthWeeks({year: 1998, month: 5})
  assert.deepEqual(weeks[0], [null, null, null, null, null, 1, 2])
  assert.equal(weeks.flat().filter(Boolean).length, 31)
  const about = describeMoment('1998-05-12T22:30:00', true)
  assert.equal(about.short, 'ter, 12 mai 1998')
  assert.equal(about.long, 'terça, 12 de maio de 1998')
  assert.equal(about.clock, '~22h30')
  assert.equal(about.clockLong, 'por volta das 22h30')
  assert.equal(about.period.id, 'noite')
  assert.equal(describeMoment('1998-05-12T22:30:00', false).clockLong, '22h30')
  assert.equal(describeMoment('1998-05-12T00:00:00', true).clockLong, 'por volta da meia-noite')
  assert.equal(describeMoment('1998-05-12T00:30:00', true).clockLong, 'por volta das 0h30')
  assert.equal(describeMoment(undefined, true), null)
  assert.equal(readMoment('1998-02-30T10:00:00'), null)
  assert.ok(readMoment(localMoment()))
})

function bench(row) {
  const server = {row, reads: 0, writes: [], fail: null, hold: null}
  const query = {
    select: () => query,
    eq: () => query,
    maybeSingle: async () => {
      server.reads++
      return {data: server.row, error: null}
    },
  }
  const client = {
    from: () => query,
    rpc: async (_name, args) => {
      server.writes.push(args)
      await server.hold
      if (server.fail) return {data: null, error: server.fail}
      if (args.p_revision !== (server.row?.revision ?? 0)) return {data: null, error: {code: '40001', message: 'x'}}
      server.row = {moment: args.p_moment, approximate: args.p_approximate, revision: args.p_revision + 1}
      return {data: server.row, error: null}
    },
  }
  const timers = new Map()
  let serial = 0,
    state
  const store = createCampaignClock({
    client,
    campaignId: 'c',
    onChange: next => (state = next),
    clock: {
      setTimeout: run => (timers.set(++serial, run), serial),
      clearTimeout: id => timers.delete(id),
    },
  })
  return {server, store, timers, state: () => state}
}
const at = hour => ({moment: `1998-05-12T${hour}:00:00`, approximate: true})
const notice = revision => ({new: {campaign_id: 'c', revision}})

test('vários cliques viram uma gravação; o eco da própria gravação não lê de novo', async () => {
  const {server, store, timers, state} = bench(null)
  await store.reload()
  assert.equal(state().value, null)
  store.edit(at('20'))
  store.edit(at('21'))
  store.edit(at('22'))
  assert.equal(timers.size, 1)
  assert.equal(state().value.moment, at('22').moment)
  await store.flush()
  assert.equal(server.writes.length, 1)
  assert.equal(server.writes[0].p_revision, 0)
  assert.equal(state().saving, false)
  store.notify(notice(1))
  assert.equal(server.reads, 1)
  store.notify(notice(2))
  assert.equal(server.reads, 2)
})

test('edição feita durante a gravação sai depois, com a revisão nova, e o aviso não a desfaz', async () => {
  const {server, store, state} = bench({...at('10'), revision: 4})
  await store.reload()
  let release
  server.hold = new Promise(done => (release = done))
  store.edit(at('11'))
  const first = store.flush()
  store.edit(at('12'))
  store.notify(notice(5))
  void store.flush()
  assert.equal(state().value.moment, at('12').moment)
  release()
  await first
  assert.deepEqual(
    server.writes.map(row => [row.p_revision, row.p_moment]),
    [
      [4, at('11').moment],
      [5, at('12').moment],
    ]
  )
  assert.equal(state().value.moment, at('12').moment)
  assert.equal(server.reads, 1)
})

test('conflito mostra a data mais recente e explica; falha não finge que salvou', async () => {
  const {server, store, state} = bench({...at('10'), revision: 1})
  await store.reload()
  server.row = {...at('15'), revision: 3}
  store.edit(at('11'))
  await store.flush()
  assert.equal(state().value.moment, at('15').moment)
  assert.match(state().issue, /outra aba/)
  server.fail = {code: 'x', message: 'sem rede'}
  store.edit(at('18'))
  await store.flush()
  assert.equal(state().value.moment, at('15').moment)
  assert.match(state().issue, /Não salvou/)
})

test('sair da tela grava o que estava pendente', async () => {
  const {server, store} = bench({...at('10'), revision: 1})
  await store.reload()
  store.edit(at('11'))
  store.close()
  await new Promise(done => setTimeout(done, 5))
  assert.equal(server.row.moment, at('11').moment)
})
