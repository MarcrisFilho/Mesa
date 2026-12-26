import {memo, useLayoutEffect, useMemo, useRef} from 'react'
import {DEFAULT_LIGHT, compileWalls, createView, makeCanvas, paintMask} from '../../lib/tabletop-vision.js'
import {createSheets, paintLighting} from '../../lib/tabletop-lighting.js'
import {dressTokens, maskCap, readBodies} from '../tabletop/TabletopVision.jsx'
import '../tabletop/tabletop-vision.css'

const still = {at: () => null, away: () => false}

/* O que o grupo enxerga junto, em Claro e Escuro: a máscara de cada jogador é a mesma do Tabletop, e a
   TV mostra o ponto que pelo menos um deles vê. Redesenha quando chega outra projeção ou quando uma
   lanterna gira (`lanterns`). Lanterna nunca mexida vale acesa para leste, como no resto da mesa. */
export const CollectiveMask = memo(function CollectiveMask({scene, lanterns}) {
  const canvas = useRef(null)
  const dark = scene.mode === 'dark'
  const {geo, views, dress} = useMemo(() => {
    const geo = compileWalls(scene.walls ?? [], scene.width, scene.height)
    const players = scene.tokens.filter(token => token.player).map(({id, x, y}) => ({id, x: Number(x), y: Number(y)}))
    const lightOf = id => (lanterns ? lanterns.shown(id) : (scene.lights?.[id] ?? DEFAULT_LIGHT))
    const shared = {sceneId: scene.id, mode: scene.mode, geo, range: scene.range, aperture: scene.aperture, lightOf}
    const view = (observer, allies) => createView({...shared, observer, allies, light: () => lightOf(observer.id)})
    return {
      geo,
      views: players.map(player => view(player, [])),
      dress: players.length ? view(players[0], players) : null,
    }
  }, [scene, lanterns])
  useLayoutEffect(() => {
    const element = canvas.current,
      world = element.closest('.tt-world')
    const context = element.getContext('2d')
    let spare = null,
      sheets = null,
      frame = 0,
      slow = 0
    const resize = most => {
      const scale = Math.min(1, most / Math.max(scene.width, scene.height))
      element.width = Math.max(1, Math.round(scene.width * scale))
      element.height = Math.max(1, Math.round(scene.height * scale))
      spare = views.length > 1 ? makeCanvas(element.width, element.height)?.getContext('2d') : null
      sheets = dark ? createSheets(element.width, element.height) : null
    }
    resize(maskCap(dark))
    // Computador fraco com vários jogadores: a máscara, que é suave, perde definição antes de engasgar.
    const lighten = spent => {
      const size = Math.max(element.width, element.height)
      slow = spent > 14 ? slow + 1 : Math.max(0, slow - 1)
      if (slow < 6 || size <= 480) return
      slow = 0
      resize(size * 0.7)
      paint()
    }
    const paint = () => {
      frame = 0
      // Sem contexto o fundo preto do elemento continua cobrindo tudo.
      if (!context || context.isContextLost?.()) return
      const started = performance.now()
      const bodies = dark && world ? readBodies(world, scene) : []
      if (dark && dress) dressTokens(dress, still, bodies, scene, geo)
      const one = (target, view) => {
        target.setTransform(element.width / scene.width, 0, 0, element.height / scene.height, 0, 0)
        if (dark) paintLighting(target, view, scene.width, scene.height, {bodies, sheets})
        else paintMask(target, view, scene.width, scene.height)
      }
      context.setTransform(1, 0, 0, 1, 0, 0)
      context.globalCompositeOperation = 'source-over'
      context.fillStyle = '#000'
      context.fillRect(0, 0, element.width, element.height)
      views.forEach((view, n) => {
        if (n === 0) return one(context, view)
        if (!spare) return
        one(spare, view)
        context.setTransform(1, 0, 0, 1, 0, 0)
        context.globalCompositeOperation = 'destination-in'
        context.drawImage(spare.canvas, 0, 0)
      })
      element.dataset.ready = 'true'
      if (dark) lighten(performance.now() - started)
    }
    const soon = () => {
      frame ||= requestAnimationFrame(paint)
    }
    const lost = () => delete element.dataset.ready
    element.addEventListener('contextlost', lost)
    element.addEventListener('contextrestored', soon)
    // A sombra usa a arte do token: quando a imagem chega, desenha de novo.
    if (dark) world?.addEventListener('load', soon, true)
    const stop = lanterns?.subscribe(soon)
    paint()
    return () => {
      stop?.()
      cancelAnimationFrame(frame)
      element.removeEventListener('contextlost', lost)
      element.removeEventListener('contextrestored', soon)
      world?.removeEventListener('load', soon, true)
    }
  }, [scene, dark, views, dress, geo, lanterns])
  return <canvas ref={canvas} className="tt-vision-mask" aria-hidden="true" />
})
