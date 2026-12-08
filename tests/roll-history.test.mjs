import test from 'node:test'
import assert from 'node:assert/strict'
import {closeRollHistories, listenRollHistory, revalidateCampaignRollHistory} from '../src/lib/roll-history.js'

const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
const publicAccess = {scope: 'player', userId: 'player', campaignId: 'campaign', master: false}
const masterAccess = {scope: 'master', userId: 'master', campaignId: 'campaign', master: true}
const roll = (id, t, extra = {}) => ({
  id,
  actor_id: 'player',
  command_id: 'command-' + id,
  campaign_id: 'campaign',
  visibility: 'campaign',
  created_at: `2026-11-25T13:00:00.${t}Z`,
  name: id,
  result: {name: id, total: 7},
  ...extra,
})

function fixture() {
  let reads = 0,
    removed = 0,
    rows = []
  const channels = []
  const client = {
    from(table) {
      assert.equal(table, 'dice_rolls')
      const filters = []
      let size
      const query = {
        select() {
          return query
        },
        order() {
          return query
        },
        limit(value) {
          size = value
          return query
        },
        eq(key, value) {
          filters.push(row => row[key] === value)
          return query
        },
        then(resolve) {
          reads++
          return Promise.resolve({
            data: rows.filter(row => filters.every(test => test(row))).slice(0, size),
            error: null,
          }).then(resolve)
        },
      }
      return query
    },
    channel(topic) {
      const channel = {
        topic,
        on(_type, _filter, emit) {
          channel.emit = emit
          return channel
        },
        subscribe(notify) {
          channel.status = notify
          return channel
        },
      }
      channels.push(channel)
      return channel
    },
    removeChannel() {
      removed++
    },
  }
  return {
    client,
    channels,
    setRows(value) {
      rows = value
    },
    get reads() {
      return reads
    },
    get removed() {
      return removed
    },
  }
}

test('painel e ficha usam a mesma inscrição; resultado local e Realtime deduplicam por comando e respeitam a ordem', async () => {
  const f = fixture()
  let panel, sheet
  const a = listenRollHistory(f.client, publicAccess, value => {
    panel = value.rows
  })
  const b = listenRollHistory(f.client, publicAccess, value => {
    sheet = value.rows
  })
  try {
    assert.equal(f.channels.length, 1)
    f.channels[0].status('SUBSCRIBED')
    await a.refresh()
    assert.equal(f.reads, 1)
    const latest = roll('latest', '003542'),
      older = roll('older', '003531')
    a.record(latest)
    f.channels[0].emit({eventType: 'INSERT', new: older})
    f.channels[0].emit({eventType: 'INSERT', new: {...latest, id: 'same-command'}})
    assert.deepEqual(
      panel.map(row => row.id),
      ['same-command', 'older']
    )
    assert.deepEqual(sheet, panel)
    b.release()
    assert.equal(f.removed, 0)
    f.channels[0].emit({eventType: 'INSERT', new: roll('after-close', '004')})
    assert.equal(panel[0].id, 'after-close')
    assert.equal(f.reads, 1)
  } finally {
    a.release()
    b.release()
  }
  assert.equal(f.removed, 1)
})

test('contextos de mestre e jogador isolam resultados secretos e a perda de acesso limpa só o escopo afetado', async () => {
  const f = fixture(),
    secret = roll('secret', '003', {visibility: 'master', actor_id: 'master'})
  f.setRows([secret])
  let master, player
  const m = listenRollHistory(f.client, masterAccess, view => {
    master = view.rows
  })
  const p = listenRollHistory(f.client, publicAccess, view => {
    player = view.rows
  })
  try {
    f.channels.forEach(channel => channel.status('SUBSCRIBED'))
    await Promise.all([m.refresh(), p.refresh()])
    f.channels.forEach(channel => channel.emit({eventType: 'INSERT', new: secret}))
    p.record(secret)
    assert.deepEqual(master, [secret])
    assert.deepEqual(player, [])
    closeRollHistories('master', 'campaign')
    assert.deepEqual(master, [])
    assert.equal(f.removed, 1)
    f.channels[0].emit({eventType: 'INSERT', new: secret})
    assert.deepEqual(master, [])
    f.channels[1].emit({eventType: 'INSERT', new: roll('public', '004')})
    assert.equal(player[0].id, 'public')
  } finally {
    m.release()
    p.release()
  }
})

test('retenção elimina resultados antigos sem recarregar o histórico preenchido; reconexão recupera eventos perdidos', async () => {
  const f = fixture(),
    first = roll('first', '001'),
    next = roll('new', '002'),
    missed = roll('missed', '003')
  f.setRows([first])
  let seen
  const reader = listenRollHistory(f.client, publicAccess, value => {
    seen = value.rows
  })
  try {
    const [channel] = f.channels
    channel.status('SUBSCRIBED')
    await reader.refresh()
    channel.emit({eventType: 'DELETE', old: {id: first.id}})
    channel.emit({eventType: 'INSERT', new: next})
    channel.emit({eventType: 'INSERT', new: first})
    await wait(230)
    assert.deepEqual(seen, [next])
    assert.equal(f.reads, 1)
    f.setRows([missed, next])
    channel.status('SUBSCRIBED')
    await wait(160)
    assert.deepEqual(seen, [missed, next])
    assert.equal(f.reads, 2)
    f.setRows([missed])
    channel.emit({eventType: 'INSERT', new: {id: 'incomplete'}})
    await wait(160)
    assert.deepEqual(seen, [missed])
    assert.equal(f.reads, 3)
  } finally {
    reader.release()
  }
})

test('revalidação de acesso limpa o histórico e descarta eventos até a nova leitura autorizada', async () => {
  const f = fixture(),
    secret = roll('secret', '003', {visibility: 'master', actor_id: 'master'})
  f.setRows([secret])
  let seen
  const reader = listenRollHistory(f.client, masterAccess, view => {
    seen = view.rows
  })
  try {
    const [channel] = f.channels
    channel.status('SUBSCRIBED')
    await reader.refresh()
    assert.deepEqual(seen, [secret])
    f.setRows([])
    revalidateCampaignRollHistory('master', 'campaign')
    channel.emit({eventType: 'INSERT', new: secret})
    assert.deepEqual(seen, [])
    await wait(160)
    assert.equal(f.reads, 2)
    assert.deepEqual(seen, [])
    channel.emit({eventType: 'INSERT', new: roll('public', '004')})
    assert.equal(seen[0].id, 'public')
  } finally {
    reader.release()
  }
})
