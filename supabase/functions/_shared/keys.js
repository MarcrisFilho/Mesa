// Credenciais apenas de backend. Nunca importar em src/.
function fromCollection(raw) {
  if (!raw) return undefined
  const values = JSON.parse(raw)
  if (!values || typeof values.default !== 'string') throw new Error('KEY_CONFIG_INVALID')
  return values.default
}
export function backendKeys(env) {
  return {
    adminKey: env.SUPABASE_SECRET_KEY || fromCollection(env.SUPABASE_SECRET_KEYS) || env.SUPABASE_SERVICE_ROLE_KEY,
    publicKey: env.SUPABASE_PUBLISHABLE_KEY || fromCollection(env.SUPABASE_PUBLISHABLE_KEYS) || env.SUPABASE_ANON_KEY,
  }
}
export function apiKeyFetch(key, fetcher = fetch) {
  return (input, init) => {
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined))
    if (
      (key?.startsWith('sb_secret_') || key?.startsWith('sb_publishable_')) &&
      headers.get('authorization') === `Bearer ${key}`
    )
      headers.delete('authorization')
    return fetcher(input, {...init, headers})
  }
}
