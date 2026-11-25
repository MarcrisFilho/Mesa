import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import {setPrivateImageScope,clearPrivateImageCache} from '../lib/private-image-cache'
export const AuthContext = createContext(null)
export const useAuth = () => useContext(AuthContext)
export function AuthProvider({ children }) {
  const [session, setSession] = useState(null)
  const [sessionLoading, setSessionLoading] = useState(true)
  const [account, setAccount] = useState(null)
  const [resolvedUser, setResolvedUser] = useState(null)
  const [accountError, setAccountError] = useState('')
  const accountRequest = useRef(0)
  const accountScope = useRef('')
  const sessionUser = useRef('')
  const userId = session?.user?.id
  useEffect(() => {
    let active = true, changed = false
    supabase.auth.getSession().then(({data}) => {
      if (active && !changed) { const next=data?.session?.user?.id??'';sessionUser.current=next;setPrivateImageScope(next);setSession(data?.session ?? null); setSessionLoading(false) }
    }).catch(() => { if (active && !changed) setSessionLoading(false) })
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, next) => {
      changed = true
      if (active) {
        const id=next?.user?.id??''
        if(id!==sessionUser.current){
          if(sessionUser.current)void supabase.realtime.disconnect()
          sessionUser.current=id;accountScope.current=''
        }
        setPrivateImageScope(id);setSession(next);setSessionLoading(false)
      }
    })
    return () => { active = false; subscription.unsubscribe() }
  }, [])
  const reloadAccount = useCallback(async (signal) => {
    if (!userId) return
    const request = ++accountRequest.current
    try {
      const {data,error} = await supabase.from('managed_accounts').select('*').eq('user_id',userId).abortSignal(signal).single()
      if (signal?.aborted || request !== accountRequest.current) return
      const nextScope=error?'':JSON.stringify([data?.user_id,data?.role,data?.active,data?.must_change_password])
      if(accountScope.current&&accountScope.current!==nextScope)clearPrivateImageCache()
      accountScope.current=nextScope
      setAccount(error ? null : data)
      setAccountError(error ? 'Conta indisponível. Consulte o administrador ou tente novamente.' : '')
    } catch {
      if (signal?.aborted || request !== accountRequest.current) return
      setAccount(null); setAccountError('Não foi possível verificar sua autorização.')
    } finally { if (!signal?.aborted && request === accountRequest.current) setResolvedUser(userId) }
  }, [userId])
  useEffect(() => {
    setAccount(null); setAccountError(''); setResolvedUser(null)
    if (!userId) return
    const controller = new AbortController()
    const refresh = () => { void reloadAccount(controller.signal) }
    refresh()
    window.addEventListener('focus',refresh)
    const interval = window.setInterval(refresh,60000)
    return () => { accountRequest.current++; controller.abort(); clearInterval(interval); window.removeEventListener('focus',refresh) }
  }, [userId,reloadAccount])
  const loading = sessionLoading || Boolean(userId && resolvedUser !== userId)
  return <AuthContext.Provider value={{session,user:session?.user ?? null,account:account?.user_id === userId ? account : null,accountError,loading,reloadAccount}}>{children}</AuthContext.Provider>
}
