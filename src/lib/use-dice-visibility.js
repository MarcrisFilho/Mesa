import {useCallback, useSyncExternalStore} from 'react'
import {useAuth} from '../context/AuthContext.jsx'

// In-memory preference shared by the dice panels and sheets of one campaign.
const preferences = new WeakMap()
const emptySubscribe = () => () => {}

export function useDiceVisibility(client, campaignId, master) {
  const {user} = useAuth()
  const key = campaignId && master && user?.id ? JSON.stringify([user.id, campaignId]) : null
  const subscribe = useCallback(
    listener => {
      if (!key) return emptySubscribe()
      let scopes = preferences.get(client)
      if (!scopes) {
        scopes = new Map()
        preferences.set(client, scopes)
      }
      let scope = scopes.get(key)
      if (!scope) {
        scope = {secret: false, listeners: new Set()}
        scopes.set(key, scope)
      }
      scope.listeners.add(listener)
      return () => scope.listeners.delete(listener)
    },
    [client, key]
  )
  const getSecret = useCallback(() => (key ? preferences.get(client)?.get(key)?.secret === true : false), [client, key])
  const secret = useSyncExternalStore(subscribe, getSecret, () => false)
  const changeVisibility = useCallback(
    visibility => {
      const preference = key && preferences.get(client)?.get(key)
      if (!preference) return
      preference.secret = visibility === 'master'
      for (const listener of preference.listeners) listener()
    },
    [client, key]
  )
  return [campaignId ? (secret ? 'master' : 'campaign') : 'personal', changeVisibility]
}
