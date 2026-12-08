export const managedAccountFields = 'user_id,role,active,must_change_password,display_name'

export function createManagedAccountCheck(client, onResult) {
  let userId, token, expiresAt, pending
  function cancel() {
    const obsolete = pending
    pending = undefined
    obsolete?.controller.abort()
  }
  function setSession(session) {
    const nextId = session?.user?.id,
      nextToken = session?.access_token,
      nextExpiry = session?.expires_at
    if (nextId === userId && nextToken === token && nextExpiry === expiresAt) return false
    const restart = Boolean(nextId && nextId === userId && pending)
    cancel()
    userId = nextId
    token = nextToken
    expiresAt = nextExpiry
    return restart
  }
  const expired = () => expiresAt != null && expiresAt * 1000 <= Date.now()
  function verify({fresh = false} = {}) {
    if (!userId) return Promise.resolve()
    if (pending && !fresh && !expired()) return pending.promise
    cancel()
    const job = {controller: new AbortController()}
    const id = userId
    pending = job
    job.promise = (async () => {
      let account,
        message = ''
      try {
        const {data, error} = await client
          .from('managed_accounts')
          .select(managedAccountFields)
          .eq('user_id', id)
          .abortSignal(job.controller.signal)
          .single()
        if (error || data?.user_id !== id) message = 'Conta indisponível. Consulte o administrador ou tente novamente.'
        else account = data
      } catch {
        message = 'Não foi possível verificar sua autorização.'
      }
      if (pending !== job) return
      pending = undefined
      if (expired()) onResult(id, null, 'Não foi possível verificar sua autorização.')
      else onResult(id, account ?? null, message)
    })()
    return job.promise
  }
  return {setSession, verify}
}
