import {useEffect, useRef, useState} from 'react'
import {walkStep} from '../../lib/tabletop-vision.js'

/* Modo andar: WASD move o próprio token. `geo` é uma função que devolve as barreiras atuais e `blocked` recusa passos (salas fechadas). Nada é gravado durante a caminhada; um único
   movimento vai ao servidor quando a pessoa solta as teclas. Paredes e portas fechadas
   conhecidas barram o passo, com deslize ao longo delas. */

const KEYS = {w: [0, -1], a: [-1, 0], s: [0, 1], d: [1, 0]}
const PAUSE = 260 // ms sem tecla antes de gravar
const TICK = 33 // ms entre atualizações de tela (cerca de 30 por segundo)

const typing = target =>
  target instanceof HTMLElement &&
  (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))

export default function useTokenWalk({enabled, token, scene, geo, blocked, onStep, onCommit}) {
  const [walk, setWalk] = useState(null)
  const state = useRef({keys: new Set(), position: null, frame: 0, last: 0, shown: 0, timer: 0})
  const latest = useRef({token, scene, geo, blocked, onStep, onCommit})
  latest.current = {token, scene, geo, blocked, onStep, onCommit}

  useEffect(() => {
    const current = state.current
    const finish = () => {
      clearTimeout(current.timer)
      current.timer = 0
      const {token: own, onCommit: commit} = latest.current
      const position = current.position
      current.position = null
      if (position && own && position.id === own.id) commit(own, position.x, position.y)
      setWalk(null)
    }
    if (!enabled || !token) {
      current.keys.clear()
      cancelAnimationFrame(current.frame)
      current.frame = 0
      if (current.position) finish()
      return
    }
    const loop = time => {
      const {token: own, scene: map, geo: getGeo, blocked, onStep: step} = latest.current
      const walls = getGeo?.() ?? null
      const elapsed = Math.min(80, time - (current.last || time))
      current.last = time
      let dx = 0,
        dy = 0
      for (const key of current.keys) {
        dx += KEYS[key][0]
        dy += KEYS[key][1]
      }
      if (!own || !map || (!dx && !dy)) {
        current.frame = 0
        current.last = 0
        return
      }
      const size = Math.hypot(dx, dy)
      const tokenPx = 0.09 * Math.min(map.width, map.height) * Number(own.size || 1)
      const distance = ((tokenPx * 3) / 1000) * elapsed * (current.slow ? 0.4 : 1)
      const from = current.position?.id === own.id ? current.position : {x: Number(own.x), y: Number(own.y)}
      const [px, py] = walkStep(
        walls,
        from.x * map.width,
        from.y * map.height,
        (dx / size) * distance,
        (dy / size) * distance,
        Math.max(2, tokenPx * 0.12),
        blocked
      )
      const x = Math.min(1, Math.max(0, px / map.width)),
        y = Math.min(1, Math.max(0, py / map.height))
      current.position = {id: own.id, x, y}
      if (time - current.shown >= TICK) {
        current.shown = time
        setWalk(current.position)
        step?.(current.position)
      }
      current.frame = requestAnimationFrame(loop)
    }
    const start = () => {
      clearTimeout(current.timer)
      current.timer = 0
      if (!current.frame) current.frame = requestAnimationFrame(loop)
    }
    const onDown = event => {
      const key = event.key.toLowerCase()
      current.slow = event.shiftKey
      if (!KEYS[key] || event.ctrlKey || event.metaKey || event.altKey || typing(event.target)) return
      if (document.querySelector('dialog[open]')) return
      // Antes dos atalhos da barra: A e D não trocam de ferramenta no modo andar.
      event.preventDefault()
      event.stopPropagation()
      current.keys.add(key)
      start()
    }
    const onUp = event => {
      current.slow = event.shiftKey
      const key = event.key.toLowerCase()
      if (!current.keys.delete(key)) return
      if (!current.keys.size && current.position) {
        // Mostra a posição final antes de gravar.
        setWalk(current.position)
        current.timer = setTimeout(finish, PAUSE)
      }
    }
    const onBlur = () => {
      current.keys.clear()
      if (current.position && !current.timer) current.timer = setTimeout(finish, PAUSE)
    }
    window.addEventListener('keydown', onDown, true)
    window.addEventListener('keyup', onUp, true)
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('keydown', onDown, true)
      window.removeEventListener('keyup', onUp, true)
      window.removeEventListener('blur', onBlur)
      cancelAnimationFrame(current.frame)
      current.frame = 0
      current.last = 0
      current.keys.clear()
      if (current.position) finish()
    }
  }, [enabled, token?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  return walk && walk.id === token?.id ? walk : null
}
