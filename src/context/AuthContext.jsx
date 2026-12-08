import {createContext, useCallback, useContext, useEffect, useRef, useState} from 'react'
import {supabase} from '../lib/supabase'
import {
  setPrivateImageScope,
  clearPrivateImageCache,
  expandedPrivateImagesEnabled,
  reconcilePrivateImageRole,
} from '../lib/private-image-cache'
import {createManagedAccountCheck} from '../lib/managed-account-check'
export const AuthContext = createContext(null)
export const useAuth = () => useContext(AuthContext)
export function AuthProvider({children}) {
  const [session, setSession] = useState(null)
  const [sessionLoading, setSessionLoading] = useState(true)
  const [account, setAccount] = useState(null)
  const [resolvedUser, setResolvedUser] = useState(null)
  const [accountError, setAccountError] = useState('')
  const accountScope = useRef('')
  const sessionUser = useRef('')
  const restartAccount = useRef(false)
  const applyAccount = useCallback((id, data, message) => {
    const nextScope = data ? JSON.stringify([data.user_id, data.role, data.active, data.must_change_password]) : ''
    const blocked = data && (!data.active || data.must_change_password)
    if (accountScope.current !== nextScope && (accountScope.current || (blocked && expandedPrivateImagesEnabled())))
      clearPrivateImageCache()
    if (data && !blocked) reconcilePrivateImageRole(id, data.role)
    accountScope.current = nextScope
    setAccount(data)
    setAccountError(message)
    setResolvedUser(id)
  }, [])
  const [accountCheck] = useState(() => createManagedAccountCheck(supabase, applyAccount))
  const reloadAccount = accountCheck.verify
  const userId = session?.user?.id
  useEffect(() => {
    let active = true,
      changed = false
    const acceptSession = next => {
      const id = next?.user?.id ?? ''
      const sameUser = id === sessionUser.current
      if (!sameUser) {
        if (sessionUser.current) void supabase.realtime.disconnect()
        accountScope.current = ''
      }
      restartAccount.current = accountCheck.setSession(next) || (sameUser && restartAccount.current)
      sessionUser.current = id
      setPrivateImageScope(id)
      setSession(next)
      setSessionLoading(false)
    }
    supabase.auth
      .getSession()
      .then(({data}) => {
        if (active && !changed) acceptSession(data?.session ?? null)
      })
      .catch(() => {
        if (active && !changed) setSessionLoading(false)
      })
    const {
      data: {subscription},
    } = supabase.auth.onAuthStateChange((_event, next) => {
      changed = true
      if (active) acceptSession(next)
    })
    return () => {
      active = false
      accountCheck.setSession(null)
      subscription.unsubscribe()
    }
  }, [accountCheck])
  useEffect(() => {
    setAccount(null)
    setAccountError('')
    setResolvedUser(null)
    if (!userId) return
    const refresh = () => {
      void reloadAccount()
    }
    refresh()
    window.addEventListener('focus', refresh)
    window.addEventListener('online', refresh)
    // Sem polling: a conta é conferida ao abrir, ao voltar o foco e ao reconectar.
    // O servidor (RLS e Edge Functions) continua barrando contas desativadas.
    return () => {
      window.removeEventListener('focus', refresh)
      window.removeEventListener('online', refresh)
    }
  }, [userId, reloadAccount])
  useEffect(() => {
    if (!restartAccount.current) return
    restartAccount.current = false
    void reloadAccount()
  }, [session?.access_token, session?.expires_at, reloadAccount])
  const loading = sessionLoading || Boolean(userId && resolvedUser !== userId)
  return (
    <AuthContext.Provider
      value={{
        session,
        user: session?.user ?? null,
        account: account?.user_id === userId ? account : null,
        accountError,
        loading,
        reloadAccount,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}
