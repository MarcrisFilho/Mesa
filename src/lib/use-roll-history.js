import {useEffect, useRef, useState} from 'react'
import {useAuth} from '../context/AuthContext'
import {cacheScope} from './cache-identity.js'
import {listenRollHistory} from './roll-history.js'

export function useRollHistory(client, {campaignId, master = false, enabled = true, limit = 5} = {}) {
  const {user, account} = useAuth(),
    scope = cacheScope(user, account),
    userId = user?.id
  const key = JSON.stringify([scope, campaignId ?? null, master, limit]),
    session = useRef(null)
  const [snapshot, setSnapshot] = useState(null)
  useEffect(() => {
    if (!enabled || !userId || !account?.active || account.must_change_password) return
    const current = listenRollHistory(
      client,
      {scope, userId, campaignId, master},
      data => setSnapshot({key, ...data}),
      limit
    )
    session.current = current
    return () => {
      session.current = null
      current.release()
    }
  }, [client, scope, userId, account?.active, account?.must_change_password, key, campaignId, master, enabled, limit])
  const visible = enabled && snapshot?.key === key ? snapshot : null
  return {
    rows: visible?.rows ?? [],
    error: visible?.error ?? '',
    refresh: () => session.current?.refresh(),
    record: row => session.current?.record(row),
  }
}
