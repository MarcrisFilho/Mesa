import {useCallback, useEffect, useLayoutEffect, useRef, useState} from 'react'
import {useReactFlow} from '@xyflow/react'
import {ItemBody} from './nodes.jsx'
import {useMuralContext} from './context.js'

const SLACK = 5
const LEAVE = 90

// Pegar uma ferramenta na barra e soltar no mural. `grab(nome, opções)` devolve o que vai no botão;
// um clique sem arrastar continua sendo só um clique.
export function useCarry(stage) {
  const {store, ui} = useMuralContext()
  const flow = useReactFlow()
  const [held, setHeld] = useState(null)
  const ghost = useRef(null),
    at = useRef(null),
    stop = useRef(null),
    dragged = useRef(false)

  // O papel anda direto no DOM: a barra não redesenha a cada movimento do mouse.
  const follow = useCallback(() => {
    const el = ghost.current
    if (!el || !at.current) return
    const {x, y, over} = at.current,
      from = stage().getBoundingClientRect()
    el.style.transform = `translate(${x - from.left}px, ${y - from.top}px) scale(${el.dataset.paper ? flow.getZoom() : 1})`
    el.classList.toggle('is-off', !over)
  }, [flow, stage])
  useLayoutEffect(follow, [held, follow])
  useEffect(() => () => stop.current?.(), [])

  const grab = (name, options) => ({
    'data-carry': '',
    onPointerDown: event => {
      dragged.current = false
      if (event.button !== 0 || !event.isPrimary) return
      stop.current?.()
      const button = event.currentTarget,
        {pointerId, clientX, clientY} = event
      let item = null
      const spot = e => {
        const under = document.elementFromPoint(e.clientX, e.clientY)
        const over = Boolean(under && stage()?.contains(under) && !under.closest('.mural-rail,.mural-tray'))
        at.current = {x: e.clientX, y: e.clientY, over}
        return over && under
      }
      const move = e => {
        if (e.pointerId !== pointerId) return
        spot(e)
        if (!dragged.current) {
          if (Math.hypot(e.clientX - clientX, e.clientY - clientY) < SLACK) return
          dragged.current = true
          button.setPointerCapture(pointerId)
          item = ui.blank(name, options)
          setHeld({name: name, item: item && {id: 'carry', author: store.getState().me, ...item}})
        }
        // Já saindo com o papel, a bandeja some da frente: ele pode ficar também embaixo dela.
        if (at.current.over || Math.hypot(e.clientX - clientX, e.clientY - clientY) > LEAVE)
          setHeld(old => (old && !old.away ? {...old, away: true} : old))
        follow()
      }
      // O navegador ainda manda um clique para o botão logo depois de soltar: só então a marca sai.
      const forget = () => setTimeout(() => (dragged.current = false))
      const end = () => {
        window.removeEventListener('pointermove', move)
        window.removeEventListener('pointerup', drop)
        window.removeEventListener('pointercancel', lost)
        window.removeEventListener('keydown', cancel, true)
        stop.current = null
        setHeld(null)
      }
      const drop = e => {
        if (e.pointerId !== pointerId) return
        const under = dragged.current && spot(e)
        end()
        if (under)
          ui.dropTool(name, item, flow.screenToFlowPosition({x: e.clientX, y: e.clientY}), {
            onto: under.closest('[data-item]')?.dataset.item,
          })
        // Soltou no próprio botão: a mão tremeu, vale como clique.
        else if (dragged.current && button.contains(document.elementFromPoint(e.clientX, e.clientY)))
          dragged.current = false
        forget()
      }
      const lost = e => {
        if (e.pointerId !== pointerId) return
        end()
        forget()
      }
      const cancel = e => {
        if (e.key !== 'Escape' || !dragged.current) return
        e.preventDefault()
        e.stopPropagation()
        end()
        window.addEventListener('pointerup', forget, {once: true})
      }
      window.addEventListener('pointermove', move)
      window.addEventListener('pointerup', drop)
      window.addEventListener('pointercancel', lost)
      window.addEventListener('keydown', cancel, true)
      stop.current = end
    },
    onClickCapture: event => {
      if (!dragged.current) return
      dragged.current = false
      event.preventDefault()
      event.stopPropagation()
    },
  })
  return {grab, held, ghost}
}

// O que está na mão: o próprio papel, no tamanho em que vai ficar, ou o desenho da ferramenta.
export function Carried({held, ghost, children}) {
  if (!held) return null
  const {item} = held
  return (
    <div ref={ghost} className="mural-carried" data-paper={item ? 'sim' : undefined} aria-hidden="true">
      {item ? (
        <div
          className={`mural-item is-${item.kind}`}
          style={{width: item.w, height: item.h, transform: `translate(-50%, -50%) rotate(${item.rot}deg)`}}
        >
          <ItemBody item={item} />
        </div>
      ) : (
        children
      )}
    </div>
  )
}
