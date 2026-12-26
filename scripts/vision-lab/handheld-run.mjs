// Tabletop no celular, no Chrome com toque: área livre do mapa, dois dedos, lanterna no polegar,
// porta perto, menu, painéis e tela cheia (Android e a explicação do iPhone).
//   node scripts/vision-lab/handheld-run.mjs [pasta-de-saída]
import {mkdir} from 'node:fs/promises'
import {join, resolve} from 'node:path'
import {H, SCENE, TOKEN, W, openLab} from './lab.mjs'

const out = resolve(process.argv[2] ?? 'handheld-lab-out')
await mkdir(out, {recursive: true})
const L = await openLab()
let failed = 0
const wait = ms => new Promise(done => setTimeout(done, ms))
const ok = (value, text) => {
  if (!value) throw new Error(text)
}
const until = async (check, text, timeout = 6000) => {
  const start = performance.now()
  while (!(await check())) {
    if (performance.now() - start > timeout) throw new Error('Tempo esgotado: ' + text)
    await wait(40)
  }
}
const LYING = {width: 750, height: 266},
  STANDING = {width: 390, height: 664}
const PHONE = {viewport: LYING, isMobile: true, hasTouch: true, deviceScaleFactor: 2}
const walls = [
  [0, 300, 700, 300, 'wall', 'p1'],
  [700, 300, 760, 300, 'door', 'porta'],
  [760, 300, 1600, 300, 'wall', 'p2'],
].map(([ax, ay, bx, by, kind, id]) => ({id, a: [ax, ay], b: [bx, by], kind, secret: false}))

await L.admin(db => db.query('update public.tabletop_tokens set x=$2,y=$3 where id=$1', [TOKEN.ana, 730 / W, 420 / H]))
const record = await L.rpc('mestre', 'read_tabletop_vision', {p_scene: SCENE, p_known: null})
await L.rpc('mestre', 'publish_tabletop_vision', {
  p_scene: SCENE,
  p_expected: record.revision,
  p_spec: {mode: 'dark', width: W, height: H, range: 700, aperture: 60, reach: 200, walls},
})
await L.rpc('ana', 'set_tabletop_light', {p_token: TOKEN.ana, p_enabled: true, p_direction: 180})
const ana = await L.enter('ana', PHONE)
ana.setDefaultTimeout(6000)
await ana.waitForSelector('.tt-vision-mask[data-ready]', {timeout: 30_000})
const cdp = await ana.context().newCDPSession(ana)
const touch = (type, points) =>
  cdp.send('Input.dispatchTouchEvent', {type, touchPoints: points.map(([x, y], id) => ({x, y, id}))})
const shot = (name, page = ana) => page.screenshot({path: join(out, name + '.png')})
const world = () =>
  ana.evaluate(() => {
    const {left, top, width, height} = document.querySelector('.tt-world').getBoundingClientRect()
    return {left, top, width, height}
  })
const light = () =>
  L.admin(
    async db =>
      (await db.query('select enabled,direction from public.tabletop_token_lights where token_id=$1', [TOKEN.ana]))
        .rows[0]
  )
const spot = () =>
  L.admin(async db => {
    const {x, y} = (await db.query('select x,y from public.tabletop_tokens where id=$1', [TOKEN.ana])).rows[0]
    return [Number(x) * W, Number(y) * H]
  })
const center = async selector => {
  const box = await ana.locator(selector).boundingBox()
  return [box.x + box.width / 2, box.y + box.height / 2]
}
const own = `[data-token="${TOKEN.ana}"]`
const button = name => ana.getByRole('button', {name, exact: true})
const step = async (name, work) => {
  try {
    const detail = await work()
    console.log(`✔ ${name}${detail ? ' (' + detail + ')' : ''}`)
  } catch (error) {
    failed++
    console.log(`✖ ${name}: ${error.message.split('\n')[0]}`)
    await shot('falha-' + failed).catch(() => {})
  }
}
// Parte do mapa que ninguém cobre, por amostragem.
const freeShare = () =>
  ana.evaluate(() => {
    let free = 0,
      total = 0
    for (let x = 5; x < innerWidth; x += 10)
      for (let y = 5; y < innerHeight; y += 10) {
        total++
        if (document.elementFromPoint(x, y)?.closest('.tt-viewport')) free++
      }
    return free / total
  })

