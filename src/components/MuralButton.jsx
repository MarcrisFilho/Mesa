import {Waypoints} from 'lucide-react'
import {muralEnabled} from '../lib/mural-window.js'
import './mural-button.css'

// Mostra ou esconde a janela do mural (MuralWindow). Não importa nada do módulo do mural.
export default function MuralButton({
  open = false,
  onClick,
  buttonRef,
  className = 'tt-master-launch tt-mural-launch',
}) {
  if (!muralEnabled) return null
  return (
    <button
      type="button"
      ref={buttonRef}
      className={className}
      title="Abrir o mural de investigação numa janela"
      aria-controls="tt-mural-window"
      aria-expanded={open}
      onClick={onClick}
    >
      <Waypoints size={16} aria-hidden="true" />
      <span>Mural de Investigação</span>
    </button>
  )
}
