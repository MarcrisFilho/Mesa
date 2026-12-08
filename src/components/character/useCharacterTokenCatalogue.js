import {useCallback, useEffect, useRef, useState} from 'react'
import {listCharacterTokenVariants, subscribeCharacterTokenVariants} from '../../lib/character-token-variants.js'

export default function useCharacterTokenCatalogue(client, user, link, character, masterPanel = false, token = null) {
  const key = JSON.stringify([user, link, character, masterPanel, token])
  const [state, setState] = useState(null),
    refresh = useRef(null)
  const refreshCatalogue = useCallback(() => refresh.current?.(), [])
  useEffect(() => {
    if (!user || (!link && !character)) return
    let alive = true,
      timer,
      revision = 0
    async function load() {
      const request = ++revision
      try {
        const rows = await listCharacterTokenVariants(client, user, link, character, masterPanel, token)
        if (alive && request === revision)
          setState(previous => ({key, rows: rows ?? [], error: '', version: (previous?.version ?? 0) + 1}))
      } catch (cause) {
        if (alive && request === revision)
          setState(previous => ({key, rows: [], error: cause.message, version: (previous?.version ?? 0) + 1}))
      }
    }
    function schedule(changed) {
      if (changed && link && link !== changed) return
      clearTimeout(timer)
      timer = setTimeout(load, 60)
    }
    const recover = () => schedule(null)
    timer = setTimeout(load, 180)
    refresh.current = recover
    const unsubscribe = subscribeCharacterTokenVariants(client, user, schedule)
    window.addEventListener('online', recover)
    window.addEventListener('focus', recover)
    return () => {
      alive = false
      clearTimeout(timer)
      unsubscribe()
      refresh.current = null
      window.removeEventListener('online', recover)
      window.removeEventListener('focus', recover)
    }
  }, [client, user, link, character, key, masterPanel, token])
  return {
    rows: state?.key === key ? state.rows : null,
    error: state?.key === key ? state.error : '',
    version: state?.key === key ? state.version : 0,
    refresh: refreshCatalogue,
  }
}
