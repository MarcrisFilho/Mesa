// Arrastar da barra para o mural, com mouse e com toque: node scripts/mural-lab/carry.mjs [pasta]
import {mkdir} from 'node:fs/promises'
import {join, resolve} from 'node:path'
import {openLab, uid} from './lab.mjs'
import {story} from './story.mjs'

const out = resolve(process.argv[2] ?? 'mural-lab-out')
await mkdir(out, {recursive: true})
const L = await openLab({rebuild: process.env.REBUILD !== '0'})
await story(L)
let failed = 0
const check = (value, text) => {
  if (!value) failed++
  console.log(value ? 'ok   ' : 'FALHA', text)
}
const items = page =>
  page.evaluate(() =>
    [...window.__mural.store.state.items.values()].map(({id, kind, x, y, w, h, data}) => ({id, kind, x, y, w, h, data}))
  )
const shot = (page, name) => page.screenshot({path: join(out, name + '.png')})
const centerOf = async target => {
  const box = await target.boundingBox()
  return [box.x + box.width / 2, box.y + box.height / 2]
}
const tool = (page, name) => page.locator('.mural-rail,.mural-tray').getByRole('button', {name})
const pressed = page =>
  page.evaluate(() => document.querySelector('.mural-rail [aria-pressed="true"]')?.getAttribute('aria-label'))

const page = await L.enter('helena'),
  other = await L.enter('bento')
await page
  .getByRole('button', {name: 'Fechar painel'})
  .click()
  .catch(() => {})
await page.keyboard.press('0')
await page.waitForTimeout(900)

const SPOT = [700, 740]
const reset = async () => {
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await page.locator('.mural-notebook').waitFor({state: 'detached'})
  if (await page.locator('.mural-tray').count()) await page.keyboard.press('v')
}
const pull = async (from, to, {name, hold} = {}) => {
  const [x, y] = await centerOf(from)
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move((x + to[0]) / 2, (y + to[1]) / 2, {steps: 4})
  await page.mouse.move(...to, {steps: 6})
  if (name) await shot(page, name)
  if (hold) await page.waitForTimeout(hold)
  await page.mouse.up()
}
const NOTE = 'Nova nota (N)',
  CHALK = 'Desenho, formas e regiões'
const cases = [
  [null, NOTE, 'note'],
  [NOTE, 'Pergunta (Q)', 'question'],
  [NOTE, 'Hipótese (H)', 'hypothesis'],
  [NOTE, 'Texto livre (T)', 'text'],
  [NOTE, 'Linha do tempo', 'timeline'],
  [null, 'Caderno que abre ao clicar (B)', 'note'],
  [CHALK, 'Escrever com giz pelo teclado (G)', 'text'],
  [CHALK, 'Seta', 'shape'],
  [CHALK, 'Círculo', 'shape'],
  [CHALK, 'Retângulo', 'shape'],
  [CHALK, 'Região temática (R)', 'region'],
  [CHALK, 'Símbolo: Caveira', 'shape'],
]
for (const [open, name, kind] of cases) {
  if (open) await tool(page, open).click()
  const before = new Set((await items(page)).map(i => i.id))
  await pull(tool(page, name).last(), SPOT, {name: 'mao-' + cases.findIndex(c => c[1] === name)})
  const point = await page.evaluate(([x, y]) => {
    const view = document.querySelector('.react-flow__viewport'),
      m = new DOMMatrix(getComputedStyle(view).transform),
      r = document.querySelector('.mural-surface').getBoundingClientRect()
    return [(x - r.left - m.e) / m.a, (y - r.top - m.f) / m.a]
  }, SPOT)
  const fresh = (await items(page)).filter(i => !before.has(i.id)),
    [item] = fresh
  const near = item && Math.abs(item.x + item.w / 2 - point[0]) < 2 && Math.abs(item.y + item.h / 2 - point[1]) < 2
  check(fresh.length === 1 && item.kind === kind && near, `${name}: um item, no ponto em que soltou`)
  await page.waitForTimeout(250)
  if (['note', 'question', 'hypothesis', 'text'].includes(kind) && !item?.data.folded) {
    await page.keyboard.type('Escrito logo depois')
    await page.keyboard.press('Control+Enter')
    const text = (await items(page)).find(i => i.id === item.id).data.text
    check(text === 'Escrito logo depois', `${name}: já dá para escrever`)
  }
  await reset()
  check((await pressed(page)) === 'Selecionar e mover (V)', `${name}: a ferramenta volta ao cursor`)
  await page.evaluate(id => window.__mural.store.commit([{t: 'item', op: 'del', id}]), item?.id)
}

