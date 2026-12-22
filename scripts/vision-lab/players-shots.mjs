// Opções dos jogadores no Escuro, na bancada local (127.0.0.1): círculo pequeno, lanterna com borda
// gradual, luz do aliado e mira segurando a roda do mouse.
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
  ok((await mask(ana, [1050, 590])) < 190, 'Ana enxerga em volta de si com a luz apagada')
  ok((await mask(ana, [950, 620])) < 200, 'Ana enxerga o trecho que a lanterna de Bruno ilumina')
  ok((await mask(ana, [700, 300])) >= 225, 'fora de tudo só há penumbra')

  // Bruno gira a lanterna na tela dele: Ana vê o trecho mudar sem recarregar.
  const before = await mask(ana, [950, 620])
  await bruno.getByRole('button', {name: 'Girar 5 graus no sentido horário'}).click()
  for (let i = 0; i < 17; i++) await bruno.getByRole('button', {name: 'Girar 5 graus no sentido horário'}).click()
  await wait(1500)
  ok((await mask(ana, [950, 620])) > before, 'a luz de Bruno saiu do trecho na tela de Ana (aviso recebido)')
  await bruno.screenshot({path: join(out, '2-bruno-gira.png')})

  // Ana acende e mira segurando a roda do mouse no mapa.
  await ana.getByRole('button', {name: /Luz apagada/}).click()
  const box = await ana.locator('.tt-world').boundingBox()
  const point = ([x, y]) => [box.x + (x / W) * box.width, box.y + (y / H) * box.height]
  await ana.mouse.move(...point([1080, 420]))
  await ana.mouse.down({button: 'middle'})
  await ana.mouse.move(...point([1300, 580]), {steps: 6})
  await ana.mouse.up({button: 'middle'})
  await wait(900)
  const saved = await L.admin(
    async db =>
      (await db.query('select direction from public.tabletop_token_lights where token_id=$1', [TOKEN.ana])).rows[0]
  )
  ok(Math.abs(Number(saved?.direction) - 0) < 2, 'a roda do mouse mirou para leste e gravou: ' + saved?.direction)
  ok((await mask(ana, [1250, 580])) < 130, 'Ana ilumina o ponto mirado')
  ok((await ana.locator('.tt-token.is-own').count()) === 1, 'o token de Ana continua no lugar')
  await ana.screenshot({path: join(out, '3-ana-mirou-com-botao-direito.png')})
} catch (error) {
  console.log('✖ ' + error.message)
  process.exitCode = 1
} finally {
  if (L.errors.length) console.log('erros:', L.errors.slice(0, 5))
  await L.stop()
  process.exit()
}
