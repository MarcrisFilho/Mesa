import {useEffect, useRef, useState} from 'react'
import {
  isTokenDrag,
  normalizeRotation,
  persistTokenMove,
  persistTokenTransform,
  sameTokenTransform,
  tokenGesturePatch,
  tokenTransform,
} from '../../lib/tabletop-token-motion'

const units = {x: '%', y: '%', size: '', rotation: 'deg', flipped: ''}
const cssValue = (key, value) =>
  key === 'x' || key === 'y' ? value * 100 + units[key] : key === 'flipped' ? (value ? -1 : 1) : value + units[key]

function finishGesture(gesture) {
  if (gesture.frame) cancelAnimationFrame(gesture.frame)
  for (const key of Object.keys(units)) gesture.element.style.removeProperty('--tt-live-' + key)
  delete gesture.element.dataset.gesture
  if (gesture.capture.hasPointerCapture(gesture.pointer)) gesture.capture.releasePointerCapture(gesture.pointer)
}

export default function useTokenGestures({
  client,
  sceneId,
  currentScene,
  world,
  drag,
  pan,
  camera,
  canMove,
  blockMove,
  busy,
  onCarry,
  onSelect,
  onClear,
  onRow,
  onError,
  onRefresh,
}) {
  const [pending, setPending] = useState({})
  const queues = useRef(new Map())
  const liveTransform = token => ({...tokenTransform(token), ...queues.current.get(token.id)?.patch})

  useEffect(
    () => () => {
      const gesture = drag.current
      drag.current = null
      if (gesture) finishGesture(gesture)
    },
    [sceneId, drag]
  )

  function commit(token, origin, patch) {
    const fields = Object.keys(patch)
    if (!fields.length || sameTokenTransform({...origin, ...patch}, origin, fields)) return
    // Sala fechada: o servidor recusaria. Avisa já e o token volta para onde estava.
    const blocked = fields.includes('x') && blockMove?.(token, origin, patch)
    if (blocked) return onError(blocked)
    const previous = queues.current.get(token.id)
    const entry = {patch: {...previous?.patch, ...patch}}
    queues.current.set(token.id, entry)
    setPending(current => ({...current, [token.id]: entry.patch}))

    entry.result = (async () => {
      const prior = await previous?.result
      const base = prior && Number(prior.revision) >= Number(token.revision) ? prior : token
      try {
        const {row, conflict} =
          base.scene_id !== token.scene_id || !sameTokenTransform(base, origin, fields)
            ? {row: base, conflict: true}
            : fields.includes('x')
              ? await persistTokenMove(client, base, origin, patch, crypto.randomUUID())
              : await persistTokenTransform(client, base, origin, patch)
        if (currentScene.current === token.scene_id) {
          onRow(token.id, row.scene_id === token.scene_id ? row : null)
          if (conflict) onError('Outro participante alterou este token. A alteração mais recente foi mantida.')
        }
        return row
      } catch (cause) {
        if (currentScene.current === token.scene_id) {
          onError(
            cause?.message === 'Sala fechada'
              ? 'Essa sala está fechada. Peça ao mestre para abrir a porta.'
              : 'Não foi possível salvar a transformação do token. Confira o estado atual.'
          )
          void onRefresh().catch(() => {})
        }
        return prior ?? null
      } finally {
        if (queues.current.get(token.id) === entry) {
          queues.current.delete(token.id)
          setPending(current => {
            const next = {...current}
            delete next[token.id]
            return next
          })
        }
      }
    })()
  }

  function startToken(event, token, mode = 'move', corner) {
    event.stopPropagation()
    if (event.button !== 0 || !event.isPrimary || drag.current || pan.current || !world.current) return
    event.preventDefault()
    const allowed = canMove(token) && !busy
    if (mode !== 'move' && !allowed) return
    const capture = event.currentTarget,
      element = capture.closest('.tt-token')
    const rect = world.current.getBoundingClientRect(),
      zoom = camera.current.zoom
    const bounds = {
      left: rect.left + world.current.clientLeft * zoom,
      top: rect.top + world.current.clientTop * zoom,
      width: world.current.clientWidth * zoom,
      height: world.current.clientHeight * zoom,
    }
    if (!bounds.width || !bounds.height) return
    capture.setPointerCapture(event.pointerId)
    drag.current = {
      token,
      capture,
      element,
      allowed,
      mode,
      corner,
      bounds,
      zoom,
      pointer: event.pointerId,
      base: Number(element.style.getPropertyValue('--tt-base')),
      origin: liveTransform(token),
      startX: event.clientX,
      startY: event.clientY,
    }
  }

  function updateGesture(event, gesture) {
    const {clientX, clientY} = event
    if (!gesture.moved && isTokenDrag(clientX - gesture.startX, clientY - gesture.startY)) {
      gesture.moved = true
      if (gesture.mode === 'move') {
        gesture.element.dataset.gesture = 'move'
        onClear()
      }
    }
    if (gesture.allowed && (gesture.mode !== 'move' || gesture.moved))
      gesture.patch = tokenGesturePatch(gesture, clientX, clientY)
  }

  function matchingGesture(event) {
    const gesture = drag.current
    if (gesture?.pointer !== event.pointerId || gesture.capture !== event.currentTarget) return null
    event.stopPropagation()
    return gesture
  }

  function tokenMove(event) {
    const gesture = matchingGesture(event)
    if (!gesture) return
    updateGesture(event, gesture)
    if (!gesture.patch || gesture.frame) return
    gesture.frame = requestAnimationFrame(() => {
      gesture.frame = 0
      for (const [key, value] of Object.entries(gesture.patch))
        gesture.element.style.setProperty('--tt-live-' + key, cssValue(key, value))
      if (gesture.mode === 'move') onCarry?.(gesture.token, gesture.patch)
    })
  }

  function endToken(event) {
    const gesture = matchingGesture(event)
    if (!gesture) return
    updateGesture(event, gesture)
    drag.current = null
    if (gesture.patch) commit(gesture.token, gesture.origin, gesture.patch)
    if (gesture.mode === 'move' && gesture.patch) onCarry?.(gesture.token, gesture.patch, true)
    if (gesture.mode === 'move' && !gesture.moved) onSelect(gesture.token)
    finishGesture(gesture)
  }

  function cancelToken(event) {
    const gesture = matchingGesture(event)
    if (!gesture) return
    drag.current = null
    if (gesture.mode === 'move' && gesture.patch) onCarry?.(gesture.token, null)
    finishGesture(gesture)
  }

  function transformToken(token, change) {
    if (!canMove(token) || busy || drag.current || pan.current) return
    const origin = liveTransform(token)
    commit(token, origin, change(origin))
  }

  function adjustTokenAngle(event, token) {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    if (event.repeat) return
    transformToken(token, origin => ({
      rotation: normalizeRotation(origin.rotation + (event.key === 'ArrowLeft' ? -1 : 1)),
    }))
  }

  // Última linha salva depois dos movimentos ainda em envio; nada em envio devolve undefined.
  const settled = tokenId => queues.current.get(tokenId)?.result

  return {pending, settled, startToken, tokenMove, endToken, cancelToken, transformToken, adjustTokenAngle}
}
