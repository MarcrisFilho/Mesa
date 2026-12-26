import {useCallback, useEffect, useRef, useState, useSyncExternalStore} from 'react'

/* Celular na mão, em pé ou deitado. Decide só a arrumação da tela: nada disto vai para o servidor. */
export const HANDHELD = '(max-width: 600px), (max-height: 540px) and (max-width: 1000px) and (pointer: coarse)'

function subscribeHandheld(change) {
  const media = globalThis.matchMedia?.(HANDHELD)
  media?.addEventListener('change', change)
  return () => media?.removeEventListener('change', change)
}
export const isHandheld = () => Boolean(globalThis.matchMedia?.(HANDHELD).matches)

export default function useHandheld() {
  const handheld = useSyncExternalStore(subscribeHandheld, isHandheld, () => false)
  // O mapa passa por baixo do recorte da câmera; os botões respeitam a área segura no CSS.
  useEffect(() => {
    const meta = handheld && document.querySelector('meta[name="viewport"]')
    if (!meta) return
    const before = meta.content
    meta.content = before + ', viewport-fit=cover'
    return () => {
      meta.content = before
    }
  }, [handheld])
  return handheld
}

const fullscreenElement = () => document.fullscreenElement ?? document.webkitFullscreenElement ?? null
const subscribeFullscreen = change => {
  document.addEventListener('fullscreenchange', change)
  document.addEventListener('webkitfullscreenchange', change)
  return () => {
    document.removeEventListener('fullscreenchange', change)
    document.removeEventListener('webkitfullscreenchange', change)
  }
}
const leave = () => (document.exitFullscreen ?? document.webkitExitFullscreen)?.call(document)
const openedFromIcon = () =>
  navigator.standalone === true || Boolean(globalThis.matchMedia?.('(display-mode: standalone)').matches)

/* Tela cheia. Android e iPad entram na hora. O Safari do iPhone não oferece isso a sites: lá o caminho
   é abrir pelo ícone da Tela de Início, e needsGuide pede para mostrar como se faz. */
export function useFullscreen() {
  const active = useSyncExternalStore(subscribeFullscreen, () => Boolean(fullscreenElement()))
  const [guide, setGuide] = useState(false)
  const entered = useRef(false)
  const toggle = useCallback(async () => {
    if (fullscreenElement()) return void leave()
    const root = document.documentElement,
      request = root.requestFullscreen ?? root.webkitRequestFullscreen
    if (!request) return setGuide(true)
    try {
      await request.call(root, {navigationUI: 'hide'})
      entered.current = true
    } catch {
      setGuide(true)
    }
  }, [])
  // Sair da mesa devolve o navegador normal: as outras telas não têm este botão.
  useEffect(
    () => () => {
      if (entered.current && fullscreenElement()) void leave()
    },
    []
  )
  return {active, toggle, guide, closeGuide: useCallback(() => setGuide(false), []), already: openedFromIcon()}
}
