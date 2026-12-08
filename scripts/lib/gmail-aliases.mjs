// Somente ferramentas administrativas importam este módulo; o Gmail nunca vai ao frontend.
import {officialAccounts} from '../../supabase/functions/_shared/account.js'
export function gmailBase(value) {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : ''
  const match = /^([a-z0-9]+(?:\.[a-z0-9]+)*)@gmail\.com$/.exec(email)
  if (!match || match[1].length > 64) throw new Error('GMAIL_BASE_INVALID')
  // Validação sintática; existência/controle da caixa são responsabilidade do proprietário.
  // Não remover pontos nem descartar silenciosamente tags + já fornecidas.
  return email
}
export function aliasPlan(base) {
  const local = gmailBase(base).split('@')[0]
  const plan = officialAccounts.map(account => ({
    ...account,
    email: `${local}+mesa-${account.username.replaceAll('.', '-')}@gmail.com`,
  }))
  if (
    new Set(plan.map(a => a.email)).size !== officialAccounts.length ||
    plan.some(a => a.email.split('@')[0].length > 64)
  )
    throw new Error('ALIAS_PLAN_INVALID')
  return plan
}
export function assertIdentity(user, account, seen = new Set()) {
  if (
    !user?.id ||
    user.email !== account.email ||
    user.app_metadata?.mesa_username !== account.username ||
    seen.has(user.id)
  )
    throw new Error('IDENTITY_CONFLICT')
  return user.id
}
export function inspectSnapshot(plan, users, managed) {
  const seen = new Set()
  return plan.map(account => {
    const matches = users.filter(u => u.email?.toLowerCase() === account.email)
    const bindings = managed.filter(a => a.username === account.username)
    if (matches.length > 1 || bindings.length > 1) throw new Error('IDENTITY_CONFLICT')
    const binding = bindings[0],
      user = matches[0]
    if (
      binding &&
      (!user ||
        binding.user_id !== user.id ||
        binding.role !== account.role ||
        binding.display_name !== account.display_name)
    )
      throw new Error('IDENTITY_CONFLICT')
    if (user) {
      assertIdentity(user, account, seen)
      seen.add(user.id)
      if (managed.some(a => a.user_id === user.id && a.username !== account.username))
        throw new Error('IDENTITY_CONFLICT')
    }
    return {account, user, binding}
  })
}
