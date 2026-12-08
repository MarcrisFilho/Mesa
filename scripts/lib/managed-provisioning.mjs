// Operações administrativas reais são chamadas somente pelo CLI após flags explícitas.
import {inspectSnapshot, assertIdentity} from './gmail-aliases.mjs'

export async function snapshot(admin, plan) {
  const {data: managed, error} = await admin.from('managed_accounts').select('*')
  if (error || !managed) throw new Error('ACCOUNT_LOOKUP_FAILED')
  const users = []
  for (let page = 1; ; page++) {
    const {data, error} = await admin.auth.admin.listUsers({page, perPage: 100})
    if (error || !data?.users) throw new Error('AUTH_LOOKUP_FAILED')
    users.push(...data.users)
    if (data.users.length < 100) break
  }
  return {entries: inspectSnapshot(plan, users, managed), users, managed}
}
export async function checkPasswordLogin({authClient, account, user, password}) {
  const client = authClient()
  try {
    const {data, error} = await client.auth.signInWithPassword({email: account.email, password})
    if (error || !data?.session || data.user?.id !== user.id || data.user?.email !== account.email)
      throw new Error('LOGIN_IDENTITY_CONFLICT')
    const {data: verified, error: verifyError} = await client.auth.getUser()
    if (verifyError || verified?.user?.id !== user.id || verified.user.email !== account.email)
      throw new Error('LOGIN_IDENTITY_CONFLICT')
  } finally {
    // Revogar somente a sessão desta verificação, sem encerrar outras sessões do jogador.
    const {error} = await client.auth.signOut({scope: 'local'})
    // eslint-disable-next-line no-unsafe-finally -- falha na limpeza da sessão deve prevalecer
    if (error) throw new Error('VALIDATION_SESSION_CLEANUP_FAILED')
  }
}
export async function runAccounts({admin, authClient, plan, apply = false, checkLogins = false, prompt, report}) {
  // Preflight de TODAS as identidades antes da primeira escrita.
  const {entries, users, managed} = await snapshot(admin, plan)
  const seen = new Set()
  for (const {account, user: found, binding: existing} of entries) {
    let user = found,
      binding = existing,
      password
    if (!user && !apply) {
      report(account, 'ausente; compatibilidade remota ainda não validada')
      continue
    }
    if (!user) {
      password = await prompt(`Senha temporária forte de ${account.display_name} (entrada oculta): `)
      const confirmation = await prompt('Repita a senha temporária (entrada oculta): ')
      if (password !== confirmation || password.length < 12 || new TextEncoder().encode(password).length > 72)
        throw new Error('PASSWORD_INPUT')
      const {data, error} = await admin.auth.admin.createUser({
        email: account.email,
        password,
        email_confirm: true,
        user_metadata: {display_name: account.display_name},
        app_metadata: {mesa_username: account.username},
      })
      if (error) throw new Error('AUTH_CREATE_FAILED')
      user = data?.user
      // Nunca aceitar um UUID anterior ou um alias normalizado/alterado pelo servidor.
      assertIdentity(user, account, new Set(users.map(u => u.id)))
      const {data: readback, error: readError} = await admin.auth.admin.getUserById(user.id)
      if (readError || readback?.user?.id !== user.id) throw new Error('IDENTITY_CONFLICT')
      assertIdentity(readback.user, account)
      users.push(user)
    }
    assertIdentity(user, account, seen)
    seen.add(user.id)
    if (!binding) {
      if (!apply) {
        report(account, 'Auth encontrado, sem associação; provisionamento interrompido até concluir vínculo')
        continue
      }
      const attributes = {username: account.username, display_name: account.display_name, role: account.role}
      const {error} = await admin
        .from('managed_accounts')
        .insert({...attributes, user_id: user.id, active: true, must_change_password: true})
      if (error) throw new Error('MAPPING_FAILED')
      binding = {...account, user_id: user.id, active: true, must_change_password: true}
      managed.push(binding)
    }
    // Confirmar novamente TODAS as associações antes de testar senha/seguir à próxima conta.
    const state = await snapshot(admin, plan)
    const verified = state.entries.find(e => e.account.username === account.username)
    if (verified?.user?.id !== user.id || verified.binding?.user_id !== user.id) throw new Error('IDENTITY_CONFLICT')
    // Conta recém-criada sempre tem o login conferido com a senha temporária já digitada.
    // Contas existentes só pedem a senha atual quando a verificação de logins for pedida.
    const verifyLogin = checkLogins || password !== undefined
    if (verifyLogin) {
      if (!binding.active) throw new Error('ACCOUNT_BLOCKED')
      password ??= await prompt(`Senha atual de ${account.display_name} para verificar login (entrada oculta): `)
      await checkPasswordLogin({authClient, account, user, password})
      password = undefined
    }
    report(
      account,
      verifyLogin
        ? 'identidade e login conferidos; senha e permissões preservadas'
        : found && existing
          ? 'já existente; identidade conferida, senha e permissões preservadas'
          : 'identidade conferida; login ainda não verificado'
    )
  }
  // Sucesso completo exige todas as identidades oficiais e vínculos distintos.
  const final = await snapshot(admin, plan)
  return final.entries.every(e => e.user && e.binding)
}
