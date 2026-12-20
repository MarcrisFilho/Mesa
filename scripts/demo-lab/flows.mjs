// Percursos e comportamentos da demonstração no Chrome. Uso: node scripts/demo-lab/flows.mjs [filtro]
import assert from 'node:assert/strict'
import {mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import {OUT, newVisitor, startBrowser, startSite} from './lab.mjs'

const filter = process.argv[2] ?? ''
const shots = join(OUT, 'capturas')
await mkdir(shots, {recursive: true})
const site = await startSite({rebuild: !process.argv.includes('--pronto')})
const browser = await startBrowser()
const results = []

const read = page => page.evaluate(() => JSON.parse(sessionStorage.getItem('mesa-demo')))
const main = page => page.locator('.demo-guide [data-demo="acao-guia"]')
const label = page => page.locator('.demo-guide-head .demo-kicker').innerText()
const shot = (page, name) => page.screenshot({path: join(shots, name + '.png')})
async function go(page, path) {
  await page.goto(site.origin + path)
}
async function until(page, test, what) {
  const end = Date.now() + 8000
  for (;;) {
    const state = await read(page)
    if (state && test(state)) return state
    if (Date.now() > end) assert.fail('Não aconteceu: ' + what)
    await page.waitForTimeout(60)
  }
}
const done = (state, mode, id) => state.guide.tours[mode].status[id] === 'done'
const closePaper = async page => {
  const button = page.getByRole('button', {name: 'Guardar papel'})
  if (await button.isVisible().catch(() => false)) await button.click()
}
async function act(page) {
  await main(page).waitFor()
  await main(page).click()
}
async function test(name, run, options = {}) {
  if (filter && !filter.startsWith('--') && !name.includes(filter)) return
  const visitor = await newVisitor(browser, site.origin, options)
  let error = null
  try {
    await run(visitor)
    assert.deepEqual(visitor.log.outside, [], 'houve pedido para fora')
    assert.deepEqual(visitor.log.errors, [], 'houve erro no console')
  } catch (reason) {
    error = reason
    await shot(visitor.context.pages().at(-1), 'falha-' + name.replace(/\W+/g, '-'))
    await shot(visitor.page, 'falha-' + name.replace(/\W+/g, '-') + '-principal')
  }
  results.push({name, error})
  console.log((error ? '✗ ' : '✓ ') + name + (error ? '\n  ' + String(error.stack).slice(0, 700) : ''))
  await visitor.context.close()
}
const reach = async (page, mode, id) => {
  // Coloca o percurso numa etapa pelo próprio índice ou avançando com Pular.
  await go(page, '/demo')
  await page.getByRole('button', {name: mode === 'simple' ? /tour simples/ : /Começar tour completo/}).click()
  for (let n = 0; n < 18; n++) {
    const state = await read(page)
    const at = state.guide.tours[mode].index
    if ((await page.evaluate(() => 0), STEPS[mode][at]) === id) return
    await page.getByRole('button', {name: 'Pular etapa'}).click()
    await until(page, next => next.guide.tours[mode].index > at, 'pular')
  }
}
const {FULL, SIMPLE} = await import('../../src/demo/guide/steps.js')
const STEPS = {simple: SIMPLE.map(step => step.id), full: FULL.map(step => step.id)}

// ------------------------------------------------------------------ percursos
await test('tour simples com a mão nos controles', async ({page, context}) => {
  await go(page, '/')
  await page.getByRole('link', {name: 'Visualização demo'}).first().click()
  await page.waitForURL('**/demo')
  await page.getByRole('button', {name: 'Começar tour simples'}).click()
  await page.getByRole('button', {name: 'Rolar Percepção'}).first().click()
  await until(page, state => done(state, 'simple', 'simples-percepcao'), 'rolagem')
  await page.locator('.kit-entry summary', {hasText: 'Bilhete amassado'}).click()
  await until(page, state => done(state, 'simple', 'simples-bilhete'), 'bilhete')
  await closePaper(page)
  await page.getByRole('button', {name: 'Ir para o Tabletop'}).click()
  const token = page.locator('.tt-token-hit'),
    desk = page.locator('[data-demo="mesa-chefe"]')
  await page.waitForTimeout(400)
  const [from, to] = [await token.boundingBox(), await desk.boundingBox()]
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, {steps: 12})
  await page.mouse.up()
  await until(page, state => done(state, 'simple', 'simples-token'), 'arraste do token')
  await page.locator('[data-demo="gaveta"]').click()
  await until(page, state => done(state, 'simple', 'simples-gaveta'), 'gaveta')
  await closePaper(page)
  const opening = context.waitForEvent('page')
  await page.locator('[data-demo="mural"]').click()
  const mural = await opening
  await mural.getByRole('button', {name: 'Ligar com barbante (L)'}).click()
  const papers = mural.locator('.react-flow__node')
  await papers.nth(1).waitFor()
  await mural.waitForTimeout(600)
  await papers.nth(0).click()
  await papers.nth(1).click()
  await page.waitForURL('**/demo/fim')
  await page.getByRole('heading', {name: 'Plataforma 4.'}).waitFor()
  const state = await read(page)
  assert.equal(
    SIMPLE.every(step => done(state, 'simple', step.id)),
    true
  )
})

