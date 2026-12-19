import {useCallback, useState} from 'react'

// Câmera e preferências ficam neste navegador, por pessoa e campanha.
const read = (key, fallback) => {
  try {
    return {...fallback, ...JSON.parse(localStorage.getItem(key) ?? '{}')}
  } catch {
    return fallback
  }
}
const write = (key, value) => {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* Armazenamento bloqueado: vale só nesta janela. */
  }
}
const calm = Boolean(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
const DEFAULTS = {animations: !calm, textures: true, sounds: false, cursors: false, minimap: false}

export function usePrefs(user) {
  const key = 'mesa-mural-prefs:' + user
  const [prefs, setPrefs] = useState(() => read(key, DEFAULTS))
  const change = useCallback(
    patch =>
      setPrefs(old => {
        const next = {...old, ...patch}
        write(key, next)
        return next
      }),
    [key]
  )
  return [prefs, change]
}
export const cameraKey = (user, campaign) => `mesa-mural-camera:${user}:${campaign}`
export const loadCamera = key => {
  const value = read(key, {})
  return Number.isFinite(value.x) && Number.isFinite(value.y) && value.zoom > 0 ? value : null
}
export const saveCamera = (key, {x, y, zoom}) =>
  write(key, {x: Math.round(x), y: Math.round(y), zoom: Math.round(zoom * 1000) / 1000})

// Entregas já abertas, para mostrar o que é novo.
export function useSeen(user, campaign) {
  const key = `mesa-mural-lidas:${user}:${campaign}`
  const [seen, setSeen] = useState(() => read(key, {}))
  const mark = useCallback(
    id =>
      setSeen(old => {
        if (old[id]) return old
        const next = {...old, [id]: 1}
        write(key, next)
        return next
      }),
    [key]
  )
  return [seen, mark]
}
