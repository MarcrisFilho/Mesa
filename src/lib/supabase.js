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

// A chave publicável foi feita para ficar no cliente. Dados são protegidos por RLS.
// NUNCA use service_role ou secret key no navegador.
export const supabase = isConfigured ? createClient(url, key) : null
