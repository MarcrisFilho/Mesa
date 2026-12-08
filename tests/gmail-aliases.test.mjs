import test from 'node:test'
import assert from 'node:assert/strict'
import {aliasPlan, gmailBase, inspectSnapshot} from '../scripts/lib/gmail-aliases.mjs'
import {runAccounts} from '../scripts/lib/managed-provisioning.mjs'
import {backendKeys, apiKeyFetch} from '../supabase/functions/_shared/keys.js'
// Endereços fictícios usados SOMENTE em testes com respostas simuladas, sem rede.
const base = 'conta.teste@gmail.com'
const plan = aliasPlan(base)
const password = 'fixture-only-' + 'x'.repeat(18)
function fixture({normalize = false, wrongLogin = false} = {}) {
  const users = [],
    managed = []
  let creates = 0,
    signouts = 0,
    prompts = 0
  const admin = {
    from: () => ({
      select: async () => ({data: managed.map(a => ({...a}))}),
      insert: async row => {
        managed.push({...row})
        return {error: null}
      },
    }),
    auth: {
      admin: {
        listUsers: async () => ({data: {users: users.map(u => ({...u}))}}),
        createUser: async attrs => {
          creates++
          const user = {
            id: `local-fixture-${creates}`,
            email: normalize ? attrs.email.split('+')[0] + '@gmail.com' : attrs.email,
            app_metadata: attrs.app_metadata,
          }
          users.push(user)
          return {data: {user}}
        },
        getUserById: async id => ({data: {user: users.find(u => u.id === id)}}),
      },
    },
  }
  const authClient = () => {
    let user
    return {
      auth: {
        signInWithPassword: async ({email}) => {
          user = users.find(u => u.email === email)
          return {
            data: {
              user: wrongLogin ? {...user, id: 'unexpected-fixture-id'} : user,
              session: {access_token: 'fixture-token'},
            },
          }
        },
        getUser: async () => ({data: {user}}),
        signOut: async options => {
          assert.equal(options.scope, 'local')
          signouts++
          return {error: null}
        },
      },
    }
  }
  return {
    admin,
    authClient,
    users,
    managed,
    prompt: async () => {
      prompts++
      return password
    },
    report: () => {},
    stats: () => ({creates, signouts, prompts}),
  }
}
test('Gmail preserva pontos e gera aliases + únicos para as nove contas', () => {
  assert.equal(gmailBase(' CONTA.Teste@GMAIL.COM '), base)
  assert.equal(plan[0].email, 'conta.teste+mesa-mestre-marcris@gmail.com')
  assert.equal(plan[4].email, 'conta.teste+mesa-jogador-joao@gmail.com')
  assert.equal(new Set(plan.map(a => a.email)).size, 9)
  assert.equal(plan[7].email, 'conta.teste+mesa-mestre-claude@gmail.com')
  assert.equal(plan[4].display_name, 'Jogador João')
})
test('Gmail inválido ou já marcado é recusado sem correção silenciosa', () => {
  for (const value of [
    null,
    '',
    'a@outlook.com',
    'a@googlemail.com',
    'a@gmail.com.evil',
    'a+tag@gmail.com',
    '.teste@gmail.com',
    'teste.@gmail.com',
    'duplo..ponto@gmail.com',
    'a b@gmail.com',
    'Nome <conta@gmail.com>',
    'a@@gmail.com',
    'joão@gmail.com',
  ])
    assert.throws(() => gmailBase(value), /GMAIL_BASE_INVALID/)
  assert.throws(() => aliasPlan('a'.repeat(64) + '@gmail.com'), /ALIAS_PLAN_INVALID/)
})
test('validação somente leitura não cria contas nem pede senhas', async () => {
  const f = fixture()
  assert.equal(await runAccounts({...f, plan}), false)
  assert.deepEqual(f.stats(), {creates: 0, signouts: 0, prompts: 0})
})
test('provisionamento confere nove UUIDs, troca obrigatória e reexecução sem sobrescrita', async () => {
  const f = fixture()
  assert.equal(await runAccounts({...f, plan, apply: true, checkLogins: true}), true)
  assert.equal(new Set(f.users.map(u => u.id)).size, 9)
  assert.ok(f.managed.every(a => a.must_change_password === true))
  f.managed[0].must_change_password = false
  const before = structuredClone(f.managed)
  assert.equal(await runAccounts({...f, plan, apply: true, checkLogins: true}), true)
  assert.deepEqual(f.managed, before)
  assert.equal(f.stats().creates, 9)
  assert.equal(f.stats().signouts, 18)
})
test('provisionamento acrescenta só as contas novas sem pedir senha das existentes', async () => {
  const f = fixture()
  const firstSeven = plan.slice(0, 7)
  assert.equal(await runAccounts({...f, plan: firstSeven, apply: true}), true)
  assert.deepEqual(f.stats(), {creates: 7, signouts: 7, prompts: 14})
  const before = structuredClone(f.managed)
  assert.equal(await runAccounts({...f, plan, apply: true}), true)
  // Duas contas novas: duas senhas temporárias com confirmação e um login conferido cada.
  assert.deepEqual(f.stats(), {creates: 9, signouts: 9, prompts: 18})
  assert.deepEqual(f.managed.slice(0, 7), before)
  assert.deepEqual(
    f.managed.slice(7).map(a => [a.username, a.role, a.must_change_password]),
    [
      ['mestre.claude', 'master', true],
      ['jogador.claude', 'player', true],
    ]
  )
})
test('normalização inesperada interrompe na primeira criação, sem vínculo errado', async () => {
  const f = fixture({normalize: true})
  await assert.rejects(runAccounts({...f, plan, apply: true, checkLogins: true}), /IDENTITY_CONFLICT/)
  assert.equal(f.stats().creates, 1)
  assert.equal(f.managed.length, 0)
})
test('login devolvendo outro UUID interrompe provisionamento e encerra sessão local', async () => {
  const f = fixture({wrongLogin: true})
  await assert.rejects(runAccounts({...f, plan, apply: true, checkLogins: true}), /LOGIN_IDENTITY_CONFLICT/)
  assert.equal(f.stats().creates, 1)
  assert.equal(f.stats().signouts, 1)
})
test('conflito preexistente é detectado antes de qualquer criação', async () => {
  const f = fixture()
  f.users.push({id: 'foreign-fixture', email: plan[6].email, app_metadata: {mesa_username: 'outra.conta'}})
  await assert.rejects(runAccounts({...f, plan, apply: true, checkLogins: true}), /IDENTITY_CONFLICT/)
  assert.equal(f.stats().creates, 0)
  const duplicate = [
    {id: 'same-id', email: plan[0].email, app_metadata: {mesa_username: plan[0].username}},
    {id: 'same-id', email: plan[1].email, app_metadata: {mesa_username: plan[1].username}},
  ]
  assert.throws(() => inspectSnapshot(plan, duplicate, []), /IDENTITY_CONFLICT/)
})
test('falha parcial Auth sem vínculo é recuperada sem redefinir conta ou senha', async () => {
  const f = fixture()
  f.users.push({id: 'prior-fixture', email: plan[0].email, app_metadata: {mesa_username: plan[0].username}})
  assert.equal(await runAccounts({...f, plan, apply: true, checkLogins: true}), true)
  assert.equal(f.managed[0].user_id, 'prior-fixture')
  assert.equal(f.stats().creates, plan.length - 1)
})
test('chaves modernas e legadas são resolvidas sem confundir privilégios', () => {
  assert.deepEqual(
    backendKeys({
      SUPABASE_SECRET_KEYS: '{"default":"sb_secret_fixture"}',
      SUPABASE_PUBLISHABLE_KEYS: '{"default":"sb_publishable_fixture"}',
    }),
    {adminKey: 'sb_secret_fixture', publicKey: 'sb_publishable_fixture'}
  )
  assert.deepEqual(
    backendKeys({SUPABASE_SERVICE_ROLE_KEY: 'legacy-admin-fixture', SUPABASE_ANON_KEY: 'legacy-public-fixture'}),
    {adminKey: 'legacy-admin-fixture', publicKey: 'legacy-public-fixture'}
  )
  assert.throws(() => backendKeys({SUPABASE_SECRET_KEYS: '{broken'}))
})
test('fetch não transmite chave moderna como Bearer e preserva JWT de usuário', async () => {
  const captures = []
  const wrapped = apiKeyFetch('sb_secret_fixture', async (_url, init) => {
    captures.push(new Headers(init.headers))
    return new Response('{}')
  })
  await wrapped('https://fixture.invalid', {
    headers: {apikey: 'sb_secret_fixture', authorization: 'Bearer sb_secret_fixture'},
  })
  assert.equal(captures[0].get('authorization'), null)
  assert.equal(captures[0].get('apikey'), 'sb_secret_fixture')
  await wrapped('https://fixture.invalid', {headers: {authorization: 'Bearer user-fixture-jwt'}})
  assert.equal(captures[1].get('authorization'), 'Bearer user-fixture-jwt')
})
