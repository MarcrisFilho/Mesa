// Ficha no celular deitado, no Chrome com toque: medidas, preferência, giro, gravação e volta.
//   node scripts/vision-lab/wide-sheet-run.mjs [pasta-de-saída]
import {mkdir, writeFile} from 'node:fs/promises'
import {join, resolve} from 'node:path'
import {DANTE, openLayoutLab} from '../layout-lab/lab.mjs'

const out = resolve(process.argv[2] ?? 'wide-sheet-lab-out')
await mkdir(out, {recursive: true})
const L = await openLayoutLab()
const results = []
const ok = (value, text) => {
  if (!value) throw new Error(text)
}
const wait = ms => new Promise(done => setTimeout(done, ms))
const until = async (check, text, timeout = 8000) => {
  const start = performance.now()
  for (;;) {
    if (await check()) return
    if (performance.now() - start > timeout) throw new Error('Tempo esgotado: ' + text)
    await wait(30)
  }
}
const PHONE = {viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true, deviceScaleFactor: 2}
const PATH = '/personagens/' + DANTE
const page = await L.enter('ana', null, PHONE)
page.setDefaultTimeout(6000)
const errors = []
page.on('pageerror', error => errors.push(error.message))
page.on('console', message => message.type() === 'error' && errors.push(message.text()))
const shot = name => page.screenshot({path: join(out, name + '.png')})
const stored = () =>
  L.admin(
    async db => (await db.query('select sheet_data from public.characters where id=$1', [DANTE])).rows[0].sheet_data
  )
const step = async (n, name, work) => {
  try {
    const detail = await work()
    results.push({n, name, ok: true, detail})
    console.log(`✔ ${n}. ${name}${detail ? ' (' + detail + ')' : ''}`)
  } catch (error) {
    results.push({n, name, ok: false, detail: error.message.split('\n')[0]})
    console.log(`✖ ${n}. ${name}: ${error.message.split('\n')[0]}`)
    await shot('falha-' + n).catch(() => {})
  }
}
const wide = page.locator('.sheet-wide')
const TABS = [
  'Perícias',
  'Combate',
  'Estado',
  'Habilidades',
  'Rituais',
  'Inventário',
  'Dados',
  'Personagem',
  'Descrição',
  'Evolução',
  'Tokens',
]

await page.goto(L.url + PATH)
await page.waitForSelector('.sheet-regions')

await step(1, 'Em pé: a ficha de sempre, com o botão; ligar pede para virar o aparelho', async () => {
  await shot('01-em-pe')
  await page.getByRole('button', {name: 'Modo horizontal'}).tap()
  await until(() => page.getByText('Vire o celular de lado').isVisible(), 'aviso')
  ok(!(await wide.count()) && (await page.locator('.sheet-regions').isVisible()), 'a ficha em pé sumiu')
  await shot('01-aviso')
})

await step(2, 'Virar abre o modo; recursos, atributos e abas à vista', async () => {
  await page.setViewportSize({width: 844, height: 390})
  await wide.waitFor()
  for (const text of ['PV', 'PE', 'SAN'])
    ok(await wide.locator('.sheet-wide-resources').getByText(text, {exact: true}).isVisible(), text)
  await wait(300)
  await shot('02-844x390')
})

await step(3, 'Todas as abas abrem, sem sobra lateral e com alvos de 44px na faixa e nas abas', async () => {
  const sizes = [
    [667, 375],
    [740, 360],
    [844, 390],
    [932, 430],
  ]
  for (const [width, height] of sizes) {
    await page.setViewportSize({width, height})
    for (const name of TABS) {
      await wide.getByRole('tab', {name, exact: true}).tap()
      await wait(width === 844 ? 250 : 60)
      const bad = await page.evaluate(() => {
        const root = document.querySelector('.sheet-wide'),
          box = root.getBoundingClientRect(),
          found = []
        if (document.documentElement.scrollWidth > innerWidth)
          found.push('página ' + document.documentElement.scrollWidth)
        if (box.width !== innerWidth || Math.abs(box.height - innerHeight) > 1)
          found.push('tamanho ' + box.width + 'x' + box.height)
        for (const area of root.querySelectorAll('.sheet-wide-side,.sheet-wide-panel'))
          if (area.scrollWidth > area.clientWidth + 1) {
            const right = area.getBoundingClientRect().right
            const guilty = [...area.querySelectorAll('*')].find(e => e.getBoundingClientRect().right > right + 1)
            found.push(
              area.className + ' ' + area.scrollWidth + '>' + area.clientWidth + ' ' + (guilty?.className ?? '')
            )
          }
        for (const target of root.querySelectorAll('.sheet-wide-bar :is(button,a,summary),.sheet-tabs button')) {
          const {width: w, height: h} = target.getBoundingClientRect()
          if (w && (w < 43.5 || h < 43.5))
            found.push('alvo ' + (target.getAttribute('aria-label') ?? target.textContent) + ' ' + w + 'x' + h)
        }
        return found
      })
      ok(!bad.length, `${width}x${height} ${name}: ${bad.slice(0, 3).join('; ')}`)
      if (width === 844)
        await shot(
          '03-' +
            name
              .normalize('NFD')
              .replace(/[^a-z]/gi, '')
              .toLowerCase()
        )
    }
  }
  return sizes.map(size => size.join('x')).join(', ')
})

