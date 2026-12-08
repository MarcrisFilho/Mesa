import {backendKeys} from '../_shared/keys.js'
import {normalizeUsername, validPassword} from '../_shared/account.js'

// Dependências injetadas permitem verificar falhas e autorização sem credenciais.
export function createHandler({admin, authClient, env, fetcher = fetch}) {
  const generic = 'Não foi possível entrar. Confira usuário e senha ou tente novamente mais tarde.'
  const origins = (env.ALLOWED_ORIGINS || '')
    .split(',')
    .map(x => x.trim())
    .filter(Boolean)
  async function hash(value) {
    const key = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(env.LOGIN_RATE_SECRET),
      {name: 'HMAC', hash: 'SHA-256'},
      false,
      ['sign']
    )
    return Array.from(new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(value))), x =>
      x.toString(16).padStart(2, '0')
    ).join('')
  }
  async function allowed(bucket, limit) {
    const {data, error} = await admin.rpc('consume_mesa_login', {p_bucket: bucket, p_limit: limit})
    if (error) throw new Error('rate unavailable')
    return data === true
  }
  return async function handle(req) {
    const origin = req.headers.get('origin')
    const headers = {'Content-Type': 'application/json', 'Cache-Control': 'no-store', Vary: 'Origin'}
    if (origin && origins.includes(origin)) headers['Access-Control-Allow-Origin'] = origin
    const reply = (status, message) => new Response(JSON.stringify(message), {status, headers})
    if (!env.LOGIN_RATE_SECRET || !origins.length) return reply(503, {error: generic})
    if (origin && !origins.includes(origin)) return reply(403, {error: generic})
    headers['Access-Control-Allow-Headers'] = 'authorization, apikey, content-type, x-client-info'
    headers['Access-Control-Allow-Methods'] = 'POST, OPTIONS'
    if (req.method === 'OPTIONS') return new Response(null, {status: 204, headers})
    if (req.method !== 'POST') return reply(405, {error: generic})
    try {
      if (!(await allowed('global', 120))) return reply(429, {error: generic})
      const raw = await req.text()
      if (new TextEncoder().encode(raw).length > 4096) return reply(400, {error: generic})
      const body = JSON.parse(raw)
      if (body.action === 'change-password') {
        const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '')
        if (!token) return reply(401, {error: generic})
        const {data: userData, error: userError} = await admin.auth.getUser(token)
        if (userError || !userData.user) return reply(401, {error: generic})
        const {data: account, error} = await admin
          .from('managed_accounts')
          .select('active')
          .eq('user_id', userData.user.id)
          .single()
        if (error || !account?.active) return reply(401, {error: generic})
        if (!(await allowed(await hash(userData.user.id), 10))) return reply(429, {error: generic})
        if (
          !validPassword(body.password) ||
          typeof body.current_password !== 'string' ||
          body.password === body.current_password
        ) {
          return reply(400, {
            error: 'Use uma nova senha diferente da atual, com pelo menos 12 caracteres e até 72 bytes.',
          })
        }
        // Auth valida a senha atual; o trigger confirma a troca real, sem flag controlável pelo cliente.
        const result = await fetcher(`${env.SUPABASE_URL}/auth/v1/user`, {
          method: 'PUT',
          headers: {
            apikey: backendKeys(env).publicKey,
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({password: body.password, current_password: body.current_password}),
        })
        if (!result.ok)
          return reply(400, {
            error: 'Não foi possível trocar a senha. Confira a senha atual e a política de segurança.',
          })
        return reply(200, {ok: true})
      }
      if (body.action !== 'login') return reply(400, {error: generic})
      const username = normalizeUsername(body.username)
      if (!(await allowed(await hash(username.slice(0, 100)), 10))) return reply(429, {error: generic})
      if (!/^[a-z][a-z0-9._-]{2,59}$/.test(username) || typeof body.password !== 'string' || body.password.length > 256)
        return reply(401, {error: generic})
      const {data: rows, error} = await admin.rpc('resolve_mesa_login', {p_username: username})
      if (error) return reply(503, {error: generic})
      const row = rows?.[0]
      // Mesma chamada ao Auth para contas desconhecidas/bloqueadas; não consultar diretório no cliente.
      const email = row?.active ? row.email : `mesa-missing-${crypto.randomUUID()}@invalid.invalid`
      const {data, error: loginError} = await authClient().auth.signInWithPassword({email, password: body.password})
      if (loginError || !row?.active || !data.session) return reply(401, {error: generic})
      const {data: current, error: checkError} = await admin
        .from('managed_accounts')
        .select('active,username')
        .eq('user_id', data.user.id)
        .single()
      if (checkError || !current?.active || current.username !== username) return reply(401, {error: generic})
      return reply(200, {access_token: data.session.access_token, refresh_token: data.session.refresh_token})
    } catch {
      return reply(503, {error: generic})
    }
  }
}