await step('Deitado: o mapa fica livre e a cena abre no personagem', async () => {
  await wait(500)
  await shot('1-deitado')
  const free = await freeShare()
  ok(free > 0.75, 'área livre ' + free)
  const [x, y] = await center(own)
  ok(Math.abs(x - LYING.width / 2) < 4 && Math.abs(y - LYING.height / 2) < 4, `token em ${x},${y}`)
  return Math.round(free * 100) + '% da tela para o mapa'
})

await step('Botões de 44 px, dentro da tela, em pé e deitado', async () => {
  for (const size of [{width: 360, height: 560}, STANDING, {width: 844, height: 340}, LYING]) {
    await ana.setViewportSize(size)
    await wait(200)
    const bad = await ana.evaluate(() =>
      [...document.querySelectorAll('.tt-hud button,.tt-hud-thumb button')]
        .map(item => [item.getAttribute('aria-label') ?? item.textContent, item.getBoundingClientRect()])
        .filter(
          ([, box]) =>
            box.width < 44 ||
            box.height < 44 ||
            box.left < 0 ||
            box.top < 0 ||
            box.right > innerWidth ||
            box.bottom > innerHeight
        )
        .map(([name]) => name)
    )
    ok(!bad.length, size.width + ': ' + bad)
    ok(await ana.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'rolagem lateral ' + size.width)
  }
  const [x] = await center(own)
  ok(Math.abs(x - LYING.width / 2) < 6, 'virar o celular perdeu o centro: ' + x)
})

await step('Dois dedos aproximam sem mover o token, mesmo começando em cima dele', async () => {
  const before = await world(),
    place = await spot(),
    [x, y] = await center(own)
  await touch('touchStart', [[x, y]])
  await touch('touchMove', [[x + 12, y]])
  await touch('touchStart', [
    [x + 12, y],
    [x + 60, y + 40],
  ])
  for (let n = 1; n <= 8; n++)
    await touch('touchMove', [
      [x + 12 - n * 4, y],
      [x + 60 + n * 5, y + 40],
    ])
  await wait(120)
  await touch('touchEnd', [])
  await wait(700)
  const after = await world(),
    now = await spot()
  ok(after.width > before.width * 1.4, `zoom ${before.width} para ${after.width}`)
  ok(Math.hypot(now[0] - place[0], now[1] - place[1]) < 1, 'o token andou')
  // Gesto de gente: vários passos e o dedo parado antes de soltar.
  await touch('touchStart', [[200, 150]])
  for (let n = 1; n <= 8; n++) {
    await touch('touchMove', [[200 + n * 5, 150 + n * 2]])
    await wait(20)
  }
  await wait(120)
  await touch('touchEnd', [])
  await wait(200)
  ok(Math.abs((await world()).left - after.left - 40) < 3, 'um dedo não arrastou o mapa depois do zoom')
})

await step('O centro leva ao personagem; arrastar o token anda e grava', async () => {
  await button('Ir até o meu personagem').tap()
  await wait(500)
  const place = await spot(),
    [x, y] = await center(own)
  ok(Math.abs(x - LYING.width / 2) < 4, 'não centralizou')
  await touch('touchStart', [[x, y]])
  for (let n = 1; n <= 6; n++) {
    await touch('touchMove', [[x + n * 8, y + n * 2]])
    await wait(20)
  }
  await wait(120)
  await touch('touchEnd', [])
  await until(async () => (await spot())[0] > place[0] + 10, 'gravar a posição')
  ok(!(await ana.locator('.tt-right-sidebar').count()), 'o painel abriu sozinho')
})

await step('Lanterna: arrastar em volta aponta e grava ao soltar; tocar no meio apaga e acende', async () => {
  const [x, y] = await center('.tt-stick'),
    before = await light(),
    map = await world()
  await touch('touchStart', [[x + 45, y]])
  for (let n = 1; n <= 9; n++) {
    const turn = (n / 9) * (Math.PI / 2)
    await touch('touchMove', [[x + Math.cos(turn) * 60, y - Math.sin(turn) * 60]])
    await wait(30)
  }
  await shot('2-apontando')
  ok(Number((await light()).direction) === Number(before.direction), 'gravou antes de soltar')
  await touch('touchEnd', [])
  await until(async () => Math.abs(Number((await light()).direction) - 270) < 3, 'gravar 270 graus')
  await touch('touchStart', [[x, y]])
  await touch('touchEnd', [])
  await until(async () => !(await light()).enabled, 'apagar')
  await shot('3-apagada')
  await wait(300)
  await touch('touchStart', [[x, y]])
  await touch('touchEnd', [])
  await until(async () => (await light()).enabled, 'acender')
  ok(Math.abs((await world()).left - map.left) < 1, 'o mapa andou junto com a lanterna')
})

