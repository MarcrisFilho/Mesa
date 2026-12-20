// Roteiro de validação do redesign, no navegador, com dados inventados:
// node scripts/redesign-lab/check.mjs [filtro] [--sem-build] [--dist=<pasta do build dentro da temporária>]
import {createRequire} from 'node:module'
import {readFile} from 'node:fs/promises'
import {ANA_CHARACTERS, CASE, PEOPLE, SCENE_B, openLab, uid} from './lab.mjs'

const args = process.argv.slice(2)
const only = args.find(a => !a.startsWith('--')) ?? ''
const dir = args.find(a => a.startsWith('--dist='))?.slice(7) ?? 'dist'
const lab = await openLab({
  rebuild: !args.includes('--sem-build'),
  dir,
  args: [
    '--enable-gpu',
    '--ignore-gpu-blocklist',
    '--use-angle=d3d11',
    '--enable-precise-memory-info',
    '--js-flags=--expose-gc',
  ],
})
const SHELF = '/app?modo=jogador'
const FIRST = `/personagens/${uid(200)}`
const results = []
const expect = (ok, text) => {
  if (!ok) throw new Error(text)
}
const pause = ms => new Promise(done => setTimeout(done, ms))
const close = page => page.context().close()
const checks = {
  async login() {
    const page = await lab.enter(null, FIRST)
    await page.waitForURL(/\/auth\?next=/)
    await page.getByLabel('Nome de usuário').fill('ana')
    await page.getByLabel('Senha', {exact: true}).fill('errada')
    await page.keyboard.press('Enter')
    await page.getByRole('alert').waitFor()
    await page.getByLabel('Senha', {exact: true}).fill('mesa')
    await page.keyboard.press('Enter')
    await page.waitForURL('**' + FIRST)
    await page.locator('.resource-tracker').first().waitFor()
    await close(page)
    const root = await lab.enter(null, '/')
    await root.getByRole('link', {name: 'Entrar no MESA'}).first().click()
    await root.waitForURL(/\/auth/)
    await close(root)
    return 'link direto, senha errada, entrada e destino preservado'
  },
  async semWebgl() {
    const page = await lab.enter('ana', '/')
    await page.addInitScript(() => {
      const real = HTMLCanvasElement.prototype.getContext
      HTMLCanvasElement.prototype.getContext = function (kind, ...rest) {
        return /webgl/.test(kind) ? null : real.call(this, kind, ...rest)
      }
    })
    await page.goto(lab.url + SHELF)
    await page.locator('.shelf-pick').nth(2).click()
    await pause(2500)
    expect((await page.locator('.folder-stage').getAttribute('data-status')) === 'poster', 'deveria ficar na imagem')
    expect((await page.locator('.folder-stage-canvas').count()) === 0, 'sobrou canvas')
    await page.locator('.shelf-actions a').click()
    await page.waitForURL(/\/personagens\//)
    await close(page)
    return 'imagem do kit no lugar do 3D e ficha abrindo'
  },
  async movimentoReduzido() {
    const page = await lab.enter('ana', SHELF, {reducedMotion: 'reduce'})
    const asked = []
    page.on('request', r => /\.glb|three|folder-scene/.test(r.url()) && asked.push(r.url()))
    await page.locator('.shelf-pick').nth(1).click()
    await pause(1200)
    expect(!asked.length, 'baixou 3D: ' + asked)
    const moving = await page.evaluate(
      () => document.getAnimations().filter(a => a.playState === 'running' && a.effect.getTiming().duration > 50).length
    )
    expect(moving === 0, moving + ' animações rodando')
    await close(page)
    return 'sem 3D e sem animações'
  },
  async trocaRapida() {
    const page = await lab.enter('ana', '/')
    await page.addInitScript(() => {
      window.draws = 0
      const real = WebGL2RenderingContext.prototype.drawElements
      WebGL2RenderingContext.prototype.drawElements = function (...a) {
        window.draws++
        return real.apply(this, a)
      }
    })
    await page.goto(lab.url + SHELF)
    await page.locator('.shelf-pick').first().click()
    await page.locator('.folder-stage[data-status=live]').waitFor({timeout: 15000})
    const before = await traffic('ana')
    for (let n = 0; n < 12; n++)
      await page
        .locator('.shelf-pick')
        .nth(n % 7)
        .click({delay: 0})
    await page.locator('.shelf-pick').nth(5).click()
    await pause(1600)
    const name = await page.locator('.shelf-row').nth(5).locator('strong').innerText()
    expect((await page.locator('.shelf-summary h2').innerText()) === name, 'nome da prévia não confere')
    expect((await page.locator('.folder-stage-canvas').count()) === 1, 'mais de um canvas')
    const idle = await page.evaluate(async () => {
      const start = window.draws
      await new Promise(done => setTimeout(done, 1500))
      return [start, window.draws - start]
    })
    expect(idle[1] === 0, `desenhou parado: ${idle[1]}`)
    const after = await traffic('ana')
    expect(after.http === before.http, `seleção gerou ${after.http - before.http} requisições`)
    await close(page)
    return `13 trocas, 1 canvas, 0 desenhos parado, 0 requisições ao servidor`
  },
  async vinteFichas() {
    const page = await lab.enter('ana', SHELF)
    const memory = async () => {
      const cdp = await page.context().newCDPSession(page)
      await cdp.send('HeapProfiler.collectGarbage')
      const {metrics} = await cdp.send('Performance.enable').then(() => cdp.send('Performance.getMetrics'))
      await cdp.detach()
      const of = name => metrics.find(m => m.name === name).value
      return {heap: of('JSHeapUsedSize') / 1048576, nodes: of('Nodes'), listeners: of('JSEventListeners')}
    }
    await page.getByLabel('Ordem').selectOption('name')
    const marks = []
    for (let n = 0; n < 20; n++) {
      await page.locator('.shelf-open').nth(n).click()
      await page.locator('.resource-tracker').first().waitFor()
      await page.goBack()
      await page.locator('.shelf-pick').first().waitFor()
      if (n === 4 || n === 19) {
        await pause(800)
        marks.push(await memory())
      }
    }
    expect((await page.getByLabel('Ordem').inputValue()) === 'name', 'perdeu a ordem escolhida')
    const [a, b] = marks
    expect(b.heap < a.heap * 1.6, `memória de ${a.heap.toFixed(1)} para ${b.heap.toFixed(1)} MB`)
    await close(page)
    return `memória ${a.heap.toFixed(1)} MB após 5 fichas, ${b.heap.toFixed(1)} MB após 20; nós ${a.nodes} e ${b.nodes}; listeners ${a.listeners} e ${b.listeners}`
  },
  async voltarMantem() {
    const page = await lab.enter('ana', SHELF, {viewport: {width: 1280, height: 620}})
    await page.getByLabel('Buscar por nome').fill('agente')
    await page.locator('.shelf-open').nth(8).scrollIntoViewIfNeeded()
    await page.evaluate(() => scrollTo(0, 420))
    await page.locator('.shelf-open').nth(8).hover()
    await pause(300)
    const at = await page.evaluate(() => scrollY)
    expect(at > 100, 'a lista não rolou')
    await page.locator('.shelf-open').nth(8).click()
    await page.locator('.resource-tracker').first().waitFor()
    await page.goBack()
    await page.locator('.shelf-pick').first().waitFor()
    await pause(400)
    expect((await page.getByLabel('Buscar por nome').inputValue()) === 'agente', 'perdeu a busca')
    const back = await page.evaluate(() => scrollY)
    expect(Math.abs(back - at) < 8, `rolagem foi de ${at} para ${back}`)
    await close(page)
    const phone = await lab.enter('ana', SHELF, {viewport: {width: 360, height: 740}, hasTouch: true, isMobile: true})
    await phone.locator('.shelf-pick').nth(1).tap()
    await phone.locator('.shelf-back').waitFor()
    await phone.goBack()
    await phone.locator('.shelf-pick').first().waitFor({state: 'visible'})
    expect(phone.url().includes('/app'), 'saiu da coleção')
    await close(phone)
    return 'busca, rolagem e Voltar do celular'
  },
  async salvar() {
    const page = await lab.enter('ana', FIRST)
    // PV, PE e SAN passam pela Edge Function game-action, ausente aqui; o nome usa o autosave da ficha.
    const name = page.locator('.identity-panel > label > .form-control').first()
    await name.fill('Dante Revisado')
    const read = () => lab.admin(db => db.query('select name from public.characters where id=$1', [uid(200)]))
    let value
    for (let n = 0; n < 60 && value !== 'Dante Revisado'; n++) {
      await pause(250)
      value = (await read()).rows[0].name
    }
    expect(value === 'Dante Revisado', 'nome no banco: ' + value)
    await page.reload()
    await name.waitFor()
    expect((await name.inputValue()) === 'Dante Revisado', 'nome depois de recarregar')
    await close(page)
    return 'nome salvo sozinho e mantido ao recarregar'
  },
  async importar() {
    const page = await lab.enter('ana', '/homebrew')
    await page.getByRole('button', {name: 'Importar JSON'}).click()
    await page.locator('input[type=file]').first().setInputFiles('public/docs/mesa-homebrew-exemplo.json')
    await pause(800)
    const button = page.locator('.homebrew-import .btn-accent').last()
    expect(await button.isEnabled(), 'botão Importar continua desabilitado')
    const count = () => lab.admin(db => db.query('select count(*)::int n from public.creations')).then(r => r.rows[0].n)
    const before = await count()
    await button.click()
    await pause(2500)
    const after = await count()
    expect(after > before, 'nada foi gravado')
    await close(page)
    return `${after - before} criações importadas pelo arquivo de exemplo`
  },
  async permissoes() {
    const ana = await lab.enter('ana', `/campanhas/${CASE}`)
    await ana.getByText('O Arquivo da Rua Nove').first().waitFor()
    await pause(1200)
    const text = await ana.locator('body').innerText()
    for (const secret of ['Porão', 'Anotações privadas', 'Gerar convite', 'Criar NPC', 'Configurações'])
      expect(!text.includes(secret), 'jogador vê: ' + secret)
    await ana.goto(lab.url + '/app?modo=mestre')
    await pause(1500)
    expect((await ana.getByRole('button', {name: /nova campanha/i}).count()) === 0, 'jogador vê Nova campanha')
    await ana.goto(lab.url + `/campanhas/${CASE}/tabletop`)
    await ana.locator('.tt-viewport').waitFor()
    await pause(1500)
    expect((await ana.getByRole('button', {name: 'Painel do Mestre'}).count()) === 0, 'jogador vê o Painel do Mestre')
    expect((await ana.locator('.tt-mural-launch').count()) === 1, 'jogador sem botão do mural')
    const master = await lab.enter('mestre', `/campanhas/${CASE}/tabletop`)
    await master.getByRole('button', {name: 'Painel do Mestre'}).waitFor()
    expect((await master.locator('.tt-mural-launch').count()) === 1, 'mestre sem botão do mural')
    // Troca de cena com o jogador na mesa.
    const {rows} = await lab.admin(db => db.query('select revision from public.tabletop_scenes where id=$1', [SCENE_B]))
    await lab.asUser(PEOPLE.mestre.id, tx =>
      tx.query('select public.activate_tabletop_scene($1,$2)', [SCENE_B, rows[0].revision])
    )
    await ana.locator('.tt-scene-title', {hasText: 'Porão'}).waitFor({timeout: 10000})
    await close(ana)
    await close(master)
    return 'segredos ocultos, mural nos dois papéis e troca de cena recebida pelo jogador'
  },
  async conexao() {
    const page = await lab.enter('ana', SHELF)
    await page.locator('.shelf-pick').first().waitFor()
    await page.context().setOffline(true)
    await page.getByText('Sem conexão.').waitFor()
    await page.context().setOffline(false)
    await page.getByText('Conexão restabelecida.').waitFor()
    await close(page)
    return 'aviso ao cair e ao voltar'
  },
  async teclado() {
    const page = await lab.enter(null, '/')
    await page.getByRole('link', {name: 'Entrar no MESA'}).first().waitFor()
    await page.keyboard.press('Tab')
    expect(
      (await page.evaluate(() => document.activeElement.textContent.trim())) === 'Pular para o conteúdo',
      'primeiro Tab'
    )
    const seen = []
    for (let n = 0; n < 6; n++) {
      await page.keyboard.press('Tab')
      seen.push(
        await page.evaluate(() => {
          const e = document.activeElement,
            s = getComputedStyle(e)
          return [e.textContent.trim(), s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 2]
        })
      )
    }
    expect(
      seen.every(([label, ring]) => ring || !label),
      'foco sem contorno: ' + JSON.stringify(seen)
    )
    await page.goto(lab.url + '/auth')
    await page.getByLabel('Nome de usuário').waitFor()
    expect(await page.evaluate(() => document.activeElement.autocomplete === 'username'), 'login sem autofoco')
    await close(page)
    const shelf = await lab.enter('ana', SHELF)
    await shelf.locator('.shelf-pick').nth(3).focus()
    await shelf.keyboard.press('Enter')
    expect((await shelf.locator('.shelf-row').nth(3).getAttribute('data-selected')) === 'true', 'Enter não seleciona')
    await close(shelf)
    return 'pular conteúdo, contorno visível, autofoco e seleção por Enter'
  },
  async zoom200() {
    const bad = []
    for (const [who, path] of [
      [null, '/'],
      [null, '/auth'],
      ['ana', SHELF],
      ['ana', FIRST],
      ['ana', '/homebrew'],
      ['mestre', '/app?modo=mestre'],
      ['mestre', `/campanhas/${CASE}`],
    ]) {
      const page = await lab.enter(who, path, {viewport: {width: 720, height: 450}, deviceScaleFactor: 2})
      await pause(1500)
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
      if (wide > 0) bad.push(path + ' ' + wide)
      await close(page)
    }
    expect(!bad.length, bad.join(', '))
    return '7 telas sem rolagem lateral em 720 px (1440 a 200%)'
  },
  async acessibilidade() {
    const axe = await readFile(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8')
    const found = {}
    for (const [who, path] of [
      [null, '/'],
      [null, '/auth'],
      ['ana', SHELF],
      ['ana', FIRST],
      ['ana', '/homebrew'],
      ['ana', `/homebrew/${uid(60)}`],
      ['mestre', '/app?modo=mestre'],
      ['mestre', `/campanhas/${CASE}`],
      ['mestre', `/campanhas/${CASE}/tabletop`],
    ]) {
      const page = await lab.enter(who, path, {reducedMotion: 'reduce'})
      await pause(1800)
      await page.evaluate(axe)
      const violations = await page.evaluate(() =>
        window.axe.run(document, {runOnly: ['wcag2a', 'wcag2aa']}).then(r =>
          r.violations.map(
            v =>
              `${v.id} (${v.nodes.length}): ${v.nodes
                .slice(0, 3)
                .map(n => n.target.join(' ') + ' ' + (n.any[0]?.data?.contrastRatio ?? ''))
                .join(' | ')}`
          )
        )
      )
      if (violations.length) found[path.replace(/0000.*?(\d{3})(?=\/|$)/, '$1')] = violations
      await close(page)
    }
    return Object.keys(found).length ? JSON.stringify(found, null, 1) : 'nenhuma violação A/AA'
  },
  async redeLenta() {
    const context = await lab.browser.newContext({viewport: {width: 360, height: 740}, isMobile: true, hasTouch: true})
    const page = await context.newPage()
    const cdp = await context.newCDPSession(page)
    await cdp.send('Network.enable')
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: 300,
      downloadThroughput: 200000,
      uploadThroughput: 94000,
    })
    await page.addInitScript(() => {
      window.lcp = 0
      new PerformanceObserver(l => (window.lcp = l.getEntries().at(-1).startTime)).observe({
        type: 'largest-contentful-paint',
        buffered: true,
      })
      window.cls = 0
      new PerformanceObserver(l => l.getEntries().forEach(e => !e.hadRecentInput && (window.cls += e.value))).observe({
        type: 'layout-shift',
        buffered: true,
      })
    })
    const start = Date.now()
    await page.goto(lab.url + '/', {waitUntil: 'commit'})
    await page.getByRole('link', {name: 'Entrar no MESA'}).first().waitFor()
    const ready = Date.now() - start
    await pause(4000)
    const {lcp, cls, bytes, urls, big} = await page.evaluate(() => {
      const list = performance.getEntriesByType('resource')
      return {
        lcp: window.lcp,
        cls: window.cls,
        bytes: list.reduce((n, e) => n + e.transferSize, 0),
        urls: list.map(e => e.name.split('/').pop()),
        big: list
          .sort((a, b) => b.transferSize - a.transferSize)
          .slice(0, 9)
          .map(e => e.name.split('/').pop() + ' ' + Math.round(e.transferSize / 1024)),
      }
    })
    expect(!urls.some(u => /\.glb|three|Demo/.test(u)), '3D ou demo baixados sem toque')
    await context.close()
    return `1,6 Mb/s e 300 ms: botão em ${ready} ms, LCP ${Math.round(lcp)} ms, CLS ${cls.toFixed(3)}, ${urls.length} arquivos, ${Math.round(bytes / 1024)} kB (${big.join(', ')})`
  },
  async trafego() {
    const out = []
    for (const [label, who, path] of [
      ['personagens', 'ana', SHELF],
      ['ficha', 'ana', FIRST],
      ['campanhas', 'mestre', '/app?modo=mestre'],
      ['campanha', 'mestre', `/campanhas/${CASE}`],
      ['homebrew', 'ana', '/homebrew'],
      ['tabletop', 'ana', `/campanhas/${CASE}/tabletop`],
    ]) {
      lab.resetStats()
      const page = await lab.enter(who, path)
      await pause(3500)
      const s = await traffic(who)
      out.push(
        `${label}: ${s.http} req, ${(s.down / 1024).toFixed(1)} kB, ${s.image} img ${(s.imageBytes / 1024).toFixed(1)} kB`
      )
      await close(page)
    }
    return out.join('; ')
  },
}
const traffic = async who => ({...lab.meter(PEOPLE[who].id)})
try {
  expect(ANA_CHARACTERS.length === 22, 'semente')
  for (const [name, check] of Object.entries(checks)) {
    if (only && !only.split(',').includes(name)) continue
    const started = lab.errors.length
    try {
      results.push(['ok', name, await check()])
    } catch (error) {
      results.push(['FALHOU', name, error.message.split('\n').slice(0, 3).join(' ')])
    }
    const extra = [...new Set(lab.errors.slice(started))].filter(
      e => !/campaign-deletion|media_assets_campaign_id_fkey/.test(e)
    )
    console.log(...results.at(-1), extra.length ? '\n   console: ' + extra.slice(0, 4).join('\n   ').slice(0, 500) : '')
  }
} finally {
  await lab.stop()
}
process.exitCode = results.some(([state]) => state !== 'ok') ? 1 : 0