await test('tour completo pelos botões do guia, 18 etapas', async ({page, context}) => {
  await go(page, '/demo')
  await page.getByRole('button', {name: 'Começar tour completo'}).click()
  let mural = null
  for (const [index, id] of STEPS.full.entries()) {
    const here = mural ?? page
    if (id === 'mural-conclusao') {
      await here.getByRole('button', {name: 'Plataforma 2'}).click()
      await here.locator('.demo-register [data-match]').waitFor()
      await shot(here, 'completo-18-errou')
      await here.getByRole('button', {name: 'Plataforma 4'}).click()
      break
    }
    if (id === 'mural-abrir') {
      const opening = context.waitForEvent('page')
      await act(page)
      mural = await opening
      await until(page, state => done(state, 'full', id), id)
      continue
    }
    const onward = here.getByRole('button', {name: /^Ir para/})
    await main(here).or(onward).first().waitFor()
    if (await onward.isVisible()) await onward.click()
    await main(here).waitFor()
    await here.waitForTimeout(350)
    await shot(here, `completo-${String(index + 1).padStart(2, '0')}`)
    for (let tries = 0; tries < 8 && !done(await read(page), 'full', id); tries++) {
      await act(here)
      await here.waitForTimeout(500)
    }
    await until(page, state => done(state, 'full', id), id)
    await closePaper(here)
    await here.keyboard.press('Escape').catch(() => {})
  }
  await page.waitForURL('**/demo/fim')
  const state = await read(page)
  assert.deepEqual(
    STEPS.full.filter(id => !done(state, 'full', id)),
    []
  )
  assert.equal(state.case.role, 'player')
  assert.equal(state.case.combat.status, 'ended')
  await shot(page, 'completo-fim')
})

await test('completo depois do simples, na mesma aba, não trava em etapa já feita', async ({page, context}) => {
  await context.addInitScript(() => {
    window.open = () => null
  })
  for (const mode of ['simple', 'full']) {
    await go(page, '/demo')
    await page.getByRole('button', {name: mode === 'simple' ? 'Começar tour simples' : 'Começar tour completo'}).click()
    for (let n = 0; n < 90 && !page.url().endsWith('/fim'); n++) {
      const here = page.getByRole('button', {name: 'Continuar nesta aba'})
      const onward = page.getByRole('button', {name: /^Ir para/})
      const platform = page.getByRole('button', {name: 'Plataforma 4'})
      await closePaper(page)
      if (await here.isVisible()) await here.click()
      else if (await onward.isVisible()) await onward.click()
      else if (await platform.isVisible()) await platform.click()
      else if (await main(page).isVisible()) await main(page).click()
      await page.waitForTimeout(350)
    }
    const state = await read(page)
    assert.deepEqual(
      STEPS[mode].filter(id => !done(state, mode, id)),
      []
    )
  }
})

await test('pular tudo chega ao fim com os itens marcados', async ({page}) => {
  await go(page, '/demo')
  await page.getByRole('button', {name: 'Começar tour completo'}).click()
  for (let n = 0; n < 18; n++) {
    await page.getByRole('button', {name: 'Pular etapa'}).click()
    await page.waitForTimeout(120)
  }
  await page.waitForURL('**/demo/fim')
  assert.equal(Object.values((await read(page)).guide.tours.full.status).filter(s => s === 'skipped').length, 18)
})

await test('voltar não duplica e avançar segue', async ({page}) => {
  await go(page, '/demo')
  await page.getByRole('button', {name: 'Começar tour simples'}).click()
  await act(page)
  await until(page, state => state.guide.tours.simple.index === 1, 'avanço')
  const rolls = (await read(page)).case.rolls.length
  await page.getByRole('button', {name: 'Voltar', exact: true}).last().click()
  await page.getByRole('button', {name: 'Avançar'}).click()
  await until(page, state => state.guide.tours.simple.index === 1, 'avançar')
  assert.equal((await read(page)).case.rolls.length, rolls)
})

