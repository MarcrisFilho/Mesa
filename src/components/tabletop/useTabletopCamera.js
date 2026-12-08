import {useCallback, useEffect, useRef, useState} from 'react'
import {clampZoom, wheelCamera, zoomCameraAt} from '../../lib/tabletop-camera'

const applyTransform = (element, camera) => {
  if (!element) return
  element.style.transform = `translate(${camera.x}px,${camera.y}px) scale(${camera.zoom})`
  element.style.setProperty('--tt-inverse-zoom', 1 / camera.zoom)
}

// Câmera do Tabletop (zoom pela roda, arrasto do mapa e botões de zoom).
//
// Durante o gesto, o transform é aplicado direto no elemento do mundo e o valor
// vivo fica em cameraRef. O estado React `camera`, que re-renderiza a página,
// só é sincronizado no fim do arrasto ou quando a roda para.
export function useTabletopCamera({sceneId, panResetKey, initialZoom, loading, viewport, world, drag, onPanStart}) {
  const [camera, setCameraState] = useState({zoom: 1, x: 0, y: 0})
  const cameraRef = useRef(camera)
  const pan = useRef(null)
  const wheelFrame = useRef(0)
  const wheelNext = useRef(null)
  const wheelCommit = useRef(0)

  const cancelWheelCommit = () => {
    clearTimeout(wheelCommit.current)
    wheelCommit.current = 0
  }

  // Define a câmera a partir do valor vivo (cameraRef), nunca de um estado atrasado.
  const setCamera = useCallback(update => {
    cancelWheelCommit()
    const next = typeof update === 'function' ? update(cameraRef.current) : update
    cameraRef.current = next
    setCameraState(next)
  }, [])

  useEffect(() => {
    cameraRef.current = camera
  }, [camera])

  // Cada cena abre no zoom inicial dela.
  useEffect(() => {
    setCamera({zoom: clampZoom(Number(initialZoom ?? 1)), x: 0, y: 0})
  }, [sceneId]) // eslint-disable-line react-hooks/exhaustive-deps

  // Encerra um arrasto pendente ao trocar de cena ou desmontar.
  useEffect(
    () => () => {
      const gesture = pan.current
      pan.current = null
      if (gesture?.frame) cancelAnimationFrame(gesture.frame)
      if (gesture?.element.hasPointerCapture(gesture.pointer)) gesture.element.releasePointerCapture(gesture.pointer)
    },
    [panResetKey]
  )

  useEffect(() => {
    const element = viewport.current
    if (!element || !sceneId) return
    const onWheel = event => {
      event.preventDefault()
      if (drag.current || pan.current) return
      const bounds = element.getBoundingClientRect()
      wheelNext.current = wheelCamera(wheelNext.current ?? cameraRef.current, event, bounds)
      if (wheelFrame.current) return
      wheelFrame.current = requestAnimationFrame(() => {
        wheelFrame.current = 0
        const latest = wheelNext.current
        wheelNext.current = null
        if (!latest || drag.current || pan.current) return
        applyTransform(world.current, latest)
        cameraRef.current = latest
        clearTimeout(wheelCommit.current)
        wheelCommit.current = setTimeout(() => {
          wheelCommit.current = 0
          setCameraState(cameraRef.current)
        }, 140)
      })
    }
    element.addEventListener('wheel', onWheel, {passive: false})
    return () => {
      element.removeEventListener('wheel', onWheel)
      if (wheelFrame.current) cancelAnimationFrame(wheelFrame.current)
      wheelFrame.current = 0
      wheelNext.current = null
      cancelWheelCommit()
    }
  }, [sceneId, loading]) // eslint-disable-line react-hooks/exhaustive-deps

  function startPan(event) {
    if (
      event.button !== 0 ||
      !event.isPrimary ||
      event.target.closest('.tt-token,button') ||
      pan.current ||
      drag.current
    )
      return
    onPanStart?.()
    if (!world.current) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    cancelWheelCommit()
    pan.current = {
      element: event.currentTarget,
      pointer: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      start: cameraRef.current,
      next: cameraRef.current,
      frame: 0,
    }
  }

  function movePan(event) {
    const current = pan.current
    if (current?.pointer !== event.pointerId) return
    current.next = {
      ...current.start,
      x: current.start.x + event.clientX - current.x,
      y: current.start.y + event.clientY - current.y,
    }
    if (current.frame) return
    current.frame = requestAnimationFrame(() => {
      current.frame = 0
      if (pan.current !== current || !world.current) return
      const next = current.next
      world.current.style.transform = `translate(${next.x}px,${next.y}px) scale(${next.zoom})`
    })
  }

  function endPan(event) {
    const current = pan.current
    if (current?.pointer !== event.pointerId) return
    if (event.type === 'pointerup') movePan(event)
    if (current.frame) cancelAnimationFrame(current.frame)
    pan.current = null
    if (current.element.hasPointerCapture(current.pointer)) current.element.releasePointerCapture(current.pointer)
    setCamera(current.next)
  }

  function zoomBy(step) {
    const bounds = viewport.current?.getBoundingClientRect()
    if (!bounds || drag.current || pan.current) return
    setCamera(value =>
      zoomCameraAt(value, value.zoom + step, bounds.left + bounds.width / 2, bounds.top + bounds.height / 2, bounds)
    )
  }

  return {camera, cameraRef, pan, setCamera, startPan, movePan, endPan, zoomBy}
}
