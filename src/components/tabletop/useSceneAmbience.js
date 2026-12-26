import {useCallback, useEffect, useMemo, useState} from 'react'
import {NEUTRAL, ambienceEnabled, createSceneAmbience, readQuality, storeQuality} from '../../lib/scene-ambience.js'

const START = Object.freeze({
  sceneId: '',
  loaded: false,
  open: false,
  confirmed: NEUTRAL,
  revision: 0,
  shown: NEUTRAL,
  draft: null,
  dirty: false,
  conflict: false,
  saving: false,
  issue: '',
})

// Sem canal próprio: o canal da cena em TabletopPage avisa a hora de ler (`reload`) e entrega os
// eventos (`notify`). Cada cena aberta tem o seu estado; ao sair, ele é fechado e descartado.
export default function useSceneAmbience(client, campaignId, sceneId) {
  const enabled = ambienceEnabled(campaignId)
  const [state, setState] = useState(START)
  const [quality, setQualityState] = useState(readQuality)
  const store = useMemo(() => {
    if (!enabled || !sceneId) return null
    let current = null
    const live = () => (current ??= createSceneAmbience({client, sceneId, onChange: setState}))
    return {
      reload: () => void live().reload(),
      notify: event => live().notify(event),
      open: () => live().open(),
      cancel: () => live().cancel(),
      edit: patch => live().edit(patch),
      restore: () => live().restore(),
      apply: revision => live().apply(revision),
      close() {
        current?.close()
        current = null
      },
    }
  }, [client, sceneId, enabled])
  useEffect(() => {
    setState(START)
    return () => store?.close()
  }, [store])
  const setQuality = useCallback(value => {
    setQualityState(value)
    storeQuality(value)
  }, [])
  // O estado de outra cena nunca aparece, nem no desenho entre a troca e o efeito acima.
  const view = store && state.sceneId === sceneId ? state : START
  return useMemo(() => ({...view, enabled, store, quality, setQuality}), [view, enabled, store, quality, setQuality])
}
