// Custo do cálculo da visão e tamanho da leitura, sem navegador: node scripts/vision-lab/bench.mjs
import {compileWalls, createView} from '../../src/lib/tabletop-vision.js'

const W = 4000,
  H = 2500
let seed = 7
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
for (const count of [50, 200, 800]) {
  const walls = Array.from({length: count}, () => {
    const x = Math.round(random() * (W - 200)),
      y = Math.round(random() * (H - 200))
    return random() < 0.5 ? [x, y, x + 200, y] : [x, y, x, y + 200]
  })
  const geo = compileWalls(walls, W, H)
  const light = {enabled: true, direction: 0}
  const times = {poligono: [], giro: []}
  for (let n = 0; n < 60; n++) {
    const view = createView({
      sceneId: 's',
      mode: 'dark',
      geo,
      observer: {id: 't', x: random(), y: random()},
      covered: '',
      range: 800,
      aperture: 60,
      light: () => light,
    })
    let start = performance.now()
    view.polygon()
    times.poligono.push(performance.now() - start)
    light.direction = (n * 7) % 360
    start = performance.now()
    for (let t = 0; t < 40; t++) view.sees(random(), random())
    times.giro.push(performance.now() - start)
  }
  const p95 = list => list.sort((a, b) => a - b)[Math.floor(list.length * 0.95)].toFixed(2) + ' ms'
  console.log(
    `${count} paredes: polígono P95 ${p95(times.poligono)}, teste de 40 alvos por giro P95 ${p95(times.giro)}, leitura do jogador ${(JSON.stringify(walls).length / 1024).toFixed(1)} KB`
  )
}
