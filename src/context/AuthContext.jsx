import { createContext, useContext, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

const AuthContext = createContext(null)
export const useAuth = () => useContext(AuthContext)

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let active = true
    let authChanged = false
    supabase.auth.getSession().then(({ data, error }) => {
      if (error) console.error('Erro ao obter sessão:', error.message)
      if (active && !authChanged) { setSession(data?.session ?? null); setLoading(false) }
    }).catch((error) => {
      console.error('Erro ao obter sessão:', error.message)
      if (active && !authChanged) { setSession(null); setLoading(false) }
    })
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, next) => {
      authChanged = true
      if (active) { setSession(next); setLoading(false) }
    })
    return () => { active = false; subscription.unsubscribe() }
  }, [])

  return <AuthContext.Provider value={{ session, user: session?.user ?? null, loading }}>
    {children}
  </AuthContext.Provider>
}
