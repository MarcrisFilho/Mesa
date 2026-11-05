
import { createClient } from '@supabase/supabase-js'
import { backendKeys, apiKeyFetch } from '../supabase/functions/_shared/keys.js'
import { secretPrompt } from './lib/secret-prompt.mjs'

const url = process.env.SUPABASE_URL
const { adminKey, publicKey } = backendKeys(process.env)

if (!url || !adminKey || !publicKey) {
  throw new Error('Variáveis administrativas ausentes.')
}

function client(key) {
  return createClient(url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false
    },
    global: { fetch: apiKeyFetch(key) }
  })
}

const admin = client(adminKey)
const auth = client(publicKey)

const { data: conta, error: erroConta } = await admin
  .from('managed_accounts')
  .select('user_id, active')
  .eq('username', 'mestre.marcris')
  .single()

if (erroConta || !conta) {
  throw new Error('Conta não encontrada.')
}

const { data: usuario, error: erroUsuario } =
  await admin.auth.admin.getUserById(conta.user_id)

if (erroUsuario || !usuario?.user?.email) {
  throw new Error('Usuário Auth não encontrado.')
}

const senha = await secretPrompt('Senha atual (oculta): ')

const { data, error } = await auth.auth.signInWithPassword({
  email: usuario.user.email,
  password: senha
})

console.log('\n--- DIAGNÓSTICO ---')
console.log('Conta ativa:', conta.active)
console.log('Status Auth:', error?.status ?? 200)
console.log('Código Auth:', error?.code ?? 'OK')
console.log('Sessão criada:', Boolean(data?.session))
console.log('Usuário correto:', data?.user?.id === conta.user_id)

if (data?.session) {
  await auth.auth.signOut({ scope: 'local' })
}
