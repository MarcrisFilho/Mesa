import {useCallback, useEffect, useRef} from 'react'
import './token-carry.css'

const HOLD = 220,
  AWAY = 40

// Pegar uma ficha da lista e levar até o mapa, com mouse, caneta ou dedo. Os eventos nativos de
// arrastar do navegador não funcionam no toque nem deixam ver o token no tamanho que ele terá.
// `target`: elemento do mapa. `size`: lado do token na tela, em pixels. `onDrop(key, x, y)`.
export default function useTokenCarry({target, size, onDrop, onActive}) {
  const latest = useRef(null)
  latest.current = {target, size, onDrop, onActive}
  const stop = useRef(null)
  useEffect(() => () => stop.current?.(), [])
  return useCallback((event, {key, name}) => {
    if (event.button !== 0 || stop.current) return
    const card = event.currentTarget,
      source = card.closest('.tt-master-window, .encounter-window'),
      touch = event.pointerType === 'touch',
      from = {x: event.clientX, y: event.clientY},
      pointer = event.pointerId
    let ghost = null,
      away = false,
      last = from,
      timer
    const within = (box, {x, y}) => box && x >= box.left && x <= box.right && y >= box.top && y <= box.bottom
    const overMap = () => away && within(latest.current.target.current?.getBoundingClientRect(), last)
    const place = () => {
      if (!away && Math.hypot(last.x - from.x, last.y - from.y) > AWAY) {
        // A janela sai da frente para o token poder cair em qualquer ponto do mapa.
        away = true
        source?.classList.add('is-token-away')
      }
      ghost.style.translate = `${last.x}px ${last.y}px`
      ghost.classList.toggle('is-over', overMap())
    }
    const begin = () => {
      const side = Math.max(28, Math.min(220, latest.current.size()))
      ghost = document.createElement('div')
      ghost.className = 'tt-carry'
      ghost.style.setProperty('--carry', side + 'px')
      const image = card.querySelector('img')
      if (image?.currentSrc || image?.src) {
        const copy = document.createElement('img')
        copy.src = image.currentSrc || image.src
        copy.alt = ''
        ghost.append(copy)
      } else {
        const letter = document.createElement('span')
        letter.textContent = name.slice(0, 1).toUpperCase()
        ghost.append(letter)
      }
      document.body.append(ghost)
      document.documentElement.classList.add('is-carrying-token')
      latest.current.onActive?.(true)
      place()
    }
    const finish = () => {
      clearTimeout(timer)
      for (const [type, listener, options] of listeners) window.removeEventListener(type, listener, options)
      stop.current = null
      if (!ghost) return
      ghost.remove()
      source?.classList.remove('is-token-away')
      document.documentElement.classList.remove('is-carrying-token')
      latest.current.onActive?.(false)
      // O clique que o navegador dispara ao soltar não pode abrir a ficha. Só esse: um toque novo passa.
      const done = () => {
        window.removeEventListener('click', swallow, true)
        window.removeEventListener('pointerdown', done, true)
      }
      const swallow = click => {
        done()
        if (!click.detail) return
        click.preventDefault()
        click.stopPropagation()
      }
      window.addEventListener('click', swallow, true)
      window.addEventListener('pointerdown', done, true)
      setTimeout(done, 0)
    }
    const move = next => {
      if (next.pointerId !== pointer) return
      last = {x: next.clientX, y: next.clientY}
      if (ghost) place()
      else if (Math.hypot(last.x - from.x, last.y - from.y) > (touch ? 10 : 5)) {
        // No toque, mexer antes de segurar é rolar a lista.
        if (touch) finish()
        else begin()
      }
    }
    const up = next => {
      if (next.pointerId !== pointer) return
      last = {x: next.clientX, y: next.clientY}
      const drop = ghost && overMap()
      finish()
      if (drop) latest.current.onDrop(key, last.x, last.y)
    }
    const cancel = next => next.pointerId === pointer && finish()
    const escape = next => {
      if (next.key !== 'Escape' || !ghost) return
      next.preventDefault()
      next.stopPropagation()
      finish()
    }
    const hold = next => ghost && next.cancelable && next.preventDefault()
    const listeners = [
      ['pointermove', move, false],
      ['pointerup', up, false],
      ['pointercancel', cancel, false],
      ['keydown', escape, true],
      ['blur', finish, false],
      ['touchmove', hold, {passive: false}],
      ['contextmenu', hold, false],
    ]
    for (const [type, listener, options] of listeners) window.addEventListener(type, listener, options)
    stop.current = finish
    if (touch) timer = setTimeout(begin, HOLD)
  }, [])
}

/** Propriedades de um cartão que pode ser levado ao mapa. */
export const carryProps = (carry, item, enabled = true) =>
  carry && enabled
    ? {
        'data-carry': true,
        title: `Arraste ${item.name} para o mapa`,
        onPointerDown: event => carry(event, item),
        onDragStart: event => event.preventDefault(),
      }
    : {}