await step('Porta ao alcance vira botão no polegar', async () => {
  await button('Pedir porta').tap()
  await button('Pedido enviado').waitFor()
  await shot('4-porta')
  const reply = await L.rpc('mestre', 'read_tabletop_vision', {p_scene: SCENE, p_known: null})
  ok(reply.requests.length === 1, 'pedidos: ' + reply.requests.length)
})

await step('Menu, ferramentas e painéis cabem deitado e em pé', async () => {
  for (const [name, size] of [
    ['deitado', LYING],
    ['em-pe', STANDING],
  ]) {
    await ana.setViewportSize(size)
    await wait(300)
    await shot('5-mesa-' + name)
    await button('Menu da mesa').tap()
    await wait(200)
    await shot('5-menu-' + name)
    ok(await ana.locator('.tt-header .back-link').isVisible(), 'sem volta para a campanha')
    await ana.locator('.tt-menu-item', {hasText: 'Equipe'}).tap()
    await ana.locator('.tt-side-content .tt-team').waitFor()
    await wait(200)
    await shot('5-equipe-' + name)
    ok(!(await ana.locator('.tt-page.is-menu-open').count()), 'o menu ficou aberto')
    await button('Recolher painel').tap()
    for (const panel of ['Meu personagem', 'Dados', 'Combate']) {
      await button(panel).tap()
      await wait(350)
      await shot('5-' + panel.split(' ').at(-1).toLowerCase() + '-' + name)
      // A bandeja de dados abre por cima do painel: fecha antes dele.
      const tray = ana.locator('.dice-tray')
      if (await tray.count()) await tray.locator('.dice-tray-head button').last().tap()
      await button('Recolher painel').tap()
    }
    await button('Ferramentas do mapa').tap()
    await ana.getByRole('button', {name: /^Desenhar/}).tap()
    await wait(200)
    await shot('5-ferramentas-' + name)
    await ana.getByRole('button', {name: /^Mover/}).tap()
    await button('Fechar ferramentas').tap()
  }
})

await step('Tela cheia entra e sai', async () => {
  await button('Tela cheia').tap()
  await until(() => ana.evaluate(() => Boolean(document.fullscreenElement)), 'entrar')
  await button('Sair da tela cheia').tap()
  await until(() => ana.evaluate(() => !document.fullscreenElement), 'sair')
})

await step('iPhone, sem tela cheia para sites: explica o ícone da Tela de Início', async () => {
  const iphone = await L.enter('bruno', {
    ...PHONE,
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1',
  })
  await iphone.evaluate(() => {
    delete Element.prototype.requestFullscreen
    delete Element.prototype.webkitRequestFullscreen
  })
  await iphone.getByRole('button', {name: 'Tela cheia', exact: true}).tap()
  await iphone.getByText('Adicionar à Tela de Início').waitFor()
  await wait(300)
  await shot('6-iphone', iphone)
  await iphone.getByRole('button', {name: 'Entendi'}).tap()
  await iphone.context().close()
})

await step('Mestre no celular', async () => {
  const master = await L.enter('mestre', PHONE)
  await wait(1200)
  await shot('7-mestre', master)
  await master.getByRole('button', {name: 'Painel do Mestre', exact: true}).tap()
  await wait(500)
  await shot('7-mestre-painel', master)
  await master.context().close()
})

await step('Computador continua como era', async () => {
  const desk = await L.enter('ana')
  await desk.waitForSelector('.tt-lantern')
  ok(await desk.locator('.topbar').isVisible(), 'sem cabeçalho')
  ok(!(await desk.locator('.tt-hud').count()), 'botões do celular no computador')
  await wait(500)
  await shot('8-computador', desk)
})
const errors = L.errors.filter(text => !/favicon/.test(text))
console.log(errors.length ? 'erros: ' + errors.slice(0, 6).join('\n') : 'sem erros no console')
await L.stop()
process.exit(failed || errors.length ? 1 : 0)
