// Consulta SOMENTE LEITURA do estado de uma conta oficial. Não imprime e-mail, senha, token nem chave.
// Uso: node --env-file=.env.admin.local scripts/status-conta.mjs mestre.carlos
import {createClient} from '@supabase/supabase-js'
import {officialAccounts} from '../supabase/functions/_shared/account.js'
import {backendKeys, apiKeyFetch} from '../supabase/functions/_shared/keys.js'

const username = process.argv[2] ?? 'mestre.carlos'
const oficial = officialAccounts.find(a => a.username === username)
if (!oficial) throw new Error(`Username fora da lista oficial: ${username}`)

const url = process.env.SUPABASE_URL
const {adminKey} = backendKeys(process.env)
if (!url || !adminKey) throw new Error('Credenciais administrativas ausentes.')

const admin = createClient(url, adminKey, {
  auth: {persistSession: false, autoRefreshToken: false, detectSessionInUrl: false},
  global: {fetch: apiKeyFetch(adminKey)},
})

const {data: contas, error} = await admin
  .from('managed_accounts')
  .select('user_id, role, display_name, active, must_change_password')
  .eq('username', username)
if (error) throw new Error('Falha ao consultar managed_accounts.')

console.log(`--- ${oficial.display_name} (${username}) ---`)
console.log('Vínculo em managed_accounts:', contas.length === 1 ? 'sim' : contas.length === 0 ? 'NÃO' : 'DUPLICADO')
const conta = contas[0]
if (conta) {
  console.log('Papel:', conta.role, conta.role === oficial.role ? '(ok)' : `(esperado ${oficial.role})`)
  console.log('Ativa:', conta.active)
  console.log('Troca de senha pendente:', conta.must_change_password)
  const {data, error: erroAuth} = await admin.auth.admin.getUserById(conta.user_id)
  const u = data?.user
  console.log('Usuário Auth existe:', Boolean(u && !erroAuth))
  if (u) {
    console.log('E-mail confirmado:', Boolean(u.email_confirmed_at))
    console.log('Banido até:', u.banned_until ?? 'não')
    console.log('Último login:', u.last_sign_in_at ?? 'nunca')
    console.log('Marcador administrativo ok:', u.app_metadata?.mesa_username === username)
  }
}
