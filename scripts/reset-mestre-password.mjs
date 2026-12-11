import {createClient} from '@supabase/supabase-js'
import {officialAccounts} from '../supabase/functions/_shared/account.js'
import {backendKeys, apiKeyFetch} from '../supabase/functions/_shared/keys.js'
import {secretPrompt} from './lib/secret-prompt.mjs'

// Uso: node --env-file=.env.admin.local scripts/reset-mestre-password.mjs [username]
// Sem argumento, mantém o comportamento antigo (mestre.marcris).
const username = process.argv[2] ?? 'mestre.marcris'
const oficial = officialAccounts.find(a => a.username === username)

if (!oficial) {
  throw new Error(`Username fora da lista oficial: ${username}`)
}

const url = process.env.SUPABASE_URL
const {adminKey} = backendKeys(process.env)

if (!url || !adminKey) {
  throw new Error('Credenciais administrativas ausentes.')
}

const supabase = createClient(url, adminKey, {
  auth: {persistSession: false, autoRefreshToken: false},
  global: {fetch: apiKeyFetch(adminKey)},
})

const {data: conta, error} = await supabase
  .from('managed_accounts')
  .select('user_id, role, active')
  .eq('username', username)
  .single()

if (error || !conta || conta.role !== oficial.role) {
  throw new Error('Conta não encontrada ou com papel diferente do oficial.')
}

console.log(`Redefinindo a senha de ${oficial.display_name} (${username}).`)
const senha = await secretPrompt('Nova senha temporária (oculta): ')
const confirmacao = await secretPrompt('Repita a senha (oculta): ')

if (senha !== confirmacao || senha.length < 12 || new TextEncoder().encode(senha).length > 72) {
  throw new Error('Senhas diferentes ou fora do tamanho permitido.')
}

// Bloquear temporariamente o acesso durante a redefinição.
const {error: bloqueio} = await supabase.from('managed_accounts').update({active: false}).eq('user_id', conta.user_id)

if (bloqueio) throw new Error('Falha ao bloquear a conta.')

const {error: redefinicao} = await supabase.auth.admin.updateUserById(conta.user_id, {
  password: senha,
})

if (redefinicao) {
  throw new Error('Redefinição falhou. A conta permanece bloqueada.')
}

// O trigger da migração 002 libera a flag quando o hash muda.
// Reativar mantendo obrigatória a troca no primeiro acesso.
const {data: resultado, error: finalizacao} = await supabase
  .from('managed_accounts')
  .update({
    active: true,
    must_change_password: true,
  })
  .eq('user_id', conta.user_id)
  .select('active, must_change_password')
  .single()

if (finalizacao || !resultado.active || !resultado.must_change_password) {
  throw new Error('Finalização falhou. Confira a conta antes do login.')
}

console.log('Senha redefinida. Conta ativa e troca obrigatória mantida.')
