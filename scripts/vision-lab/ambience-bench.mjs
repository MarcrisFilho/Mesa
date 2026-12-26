// Fluidez do Tabletop com e sem o Ambiente da cena, na bancada local (127.0.0.1), arrastando um token.
//   node scripts/vision-lab/ambience-bench.mjs <saida.json> [--segundos=60] [--rodadas=3] [--casos=sem,limpo,chuva,neblina] [--luz=free|dark] [--cpu=6]
// --cpu deixa o processador da página N vezes mais lento, no lugar de um aparelho fraco.
// "sem" não grava ambiente nenhum: também roda num checkout anterior ao recurso, para a medida de antes.
import {writeFile} from 'node:fs/promises'
import {H, SCENE, TOKEN, W, WALLS, openLab, uid} from './lab.mjs'

const option = (name, fallback) => {
  const found = process.argv.find(text => text.startsWith('--' + name + '='))
  return found ? found.slice(name.length + 3) : fallback
}
const seconds = Number(option('segundos', 60)),
  rounds = Number(option('rodadas', 3)),
  cases = option('casos', 'sem,limpo,chuva').split(','),
  light = option('luz', 'free'),
  slowdown = Number(option('cpu', 1))
const STATE = {limpo: ['original', 'clear', 0], chuva: ['night', 'rain', 3], neblina: ['night', 'fog', 3]}
const wait = ms => new Promise(done => setTimeout(done, ms))
const p95 = list => {
  const sorted = [...list].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length * 0.95)] ?? 0
}
const round = value => Number(value.toFixed(2))

const L = await openLab()
const out = []
try {
  await L.admin(async db => {
    for (let n = 0; n < 12; n++)
      await db.query(
        'insert into public.tabletop_tokens(id,scene_id,display_name,name_visible,x,y) values($1,$2,$3,true,$4,$5)',
        [uid(300 + n), SCENE, 'Peça ' + n, 0.12 + (n % 6) * 0.14, n < 6 ? 0.42 : 0.88]
      )
    await db.exec('delete from public.lab_changes')
  })
  if (light === 'dark') {
    const record = await L.rpc('mestre', 'read_tabletop_vision', {p_scene: SCENE, p_known: null})
    await L.rpc('mestre', 'publish_tabletop_vision', {
      p_scene: SCENE,
      p_expected: record.revision,
      p_spec: {mode: 'dark', width: W, height: H, range: 900, aperture: 60, reach: 400, walls: WALLS},
    })
    for (const who of ['ana', 'bruno'])
      await L.rpc(who, 'set_tabletop_light', {p_token: TOKEN[who], p_enabled: true, p_direction: 180})
  }
  const page = await L.enter('mestre')
  await page.waitForSelector('.tt-map img, img.tt-map')
  await page.waitForSelector('[data-token="' + uid(300) + '"]')
  await page.evaluate(() => {
    // Só mede: cada desenho da chuva vai de um clearRect ao último stroke antes do próximo quadro.
    const proto = CanvasRenderingContext2D.prototype,
      {clearRect, stroke} = proto
    window.bench = {gaps: [], draws: [], open: 0, last: 0}
    proto.clearRect = function (...args) {
      if (this.canvas.closest('.tt-ambience')) window.bench.open = performance.now()
      return clearRect.apply(this, args)
    }
    let strokes = 0
    proto.stroke = function (...args) {
      const result = stroke.apply(this, args)
      if (this.canvas.closest('.tt-ambience') && ++strokes % 3 === 0)
        window.bench.draws.push(performance.now() - window.bench.open)
      return result
    }
    const tick = now => {
      if (window.bench.last) window.bench.gaps.push(now - window.bench.last)
      window.bench.last = now
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Performance.enable')
  if (slowdown > 1) await cdp.send('Emulation.setCPUThrottlingRate', {rate: slowdown})
  const busy = async () => (await cdp.send('Performance.getMetrics')).metrics.find(m => m.name === 'TaskDuration').value
  let images = 0,
    rest = 0,
    socket = 0
  page.on('request', request => {
    const url = request.url()
    if (url.includes('/storage/v1/')) images++
    else if (url.includes('/rest/v1/')) rest++
  })
  const token = page.locator('[data-token="' + uid(300) + '"] .tt-token-hit')
  for (const name of cases) {
    const state = STATE[name]
    if (state) {
      const row = (
        await L.admin(db =>
          db.query('select revision from public.tabletop_scene_environment where scene_id=$1', [SCENE])
        )
      ).rows[0]
      await L.rpc('mestre', 'save_tabletop_scene_environment', {
        p_scene: SCENE,
        p_revision: row?.revision ?? 0,
        p_period: state[0],
        p_weather: state[1],
        p_level: state[2],
      })
      await wait(1500)
    }
    for (let n = 0; n < rounds; n++) {
      const box = await token.boundingBox(),
        map = await page.locator('.tt-world').boundingBox()
      const [x, y] = [box.x + box.width / 2, box.y + box.height / 2],
        radius = (120 / W) * map.width
      await page.mouse.move(x, y)
      await page.mouse.down()
      const before = {images, rest, socket: L.stats.get(uid(1))?.wsIn ?? 0}
      await page.evaluate(() => Object.assign(window.bench, {gaps: [], draws: [], last: 0}))
      const work = await busy()
      const start = performance.now()
      while (performance.now() - start < seconds * 1000) {
        const angle = (performance.now() - start) / 300
        await page.mouse.move(x + radius * Math.sin(angle), y - radius * (1 - Math.cos(angle)) * 0.4)
        await wait(8)
      }
      const spent = performance.now() - start,
        worked = (await busy()) - work
      const {gaps, draws} = await page.evaluate(() => ({gaps: window.bench.gaps, draws: window.bench.draws}))
      const seen = {images: images - before.images, rest: rest - before.rest}
      const messages = (L.stats.get(uid(1))?.wsIn ?? 0) - before.socket
      await page.mouse.move(x, y)
      await page.mouse.up()
      await wait(600)
      const line = {
        caso: name,
        luz: light,
        cpu: slowdown,
        rodada: n + 1,
        segundos: seconds,
        quadros: gaps.length,
        fps: round((gaps.length * 1000) / spent),
        ocupacao_pct: round((worked * 100_000) / spent),
        intervalo_p95_ms: round(p95(gaps)),
        acima_de_33ms: gaps.filter(gap => gap > 33.4).length,
        desenhos_chuva: draws.length,
        desenho_p95_ms: round(p95(draws)),
        imagens: seen.images,
        rest: seen.rest,
        mensagens_ws: messages,
      }
      out.push(line)
      console.log(JSON.stringify(line))
    }
  }
  if (process.argv[2] && !process.argv[2].startsWith('--'))
    await writeFile(process.argv[2], JSON.stringify(out, null, 1) + '\n')
  if (L.errors.length) console.log('erros no console:', L.errors.slice(0, 3))
} catch (error) {
  console.log('✖ ' + error.stack)
  process.exitCode = 1
} finally {
  await L.stop()
  process.exit()
}
