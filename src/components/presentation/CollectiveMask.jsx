import {memo, useLayoutEffect, useMemo, useRef} from 'react'
import {compileWalls, createView, makeCanvas, paintMask} from '../../lib/tabletop-vision.js'
import {createSheets, paintLighting} from '../../lib/tabletop-lighting.js'
import {dressTokens, maskCap, readBodies} from '../tabletop/TabletopVision.jsx'
import '../tabletop/tabletop-vision.css'

const DARK = {enabled: false, direction: 0}
const still = {at: () => null, away: () => false}

/* O que o grupo enxerga junto, em Claro e Escuro: a máscara de cada jogador é a mesma do Tabletop, e a
   TV mostra o ponto que pelo menos um deles vê. Só redesenha quando chega outra projeção. */
export const CollectiveMask = memo(function CollectiveMask({scene}) {
  const canvas = useRef(null)
  const dark = scene.mode === 'dark'
  const {geo, views, dress} = useMemo(() => {
    const geo = compileWalls(scene.walls ?? [], scene.width, scene.height)
    const players = scene.tokens.filter(token => token.player).map(({id, x, y}) => ({id, x: Number(x), y: Number(y)}))
    const lightOf = id => scene.lights?.[id] ?? DARK
    const shared = {sceneId: scene.id, mode: scene.mode, geo, range: scene.range, aperture: scene.aperture, lightOf}
    const view = (observer, allies) => createView({...shared, observer, allies, light: () => lightOf(observer.id)})
    return {
      geo,
      views: players.map(player => view(player, [])),
      dress: players.length ? view(players[0], players) : null,
    }
  }, [scene])
  useLayoutEffect(() => {
    const element = canvas.current,
      world = element.closest('.tt-world')
    const scale = Math.min(1, maskCap(dark) / Math.max(scene.width, scene.height))
    element.width = Math.max(1, Math.round(scene.width * scale))
    element.height = Math.max(1, Math.round(scene.height * scale))
    const context = element.getContext('2d')
    const spare = views.length > 1 ? makeCanvas(element.width, element.height)?.getContext('2d') : null
    const sheets = dark ? createSheets(element.width, element.height) : null
    let frame = 0
    const paint = () => {
      frame = 0
      // Sem contexto o fundo preto do elemento continua cobrindo tudo.
      if (!context || context.isContextLost?.()) return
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
    }
    const soon = () => {
      frame ||= requestAnimationFrame(paint)
    }
    const lost = () => delete element.dataset.ready
    element.addEventListener('contextlost', lost)
    element.addEventListener('contextrestored', soon)
    // A sombra usa a arte do token: quando a imagem chega, desenha de novo.
    if (dark) world?.addEventListener('load', soon, true)
    paint()
    return () => {
      cancelAnimationFrame(frame)
      element.removeEventListener('contextlost', lost)
      element.removeEventListener('contextrestored', soon)
      world?.removeEventListener('load', soon, true)
    }
  }, [scene, dark, views, dress, geo])
  return <canvas ref={canvas} className="tt-vision-mask" aria-hidden="true" />
})
