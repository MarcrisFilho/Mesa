// Opções dos jogadores no Escuro, na bancada local (127.0.0.1): círculo pequeno, lanterna com borda
// gradual, luz do aliado e o modo Andar (WASD).
//   node scripts/vision-lab/players-shots.mjs [pasta-de-saída]
import {mkdir} from 'node:fs/promises'
import {join, resolve} from 'node:path'
import {H, SCENE, TOKEN, W, WALLS, openLab} from './lab.mjs'

const out = resolve(process.argv[2] ?? 'players-out')
await mkdir(out, {recursive: true})
const L = await openLab()
const wait = ms => new Promise(done => setTimeout(done, ms))
const ok = (value, text) => {
  if (!value) throw new Error(text)
  console.log('✔ ' + text)
}
const mask = (page, [x, y]) =>
  page.evaluate(
    ([x, y]) => {
      const canvas = document.querySelector('.tt-vision-mask')
      if (!canvas?.hasAttribute('data-ready')) return 255
      return canvas.getContext('2d').getImageData(Math.floor(x * canvas.width), Math.floor(y * canvas.height), 1, 1)
        .data[3]
    },
    [x / W, y / H]
  )
const ownAt = page =>
  page.locator('.tt-token.is-own').evaluate(node => [node.style.getPropertyValue('--tt-x'), node.style.cssText])
try {
  const record = await L.rpc('mestre', 'read_tabletop_vision', {p_scene: SCENE, p_known: null})
  await L.rpc('mestre', 'publish_tabletop_vision', {
    p_scene: SCENE,
    p_expected: record.revision,
    p_spec: {mode: 'dark', width: W, height: H, range: 800, aperture: 60, reach: 400, walls: WALLS},
  })
  // Ana de luz apagada; Bruno ilumina na direção de Ana.
  await L.rpc('ana', 'set_tabletop_light', {p_token: TOKEN.ana, p_enabled: false, p_direction: 0})
  await L.rpc('bruno', 'set_tabletop_light', {
    p_token: TOKEN.bruno,
    p_enabled: true,
    p_direction: (Math.atan2(580 - 685, 1080 - 689) * 180) / Math.PI,
  })
  const ana = await L.enter('ana'),
    bruno = await L.enter('bruno')
  await Promise.all([ana, bruno].map(page => page.waitForSelector('.tt-vision-mask[data-ready]', {timeout: 30_000})))
  await wait(800)
  await ana.screenshot({path: join(out, '1-ana-apagada-luz-de-bruno.png')})
  ok((await mask(ana, [1050, 590])) < 40, 'Ana enxerga em volta de si com a luz apagada')
  ok((await mask(ana, [950, 620])) < 200, 'Ana enxerga o trecho que a lanterna de Bruno ilumina')
  ok((await mask(ana, [700, 300])) === 255, 'fora de tudo continua escuro')

  // Bruno gira a lanterna na tela dele: Ana vê o trecho mudar sem recarregar.
  const before = await mask(ana, [950, 620])
  await bruno.getByRole('button', {name: 'Girar 5 graus no sentido horário'}).click()
  for (let i = 0; i < 17; i++) await bruno.getByRole('button', {name: 'Girar 5 graus no sentido horário'}).click()
  await wait(1500)
  ok((await mask(ana, [950, 620])) > before, 'a luz de Bruno saiu do trecho na tela de Ana (aviso recebido)')
  await bruno.screenshot({path: join(out, '2-bruno-gira.png')})

  // Ana acende e anda com WASD; a lanterna segue o mouse.
  await ana.getByRole('button', {name: /Luz apagada/}).click()
  await ana.getByRole('button', {name: 'Andar (Q)'}).click()
  const box = await ana.locator('.tt-world').boundingBox()
  await ana.mouse.move(box.x + (400 / W) * box.width, box.y + (700 / H) * box.height)
  const start = await ownAt(ana)
  await ana.keyboard.down('a')
  await wait(900)
  await ana.keyboard.up('a')
  await ana.keyboard.down('w')
  await wait(2500)
  await ana.keyboard.up('w')
  await wait(1200)
  const end = await ownAt(ana)
  ok(start[0] !== end[0], 'Ana andou com A e W')
  const saved = await L.admin(
    async db => (await db.query('select x,y from public.tabletop_tokens where id=$1', [TOKEN.ana])).rows[0]
  )
  ok(Number(saved.y) * H > 236, 'a parede barrou a subida: y gravado ' + Math.round(Number(saved.y) * H))
  await ana.screenshot({path: join(out, '3-ana-andou-ate-a-parede.png')})

  // Quadros com a lanterna seguindo o mouse em círculo por 3 s (duas lanternas e o círculo).
  await ana.evaluate(() => {
    window.__frames = []
    let last = performance.now()
    const tick = now => {
      window.__frames.push(now - last)
      last = now
      if (window.__frames.length < 100000) window.__raf = requestAnimationFrame(tick)
    }
    window.__raf = requestAnimationFrame(tick)
  })
  const center = [box.x + box.width / 2, box.y + box.height / 2]
  const began = Date.now()
  for (let turn = 0; Date.now() - began < 3000; turn++) {
    const angle = turn / 8
    await ana.mouse.move(center[0] + Math.cos(angle) * 200, center[1] + Math.sin(angle) * 150)
  }
  const frames = await ana.evaluate(() => {
    cancelAnimationFrame(window.__raf)
    return window.__frames.slice(2).sort((a, b) => a - b)
  })
  console.log(
    `quadros ao mirar com o mouse: ${frames.length}, P95 ${frames[Math.floor(frames.length * 0.95)].toFixed(1)} ms`
  )
  const writes = await L.admin(
    async db =>
      (await db.query('select direction from public.tabletop_token_lights where token_id=$1', [TOKEN.ana])).rows[0]
  )
  console.log('direção gravada depois de parar o mouse:', writes?.direction)
  await bruno.screenshot({path: join(out, '4-bruno-ve-ana-andar.png')})
} catch (error) {
  console.log('✖ ' + error.message)
  process.exitCode = 1
} finally {
  if (L.errors.length) console.log('erros:', L.errors.slice(0, 5))
  await L.stop()
  process.exit()
}
