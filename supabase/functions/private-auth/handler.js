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
      if (body.action === 'list-accounts' || body.action === 'admin-reset-password') {
        // Só o admin ativo, com senha definitiva, administra senhas de outras contas.
        const denied = 'Apenas o administrador pode redefinir senhas.'
        const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '')
        if (!token) return reply(401, {error: denied})
        const {data: userData, error: userError} = await admin.auth.getUser(token)
        if (userError || !userData?.user) return reply(401, {error: denied})
        const callerId = userData.user.id
        const {data: caller, error: callerError} = await admin
          .from('managed_accounts')
          .select('active,role,must_change_password')
          .eq('user_id', callerId)
          .single()
        if (callerError || !caller?.active || caller.must_change_password || caller.role !== 'admin')
          return reply(403, {error: denied})
        if (!(await allowed(await hash(`admin:${callerId}`), 30)))
          return reply(429, {error: 'Muitas tentativas. Aguarde alguns minutos.'})
        if (body.action === 'list-accounts') {
          const {data: accounts, error} = await admin
            .from('managed_accounts')
            .select('user_id,username,display_name,role,active,must_change_password')
            .order('username')
          if (error) return reply(503, {error: 'Não foi possível carregar as contas.'})
          return reply(200, {accounts: accounts ?? [], self: callerId})
        }
        const target = typeof body.user_id === 'string' ? body.user_id : ''
        if (!/^[0-9a-f-]{36}$/i.test(target) || target === callerId)
          return reply(400, {error: 'Escolha outra conta. Para a sua, use a troca de senha normal.'})
        if (!validPassword(body.password))
          return reply(400, {error: 'A senha temporária precisa ter pelo menos 12 caracteres e até 72 bytes.'})
        const {data: account, error: accountError} = await admin
          .from('managed_accounts')
          .select('user_id')
          .eq('user_id', target)
          .single()
        if (accountError || !account) return reply(404, {error: 'Conta não encontrada.'})
        const {error: resetError} = await admin.auth.admin.updateUserById(target, {password: body.password})
        if (resetError) return reply(400, {error: 'O Supabase recusou a nova senha. Tente outra.'})
        // A troca do hash dispara o trigger que libera a conta; em seguida exigimos nova troca no primeiro login.
        const {error: flagError} = await admin
          .from('managed_accounts')
          .update({must_change_password: true, updated_at: new Date().toISOString()})
          .eq('user_id', target)
        if (flagError)
          return reply(503, {error: 'A senha foi trocada, mas não deu para exigir a troca. Tente de novo.'})
        return reply(200, {ok: true})
      }
      if (body.action === 'recover') {
        // Pedido do proprietário (21/12/2026): "Esqueci minha senha" entra direto na conta, com uma
        // senha temporária aleatória, e exige senha nova. Grupo fechado de amigos: quem perder o acesso
        // percebe porque a senha foi trocada. Escolha consciente, sem e-mail.
        const failed = 'Não foi possível recuperar agora. Tente mais tarde ou fale com o administrador.'
        const missing = 'Conta não encontrada ou bloqueada.'
        const username = normalizeUsername(body.username)
        if (!(await allowed(await hash(`recover:${username.slice(0, 100)}`), 3)))
          return reply(429, {error: 'Muitos pedidos para esta conta. Aguarde alguns minutos.'})
        if (!/^[a-z][a-z0-9._-]{2,59}$/.test(username)) return reply(404, {error: missing})
        const {data: account, error} = await admin
          .from('managed_accounts')
          .select('user_id,active')
          .eq('username', username)
          .maybeSingle()
        if (error) return reply(503, {error: failed})
        if (!account?.active) return reply(404, {error: missing})
        const temporary = Array.from(crypto.getRandomValues(new Uint8Array(24)), x =>
          x.toString(16).padStart(2, '0')
        ).join('')
        const {data: updated, error: resetError} = await admin.auth.admin.updateUserById(account.user_id, {
          password: temporary,
        })
        if (resetError || !updated?.user?.email) return reply(503, {error: failed})
        // A troca do hash marca a senha como definitiva; voltamos a exigir a troca.
        const {error: flagError} = await admin
          .from('managed_accounts')
          .update({must_change_password: true, updated_at: new Date().toISOString()})
          .eq('user_id', account.user_id)
        if (flagError) return reply(503, {error: failed})
        const {data, error: loginError} = await authClient().auth.signInWithPassword({
          email: updated.user.email,
          password: temporary,
        })
        if (loginError || !data?.session || data.user?.id !== account.user_id) return reply(503, {error: failed})
        return reply(200, {
          access_token: data.session.access_token,
          refresh_token: data.session.refresh_token,
          temporary_password: temporary,
        })
      }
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
