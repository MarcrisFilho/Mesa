import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY

export const isConfigured = Boolean(
  url && key && !url.includes('SEU-PROJETO') && !key.includes('SUA_CHAVE')
)

// A chave publicável foi feita para ficar no cliente. Dados são protegidos por RLS.
// NUNCA use service_role ou secret key no navegador.
export const supabase = isConfigured ? createClient(url, key) : null
