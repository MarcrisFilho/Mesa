// Token movido por outra pessoa desliza até o lugar novo, na bancada local (127.0.0.1).
//   node scripts/vision-lab/slide-run.mjs
import {H, SCENE, TOKEN, W, WALLS, openLab} from './lab.mjs'

const L = await openLab()
const wait = ms => new Promise(done => setTimeout(done, ms))
const ok = (value, text) => {
  if (!value) throw new Error(text)
  console.log('✔ ' + text)
}
const px = ([x, y]) => `(${Math.round(x * W)}, ${Math.round(y * H)})`
// Anota onde o token está desenhado, quadro a quadro, até parar.
const record = (page, id) =>
  page.evaluate(id => {
    const path = (window.slidePath = [])
    const run = (window.slideRun = {})
    const step = () => {
      if (window.slideRun !== run) return
      const world = document.querySelector('.tt-world').getBoundingClientRect(),
        box = document.querySelector(`.tt-token[data-token="${id}"]`)?.getBoundingClientRect()
      path.push(
        box
          ? [
              (box.left + box.width / 2 - world.left) / world.width,
              (box.top + box.height / 2 - world.top) / world.height,
              performance.now(),
            ]
          : null
      )
      next()
    }
    // Mede depois dos outros desenhos do mesmo quadro: é o que a pessoa vê.
    const next = () => requestAnimationFrame(() => setTimeout(step))
    next()
  }, id)
const recorded = page =>
  page.evaluate(() => {
    window.slideRun = null
    return window.slidePath
  })
async function drag(page, id, [x, y]) {
  const world = await page.locator('.tt-world').boundingBox(),
    token = await page.locator(`.tt-token[data-token="${id}"]`).boundingBox()
  await page.mouse.move(token.x + token.width / 2, token.y + token.height / 2)
  await page.mouse.down()
  await page.mouse.move(world.x + (x / W) * world.width, world.y + (y / H) * world.height, {steps: 8})
  await page.mouse.up()
}
const far = (a, b) => Math.hypot((a[0] - b[0]) * W, (a[1] - b[1]) * H)
function check(name, path, from, to) {
  ok(path.every(Boolean), name + ': o token não some durante o trajeto')
  const start = [from[0] / W, from[1] / H],
    end = [to[0] / W, to[1] / H]
  ok(far(path.at(-1), end) < 4, `${name}: termina em ${px(path.at(-1))}`)
  const middle = path.filter(at => far(at, start) > 6 && far(at, end) > 6)
  const jump = Math.max(...path.slice(1).map((at, n) => far(at, path[n])))
  ok(middle.length > 5, `${name}: ${middle.length} quadros no caminho, maior passo ${Math.round(jump)} px`)
  ok(jump < far(start, end) / 2, name + ': sem salto')
  const back = path.slice(1).some((at, n) => far(at, end) > far(path[n], end) + 3)
  ok(!back, name + ': nunca volta para trás')
}
const publish = async mode => {
  const record = await L.rpc('mestre', 'read_tabletop_vision', {p_scene: SCENE, p_known: null})
  await L.rpc('mestre', 'publish_tabletop_vision', {
    p_scene: SCENE,
    p_expected: record.revision,
    p_spec: {mode, width: W, height: H, range: 800, aperture: 60, reach: 400, walls: WALLS},
  })
}
try {
  const [mestre, ana, bruno] = await Promise.all(['mestre', 'ana', 'bruno'].map(who => L.enter(who)))
  await Promise.all([mestre, ana, bruno].map(page => page.waitForSelector('.tt-token', {timeout: 30_000})))
  await wait(1500)
  let at = [1080, 580]
  // O destino do arrasto é medido na tela de quem moveu, já parado.
  const move = async (label, mover, id, to, watchers) => {
    for (const [, page] of watchers) await record(page, id)
    await drag(mover, id, to)
    await record(mover, id)
    await wait(1800)
    const own = await recorded(mover)
    ok(
      own.every(spot => spot && far(spot, own.at(-1)) < 3),
      label + ': para quem moveu, o token fica onde soltou'
    )
    for (const [name, page] of watchers) check(label + ', tela de ' + name, await recorded(page), at, to)
    at = to
  }
  await move(
    'Livre, Ana anda',
    ana,
    TOKEN.ana,
    [500, 400],
    [
      ['Bruno', bruno],
      ['mestre', mestre],
    ]
  )
  await move('Livre, mestre move Ana', mestre, TOKEN.ana, [1000, 600], [['Ana', ana]])
  await publish('clear')
  await wait(1500)
  await move('Claro, Ana anda', ana, TOKEN.ana, [700, 400], [['Bruno', bruno]])
  await publish('dark')
  await Promise.all([ana, bruno].map(page => page.waitForSelector('.tt-vision-mask[data-ready]', {timeout: 30_000})))
  await wait(1500)
  await move(
    'Escuro, Ana anda',
    ana,
    TOKEN.ana,
    [1050, 560],
    [
      ['Bruno', bruno],
      ['mestre', mestre],
    ]
  )
  await move('Escuro, mestre move Ana', mestre, TOKEN.ana, [800, 500], [['Ana', ana]])
  // Token sem lanterna: ninguém recebe posição ao vivo, só a final.
  const second = await L.enter('mestre2')
  await second.waitForSelector('.tt-vision-mask[data-ready]', {timeout: 30_000})
  await wait(1500)
  at = [1148, 116]
  await move('Escuro, mestre move o envelope', mestre, TOKEN.envelope, [700, 120], [['segundo mestre', second]])
  ok(!L.errors.length, 'nenhum erro no console')
} catch (error) {
  console.log('✖ ' + error.message)
  process.exitCode = 1
} finally {
  if (L.errors.length) console.log('erros:', L.errors.slice(0, 5))
  await L.stop()
  process.exit()
}
