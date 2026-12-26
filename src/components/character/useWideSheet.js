import {useCallback, useEffect, useState} from 'react'

/* Modo horizontal da ficha. É preferência deste aparelho e desta conta: não vai para o servidor nem toca
   nos dados do personagem. A tela só muda quando o aparelho está mesmo deitado. */
const KEY = 'mesa:ficha-horizontal-v1:'
// Largura mínima: com o teclado aberto, um celular em pé fica mais largo do que alto e não conta.
const LYING = '(orientation: landscape) and (min-width: 560px)'
// Computador com mouse tem espaço para a ficha inteira: o botão não aparece lá.
const HANDHELD = '(pointer: coarse), (max-width: 950px)'

function useMedia(query) {
  const [matches, setMatches] = useState(() => Boolean(globalThis.matchMedia?.(query).matches))
  useEffect(() => {
    const media = globalThis.matchMedia?.(query)
    if (!media) return
    const change = () => setMatches(media.matches)
    change()
    media.addEventListener('change', change)
    return () => media.removeEventListener('change', change)
  }, [query])
  return matches
}
function read(key) {
  try {
    return localStorage.getItem(key) === '1'
  } catch {
    return false
  }
}

export default function useWideSheet(userId) {
  const key = KEY + (userId ?? '')
  const [chosen, setChosen] = useState(() => ({key, on: read(key)}))
  const on = chosen.key === key ? chosen.on : read(key)
  const lying = useMedia(LYING),
    handheld = useMedia(HANDHELD)
  const set = useCallback(
    next => {
      setChosen({key, on: next})
      try {
        if (next) localStorage.setItem(key, '1')
        else localStorage.removeItem(key)
      } catch {
        // Sem armazenamento local: vale só nesta aba.
      }
    },
    [key]
  )
  return {available: handheld, active: handheld && on && lying, waiting: handheld && on && !lying, set}
}
