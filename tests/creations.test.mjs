import test from 'node:test'
import assert from 'node:assert/strict'
import {
  blankCreation,
  checkCreation,
  copyCreation,
  parseDice,
  diceText,
  newEffect,
  TYPES,
} from '../src/domain/creations.js'
import {validateDocument} from '../src/domain/contracts.js'
import {creationRepository, CreationConflict} from '../src/lib/creation-repository.js'
for (const type of Object.keys(TYPES))
  test(`${type}: manual document validates`, () => {
    const d = blankCreation(type)
    d.name = 'Criação de teste'
    assert.equal(checkCreation(d), d)
    assert.ok(validateDocument('creation', d))
  })
test('Structured dice reject malformed and non-finite expressions', () => {
  assert.deepEqual(parseDice('2d10+3'), [{count: 2, sides: 10, modifier: 3}])
  assert.equal(diceText(parseDice('2d10+3')), '2d10+3')
  for (const input of ['0d6', '2d1', '101d20', '2d0', '2d20+Infinity', '2d20;alert(1)'])
    assert.throws(() => parseDice(input))
})
test('Elements, effects and duplicate preserve contract and independence', () => {
  const d = blankCreation('weapon')
  d.name = 'Teste'
  d.element = 'sangue'
  d.secondary_elements = ['morte', 'energia']
  d.mechanics.damage = parseDice('2d10+3')
  d.effects = [newEffect(d)]
  assert.ok(validateDocument('creation', d))
  const copy = copyCreation(d)
  copy.mechanics.damage[0].count = 1
  assert.equal(d.mechanics.damage[0].count, 2)
  assert.notEqual(copy.name, d.name)
})
test('Revision guarded edits, reload, shares and copied snapshots through repository adapter', async () => {
  let item = {id: 'a', revision: 1, document: {name: 'Original'}},
    share = {id: 's', status: 'pending', snapshot: {name: 'Original'}},
    rows = [item],
    offers = []
  const client = {
    from(table) {
      let action = 'select',
        payload,
        filters = []
      const q = {
        select() {
          return q
        },
        insert(v) {
          action = 'insert'
          payload = v
          return q
        },
        update(v) {
          action = 'update'
          payload = v
          return q
        },
        delete() {
          action = 'delete'
          return q
        },
        eq(k, v) {
          filters.push([k, v])
          return q
        },
        order() {
          return q
        },
        single() {
          return q.then(x => x)
        },
        maybeSingle() {
          return q.then(x => x)
        },
        then(resolve) {
          let data = null
          if (table === 'creations') {
            if (action === 'insert') {
              data = {id: 'b', revision: 1, document: structuredClone(payload.document)}
              rows.push(data)
            } else {
              data = rows.find(r => filters.every(([k, v]) => r[k] === v)) ?? null
              if (action === 'update' && data) {
                data = {...data, ...payload, revision: data.revision + 1}
                rows[rows.findIndex(x => x.id === data.id)] = data
              }
            }
          } else if (table === 'creation_shares') {
            if (action === 'insert') {
              data = {...share, ...payload}
              offers.push(data)
            } else if (action === 'update' && filters.every(([k, v]) => share[k] === v)) {
              share = {...share, ...payload}
              data = share
            }
          }
          return Promise.resolve(resolve({data, error: null}))
        },
      }
      return q
    },
  }
  const repo = creationRepository(client),
    original = await repo.load('a')
  assert.equal(original.document.name, 'Original')
  const saved = await repo.save(original, {name: 'Changed'}, 'private')
  assert.equal(saved.revision, 2)
  await assert.rejects(repo.save(original, {name: 'Stale'}, 'private'), CreationConflict)
  assert.equal((await repo.load('a')).document.name, 'Changed')
  const created = await repo.create({document: {name: 'Copy'}})
  assert.equal(created.document.name, 'Copy')
  await repo.offer('a', 'campaign')
  assert.equal(offers.length, 1)
  await repo.decision(share, 'approved')
  assert.equal(share.status, 'approved')
})
