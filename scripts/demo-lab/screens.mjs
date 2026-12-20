// Telas da demo em 360, 768 e 1440 px, celular deitado e zoom de 200%: sobra lateral, alvo encoberto,
// acessibilidade (axe), redução de movimento, rede lenta e o que a hero carrega.
// Uso: node scripts/demo-lab/screens.mjs [--pronto]
import {mkdir, readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {OUT, newVisitor, startBrowser, startSite} from './lab.mjs'

const shots = join(OUT, 'telas')
await mkdir(shots, {recursive: true})
const site = await startSite({rebuild: !process.argv.includes('--pronto')})
const browser = await startBrowser()
const axe = await readFile('node_modules/axe-core/axe.min.js', 'utf8')
const problems = []
const note = text => {
  problems.push(text)
  console.log('✗ ' + text)
}
const SIZES = {
  360: {width: 360, height: 740, hasTouch: true, isMobile: true},
  768: {width: 768, height: 1024, hasTouch: true},
  1440: {width: 1440, height: 900},
  deitado: {width: 740, height: 360, hasTouch: true, isMobile: true},
  'zoom 200%': {width: 720, height: 450},
}
const audit = async (page, where) => {
  await page.waitForTimeout(500)
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  if (wide > 1) note(`${where}: a página passa ${wide}px da largura`)
  await page.evaluate(axe)
  const found = await page.evaluate(async () => {
    const run = await window.axe.run(document, {runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']})
    return run.violations.map(rule => [
      rule.id,
      rule.impact,
      rule.nodes.slice(0, 3).map(node => node.target.join(' ') + ' ' + (node.any[0]?.message ?? '').slice(0, 120)),
    ])
  })
  for (const [rule, impact, nodes] of found) note(`${where}: axe ${rule} (${impact}) ${nodes.join(' | ')}`)
}
// O meio do alvo precisa receber o toque, sem o guia nem outro elemento por cima.
const reachable = page =>
  page.evaluate(() => {
    if (document.querySelector('dialog:modal')) return ''
    const ring = document.querySelector('.demo-rings i:not([hidden])')
    const guide = document.querySelector('.demo-guide')
    if (!ring || !guide) return 'sem destaque'
    const a = ring.getBoundingClientRect(),
      b = guide.getBoundingClientRect()
    const x = a.left + a.width / 2,
      y = a.top + a.height / 2
    if (x < 0 || y < 0 || x > innerWidth || y > innerHeight)
      return `alvo fora da tela (${Math.round(x)}, ${Math.round(y)})`
    return x > b.left && x < b.right && y > b.top && y < b.bottom ? 'guia por cima do alvo' : ''
  })

for (const [name, size] of Object.entries(SIZES)) {
  const {page, context, log} = await newVisitor(browser, site.origin, size)
  await context.addInitScript(() => {
    window.open = () => null
  })
  const shot = part => page.screenshot({path: join(shots, `${name.replace(/\W/g, '')}-${part}.png`)})
  for (const [part, path] of [
    ['entrada', '/demo'],
    ['areas', '/demo/areas'],
    ['indice', '/demo/indice'],
  ]) {
    await page.goto(site.origin + path)
    await audit(page, `${name} ${part}`)
    await shot(part)
  }
  await page.goto(site.origin + '/demo')
  await page.getByRole('button', {name: 'Começar tour completo'}).click()
  for (let n = 0, seen = new Set(); n < 80 && !page.url().endsWith('/fim'); n++) {
    const label = (
      await page
        .locator('.demo-guide-head .demo-kicker')
        .innerText()
        .catch(() => '')
    ).replace(/\D+/g, '-')
    if (label && !seen.has(label)) {
      seen.add(label)
      await page.waitForTimeout(1100)
      const why = await reachable(page)
      if (why) note(`${name} etapa${label}: ${why}`)
      await shot('etapa' + label)
      if (/^-(1|01|08|8|14|18)-/.test(label)) await audit(page, `${name} etapa${label}`)
    }
    const paper = page.getByRole('button', {name: 'Guardar papel'})
    const here = page.getByRole('button', {name: 'Continuar nesta aba'})
    const onward = page.getByRole('button', {name: /^Ir para/})
    const answer = page.getByRole('button', {name: 'Plataforma 4'})
    const main = page.locator('.demo-guide [data-demo="acao-guia"]')
    try {
      for (const button of [paper, here, onward, answer, main])
        if (await button.isVisible()) {
          await button.click({timeout: 4000})
          break
        }
    } catch (error) {
      note(`${name} etapa${label}: ${String(error).split('\n')[0]}`)
      break
    }
    await page.waitForTimeout(350)
  }
  if (!page.url().endsWith('/fim')) note(`${name}: o tour não chegou ao fim (${page.url()})`)
  await audit(page, `${name} fim`)
  await shot('fim')
  if (log.outside.length) note(`${name}: pedido para fora ${log.outside[0]}`)
  if (log.errors.length) note(`${name}: ${log.errors[0]}`)
  await context.close()
  console.log('• ' + name)
}

{
  const {page, context, log} = await newVisitor(browser, site.origin, {reducedMotion: 'reduce'})
  await page.goto(site.origin + '/demo')
  await page.getByRole('button', {name: 'Começar tour completo'}).click()
  await page.locator('[data-demo="pasta"]').waitFor()
  await page.waitForTimeout(800)
  const moving = await page.evaluate(() =>
    document
      .getAnimations()
      .filter(item => item.playState === 'running' && item.effect.getTiming().iterations === Infinity)
      .map(item => item.animationName)
  )
  if (moving.length) note('redução de movimento: animação contínua ' + moving.join(', '))
  await context.close()
  console.log('• redução de movimento', log.errors)
}
{
  const {page, context, log} = await newVisitor(browser, site.origin)
  await page.goto(site.origin + '/')
  await page.getByRole('link', {name: 'Visualização demo'}).first().waitFor()
  await page.waitForTimeout(2500)
  const loaded = log.requests.map(url => url.replace(site.origin, ''))
  const wrong = loaded.filter(url => /\.(js|css)$/.test(url) && /demo|mural|xyflow|tabletop/i.test(url))
  if (wrong.length) note('hero carregou arquivo da demo: ' + wrong.join(', '))
  console.log('• hero carrega', loaded.length, 'arquivos')
  await context.close()
}
{
  const {page, context} = await newVisitor(browser, site.origin)
  const cdp = await context.newCDPSession(page)
  await cdp.send('Network.enable')
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 400,
    downloadThroughput: 50_000,
    uploadThroughput: 50_000,
  })
  const start = Date.now()
  await page.goto(site.origin + '/demo', {timeout: 90_000})
  await page.getByRole('button', {name: 'Começar tour simples'}).click({timeout: 90_000})
  console.log('• 400 kbps: entrada em', Math.round((Date.now() - start) / 1000), 's')
  await page.locator('.demo-rings i:not([hidden])').first().waitFor({timeout: 90_000})
  console.log('• 400 kbps: primeira etapa pronta em', Math.round((Date.now() - start) / 1000), 's')
  // Sem conexão depois de abrir: o que já carregou continua funcionando.
  await cdp.send('Network.emulateNetworkConditions', {
    offline: true,
    latency: 0,
    downloadThroughput: 0,
    uploadThroughput: 0,
  })
  await page.locator('.demo-guide [data-demo="acao-guia"]').click()
  await page
    .getByText('02 / 06')
    .waitFor()
    .catch(() => note('sem conexão: a rolagem não avançou'))
  await page.screenshot({path: join(shots, 'sem-conexao.png')})
  await context.close()
}
console.log(problems.length ? `\n${problems.length} problemas` : '\nSem problemas', 'Capturas em ' + shots)
await browser.close()
await site.close()
process.exit(problems.length ? 1 : 0)
