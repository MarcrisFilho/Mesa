import {useCallback, useEffect, useRef, useState} from 'react'
import {MAX_ZOOM, clampZoom, pinchCamera, wheelCamera, zoomCameraAt} from '../../lib/tabletop-camera'

const applyTransform = (element, camera) => {
  if (!element) return
  element.style.transform = `translate(${camera.x}px,${camera.y}px) scale(${camera.zoom})`
  element.style.setProperty('--tt-inverse-zoom', 1 / camera.zoom)
}

// Câmera do Tabletop (zoom pela roda ou com dois dedos, arrasto do mapa e botões de zoom).
//
// Durante o gesto, o transform é aplicado direto no elemento do mundo e o valor
// vivo fica em cameraRef. O estado React `camera`, que re-renderiza a página,
// só é sincronizado no fim do arrasto ou quando a roda para.
export function useTabletopCamera({
  sceneId,
  panResetKey,
  initialZoom,
  loading,
  viewport,
  world,
  drag,
  onPanStart,
  maxZoom = MAX_ZOOM,
}) {
  const [camera, setCameraState] = useState({zoom: 1, x: 0, y: 0})
  const cameraRef = useRef(camera)
  const pan = useRef(null)
  const wheelFrame = useRef(0)
  const wheelNext = useRef(null)
  const wheelCommit = useRef(0)
  const pinching = useRef(false)
  const glideFrame = useRef(0)
  const limit = useRef(maxZoom)
  limit.current = maxZoom

  const cancelWheelCommit = () => {
    clearTimeout(wheelCommit.current)
    wheelCommit.current = 0
  }

  // Define a câmera a partir do valor vivo (cameraRef), nunca de um estado atrasado.
  const setCamera = useCallback(update => {
    cancelWheelCommit()
    cancelAnimationFrame(glideFrame.current)
    const next = typeof update === 'function' ? update(cameraRef.current) : update
    cameraRef.current = next
    setCameraState(next)
  }, [])

  useEffect(() => {
    cameraRef.current = camera
  }, [camera])

  // Leva a câmera até o lugar em um movimento curto. Um dedo no mapa interrompe.
  const glide = useCallback(
    target => {
      if (drag.current || pan.current || pinching.current) return
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) return setCamera(target)
      cancelWheelCommit()
      cancelAnimationFrame(glideFrame.current)
      const from = cameraRef.current,
        started = performance.now()
      const step = now => {
        if (drag.current || pan.current || pinching.current) return setCameraState(cameraRef.current)
        const done = Math.min(1, Math.max(0, (now - started) / 240)),
          at = done * (2 - done)
        const next = {
          zoom: from.zoom + (target.zoom - from.zoom) * at,
          x: from.x + (target.x - from.x) * at,
          y: from.y + (target.y - from.y) * at,
        }
        if (done === 1) return setCamera(target)
        cameraRef.current = next
        applyTransform(world.current, next)
        glideFrame.current = requestAnimationFrame(step)
      }
      glideFrame.current = requestAnimationFrame(step)
    },
    [setCamera] // eslint-disable-line react-hooks/exhaustive-deps
  )
  useEffect(() => () => cancelAnimationFrame(glideFrame.current), [])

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
      cancelAnimationFrame(glideFrame.current)
      const bounds = element.getBoundingClientRect()
      wheelNext.current = wheelCamera(wheelNext.current ?? cameraRef.current, event, bounds, limit.current)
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

  // Dois dedos dão zoom e arrastam. O segundo dedo cancela o que o primeiro começou (arrastar o mapa,
  // um token ou um desenho), então aproximar nunca move um token sem querer.
  useEffect(() => {
    const element = viewport.current
    if (!element || !sceneId) return
    const touches = new Map()
    let start = null,
      spent = false,
      frame = 0
    const points = () => [...touches.values()].slice(0, 2)
    const paint = () => {
      frame = 0
      if (!start) return
      const next = pinchCamera(start.camera, start.points, points(), start.bounds, limit.current)
      cameraRef.current = next
      applyTransform(world.current, next)
    }
    const down = event => {
      if (event.pointerType !== 'touch') return
      // Primeiro dedo na tela: um toque que sumiu sem avisar não pode contar como o outro.
      if (event.isPrimary && touches.size) {
        touches.clear()
        start = null
        spent = pinching.current = false
      }
      if (touches.size >= 2) return event.stopPropagation()
      const [first] = touches
      touches.set(event.pointerId, {x: event.clientX, y: event.clientY, target: event.target})
      if (!first) return
      event.stopPropagation()
      event.preventDefault()
      const [pointerId, {target}] = first
      target.dispatchEvent(new PointerEvent('pointercancel', {pointerId, pointerType: 'touch', bubbles: true}))
      cancelWheelCommit()
      cancelAnimationFrame(glideFrame.current)
      for (const id of touches.keys()) element.setPointerCapture(id)
      start = {camera: cameraRef.current, points: points(), bounds: element.getBoundingClientRect()}
      pinching.current = true
      spent = true
    }
    const move = event => {
      const touch = touches.get(event.pointerId)
      if (!touch) return
      touches.set(event.pointerId, {...touch, x: event.clientX, y: event.clientY})
      if (spent) event.stopPropagation()
      if (start) frame ||= requestAnimationFrame(paint)
    }
    const end = event => {
      // O cancelamento avisado acima não é um dedo que saiu.
      if (!event.isTrusted || !touches.has(event.pointerId)) return
      if (start) {
        cancelAnimationFrame(frame)
        paint()
        start = null
        pinching.current = false
        setCamera(cameraRef.current)
      }
      touches.delete(event.pointerId)
      if (spent) event.stopPropagation()
      if (!touches.size) spent = false
    }
    const listeners = {pointerdown: down, pointermove: move, pointerup: end, pointercancel: end}
    for (const [name, listener] of Object.entries(listeners)) element.addEventListener(name, listener, true)
    return () => {
      for (const [name, listener] of Object.entries(listeners)) element.removeEventListener(name, listener, true)
      cancelAnimationFrame(frame)
      pinching.current = false
    }
  }, [sceneId, loading, setCamera]) // eslint-disable-line react-hooks/exhaustive-deps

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
    cancelAnimationFrame(glideFrame.current)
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
      zoomCameraAt(
        value,
        value.zoom + step,
        bounds.left + bounds.width / 2,
        bounds.top + bounds.height / 2,
        bounds,
        limit.current
      )
    )
  }

  return {camera, cameraRef, pan, setCamera, startPan, movePan, endPan, zoomBy, glide}
}
