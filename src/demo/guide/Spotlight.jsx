import {useEffect, useRef} from 'react'
import {findTarget, isShown} from './targets.js'

const PAD = 5

// O meio do alvo está dentro da área do módulo e nada de fora dele recebe o toque no lugar?
const isReachable = element => {
  const box = element.getBoundingClientRect(),
    x = box.x + box.width / 2,
    y = box.y + box.height / 2
  const hit = document.elementFromPoint(x, y)
  return Boolean(hit) && (element.contains(hit) || hit.contains(element))
}
// O contorno não passa por cima do guia nem da barra quando o alvo rola para fora.
const isFramed = element => {
  const area = element.closest('.demo-main-area')?.getBoundingClientRect()
  if (!area) return true
  const box = element.getBoundingClientRect()
  return box.bottom > area.top + 8 && box.top < area.bottom - 8
}

// Contorno em volta do alvo real. Acompanha rolagem, zoom, tamanho e orientação, não recebe
// cliques e some com a etapa.
export default function Spotlight({names, state, onShown}) {
  const rings = useRef(null),
    latest = useRef(state)
  useEffect(() => {
    latest.current = state
  }, [state])
  const key = names.join()
  useEffect(() => {
    const wanted = key ? key.split(',') : []
    let frame = 0,
      elements = [],
      shown = null,
      last = ''
    let count = 0
    const draw = () => {
      frame = requestAnimationFrame(draw)
      if (!rings.current) return
      // De tempos em tempos procura de novo: um dos alvos pode ter entrado na tela depois.
      if (count++ % 30 === 0 || !elements.length || elements.some(element => !element.isConnected || !isShown(element)))
        elements = wanted.flatMap(name => findTarget(name, latest.current))
      const modal = document.querySelector('dialog:modal')
      const boxes = elements
        .filter(element => isShown(element) && isFramed(element) && (!modal || modal.contains(element)))
        .map(element => element.getBoundingClientRect())
      const text = boxes.map(box => [box.x, box.y, box.width, box.height].map(Math.round).join()).join(';')
      if (text !== last) {
        last = text
        ;[...rings.current.children].forEach((ring, index) => {
          const box = boxes[index]
          ring.hidden = !box
          if (!box) return
          ring.style.transform = `translate(${box.x - PAD}px, ${box.y - PAD}px)`
          ring.style.width = box.width + PAD * 2 + 'px'
          ring.style.height = box.height + PAD * 2 + 'px'
        })
      }
      if (count % 15 === 1) {
        const visible = boxes.length > 0 && isReachable(elements.find(isShown))
        if (visible !== shown) onShown?.((shown = visible))
      }
    }
    draw()
    return () => cancelAnimationFrame(frame)
  }, [key, onShown])
  return (
    <div className="demo-rings" ref={rings} aria-hidden="true">
      <i hidden />
      <i hidden />
      <i hidden />
    </div>
  )
}
