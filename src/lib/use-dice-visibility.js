import {useCallback, useSyncExternalStore} from 'react'
import {useAuth} from '../context/AuthContext.jsx'

// Preference shared by the dice panels and sheets of one campaign. Master rolls
// start hidden: the database only shows rows with visibility "master" to the
// campaign master (RLS in dice_rolls_read). The choice is remembered on this
// device so a reload does not make the next roll public by accident.
const preferences = new WeakMap()
const emptySubscribe = () => () => {}
const storageKey = key => `mesa:dice-secret:${key}`

function readStored(key) {
  try {
    const value = globalThis.localStorage?.getItem(storageKey(key))
    return value === '0' ? false : true
  } catch {
    return true
  }
}

function writeStored(key, secret) {
  try {
    globalThis.localStorage?.setItem(storageKey(key), secret ? '1' : '0')
  } catch {
    // Storage may be unavailable (private mode); the in-memory value still applies.
  }
}

function scopeFor(client, key) {
  let scopes = preferences.get(client)
  if (!scopes) {
    scopes = new Map()
    preferences.set(client, scopes)
  }
  let scope = scopes.get(key)
  if (!scope) {
    scope = {secret: readStored(key), listeners: new Set()}
    scopes.set(key, scope)
  }
  return scope
}

export function useDiceVisibility(client, campaignId, master) {
  const {user} = useAuth()
  const key = campaignId && master && user?.id ? `${user.id}:${campaignId}` : null
  const subscribe = useCallback(
    listener => {
      if (!key) return emptySubscribe()
      const scope = scopeFor(client, key)
      scope.listeners.add(listener)
      return () => scope.listeners.delete(listener)
    },
    [client, key]
  )
  const getSecret = useCallback(() => (key ? scopeFor(client, key).secret : false), [client, key])
  const secret = useSyncExternalStore(subscribe, getSecret, () => Boolean(key))
  const changeVisibility = useCallback(
    visibility => {
      if (!key) return
      const scope = scopeFor(client, key)
      scope.secret = visibility === 'master'
      writeStored(key, scope.secret)
      for (const listener of scope.listeners) listener()
    },
    [client, key]
  )
  return [campaignId ? (secret ? 'master' : 'campaign') : 'personal', changeVisibility]
}
