import test from 'node:test'
import assert from 'node:assert/strict'
import {createElement} from 'react'
import TestRenderer, {act} from 'react-test-renderer'
import {createServer} from 'vite'
import {createManagedAccountCheck, managedAccountFields} from '../src/lib/managed-account-check.js'

const session = (id, token, expiresAt = Math.floor(Date.now() / 1000) + 3600) => ({
  user: {id},
  access_token: token,
  expires_at: expiresAt,
})
const account = (user_id, extra = {}) => ({
  user_id,
  role: 'player',
  active: true,
  must_change_password: false,
  display_name: 'Jogador',
  ...extra,
})

function fixture() {
  const requests = [],
    results = []
  const client = {
    from(table) {
      assert.equal(table, 'managed_accounts')
      const request = {}
      const query = {
        select(fields) {
          request.fields = fields
          return query
        },
        eq(column, id) {
          assert.equal(column, 'user_id')
          request.id = id
          return query
        },
        abortSignal(signal) {
          request.signal = signal
          return query
        },
        single() {
          requests.push(request)
          return new Promise(resolve => {
            request.resolve = data => resolve({data, error: null})
          })
        },
      }
      return query
    },
  }
  const check = createManagedAccountCheck(client, (id, data, message) => results.push({id, data, message}))
  return {check, requests, results}
}

test('polling, foco e online compartilham a consulta em voo e o próximo evento volta ao servidor', async () => {
  const {check, requests, results} = fixture()
  check.setSession(session('a', 'token-a'))
  const poll = check.verify()
  assert.equal(check.verify(), poll)
  assert.equal(check.verify(), poll)
  assert.equal(requests.length, 1)
  assert.equal(requests[0].fields, managedAccountFields)
  assert.equal(requests[0].fields, 'user_id,role,active,must_change_password,display_name')
  requests[0].resolve(account('a'))
  await poll
  const focus = check.verify()
  assert.equal(requests.length, 2)
  requests[1].resolve(account('a', {active: false}))
  await focus
  assert.equal(results.at(-1).data.active, false)
})

test('troca de conta, renovação de credencial e logout descartam respostas antigas', async () => {
  const {check, requests, results} = fixture()
  check.setSession(session('a', 'token-a'))
  const former = check.verify()
  assert.equal(check.setSession(session('b', 'token-b')), false)
  assert.equal(requests[0].signal.aborted, true)
  const current = check.verify()
  assert.equal(check.setSession(session('b', 'token-b-renovado')), true)
  assert.equal(requests[1].signal.aborted, true)
  const renewed = check.verify()
  requests[0].resolve(account('a'))
  requests[1].resolve(account('b'))
  requests[2].resolve(account('b', {role: 'master'}))
  await Promise.all([former, current, renewed])
  assert.deepEqual(
    results.map(({id, data}) => [id, data.role]),
    [['b', 'master']]
  )
  const last = check.verify()
  check.setSession(null)
  requests[3].resolve(account('b'))
  await last
  await check.verify()
  assert.equal(requests.length, 4)
  assert.equal(results.length, 1)
})

test('verificação após mutação de senha inicia nova consulta mesmo com polling em voo', async () => {
  const {check, requests, results} = fixture()
  check.setSession(session('a', 'token-a'))
  const old = check.verify()
  const fresh = check.verify({fresh: true})
  assert.equal(requests[0].signal.aborted, true)
  assert.equal(check.verify(), fresh)
  requests[0].resolve(account('a', {must_change_password: true}))
  requests[1].resolve(account('a'))
  await Promise.all([old, fresh])
  assert.deepEqual(
    results.map(result => result.data.must_change_password),
    [false]
  )
})

test('sessão expirada não compartilha consulta pendente nem publica autorização', async () => {
  const {check, requests, results} = fixture()
  check.setSession(session('a', 'token-a', 0))
  const first = check.verify()
  const second = check.verify()
  assert.notEqual(first, second)
  assert.equal(requests[0].signal.aborted, true)
  requests[0].resolve(account('a'))
  requests[1].resolve(account('a'))
  await Promise.all([first, second])
  assert.equal(results.length, 1)
  assert.equal(results[0].data, null)
  assert.ok(results[0].message)
})

test('AuthProvider liga polling, foco e reconexão à mesma consulta e descarta conta anterior', async () => {
  const fixtureId = 'mesa-test:account'
  const vite = await createServer({
    server: {middlewareMode: true, hmr: false},
    appType: 'custom',
    envPrefix: 'MESA_TEST_',
    optimizeDeps: {noDiscovery: true, include: []},
    plugins: [
      {
        name: 'mesa-test-account',
        enforce: 'pre',
        resolveId(id) {
          if (id === fixtureId || /(?:^|\/)lib\/supabase(?:\.js)?$/.test(id)) return '\0' + fixtureId
        },
        load(id) {
          if (id !== '\0' + fixtureId) return
          return `
     let current,listener
     export const requests=[]
     export function changeSession(next){current=next;listener?.('SIGNED_IN',next)}
     export const supabase={
      auth:{
       getSession:async()=>({data:{session:current}}),
       onAuthStateChange(callback){listener=callback;return {data:{subscription:{unsubscribe(){listener=null}}}}},
      },
      realtime:{async disconnect(){}},
      from(){return {select(){return this},eq(_column,id){this.id=id;return this},
       abortSignal(signal){this.signal=signal;return this},
       single(){return new Promise(resolve=>requests.push({
        id:this.id,signal:this.signal,reply(data){resolve({data,error:null})},
       }))},
      }},
     }
    `
        },
      },
    ],
  })
  const previousWindow = globalThis.window,
    previousAct = globalThis.IS_REACT_ACT_ENVIRONMENT
  const browser = new EventTarget()
  let intervals = 0
  browser.setInterval = () => {
    intervals++
    return 0
  }
  globalThis.window = browser
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  let renderer
  try {
    const [{AuthProvider, useAuth}, {changeSession, requests}] = await Promise.all([
      vite.ssrLoadModule('/src/context/AuthContext.jsx'),
      vite.ssrLoadModule(fixtureId),
    ])
    changeSession(session('a', 'token-a'))
    let view
    const Child = () => {
      view = useAuth()
      return null
    }
    await act(async () => {
      renderer = TestRenderer.create(createElement(AuthProvider, null, createElement(Child)))
    })
    assert.equal(requests.length, 1)
    await act(async () => {
      requests[0].reply(account('a'))
    })
    assert.equal(view.account.user_id, 'a')
    assert.equal(intervals, 0, 'a conta não deve ser consultada por polling')
    await act(async () => {
      browser.dispatchEvent(new Event('focus'))
      browser.dispatchEvent(new Event('online'))
    })
    assert.equal(requests.length, 2)
    await act(async () => {
      changeSession(session('b', 'token-b'))
    })
    assert.equal(requests.length, 3)
    assert.equal(requests[1].signal.aborted, true)
    await act(async () => {
      requests[1].reply(account('a'))
      requests[2].reply(account('b', {role: 'master'}))
    })
    assert.equal(view.account.user_id, 'b')
    assert.equal(view.account.role, 'master')
    await act(async () => {
      browser.dispatchEvent(new Event('online'))
    })
    assert.equal(requests.length, 4)
    await act(async () => {
      requests[3].reply(account('b', {active: false}))
    })
    assert.equal(view.account.active, false)
  } finally {
    if (renderer)
      await act(async () => {
        renderer.unmount()
      })
    globalThis.window = previousWindow
    globalThis.IS_REACT_ACT_ENVIRONMENT = previousAct
    await vite.close()
  }
})
