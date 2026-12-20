import {useCallback, useEffect, useRef, useState} from 'react'
import {canUse3D} from './folder-motion.js'
import './folder-stage.css'

const CLOSED = '/assets/pasta/pasta-fechada-v1.webp'
const OPENED = '/assets/pasta/pasta-aberta-v1.webp'
const fineHover = () => globalThis.matchMedia?.('(hover: hover) and (pointer: fine)').matches

/*
 * Pasta de personagem. Começa nas imagens do kit; com `live`, baixa o 3D e troca
 * depois do primeiro quadro válido. Sem WebGL ou com movimento reduzido, fica
 * nas imagens e todas as ações continuam iguais.
 */
export default function FolderStage({id, name, role, open = false, live = false, priority = false, className = ''}) {
  const canvasRef = useRef(null)
  const sceneRef = useRef(null)
  const shown = useRef({id, name, role, open})
  const [status, setStatus] = useState('poster')
  const [stopped, setStopped] = useState(false)
  const start = live && !stopped

  useEffect(() => {
    if (!start || !canUse3D()) return
    let active = true
    const canvas = document.createElement('canvas')
    canvas.className = 'folder-stage-canvas'
    canvas.setAttribute('aria-hidden', 'true')
    canvasRef.current.append(canvas)
    const back = () => {
      if (!active) return
      sceneRef.current = null
      setStatus('poster')
      setStopped(true)
    }
    const media = globalThis.matchMedia('(prefers-reduced-motion: reduce)')
    media.addEventListener('change', back)
    let scene = null
    import('./folder-scene.js')
      .then(({createFolderScene}) => {
        if (!active) return null
        const {open: isOpen, ...label} = shown.current
        return createFolderScene(canvas, {
          label,
          open: isOpen,
          onReady: () => active && setStatus('live'),
          onLost: back,
        })
      })
      .then(created => {
        scene = created
        if (!active) return created?.dispose()
        sceneRef.current = created
        // O que mudou durante o download entra agora.
        created?.setLabel(shown.current)
        created?.setOpen(shown.current.open)
      })
      .catch(back)
    const observer = new ResizeObserver(() => sceneRef.current?.resize())
    observer.observe(canvas)
    return () => {
      active = false
      media.removeEventListener('change', back)
      observer.disconnect()
      scene?.dispose()
      sceneRef.current = null
      canvas.remove()
      setStatus('poster')
    }
  }, [start])

  useEffect(() => {
    const before = shown.current
    const next = {id, name, role, open}
    shown.current = next
    const scene = sceneRef.current
    if (!scene) return
    if (before.id !== id) scene.swap(next, open)
    else {
      if (before.name !== name || before.role !== role) scene.setLabel(next)
      if (before.open !== open) scene.setOpen(open)
    }
  }, [id, name, role, open])

  const move = useCallback(event => {
    if (!sceneRef.current || !fineHover()) return
    const box = event.currentTarget.getBoundingClientRect()
    sceneRef.current.setPointer(
      ((event.clientX - box.left) / box.width) * 2 - 1,
      ((event.clientY - box.top) / box.height) * 2 - 1
    )
  }, [])

  return (
    <div
      className={`folder-stage ${className}`.trim()}
      data-open={open}
      data-status={status}
      onPointerMove={move}
      onPointerLeave={() => sceneRef.current?.setPointer(0, 0)}
      aria-hidden="true"
    >
      <img
        className="folder-stage-poster is-closed"
        src={CLOSED}
        alt=""
        width="900"
        height="900"
        decoding="async"
        draggable="false"
        fetchPriority={priority ? 'high' : undefined}
      />
      <PosterOpen open={open} />
      <div ref={canvasRef} className="folder-stage-live" />
    </div>
  )
}

/* A imagem aberta só é pedida quando a pasta abre pela primeira vez. */
function PosterOpen({open}) {
  const [wanted, setWanted] = useState(open)
  if (open && !wanted) setWanted(true)
  if (!wanted) return null
  return (
    <img
      className="folder-stage-poster is-open"
      src={OPENED}
      alt=""
      width="900"
      height="900"
      decoding="async"
      draggable="false"
    />
  )
}

/* Miniatura da coleção: render do mesmo objeto, 5 kB, uma só imagem para todas as linhas. */
export function FolderThumb() {
  return <img className="folder-thumb" src="/assets/pasta/pasta-mini-v1.webp" alt="" width="56" height="56" />
}
