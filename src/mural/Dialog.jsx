import {useEffect, useRef} from 'react'
import {X} from 'lucide-react'

// Janela sobre o mural: prende o foco, fecha com Esc e devolve o foco a quem abriu.
export function Dialog({title, onClose, className = '', children, actions, bare = false}) {
  const ref = useRef(null)
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    const before = document.activeElement
    const box = ref.current
    if (!box.contains(document.activeElement)) (box.querySelector('[data-focus]') ?? box).focus()
    const key = event => {
      const dialogs = document.querySelectorAll('.mural-dialog')
      if (dialogs[dialogs.length - 1] !== box) return
      if (event.key === 'Escape' && !event.defaultPrevented) {
        event.preventDefault()
        event.stopPropagation()
        close.current()
      } else if (event.key === 'Tab') {
        const stops = [
          ...box.querySelectorAll('button:not(:disabled),input:not(:disabled),select,textarea,a[href],[tabindex="0"]'),
        ].filter(el => el.offsetParent)
        const first = stops[0],
          last = stops[stops.length - 1]
        if (event.shiftKey && (document.activeElement === first || document.activeElement === box)) {
          event.preventDefault()
          last?.focus()
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault()
          first?.focus()
        }
      }
    }
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('keydown', key)
      if (before?.isConnected) before.focus?.({preventScroll: true})
    }
  }, [])
  return (
    <div className="mural-veil" onPointerDown={event => event.target === event.currentTarget && onClose()}>
      <section
        ref={ref}
        className={'mural-dialog ' + className}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
      >
        {!bare && (
          <header>
            <h2>{title}</h2>
            {actions}
            <button className="mural-icon" aria-label="Fechar" onClick={onClose}>
              <X aria-hidden="true" />
            </button>
          </header>
        )}
        {children}
      </section>
    </div>
  )
}
