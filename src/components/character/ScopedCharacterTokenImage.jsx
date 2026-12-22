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
  pending = fallback,
  retain = false,
  revision = 0,
}) {
  const id = file ?? variant,
    contextKey = context ?? `token-preview:${variant}`
  const [state, setState] = useState(null),
    [reload, setReload] = useState(0)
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
        onInvalidated: () => {
          setState({id, contextKey, user, url: ''})
          // Outra cópia do mesmo token na tela trouxe a imagem trocada: busca a versão nova aqui também.
          if (retain) setReload(value => value + 1)
        },
      })
    )
      .then(result => {
        if (controller.signal.aborted) {
          result?.release()
          return
        }
        lease = result
        setState({id, contextKey, user, url: result?.url ?? ''})
      })
      .catch(() => {
        if (!controller.signal.aborted) setState({id, contextKey, user, url: ''})
      })
    return () => {
      controller.abort()
      lease?.release()
      // `retain`: os bytes ficam só na memória da aba e cada nova exibição volta a pedir permissão ao servidor.
      if (variant && !retain) invalidateProtectedTokenImage(user, contextKey, id)
    }
  }, [client, user, scene, file, variant, id, contextKey, retain, revision, reload])
  const current = state?.id === id && state.contextKey === contextKey && state.user === user ? state : null
  if (current?.url) return <img src={current.url} alt={alt} draggable={false} />
  return current || !id || !user ? fallback : pending
}