await test('pausar, recarregar, retomar e trocar de tour mantêm o caso', async ({page}) => {
  await go(page, '/demo')
  await page.getByRole('button', {name: 'Começar tour simples'}).click()
  await act(page)
  await until(page, state => state.guide.tours.simple.index === 1, 'avanço')
  await page.getByRole('button', {name: 'Pausar guia'}).click()
  await page.reload()
  await page.getByRole('button', {name: 'Retomar'}).click()
  assert.match(await label(page), /02 \/ 06/i)
  await page.getByRole('button', {name: 'Trocar tour'}).click()
  await page.getByRole('button', {name: 'Começar tour completo'}).click()
  await page.locator('[data-demo="pasta"]').waitFor()
  const state = await read(page)
  assert.equal(state.case.rolls.length, 1)
  await page.getByRole('button', {name: 'Trocar tour'}).click()
  await page.getByRole('button', {name: 'Recomeçar o caso'}).click()
  await page
    .locator('dialog')
    .getByRole('button', {name: /Recomeçar/})
    .click()
  await until(page, next => next.case.rolls.length === 0, 'reinício')
})

for (const module of ['ficha', 'tabletop', 'mural'])
  await test('link direto: ' + module, async ({page}) => {
    await go(page, '/demo/' + module)
    await page.locator('.demo-guide.is-free').waitFor()
    assert.equal(await page.locator('.demo-rings i:not([hidden])').count(), 0)
    await page.waitForTimeout(1500)
    await shot(page, 'livre-' + module)
    await page.getByRole('button', {name: 'Iniciar guia aqui'}).click()
    await main(page).waitFor()
    await page.reload()
    await main(page).waitFor()
  })

// ------------------------------------------------------------------ janelas
await test('janela bloqueada continua na mesma aba', async ({page, context}) => {
  await context.addInitScript(() => {
    window.open = () => null
  })
  await reach(page, 'simple', 'simples-mural')
  await act(page)
  await page.getByText('O navegador bloqueou a janela nova').waitFor()
  await page.getByRole('button', {name: 'Continuar nesta aba'}).click()
  await page.waitForURL('**/demo/mural')
  await page.locator('.react-flow__node').first().waitFor()
  await act(page)
  await page.waitForURL('**/demo/fim')
})

await test('fechar e reabrir o mural preserva ligação e nota', async ({page, context}) => {
  await go(page, '/demo/tabletop')
  const open = async () => {
    const opening = context.waitForEvent('page')
    await page.locator('[data-demo="mural"]').click()
    const mural = await opening
    await mural.locator('.react-flow__node').first().waitFor()
    return mural
  }
  let mural = await open()
  await mural.getByRole('button', {name: 'Iniciar guia aqui'}).waitFor()
  await mural.getByRole('button', {name: 'Nova nota (N)'}).click()
  await mural.locator('.react-flow__pane').click({position: {x: 420, y: 120}})
  await mural.locator('.react-flow__node textarea:focus').waitFor()
  await mural.keyboard.type('Plataforma 4?')
  await mural.keyboard.press('Control+Enter')
  await until(page, state => JSON.stringify(state.case.mural).includes('Plataforma 4?'), 'nota sincronizada')
  await mural.close()
  await page.waitForTimeout(900)
  mural = await open()
  await mural.getByText('Plataforma 4?').first().waitFor()
  // Recarregar a página principal religa a mesma janela.
  await page.reload()
  await page.waitForTimeout(2500)
  await mural.getByRole('button', {name: 'Nova nota (N)'}).click()
  await mural.locator('.react-flow__pane').click({position: {x: 420, y: 300}})
  await mural.locator('.react-flow__node textarea:focus').waitFor()
  await mural.keyboard.type('Depois de recarregar')
  await mural.keyboard.press('Control+Enter')
  await until(page, state => JSON.stringify(state.case.mural).includes('Depois de recarregar'), 'religação')
  // Sair fecha só a janela da demo e limpa tudo.
  const closing = mural.waitForEvent('close')
  await page.getByRole('button', {name: 'Sair', exact: true}).click()
  await page.locator('dialog').getByRole('button', {name: /Sair/}).click()
  await closing
  await page.waitForURL(site.origin + '/')
  await page.waitForTimeout(1300)
  assert.deepEqual(await page.evaluate(() => [...Object.keys(localStorage), ...Object.keys(sessionStorage)]), [])
  assert.match(await page.evaluate(() => document.activeElement.textContent), /Visualização demo/)
})

