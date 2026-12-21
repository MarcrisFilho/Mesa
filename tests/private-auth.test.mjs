import test from 'node:test'
import assert from 'node:assert/strict'
import {
  officialAccounts,
  normalizeUsername,
  validPassword,
  accountMode,
  safeNext,
} from '../supabase/functions/_shared/account.js'
import {createHandler} from '../supabase/functions/private-auth/handler.js'
const env = {
  ALLOWED_ORIGINS: 'https://mesa.example',
  LOGIN_RATE_SECRET: 'test-only-not-a-credential',
  SUPABASE_URL: 'https://auth.example',
  SUPABASE_ANON_KEY: 'test-only',
}
const request = (body, token) =>
  new Request('https://edge.example/private-auth', {
    method: 'POST',
    headers: {Origin: 'https://mesa.example', ...(token ? {Authorization: `Bearer ${token}`} : {})},
    body: JSON.stringify(body),
  })
function fixture({active = true, missing = false, rate = true, authError = false, wrongIdentity = false} = {}) {
  let called = 0,
    updated = 0
  const loginEmails = []
  const admin = {
    rpc: async name =>
      name === 'consume_mesa_login' ? {data: rate} : {data: missing ? [] : [{email: 'private@example.test', active}]},
    auth: {getUser: async () => ({data: {user: {id: 'u'}}})},
    from: () => ({
      select: () => ({
        eq: () => ({single: async () => ({data: {active, username: wrongIdentity ? 'outra.conta' : 'jogador.joao'}})}),
      }),
    }),
  }
  const handler = createHandler({
    env,
    admin,
    authClient: () => ({
      auth: {
        signInWithPassword: async credentials => {
          loginEmails.push(credentials.email)
          called++
          return authError
            ? {error: {}}
            : {data: {user: {id: 'u'}, session: {access_token: 'access', refresh_token: 'refresh'}}}
        },
      },
    }),
    fetcher: async () => {
      updated++
      return new Response('{}', {status: 200})
    },
  })
  return {handler, calls: () => called, updates: () => updated, loginEmails}
}
test('nove contas independentes, nomes e papéis oficiais', () => {
  assert.equal(officialAccounts.length, 9)
  assert.equal(new Set(officialAccounts.map(a => a.username)).size, 9)
  assert.equal(officialAccounts.filter(a => a.role === 'admin').length, 1)
  assert.equal(officialAccounts.filter(a => a.role === 'master').length, 2)
  assert.equal(officialAccounts.filter(a => a.role === 'player').length, 6)
  assert.equal(officialAccounts.find(a => a.username === 'mestre.claude').role, 'master')
  assert.equal(officialAccounts.find(a => a.username === 'jogador.claude').role, 'player')
  for (const a of officialAccounts) assert.match(a.username, /^[a-z][a-z0-9._-]{2,59}$/)
  assert.equal(officialAccounts.find(a => a.username === 'jogador.joao').display_name, 'Jogador João')
  assert.equal(normalizeUsername('  JOGADOR João  '), 'jogador.joao')
})
test('papéis e redirecionamentos não concedem modo mestre', () => {
  assert.equal(accountMode({role: 'player'}), 'jogador')
  assert.equal(accountMode({role: 'admin'}), 'mestre')
  for (const bad of ['//evil.test', '/\\evil.test', 'https://evil.test', '/auth', '/trocar-senha', '/'])
    assert.equal(safeNext(bad, '/app'), '/app')
  assert.equal(safeNext('/convite/abc', '/app'), '/convite/abc')
})
test('política de senha inclui limite de bytes bcrypt', () => {
  assert.equal(validPassword('short'), false)
  assert.equal(validPassword('x'.repeat(12)), true)
  assert.equal(validPassword('á'.repeat(37)), false)
})
test('login entrega apenas tokens de uma sessão Auth válida', async () => {
  const f = fixture()
  const r = await f.handler(request({action: 'login', username: 'Jogador João', password: 'test-input'}))
  assert.equal(r.status, 200)
  assert.deepEqual(await r.json(), {access_token: 'access', refresh_token: 'refresh'})
})
test('inexistente, bloqueada e senha inválida têm mesma resposta', async () => {
  const bodies = []
  for (const settings of [{missing: true}, {active: false}, {authError: true}]) {
    const f = fixture(settings),
      r = await f.handler(request({action: 'login', username: 'jogador.joao', password: 'test-input'}))
    assert.equal(r.status, 401)
    bodies.push(await r.text())
    assert.equal(f.calls(), 1)
  }
  assert.equal(new Set(bodies).size, 1)
})
test('rate limit impede chamada ao Auth', async () => {
  const f = fixture({rate: false})
  assert.equal(
    (await f.handler(request({action: 'login', username: 'jogador.joao', password: 'test-input'}))).status,
    429
  )
  assert.equal(f.calls(), 0)
})
test('troca exige token, conta ativa e senha forte diferente', async () => {
  const f = fixture()
  assert.equal((await f.handler(request({action: 'change-password'}))).status, 401)
  const blocked = fixture({active: false})
  assert.equal(
    (await blocked.handler(request({action: 'change-password', password: 'x'.repeat(12)}, 'token'))).status,
    401
  )
  assert.equal(blocked.updates(), 0)
  assert.equal(
    (
      await f.handler(
        request({action: 'change-password', password: 'x'.repeat(12), current_password: 'x'.repeat(12)}, 'token')
      )
    ).status,
    400
  )
  assert.equal(
    (
      await f.handler(
        request({action: 'change-password', password: 'x'.repeat(12), current_password: 'old-test-input'}, 'token')
      )
    ).status,
    200
  )
  assert.equal(f.updates(), 1)
})
test('backend recusa origem não autorizada e falha fechado sem config', async () => {
  const f = fixture()
  assert.equal(
    (await f.handler(new Request('https://edge.example', {method: 'POST', headers: {Origin: 'https://evil.example'}})))
      .status,
    403
  )
  const handler = createHandler({
    env: {},
    admin: {},
    authClient: () => {
      throw Error()
    },
  })
  assert.equal((await handler(request({}))).status, 503)
})

