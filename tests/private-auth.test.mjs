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
