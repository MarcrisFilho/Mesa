import {useEffect, useState} from 'react'
import {acquireProtectedTokenImage, invalidateProtectedTokenImage} from '../../lib/private-image-cache.js'
import {loadCharacterTokenImage} from '../../lib/character-token-variants.js'

export default function ScopedCharacterTokenImage({
  client,
  user,
  scene,
  file,
  variant,
  context,
  alt = '',
  fallback = null,
}) {
  const id = file ?? variant,
    contextKey = context ?? `token-preview:${variant}`
  const [state, setState] = useState(null)
  useEffect(() => {
    if (!id || !user) return
    const controller = new AbortController()
    let lease
    const load = (known, signal) =>
      loadCharacterTokenImage(
        client,
        scene ? {action: 'map', scene, file} : {action: 'preview', variant},
        known,
        signal
      )
    void Promise.resolve(
      acquireProtectedTokenImage(user, contextKey, id, load, {
        signal: controller.signal,
        onInvalidated: () => setState(null),
      })
    )
      .then(result => {
        if (controller.signal.aborted) {
          result?.release()
          return
        }
        lease = result
        setState(result ? {id, contextKey, user, url: result.url} : null)
      })
      .catch(() => {
        if (!controller.signal.aborted) setState(null)
      })
    return () => {
      controller.abort()
      lease?.release()
      if (variant) invalidateProtectedTokenImage(user, contextKey, id)
    }
  }, [client, user, scene, file, variant, id, contextKey])
  return state?.id === id && state.contextKey === contextKey && state.user === user ? (
    <img src={state.url} alt={alt} draggable={false} />
  ) : (
    fallback
  )
}