test('login não aceita e-mail do cliente nem identidade divergente', async () => {
  const valid = fixture()
  const accepted = await valid.handler(
    request({action: 'login', username: 'jogador.joao', email: 'outra@example.test', password: 'test-input'})
  )
  assert.equal(accepted.status, 200)
  assert.deepEqual(valid.loginEmails, ['private@example.test'])
  const f = fixture({wrongIdentity: true})
  const r = await f.handler(
    request({action: 'login', username: 'jogador.joao', email: 'outra@example.test', password: 'test-input'})
  )
  assert.equal(r.status, 401)
})

const adminId = '11111111-1111-1111-1111-111111111111'
const playerId = '22222222-2222-2222-2222-222222222222'
function adminFixture({role = 'admin', active = true, mustChange = false, rate = true, resetError = false} = {}) {
  const resets = [],
    flags = []
  const caller = {active, role, must_change_password: mustChange}
  const admin = {
    rpc: async () => ({data: rate}),
    auth: {
      getUser: async token => (token === 'token' ? {data: {user: {id: adminId}}} : {error: {}, data: {}}),
      admin: {
        updateUserById: async (id, attrs) => {
          resets.push([id, attrs.password])
          return resetError ? {error: {}} : {data: {}}
        },
      },
    },
    from: () => ({
      select: () => ({
        eq: (_col, id) => ({
          single: async () =>
            id === adminId ? {data: caller} : id === playerId ? {data: {user_id: playerId}} : {data: null, error: {}},
        }),
        order: async () => ({data: [{user_id: playerId, username: 'jogador.joao'}]}),
      }),
      update: values => ({
        eq: async (_col, id) => {
          flags.push([id, values.must_change_password])
          return {}
        },
      }),
    }),
  }
  const handler = createHandler({env, admin, authClient: () => ({})})
  return {handler, resets, flags}
}
const strong = 'temporaria-forte-123'
test('admin lista contas e redefine senha exigindo nova troca', async () => {
  const f = adminFixture()
  const list = await f.handler(request({action: 'list-accounts'}, 'token'))
  assert.equal(list.status, 200)
  assert.equal((await list.json()).accounts[0].username, 'jogador.joao')
  const r = await f.handler(request({action: 'admin-reset-password', user_id: playerId, password: strong}, 'token'))
  assert.equal(r.status, 200)
  assert.deepEqual(f.resets, [[playerId, strong]])
  assert.deepEqual(f.flags, [[playerId, true]])
})
test('redefinição recusa quem não é admin, sem token ou com senha temporária pendente', async () => {
  for (const settings of [{role: 'master'}, {role: 'player'}, {active: false}, {mustChange: true}]) {
    const f = adminFixture(settings)
    const r = await f.handler(request({action: 'admin-reset-password', user_id: playerId, password: strong}, 'token'))
    assert.equal(r.status, 403)
    assert.equal((await f.handler(request({action: 'list-accounts'}, 'token'))).status, 403)
    assert.equal(f.resets.length, 0)
  }
  const f = adminFixture()
  assert.equal((await f.handler(request({action: 'list-accounts'}))).status, 401)
  assert.equal((await f.handler(request({action: 'list-accounts'}, 'forjado'))).status, 401)
  assert.equal(f.resets.length, 0)
})
test('redefinição valida alvo, senha e limite', async () => {
  const f = adminFixture()
  const send = body => f.handler(request({action: 'admin-reset-password', ...body}, 'token'))
  assert.equal((await send({user_id: adminId, password: strong})).status, 400)
  assert.equal((await send({user_id: playerId, password: 'curta'})).status, 400)
  assert.equal((await send({user_id: 'nao-uuid', password: strong})).status, 400)
  assert.equal((await send({user_id: '33333333-3333-3333-3333-333333333333', password: strong})).status, 404)
  assert.equal(f.resets.length, 0)
  const limited = adminFixture({rate: false})
  assert.equal(
    (await limited.handler(request({action: 'admin-reset-password', user_id: playerId, password: strong}, 'token')))
      .status,
    429
  )
  const refused = adminFixture({resetError: true})
  assert.equal(
    (await refused.handler(request({action: 'admin-reset-password', user_id: playerId, password: strong}, 'token')))
      .status,
    400
  )
  assert.equal(refused.flags.length, 0)
})
const recoverId = '44444444-4444-4444-4444-444444444444'
function recoverFixture({account = {user_id: recoverId, active: true}, rate = true, loginError = false} = {}) {
  const resets = [],
    flags = [],
    logins = []
  const admin = {
    rpc: async () => ({data: rate}),
    auth: {
      admin: {
        updateUserById: async (id, attrs) => {
          resets.push([id, attrs.password])
          return {data: {user: {id, email: 'private@example.test'}}}
        },
      },
    },
    from: () => ({
      select: () => ({eq: () => ({maybeSingle: async () => ({data: account})})}),
      update: values => ({
        eq: async (_col, id) => {
          flags.push([id, values.must_change_password])
          return {}
        },
      }),
    }),
  }
  const handler = createHandler({
    env,
    admin,
    authClient: () => ({
      auth: {
        signInWithPassword: async credentials => {
          logins.push(credentials)
          return loginError
            ? {error: {}}
            : {data: {user: {id: recoverId}, session: {access_token: 'access', refresh_token: 'refresh'}}}
        },
      },
    }),
  })
  return {handler, resets, flags, logins}
}
test('esqueci a senha entra com senha temporária aleatória e exige troca', async () => {
  const f = recoverFixture()
  const r = await f.handler(request({action: 'recover', username: 'Jogador João'}))
  assert.equal(r.status, 200)
  const body = await r.json()
  assert.equal(body.access_token, 'access')
  assert.equal(body.refresh_token, 'refresh')
  assert.match(body.temporary_password, /^[0-9a-f]{48}$/)
  assert.deepEqual(f.resets, [[recoverId, body.temporary_password]])
  assert.deepEqual(f.flags, [[recoverId, true]])
  assert.deepEqual(f.logins, [{email: 'private@example.test', password: body.temporary_password}])
})
test('esqueci a senha recusa conta inexistente, bloqueada ou nome inválido sem mexer em nada', async () => {
  for (const account of [null, {user_id: recoverId, active: false}]) {
    const f = recoverFixture({account})
    assert.equal((await f.handler(request({action: 'recover', username: 'jogador.joao'}))).status, 404)
    assert.equal(f.resets.length, 0)
  }
  const invalid = recoverFixture()
  assert.equal((await invalid.handler(request({action: 'recover', username: '!!'}))).status, 404)
  assert.equal(invalid.resets.length, 0)
})
test('esqueci a senha respeita limite e falha fechada no login', async () => {
  const limited = recoverFixture({rate: false})
  assert.equal((await limited.handler(request({action: 'recover', username: 'jogador.joao'}))).status, 429)
  assert.equal(limited.resets.length, 0)
  const failing = recoverFixture({loginError: true})
  const r = await failing.handler(request({action: 'recover', username: 'jogador.joao'}))
  assert.equal(r.status, 503)
  assert.equal((await r.text()).includes('access'), false)
})
