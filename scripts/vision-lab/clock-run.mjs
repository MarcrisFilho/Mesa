// Calendário da campanha com mestre e jogadora, na bancada local (127.0.0.1).
//   node scripts/vision-lab/clock-run.mjs [pasta das capturas]
import {join} from 'node:path'
import {openLab} from './lab.mjs'

const out = process.argv[2]
const L = await openLab()
const wait = ms => new Promise(done => setTimeout(done, ms))
const ok = (value, text) => {
  if (!value) throw new Error(text)
  console.log('✔ ' + text)
}
const chip = page => page.locator('.tt-clock-chip')
const shot = async (page, name) => out && (await page.screenshot({path: join(out, name + '.png')}))
const reads = page => {
  const seen = {get: 0, rpc: 0}
  page.on('request', request => {
    if (request.url().includes('/rest/v1/campaign_clocks') && request.method() === 'GET') seen.get++
    if (request.url().includes('/rpc/save_campaign_clock') && request.method() === 'POST') seen.rpc++
  })
  return seen
}
try {
  const [mestre, ana] = await Promise.all(['mestre', 'ana'].map(who => L.enter(who)))
  await chip(mestre).waitFor()
  ok((await chip(mestre).innerText()).includes('Definir data'), 'mestre vê "Definir data" na campanha sem data')
  await wait(1000)
  ok((await chip(ana).count()) === 0, 'jogadora não vê nada enquanto não há data')
  const master = reads(mestre),
    player = reads(ana)

  await chip(mestre).click()
  const panel = mestre.locator('.tt-clock-panel')
  ok((await panel.count()) === 1 && master.get === 0, 'abrir o calendário não faz leitura')
  await panel.getByLabel('Ano').fill('1998')
  await panel.getByLabel('Mês', {exact: true}).selectOption('5')
  await panel.locator('[data-day="12"]').click()
  await panel.getByLabel('Hora', {exact: true}).fill('22:30')
  await chip(ana).waitFor()
  await ana.waitForFunction(() => document.querySelector('.tt-clock-chip')?.textContent.includes('~22h30'))
  ok((await chip(ana).innerText()).includes('ter, 12 mai 1998'), 'jogadora recebe data e hora sem recarregar')
  await shot(mestre, 'mestre')

  await wait(1500)
  const before = {...master},
    playerBefore = player.get
  for (let n = 0; n < 3; n++) await panel.getByRole('button', {name: 'Avançar 1 hora'}).click()
  await ana.waitForFunction(() => document.querySelector('.tt-clock-chip')?.textContent.includes('qua, 13 mai'))
  await wait(1200)
  ok((await chip(ana).innerText()).includes('~1h30'), 'três cliques em +1 h viram o dia')
  ok(master.rpc - before.rpc === 1 && master.get === before.get, 'mestre: uma gravação e nenhuma releitura')
  ok(player.get - playerBefore === 1, 'jogadora: uma leitura pequena')

  await panel.getByLabel('Mais ou menos').uncheck()
  await ana.waitForFunction(() => !document.querySelector('.tt-clock-chip')?.textContent.includes('~'))
  ok(true, 'hora exata aparece sem o "mais ou menos"')

  // Ano incompleto vale ao clicar fora, e Delete aqui dentro não mexe no mapa.
  await panel.getByLabel('Ano').fill('850')
  await mestre.mouse.click(1150, 480)
  ok((await panel.count()) === 0, 'clicar no mapa fecha o calendário')
  await ana.waitForFunction(() => document.querySelector('.tt-clock-chip')?.textContent.includes('mai 850'))
  ok(true, 'ano de três algarismos é aceito ao sair do campo')
  await mestre.locator('.tt-token').first().click()
  const tokens = await mestre.locator('.tt-token').count()
  await chip(mestre).click()
  await panel.getByRole('button', {name: 'Avançar 1 dia'}).press('Delete')
  await wait(500)
  ok((await mestre.locator('.tt-token').count()) === tokens, 'Delete no calendário não apaga o token selecionado')
  await panel.getByLabel('Ano').press('Escape')
  ok((await panel.count()) === 0, 'Esc fecha')

  await chip(ana).click()
  const view = ana.locator('.tt-clock-panel')
  ok((await view.locator('input,select,[data-day]').count()) === 0, 'jogadora só consulta')
  await shot(ana, 'jogadora')

  const phone = await L.enter('ana', {viewport: {width: 360, height: 740}, hasTouch: true, isMobile: true})
  await phone.getByRole('button', {name: 'Menu da mesa'}).tap()
  await chip(phone).tap()
  await wait(400)
  await shot(phone, 'celular-jogadora')
  const small = await L.enter('mestre2', {viewport: {width: 360, height: 740}, hasTouch: true, isMobile: true})
  await small.getByRole('button', {name: 'Menu da mesa'}).tap()
  await chip(small).tap()
  await wait(400)
  await shot(small, 'celular-mestre')
  for (const [name, page] of [
    ['jogadora', phone],
    ['mestre', small],
  ]) {
    const box = await page.locator('.tt-clock-panel').boundingBox()
    ok(box.x >= 0 && box.x + box.width <= 360, `360 px, ${name}: calendário cabe na tela`)
    ok(await page.evaluate(() => document.documentElement.scrollWidth <= 360), `360 px, ${name}: sem rolagem lateral`)
  }
  ok(!L.errors.length, 'nenhum erro no console')
} catch (error) {
  console.log('✖ ' + error.message)
  process.exitCode = 1
} finally {
  if (L.errors.length) console.log('erros:', L.errors.slice(0, 5))
  await L.stop()
  process.exit()
}