await step(4, 'Menos 1 de PV pela faixa grava na ficha', async () => {
  await page.setViewportSize({width: 844, height: 390})
  const before = (await stored()).resources.pv.current
  await wide.getByRole('button', {name: 'Diminuir 1 PV'}).tap()
  await until(async () => (await stored()).resources.pv.current === before - 1, 'gravar PV')
  await until(
    async () =>
      parseInt(await wide.locator('.sheet-wide-resources [data-resource="pv"] header span').innerText()) === before - 1,
    'mostrar PV'
  )
})

await step(10, 'Rolar um atributo e uma perícia deitado chama o servidor e mostra o resultado', async () => {
  await wide.getByRole('tab', {name: 'Perícias', exact: true}).tap()
  const from = L.calls.length
  await wide.locator('button.attribute-wheel-value').first().tap()
  await until(() => L.calls.length > from, 'rolagem de atributo')
  await wide.locator('.skill-compact .dice-action').first().tap()
  await until(() => L.calls.length > from + 1, 'rolagem de perícia')
  await wait(400)
  await shot('10-rolagem')
  const status = L.calls.slice(from).map(call => call.name + ' ' + call.status)
  ok(
    status.every(text => text.endsWith('200')),
    status.join()
  )
  return status.join()
})

await step(5, 'Escrever, girar o aparelho e voltar não perde o texto', async () => {
  await wide.getByRole('tab', {name: 'Descrição', exact: true}).tap()
  const field = wide.locator('.sheet-tab-panel:not([hidden]) textarea').first()
  await field.fill('Medo de escuro')
  await page.setViewportSize({width: 390, height: 844})
  await page.waitForSelector('.sheet-regions')
  await until(async () => JSON.stringify(await stored()).includes('Medo de escuro'), 'gravar texto')
  await page.setViewportSize({width: 844, height: 390})
  await wide.waitFor()
  ok(
    (await wide.locator('.sheet-tab-panel:not([hidden]) textarea').first().inputValue()) === 'Medo de escuro',
    'texto sumiu'
  )
})

await step(6, 'Teclado aberto: a área encolhe, a faixa continua e o campo pode ser rolado', async () => {
  await page.setViewportSize({width: 844, height: 200})
  ok(await wide.locator('.sheet-wide-resources').isVisible(), 'faixa')
  const field = wide.locator('.sheet-tab-panel:not([hidden]) textarea').first()
  await field.focus()
  await field.scrollIntoViewIfNeeded()
  ok(await field.isVisible(), 'campo')
  await page.setViewportSize({width: 844, height: 390})
})

await step(7, 'Preferência fica no aparelho: recarregar abre deitada e não muda a ficha no servidor', async () => {
  ok(!JSON.stringify(await stored()).includes('horizontal'), 'foi para a ficha')
  await page.reload()
  await wide.waitFor()
  await wide.getByRole('button', {name: 'Mostrar foto'}).tap()
  await wait(200)
  await shot('07-foto')
})

await step(8, 'Sair volta à ficha de sempre, também depois de recarregar', async () => {
  await wide.getByRole('tab', {name: 'Perícias', exact: true}).tap()
  await wide.getByRole('button', {name: 'Sair do modo horizontal'}).tap()
  await page.waitForSelector('.sheet-regions')
  ok(await page.locator('.sheet-right .sheet-tab-panel:not([hidden])').count(), 'ficha sem aba aberta')
  ok((await page.evaluate(() => document.documentElement.style.overflow)) === '', 'rolagem presa')
  await page.reload()
  await page.waitForSelector('.sheet-regions')
  ok(!(await wide.count()), 'voltou deitada')
})

await step(9, 'No computador o botão não aparece', async () => {
  const tab = await L.enter('ana', PATH, {viewport: {width: 1440, height: 900}})
  await tab.waitForSelector('.sheet-regions')
  ok(!(await tab.getByRole('button', {name: 'Modo horizontal'}).count()), 'botão no computador')
  await tab.screenshot({path: join(out, '09-computador.png')})
})

console.log('\nErros de console:', errors.length ? errors.slice(0, 5) : 'nenhum')
await writeFile(join(out, 'resultado.json'), JSON.stringify({results, errors}, null, 2))
await L.stop()
process.exit(results.every(item => item.ok) && !errors.length ? 0 : 1)
