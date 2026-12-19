import {useCallback, useEffect, useRef, useState} from 'react'
import {ExternalLink} from 'lucide-react'
import MasterWindow from './tabletop/MasterWindow.jsx'
import {muralPath, openMural} from '../lib/mural-window.js'

// Janela do mural dentro do próprio site: mover, redimensionar e restaurar como a Central.
// O mural roda num quadro com a rota dele, então atalhos, estilos e medidas não se misturam
// com os do Tabletop. Fechar só esconde: reabrir é na hora e não baixa nada de novo.
export default function MuralWindow({campaignId, viewer, open, onClose, opener, raised, onRaise, className = ''}) {
  const frame = useRef(null)
  const [blocked, setBlocked] = useState(false)
  const [detached, setDetached] = useState(false)
  const front = useRef(onRaise)
  front.current = onRaise
  useEffect(() => {
    if (open) setDetached(false)
    else setBlocked(false)
  }, [open])
  // Clique dentro do quadro não chega à página de fora: avisa daqui que a janela veio à frente.
  const ready = useCallback(() => {
    const inner = frame.current?.contentWindow
    try {
      inner?.addEventListener('pointerdown', () => front.current?.(), true)
      if (!document.activeElement || document.activeElement.closest('#tt-mural-window')) inner?.focus()
    } catch {
      /* Quadro fora do site: só perde o "vir à frente". */
    }
  }, [])
  function detach() {
    if (openMural(campaignId) === 'blocked') {
      setBlocked(true)
      return
    }
    setDetached(true)
    onClose()
  }
  return (
    <MasterWindow
      viewer={viewer}
      opener={opener}
      open={open}
      keep={!detached}
      onClose={onClose}
      windowId="tt-mural-window"
      title="Mural de Investigação"
      titleOf="do Mural de Investigação"
      storageName="mural-window"
      sections={[]}
      className={'tt-mural-window ' + className}
      raised={raised}
      onRaise={onRaise}
      actions={
        <button
          type="button"
          className="tt-master-icon"
          aria-label="Abrir o mural fora do site"
          title="Abrir em uma janela separada, para outro monitor"
          onClick={detach}
        >
          <ExternalLink size={16} />
        </button>
      }
    >
      {blocked && (
        <p className="tt-mural-blocked" role="alert">
          O navegador bloqueou a janela separada.{' '}
          <a href={muralPath(campaignId)} target={'mesa-mural-' + campaignId} rel="opener">
            Abrir em outra aba
          </a>
        </p>
      )}
      <iframe
        ref={frame}
        src={muralPath(campaignId)}
        title="Mural de Investigação"
        allow="fullscreen; clipboard-write"
        onLoad={ready}
      />
    </MasterWindow>
  )
}
