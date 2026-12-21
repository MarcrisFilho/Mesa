import {createClient} from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL?.trim()
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim()

function validConfig() {
  if (!url || !key || url.includes('SEU-PROJETO') || key.includes('SUA_CHAVE')) return false
  try {
    const parsed = new URL(url)
    if (!['https:', 'http:'].includes(parsed.protocol) || parsed.username || parsed.password) return false
    if (key.startsWith('sb_publishable_')) return true
    // Compatibilidade com anon JWT legado; rejeitar service_role e chaves secretas.
    const payload = JSON.parse(atob(key.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')))
    return payload.role === 'anon'
  } catch {
    return false
  }
}

export const isConfigured = validConfig()

// O link de "Esqueci minha senha" volta com #...type=recovery (ou #error=...). Ler antes de o cliente
// consumir o fragmento, para a tela /redefinir-senha saber que a sessão veio do e-mail.
function readRecoveryHash() {
  if (typeof window === 'undefined' || window.location.pathname !== '/redefinir-senha') return null
  const hash = new URLSearchParams(window.location.hash.slice(1))
  if (hash.get('type') === 'recovery') return 'recovery'
  return hash.get('error') ? 'error' : null
}
export const recoveryHash = readRecoveryHash()

// A chave publicável foi feita para ficar no cliente. Dados são protegidos por RLS.
// NUNCA use service_role ou secret key no navegador.
export const supabase = isConfigured ? createClient(url, key) : null
