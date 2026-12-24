import {useLayoutEffect, useRef, useState} from 'react'
import {createPortal} from 'react-dom'
import {LayoutDashboard} from 'lucide-react'

// O botão mora no cabeçalho fixo (do site ou da janela do Tabletop), fora da área editável.
export default function LayoutTrigger({control}) {
  const [slot, setSlot] = useState(null)
  const place = useRef(null)
  useLayoutEffect(() => {
    const frame = control.context === 'window' ? place.current.closest('.tt-sheet-window') : document
    setSlot(
      frame?.querySelector(control.context === 'window' ? '[data-topbar-slot]' : '.topbar [data-topbar-slot]') ?? null
    )
  }, [])
  const button = (
    <button type="button" className="layout-trigger" aria-haspopup="dialog" onClick={control.openGallery}>
      <LayoutDashboard size={17} aria-hidden="true" />
      <span>Trocar layout</span>
    </button>
  )
  return slot ? (
    createPortal(button, slot)
  ) : (
    <div className="layout-trigger-row" ref={place}>
      {button}
    </div>
  )
}

export function LayoutNotices({control}) {
  const [closed, setClosed] = useState('')
  const text = control.late
    ? 'Seu layout demorou a chegar. A ficha abriu na original.'
    : control.failed
      ? 'Seus layouts não carregaram. A ficha abriu na original.'
      : control.unreadable || control.problem
  if (!text || closed === text) return null
  return (
    <div className="notice layout-notice" role="status">
      <span>{text}</span>
      {(control.late || control.failed) && (
        <button type="button" className="btn btn-outline" onClick={control.late ? control.accept : control.retry}>
          {control.late ? 'Usar meu layout' : 'Tentar novamente'}
        </button>
      )}
      <button type="button" className="btn btn-outline" onClick={() => setClosed(text)}>
        Fechar aviso
      </button>
    </div>
  )
}
