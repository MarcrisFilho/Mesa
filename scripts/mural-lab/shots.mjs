// Capturas reais do caso "A Obsessão": node scripts/mural-lab/shots.mjs [pasta]
import {mkdir} from 'node:fs/promises'
import {join, resolve} from 'node:path'
import {CASE, openLab, uid} from './lab.mjs'
import {story} from './story.mjs'

const out = resolve(process.argv[2] ?? 'mural-lab-out')
await mkdir(out, {recursive: true})
const L = await openLab({rebuild: process.env.REBUILD !== '0'})
await story(L)
await L.admin(db =>
  db.query(
    `insert into public.tabletop_scenes(id,campaign_id,name,status,visibility) values($1,$2,'Vila à noite','active','campaign')`,
    [uid(301), CASE]
  )
)
const sharp = {deviceScaleFactor: 2}
const shot = (page, name) => page.screenshot({path: join(out, name + '.png')})
const settle = page => page.waitForTimeout(1300)

const table = await L.enter('helena', {path: `/campanhas/${CASE}/tabletop`, ...sharp})
await table.waitForTimeout(1500)
const skip = table.getByRole('button', {name: 'Pular tour'})
if (await skip.count()) await skip.click()
await table.waitForTimeout(500)
await shot(table, '01-tabletop-com-botao')

const master = await L.enter('mestre', sharp)
const helena = await L.enter('helena', sharp)
for (const page of [master, helena]) {
  await page
    .getByRole('button', {name: 'Fechar painel'})
    .click()
    .catch(() => {})
  await page.keyboard.press('0')
}
await settle(helena)
await shot(helena, '02-mural-jogador')
await shot(master, '03-mural-mestre')
await helena.mouse.move(640, 470)
for (let n = 0; n < 5; n++) await helena.mouse.wheel(0, -120)
await settle(helena)
await shot(helena, '04-mural-de-perto')

await helena.locator(`[data-item="${uid(1009)}"]`).focus()
await helena.keyboard.press('Enter')
await settle(helena)
await shot(helena, '05-leitor')
await helena.getByLabel('Comparar lado a lado com').selectOption({label: 'Laudo do legista'})
await settle(helena)
await shot(helena, '06-comparacao')
await helena.keyboard.press('Escape')
await helena.keyboard.press('Escape')
await helena.getByRole('button', {name: 'Arquivo de pistas'}).click()
await settle(helena)
await shot(helena, '07-arquivo-de-pistas')

await helena.keyboard.press('Escape')
await helena.getByRole('button', {name: 'Desenho, formas e regiões'}).click()
await settle(helena)
await shot(helena, '08-ferramentas')
await helena.keyboard.press('Escape')
await helena.keyboard.press('0')
await settle(helena)
await helena.keyboard.press('b')
await helena.mouse.click(960, 150)
await settle(helena)
await helena.getByLabel('Título do caderno').fill('O que sabemos do Otávio')
await helena
  .getByLabel('Texto do caderno')
  .fill(
    'Sumiu na noite do dia 12.\nA carta fala de uma porta que abre por dentro.\n\nPerguntar à dona Celeste sobre o chapéu.'
  )
await shot(helena, '08-caderno-aberto')
await helena.keyboard.press('Escape')
await settle(helena)
await shot(helena, '08-caderno-fechado')

await master.getByRole('button', {name: 'Acervo do mestre'}).click()
await settle(master)
await shot(master, '08-acervo')
await master.getByRole('button', {name: 'Editar e gerenciar acesso de Laudo do legista'}).click()
await settle(master)
await shot(master, '08-configuracoes')
await master.locator('.mural-drawer summary', {hasText: 'Páginas'}).click()
await master.getByRole('button', {name: 'Recortar ou cobrir'}).first().click()
await settle(master)
const paper = await master
  .locator('.mural-cropper img, .mural-cropper canvas')
  .first()
  .boundingBox()
  .catch(() => null)
if (paper) {
  await master.getByRole('button', {name: 'Cobrir com tarja'}).click()
  for (const y of [0.3, 0.42]) {
    await master.mouse.move(paper.x + paper.width * 0.12, paper.y + paper.height * y)
    await master.mouse.down()
    await master.mouse.move(paper.x + paper.width * 0.8, paper.y + paper.height * (y + 0.05), {steps: 5})
    await master.mouse.up()
  }
}
await shot(master, '09-recorte-e-tarja')

const central = await L.enter('mestre', {path: `/campanhas/${CASE}?aba=mural`, ...sharp})
await central.waitForTimeout(1500)
const tab = central
  .getByRole('button', {name: 'Mural e pistas'})
  .or(central.getByRole('tab', {name: 'Mural e pistas'}))
  .or(central.getByRole('link', {name: 'Mural e pistas'}))
if (await tab.count()) await tab.first().click()
await settle(central)
await shot(central, '10-central-do-mestre')

const phone = await L.enter('tomas', {
  viewport: {width: 390, height: 844},
  isMobile: true,
  hasTouch: true,
  deviceScaleFactor: 2,
})
await settle(phone)
await phone.getByRole('button', {name: 'Ajustar'}).tap()
await settle(phone)
await shot(phone, '11-celular-mural')
await phone.locator('.only-small').first().tap()
await settle(phone)
await shot(phone, '12-celular-lista')
await phone.locator('.mural-list li button:has(b:text-is("Laudo do legista"))').first().tap()
await settle(phone)
await shot(phone, '13-celular-leitor')
console.log(L.errors)
await L.stop()
process.exit(0)
