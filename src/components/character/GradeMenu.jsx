import {useEffect, useLayoutEffect, useRef, useState} from 'react'
import {Check} from 'lucide-react'
import {TRAINING} from '../../domain/rules/registry'

const GAP = 4

/**
 * Janelinha para trocar o grau de uma perícia. Usa o popover do navegador: fica acima da ficha flutuante,
 * fecha com Escape ou ao tocar fora e devolve o foco ao grau que a abriu.
 */
export default function GradeMenu({anchor, name, value, fromOrigin, bonuses, onChoose, onClose}) {
  const menu = useRef(null)
  const [place, setPlace] = useState(null)
  const close = useRef(onClose)
  close.current = onClose
  useLayoutEffect(() => {
    const node = menu.current
    node.showPopover()
    const from = anchor.getBoundingClientRect(),
      {width, height} = node.getBoundingClientRect()
    const below = from.bottom + GAP
    setPlace({
      left: Math.max(8, Math.min(from.right - width, window.innerWidth - width - 8)),
      top: below + height > window.innerHeight - 8 ? Math.max(8, from.top - GAP - height) : below,
    })
  }, [anchor])
  // Só recebe foco depois de posicionada: escondida, o navegador ignora.
  useEffect(() => {
    if (place) menu.current.querySelector('[aria-checked="true"]')?.focus({preventScroll: true})
  }, [place])
  useEffect(() => {
    const node = menu.current
    const toggled = event => event.newState === 'closed' && close.current()
    // A lista rolou: a janelinha não fica solta longe da perícia. Um evento atrasado, com tudo no lugar, não a fecha.
    const top = anchor.getBoundingClientRect().top
    const scrolled = () => Math.abs(anchor.getBoundingClientRect().top - top) > 4 && close.current()
    node.addEventListener('beforetoggle', toggled)
    window.addEventListener('scroll', scrolled, true)
    window.addEventListener('resize', scrolled)
    return () => {
      node.removeEventListener('beforetoggle', toggled)
      window.removeEventListener('scroll', scrolled, true)
      window.removeEventListener('resize', scrolled)
    }
  }, [anchor])
  const onKeyDown = event => {
    const step = {ArrowDown: 1, ArrowUp: -1}[event.key]
    if (!step) return
    event.preventDefault()
    const items = [...menu.current.querySelectorAll('button:not(:disabled)')]
    items.at((items.indexOf(document.activeElement) + step) % items.length)?.focus()
  }
  return (
    <div
      className="grade-menu"
      popover="auto"
      role="menu"
      aria-label={`Grau de ${name}`}
      ref={menu}
      style={place ?? {visibility: 'hidden'}}
      onKeyDown={onKeyDown}
    >
      {Object.entries(TRAINING).map(([key, [label, bonus]]) => (
        <button
          key={key}
          type="button"
          role="menuitemradio"
          aria-checked={value === key}
          data-grade={key}
          disabled={fromOrigin && key === 'untrained'}
          title={fromOrigin && key === 'untrained' ? 'Treinada pela origem' : undefined}
          onClick={() => {
            anchor.focus({preventScroll: true})
            onChoose(key)
          }}
        >
          <span>{label}</span>
          {bonuses && <small>+{bonus}</small>}
          <Check size={14} aria-hidden="true" />
        </button>
      ))}
    </div>
  )
}