await test('duas demos ao mesmo tempo não se misturam', async ({page, context}) => {
  await go(page, '/demo/tabletop')
  await page.locator('.tt-token-hit').waitFor()
  const copying = context.waitForEvent('page')
  await page.evaluate(() => window.open('/demo/tabletop', '_blank'))
  const other = await copying
  await other.locator('.tt-token-hit').waitFor()
  await other.waitForTimeout(400)
  const [a, b] = [await read(page), await read(other)]
  assert.notEqual(a.session, b.session)
  const before = a.case.token.x
  await other.locator('.tt-token-hit').focus()
  await other.keyboard.press('ArrowRight')
  await until(other, state => state.case.token.x !== before, 'movimento na cópia')
  assert.equal((await read(page)).case.token.x, before)
})

// ------------------------------------------------------------------ papel, teclado e ajuda
await test('simular mestre só muda o papel local', async ({page}) => {
  await go(page, '/demo/tabletop')
  await page.getByRole('button', {name: 'Simular mestre'}).click()
  await page.getByRole('button', {name: 'Painel do Mestre'}).click()
  await page.locator('#tt-master-window').waitFor()
  await page.waitForTimeout(400)
  await shot(page, 'mestre')
  await page.getByRole('button', {name: 'Voltar a jogador'}).click()
  await page.locator('#tt-master-window').waitFor({state: 'detached'})
  assert.equal((await read(page)).case.role, 'player')
})

await test('teclado: token com as setas e ficha sem mouse', async ({page}) => {
  await reach(page, 'simple', 'simples-token')
  await page.locator('.tt-token-hit').focus()
  for (let n = 0; n < 13; n++) await page.keyboard.press('ArrowRight')
  for (let n = 0; n < 3; n++) await page.keyboard.press('ArrowUp')
  await until(page, state => done(state, 'simple', 'simples-token'), 'token com setas')
  await page.locator('[data-demo="gaveta"]').focus()
  await page.keyboard.press('Enter')
  await until(page, state => done(state, 'simple', 'simples-gaveta'), 'gaveta com Enter')
})

await test(
  'toque: tocar no token e depois no lugar',
  async ({page}) => {
    await reach(page, 'simple', 'simples-token')
    await page.waitForTimeout(400)
    await page.locator('.tt-token-hit').tap()
    const box = await page.locator('[data-demo="mesa-chefe"]').boundingBox()
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2)
    await until(page, state => done(state, 'simple', 'simples-token'), 'toque')
  },
  {width: 390, height: 844, hasTouch: true, isMobile: true}
)

await test('O que faz? explica sem executar', async ({page}) => {
  await go(page, '/demo')
  await page.getByRole('button', {name: 'Começar tour simples'}).click()
  await main(page).waitFor()
  await page.getByRole('button', {name: 'O que faz?'}).click()
  await page.getByRole('button', {name: 'Rolar Percepção'}).first().click()
  const dialog = page.locator('dialog')
  await dialog.getByText('O que faz?').waitFor()
  await shot(page, 'ajuda')
  let state = await read(page)
  assert.equal(state.case.rolls.length, 0)
  assert.equal(state.guide.paused, true)
  await dialog.getByRole('button', {name: 'Fechar'}).click()
  await until(page, next => !next.guide.paused, 'retomada')
  await page.getByRole('button', {name: 'O que faz?'}).focus()
  await page.keyboard.press('Enter')
  await page.locator('[aria-label="Diminuir 1 pv"]').focus()
  await page.keyboard.press('Enter')
  await dialog.getByRole('button', {name: 'Experimentar'}).waitFor()
  assert.equal((await read(page)).case.rolls.length, 0)
  await dialog.getByRole('button', {name: 'Experimentar'}).click()
  await until(page, next => next.case.sheet.sheet_data.resources.pv.current === 17, 'experimentar')
  await page.getByRole('button', {name: 'O que faz?'}).click()
  await page.getByRole('button', {name: 'Ver a lista'}).click()
  await dialog.getByRole('searchbox').fill('inventario')
  await dialog.locator('li').first().waitFor()
  await dialog.getByRole('button', {name: 'Localizar'}).first().click()
  await page.locator('.demo-located').waitFor()
  state = await read(page)
  assert.equal(state.guide.paused, false)
})

const failed = results.filter(result => result.error)
console.log(`\n${results.length - failed.length}/${results.length} passaram. Capturas em ${shots}`)
await browser.close()
await site.close()
process.exit(failed.length ? 1 : 0)