// Desistir e clicar continuam valendo.
const count = async () => (await items(page)).length
let before = await count()
await pull(tool(page, NOTE), await centerOf(tool(page, 'Desenho, formas e regiões')))
check((await count()) === before && (await pressed(page)) === 'Selecionar e mover (V)', 'soltar na barra desiste')
{
  const [x, y] = await centerOf(tool(page, NOTE))
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(...SPOT, {steps: 5})
  await page.keyboard.press('Escape')
  check((await page.locator('.mural-carried').count()) === 0, 'Esc larga o papel')
  await page.mouse.up()
  check((await count()) === before && (await page.locator('.mural-tray').count()) === 0, 'Esc não cria nada')
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 9, y + 4, {steps: 3})
  await page.mouse.up()
  check((await page.locator('.mural-tray').count()) === 1, 'mão trêmula no botão conta como clique')
  await page.mouse.click(...SPOT)
  check((await count()) === before + 1, 'clicar e clicar de novo ainda funciona')
  await reset()
}
await tool(page, 'Ligar com barbante (L)').focus()
await page.keyboard.press('Enter')
check((await pressed(page)) === 'Ligar com barbante (L)', 'teclado aciona o botão')
await reset()

const a = page.locator(`[data-item="${uid(1009)}"]`)
await pull(tool(page, 'Ligar com barbante (L)'), await centerOf(a))
check(await page.getByText('Agora clique na outra ponta').isVisible(), 'barbante solto num papel já começa nele')
await reset()
await pull(tool(page, 'Sinalizar um ponto (P)'), SPOT)
check((await page.locator('.mural-ping').count()) === 1, 'apontar solta o sinal no ponto')
before = await count()
const FILE = 'Pôr imagem ou documento na mesa (I)'
// Depois de 5 s o navegador não abre mais a janela sozinho: o lugar espera um clique no botão.
for (const hold of [0, 5500]) {
  const chooser = page.waitForEvent('filechooser', {timeout: 9000}).catch(() => null)
  await pull(tool(page, FILE), SPOT, {hold})
  if (hold) {
    check(await page.getByText('Agora clique em Arquivo').isVisible(), 'arquivo: aviso depois de segurar demais')
    await tool(page, FILE).click()
  }
  const dialog = await chooser
  check(Boolean(dialog), `arquivo: abre a escolha depois de segurar ${hold / 1000} s`)
  if (!dialog || hold) continue
  await dialog.setFiles('public/assets/sheet/attributes-wheel.webp')
  for (let n = 0; n < 60 && (await count()) === before; n++) await page.waitForTimeout(100)
  await page.waitForTimeout(300)
  const last = (await items(page)).at(-1),
    box = await page.locator(`[data-item="${last.id}"]`).boundingBox()
  check((await count()) === before + 1, 'arquivo entrou')
  check(
    Math.abs(box.x + box.width / 2 - SPOT[0]) < 12 && Math.abs(box.y + box.height / 2 - SPOT[1]) < 12,
    'arquivo caiu onde foi solto'
  )
}
// Só o que foi criado aqui: o caso tem pista reservada, que o outro não vê mesmo.
let missing = null
for (let n = 0; n < 40 && missing !== ''; n++) {
  await page.waitForTimeout(100)
  const mine = (await items(page)).filter(i => !i.id.startsWith('00000000')).map(i => i.id + i.kind),
    theirs = (await items(other)).filter(i => !i.id.startsWith('00000000')).map(i => i.id + i.kind)
  missing = [...mine.filter(i => !theirs.includes(i)), ...theirs.filter(i => !mine.includes(i))].join()
}
check(missing === '', 'outro jogador recebeu tudo ' + missing)

// Celular: o dedo sobe da barra de baixo com o papel.
const phone = await L.enter('iara', {viewport: {width: 390, height: 780}, hasTouch: true, isMobile: true})
await phone
  .getByRole('button', {name: 'Fechar painel'})
  .click({timeout: 2000})
  .catch(() => {})
await phone.waitForTimeout(700)
const cdp = await phone.context().newCDPSession(phone)
const finger = (type, x, y) =>
  cdp.send('Input.dispatchTouchEvent', {type, touchPoints: type === 'touchEnd' ? [] : [{x, y}]})
before = (await items(phone)).length
const [fx, fy] = await centerOf(tool(phone, NOTE))
await finger('touchStart', fx, fy)
for (let n = 1; n <= 10; n++) {
  await finger('touchMove', fx + (200 - fx) * (n / 10), fy + (380 - fy) * (n / 10))
  await phone.waitForTimeout(16)
}
await shot(phone, 'mao-celular')
await finger('touchEnd')
await phone.waitForTimeout(400)
check((await items(phone)).length === before + 1, 'celular: arrastar com o dedo põe a nota')

check(L.errors.length === 0, 'sem erro no console ' + L.errors.slice(0, 3).join(' | '))
await L.stop()
console.log(failed ? `${failed} falha(s)` : 'Tudo certo')
process.exit(failed ? 1 : 0)
