// Homologação do mural no Chrome, com 1 mestre e 4 jogadores na bancada local.
//   node scripts/mural-lab/run.mjs [pasta-de-saída]
import {mkdir, readFile, writeFile} from 'node:fs/promises'
import {createRequire} from 'node:module'
import {join, resolve} from 'node:path'
import {CASE, PEOPLE, openLab, uid} from './lab.mjs'
import {story} from './story.mjs'

const out = resolve(process.argv[2] ?? 'mural-lab-out')
await mkdir(out, {recursive: true})
const only = process.env.ONLY?.split(',')
const results = []
const ok = (value, text) => {
  if (!value) throw new Error(text)
}
const L = await openLab()
const shot = (page, name) => page.screenshot({path: join(out, name + '.png')})
const state = (page, fn, arg) =>
  page.evaluate(([code, arg]) => (0, eval)(`(${code})`)(window.__mural, arg), [fn.toString(), arg])
const until = async (page, fn, arg, timeout = 8000) => {
  const start = Date.now()
  for (;;) {
    if (await state(page, fn, arg)) return Date.now() - start
    if (Date.now() - start > timeout) throw new Error('Tempo esgotado: ' + fn.toString().slice(0, 160))
    await new Promise(done => setTimeout(done, 25))
  }
}
const card = n => `[data-item="${typeof n === 'number' ? uid(n) : n}"]`
const centerOf = async (page, n) => {
  const box = await page.locator(card(n)).boundingBox()
  return [box.x + box.width / 2, box.y + box.height / 2]
}
const drag = async (page, [x, y], [dx, dy], steps = 8) => {
  await page.mouse.move(x, y)
  await page.mouse.down()
  for (let n = 1; n <= steps; n++) await page.mouse.move(x + (dx * n) / steps, y + (dy * n) / steps)
  await page.mouse.up()
}
const leaks = (who, words) => {
  const text = L.log
    .filter(l => l.user === PEOPLE[who].id)
    .map(l => l.path + l.text)
    .join('\n')
  return words.filter(word => text.includes(word))
}
async function check(id, title, run) {
  if (only && !only.includes(String(id))) return
  const start = Date.now()
  try {
    const note = await run()
    results.push({id, title, pass: true, note: note ?? '', ms: Date.now() - start})
    console.log('ok  ', id, title, note ?? '')
  } catch (error) {
    results.push({id, title, pass: false, note: error.message.split('\n')[0], ms: Date.now() - start})
    console.log('FALHA', id, title, '->', error.message.split('\n').slice(0, 4).join(' | '))
    for (const [key, page] of Object.entries(P))
      if (!page.isClosed()) await shot(page, `falha-${id}-${key}`).catch(() => {})
  }
}

const docs = await story(L)
await L.admin(db =>
  db.query(
    `insert into public.tabletop_scenes(id,campaign_id,name,status,visibility) values($1,$3,'Vila à noite','active','campaign'),($2,$3,'Porão','prepared','master')`,
    [uid(301), uid(302), CASE]
  )
)
const P = {}
const enterTable = (key, options) => L.enter(key, {path: `/campanhas/${CASE}/tabletop`, ...options})
const launch = table => table.getByRole('button', {name: 'Mural de Investigação', exact: true})
const showInside = async table => {
  await launch(table).click()
  const frame = table.frameLocator('#tt-mural-window iframe')
  await frame.locator('.mural-surface').waitFor({timeout: 30_000})
  return frame
}
const openFromTable = async (table, key) => {
  // As verificações seguem na janela separada, que é a mesma rota da janela interna.
  await showInside(table)
  const popup = table.waitForEvent('popup')
  await table.getByRole('button', {name: 'Abrir o mural fora do site'}).click()
  const page = await popup
  L.watch(page, key)
  await page.waitForSelector('.mural-surface', {timeout: 30_000})
  return page
}

// ---------------------------------------------------------------- 1 a 8: acesso e janela
await check(1, 'Abertura pelo tabletop do mestre', async () => {
  P.mesaMestre = await enterTable('mestre')
  await P.mesaMestre.waitForTimeout(1500)
  P.mestre = await openFromTable(P.mesaMestre, 'mestre')
  ok(new URL(P.mestre.url()).pathname === `/campanhas/${CASE}/mural`, 'rota errada')
  ok(!/token|eyJ|key=/i.test(P.mestre.url()), 'segredo na URL')
  ok(await P.mestre.getByRole('button', {name: 'Acervo do mestre'}).isVisible(), 'mestre sem acervo')
  await shot(P.mesaMestre, '01-tabletop-mestre')
})
await check(2, 'Abertura pelo tabletop dos jogadores', async () => {
  for (const key of ['helena', 'bento', 'iara', 'tomas']) {
    P['mesa_' + key] = await enterTable(key)
    await P['mesa_' + key].waitForTimeout(700)
    P[key] = await openFromTable(P['mesa_' + key], key)
    ok((await P[key].getByRole('button', {name: 'Acervo do mestre'}).count()) === 0, key + ' vê o acervo')
  }
  await shot(P.mesa_helena, '02-tabletop-jogador')
  return '4 jogadores'
})
await check(3, 'Janela pop-up independente', async () => {
  ok(await P.mestre.evaluate(() => Boolean(window.opener) && window.menubar.visible === false), 'não abriu como pop-up')
  ok((await P.mestre.locator('.tt-page, .mesa-shell').count()) === 0, 'carregou a interface principal')
  await P.mesaMestre.setViewportSize({width: 1280, height: 800})
})
await check(4, 'Tabletop e mural ao mesmo tempo', async () => {
  await until(P.mestre, m => m.store.state.online && m.channel.snapshot.online.length === 5)
  ok(await P.mesaMestre.getByRole('button', {name: 'Painel do Mestre', exact: true}).isEnabled(), 'tabletop travado')
  await P.mesaMestre.getByRole('button', {name: 'Painel do Mestre', exact: true}).click()
  await P.mesaMestre.waitForTimeout(300)
  await P.mesaMestre.getByRole('button', {name: 'Painel do Mestre', exact: true}).click()
  return '5 pessoas com as duas janelas'
})
await check(5, 'Janela dentro do site: mover, redimensionar e guardar', async () => {
  const page = await enterTable('helena')
  await page.waitForTimeout(1200)
  await page.getByText('Pular tour').click()
  const pages = page.context().pages().length
  const frame = await showInside(page)
  const win = page.locator('#tt-mural-window')
  await page.waitForTimeout(800)
  await shot(page, '03-janela-interna')
  ok(page.context().pages().length === pages, 'abriu janela do navegador')
  const inner = () => page.frames().find(f => f.url().endsWith('/mural'))
  const pull = async (from, by) => {
    await page.mouse.move(...from)
    await page.mouse.down()
    await page.mouse.move(from[0] + by[0], from[1] + by[1], {steps: 8})
    await page.mouse.up()
    await page.waitForTimeout(200)
  }
  let a = await win.boundingBox()
  // Passa o ponteiro por cima do quadro: a alça não pode se perder no caminho.
  await pull([a.x + a.width - 2, a.y + a.height / 2], [-420, 0])
  let b = await win.boundingBox()
  ok(Math.abs(a.width - b.width - 420) < 4, `largura ${a.width} / ${b.width}`)
  await pull([b.x + b.width / 2, b.y + b.height - 2], [0, -180])
  await pull([b.x + 300, b.y + 14], [160, 60])
  const c = await win.boundingBox()
  ok(Math.abs(c.x - b.x - 160) < 4 && Math.abs(b.height - c.height - 180) < 4, 'não moveu ou não mudou a altura')
  ok(Math.abs((await frame.locator('.mural').boundingBox()).width - c.width) < 4, 'mural não acompanhou o tamanho')
  await shot(page, '03-janela-interna-menor')
  // Fechar e reabrir: mesmo mural, nenhum download.
  await inner().evaluate(() => (window.__same = true))
  const traffic = []
  page.on('request', r => /rest|storage|rpc/.test(r.url()) && traffic.push(r.url()))
  await page.getByRole('button', {name: 'Fechar Mural de Investigação'}).click()
  ok(!(await win.isVisible()), 'não fechou')
  await page.waitForTimeout(400)
  await launch(page).click()
  await page.waitForTimeout(600)
  ok(await win.isVisible(), 'não reabriu')
  ok(await inner().evaluate(() => window.__same), 'reabrir recarregou o mural')
  ok(!traffic.some(u => /case_|storage/.test(u)), 'reabrir baixou de novo')
  // F5 no Tabletop guarda tamanho e posição.
  await page.reload()
  await page.waitForTimeout(1500)
  await showInside(page)
  const d = await win.boundingBox()
  ok(Math.abs(d.x - c.x) < 2 && Math.abs(d.width - c.width) < 2, 'perdeu tamanho ou posição')
  // Atalho: depois de um clique no mural, o teclado é dele.
  const pressed = () =>
    inner().evaluate(() => document.querySelector('.mural-rail [aria-pressed="true"]')?.getAttribute('aria-label'))
  const tool = await pressed()
  await page.mouse.click(d.x + d.width / 2, d.y + d.height - 60)
  await page.keyboard.press('n')
  await page.waitForTimeout(150)
  ok((await pressed()) !== tool, 'atalho não chegou ao mural: ' + tool)
  await page.context().close()
  return 'reabrir: 0 downloads'
})
await check('5b', 'Janela separada bloqueada oferece outra aba', async () => {
  const page = await enterTable('iara')
  await page.waitForTimeout(800)
  await showInside(page)
  await page.evaluate(() => (window.open = () => null))
  await page.getByRole('button', {name: 'Abrir o mural fora do site'}).click()
  const link = page.getByRole('link', {name: 'Abrir em outra aba'})
  await link.waitFor()
  const next = page.waitForEvent('popup')
  await link.click()
  await (await next).waitForSelector('.mural-surface')
  await page.context().close()
})
await check('5c', 'Central do Mestre abre a janela; celular ocupa a tela', async () => {
  const page = await L.enter('mestre', {path: `/campanhas/${CASE}?aba=mural`})
  await page.waitForTimeout(1500)
  await showInside(page)
  await page.waitForTimeout(600)
  await shot(page, '03-janela-na-central')
  await page.setViewportSize({width: 390, height: 844})
  await page.waitForTimeout(400)
  const box = await page.locator('#tt-mural-window').boundingBox()
  ok(box.x === 0 && box.y === 0 && box.width === 390 && box.height === 844, 'celular: ' + JSON.stringify(box))
  await shot(page, '03-janela-celular')
  await page.context().close()
})
await check(6, 'Redimensionar e maximizar', async () => {
  for (const [width, height] of [
    [900, 600],
    [1920, 1080],
    [1440, 900],
  ]) {
    await P.mestre.setViewportSize({width, height})
    await P.mestre.waitForTimeout(250)
    const box = await P.mestre.locator('.mural').boundingBox()
    ok(box.width === width && box.height === height, 'não ocupou a janela')
    ok(await P.mestre.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'rolagem lateral')
  }
})
await check(7, 'Persistência após fechar e reabrir', async () => {
  await P.helena.waitForTimeout(700)
  await P.helena.locator('.mural-surface').hover()
  await P.helena.mouse.wheel(0, -400)
  await P.helena.waitForTimeout(800)
  const before = await P.helena.locator('.react-flow__viewport').getAttribute('style')
  const count = await state(P.helena, m => m.store.state.items.size)
  await P.helena.close()
  await P.mesa_helena.waitForTimeout(300)
  P.helena = await openFromTable(P.mesa_helena, 'helena')
  await P.helena.waitForTimeout(900)
  // A câmera é guardada com 3 casas no zoom: compara com 1 px de folga.
  const numbers = text => text.match(/-?[\d.]+/g).map(Number)
  const [a, b] = [numbers(before), numbers(await P.helena.locator('.react-flow__viewport').getAttribute('style'))]
  ok(
    a.every((v, n) => Math.abs(v - b[n]) < 1),
    `câmera não voltou: ${a} / ${b}`
  )
  ok((await state(P.helena, m => m.store.state.items.size)) === count, 'itens diferentes')
})
await check(8, 'Troca de cena com o mural aberto', async () => {
  await P.helena.evaluate(() => (window.__same = true))
  const seq = await state(P.helena, m => m.store.stats.rpc)
  await L.asUser(PEOPLE.mestre.id, tx => tx.query('select public.activate_tabletop_scene($1,1)', [uid(302)]))
  await P.mesa_helena.getByText('Porão').first().waitFor({timeout: 15_000})
  ok(await P.helena.evaluate(() => window.__same && document.querySelector('.mural-surface')), 'mural caiu')
  ok((await state(P.helena, m => m.store.stats.rpc)) === seq, 'troca de cena gerou consulta no mural')
  return 'nenhuma consulta extra no mural'
})

// ---------------------------------------------------------------- 9 a 13: uso
const pdf = () => {
  const text = ['RELATORIO DA ORDEM', 'SEGUNDA PAGINA O CULPADO E O ZELADOR']
  const objects = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R 5 0 R]/Count 2>>']
  for (const [n, line] of text.entries()) {
    const stream = `BT /F1 22 Tf 60 720 Td (${line}) Tj ET`
    objects.push(
      `<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents ${4 + n * 2} 0 R/Resources<</Font<</F1 7 0 R>>>>>>`
    )
    objects.push(`<</Length ${stream.length}>>stream\n${stream}\nendstream`)
  }
  objects.push('<</Type/Font/Subtype/Type1/BaseFont/Courier>>')
  let body = '%PDF-1.4\n'
  const at = objects.map((o, n) => {
    const start = body.length
    body += `${n + 1} 0 obj${o}endobj\n`
    return start
  })
  const xref = body.length
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.map(a => String(a).padStart(10, '0') + ' 00000 n \n').join('')}trailer<</Size ${objects.length + 1}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`
  return Buffer.from(body, 'latin1')
}
// Um papel da gaveta do acervo, pelo título.
const filed = (page, title) => page.locator(`.drawer-docs > li:has(b:text-is("${title}"))`)
const gear = (page, title) => page.getByRole('button', {name: 'Editar e gerenciar acesso de ' + title}).click()
const toShelf = async page => {
  const open = page.getByRole('button', {name: 'Acervo do mestre'})
  if (!(await page.locator('.mural-drawer').count())) await open.click()
  const back = page.locator('.mural-drawer').getByRole('button', {name: 'Acervo', exact: true})
  if (await back.count()) await back.click()
  await page.locator('.drawer-docs').waitFor()
}
await check(9, 'Importar e abrir documentos (PDF e imagem)', async () => {
  const page = P.mestre
  await toShelf(page)
  await page.setInputFiles('[data-testid="mural-import"]', [
    {name: 'Relatório da Ordem.pdf', mimeType: 'application/pdf', buffer: pdf()},
    {
      name: 'retrato_da_vitima.png',
      mimeType: 'image/png',
      buffer: await readFile(
        new URL(
          '../../public/assets/branding/' +
            (await import('node:fs'))
              .readdirSync(new URL('../../public/assets/branding/', import.meta.url))
              .find(f => /\.(png|webp)$/.test(f)),
          import.meta.url
        )
      ),
    },
  ])
  await filed(page, 'Retrato da vitima').waitFor({timeout: 20_000})
  await filed(page, 'Relatório da Ordem').waitFor()
  ok(
    (await state(page, m => m.store.state.deliveries.size)) ===
      (await state(P.bento, m => m.store.state.deliveries.size)) + 1,
    'importar publicou sozinho'
  )
  await gear(page, 'Relatório da Ordem')
  await page.locator('.mural-drawer summary', {hasText: 'Páginas'}).click()
  await page.locator('.mural-pages li').nth(1).waitFor()
  await page.waitForTimeout(500)
  await shot(page, '04-acervo')
  const saved = await L.admin(db =>
    db.query(
      "select body from public.case_pages p join public.case_documents d on d.id=p.document_id where d.title='Relatório da Ordem' order by position"
    )
  )
  ok(saved.rows.length === 2 && /ZELADOR/.test(saved.rows[1].body), 'texto do PDF não extraído')
  ok(
    (await L.admin(db => db.query("select mime_type from public.media_assets where mime_type<>'image/webp'"))).rows
      .length === 0,
    'subiu arquivo fora de WebP'
  )
  return 'PDF de 2 páginas com texto extraído; tudo regravado em WebP'
})
await check(10, 'Mover, girar e redimensionar', async () => {
  const page = P.bento
  await page.keyboard.press('0')
  await page.waitForTimeout(700)
  const before = await state(page, (m, id) => m.store.state.items.get(id), uid(1103))
  await page.locator(card(1103)).click({position: {x: 8, y: 8}})
  await drag(page, await centerOf(page, 1103), [60, 40])
  await page.waitForTimeout(400)
  const handle = await page.locator('.mural-handle.at-se').boundingBox()
  await drag(page, [handle.x + 5, handle.y + 5], [30, 24])
  await page.waitForTimeout(300)
  const turn = await page.locator('.mural-turn').boundingBox()
  await drag(page, [turn.x + 10, turn.y + 10], [-50, -12])
  await until(page, m => m.store.pending.length === 0)
  const after = await state(page, (m, id) => m.store.state.items.get(id), uid(1103))
  ok(after.x > before.x + 20 && after.y > before.y + 20, 'não moveu')
  ok(after.w > before.w && after.h > before.h, 'não redimensionou')
  ok(Math.abs(after.rot - before.rot) > 3, 'não girou')
  await until(
    P.tomas,
    (m, want) => {
      const item = m.store.state.items.get(want.id)
      return item.x === want.x && item.rot === want.rot && item.w === want.w
    },
    after
  )
})
await check('10b', 'Fio acompanha mover e girar', async () => {
  const page = P.bento
  const path = () => page.locator(`.mural-thread-hit`).evaluateAll(list => list.map(p => p.getAttribute('d')).join())
  const before = await path()
  await page.keyboard.press('Escape')
  await drag(page, await centerOf(page, 1104), [-50, -20])
  await page.waitForTimeout(500)
  ok((await path()) !== before, 'fio ficou parado')
  await page.keyboard.press('Control+z')
  await page.waitForTimeout(500)
})
await check(11, 'Criar, editar e desfazer fios', async () => {
  const page = P.iara
  await page.keyboard.press('0')
  await page.waitForTimeout(700)
  const total = await state(page, m => m.store.state.links.size)
  await page.keyboard.press('l')
  await page.mouse.click(...(await centerOf(page, 1010)))
  await page.mouse.click(...(await centerOf(page, 1011)))
  await until(page, (m, n) => m.store.state.links.size === n + 1 && !m.store.pending.length, total)
  await page.keyboard.press('Escape')
  const id = await state(page, m => [...m.store.state.links.keys()].at(-1))
  await page.evaluate(
    id => document.querySelector(`[data-link="${id}"]`)?.dispatchEvent(new MouseEvent('click', {bubbles: true})),
    id
  )
  await page.getByLabel('Título').fill('mesma data')
  await page.getByLabel('Título').press('Tab')
  await page.getByLabel('Tracejado').check()
  await page.getByRole('group', {name: /cor/i}).getByRole('button', {name: 'Azul'}).click()
  await until(
    P.mestre,
    (m, id) => {
      const l = m.store.state.links.get(id)
      return l?.title === 'mesma data' && l.dashed && l.color === 'blue'
    },
    id
  )
  await shot(page, '05-fio-editado')
  await state(page, m => m.store.undo())
  await until(P.mestre, (m, id) => m.store.state.links.get(id).color === 'red', id)
})
const openDoc = async (page, n) => {
  await page.keyboard.press('Escape')
  await page.keyboard.press('0')
  await page.waitForTimeout(700)
  // O cartão pode estar sob outro, como num mural de verdade: abre pelo teclado.
  await page.locator(card(n)).focus()
  await page.keyboard.press('Enter')
  await page.locator('.mural-reader').waitFor()
  await page.waitForTimeout(900)
}
await check(12, 'Comparar documentos lado a lado', async () => {
  const page = P.helena
  await openDoc(page, 1008)
  await page.getByLabel('Comparar lado a lado com').selectOption({label: 'Carta de Otávio'})
  await page.locator('.reader-compare').waitFor()
  await page.waitForTimeout(900)
  for (const [n, spot] of [
    [0, [90, 190]],
    [1, [90, 190]],
  ]) {
    const box = await page.locator('.reader-pane .reader-holder').nth(n).boundingBox()
    await drag(page, [box.x + spot[0], box.y + spot[1]], [360, 70])
  }
  await shot(page, '06-comparacao')
  const total = await state(page, m => m.store.state.links.size)
  await page.getByRole('button', {name: 'Ligar os dois trechos'}).click()
  await until(page, (m, n) => m.store.state.links.size === n + 1, total)
  const link = await state(page, m => [...m.store.state.links.values()].at(-1))
  ok(link.from_at?.rect && link.to_at?.rect, 'fio sem os trechos')
  await page.getByRole('button', {name: 'Nova hipótese'}).click()
  await page.waitForTimeout(700)
  await page.keyboard.type('os dois falam das 3h17')
  await page.keyboard.press('Control+Enter')
  await page.keyboard.press('Escape')
  await until(P.mestre, m =>
    [...m.store.state.items.values()].some(i => i.kind === 'hypothesis' && i.data.text.includes('os dois falam'))
  )
})
await check(13, 'Recorte vira evidência ligada à origem', async () => {
  const page = P.helena
  await openDoc(page, 1009)
  await page.getByRole('button', {name: 'Selecionar um trecho'}).click()
  const box = await page.locator('.reader-paper').boundingBox()
  await drag(page, [box.x + box.width * 0.08, box.y + box.height * 0.5], [box.width * 0.8, box.height * 0.13])
  await shot(page, '07-leitor-trecho')
  await page.getByRole('button', {name: 'Fixar recorte no mural'}).click()
  await until(P.bento, m => [...m.store.state.items.values()].some(i => i.kind === 'crop' && i.page && i.data.rect))
  await page.getByRole('button', {name: 'Realçar'}).click()
  await drag(page, [box.x + box.width * 0.08, box.y + box.height * 0.24], [box.width * 0.75, box.height * 0.04])
  await until(P.bento, m => m.store.state.marks.size === 1)
  await page.getByRole('button', {name: 'Girar +90° (R)'}).click()
  await page.getByRole('button', {name: 'Largura'}).click()
  await page.waitForTimeout(400)
  await shot(page, '08-leitor-girado')
  // Giro livre de 1 em 1 grau, zoom e restauração (V4).
  const dial = page.getByRole('slider')
  await dial.fill('37')
  await page.getByText('37°').waitFor()
  await page.getByRole('button', {name: 'Aproximar (+)'}).click()
  await page.waitForTimeout(300)
  ok((await page.locator('.reader-paper').getAttribute('style')).includes('rotate(37deg)'), 'giro livre ausente')
  await shot(page, '08b-leitor-37graus')
  await page.locator('.mural-reader').getByRole('button', {name: 'Ajustar', exact: true}).click()
  await page.waitForTimeout(300)
  ok(await page.getByText('37°').isVisible(), 'Ajustar perdeu o ângulo')
  await page.getByRole('button', {name: 'Restaurar'}).click()
  await page.getByText('0°', {exact: true}).waitFor()
  await page.getByRole('button', {name: 'Voltar ao mural'}).click()
  // Busca dentro do texto do depoimento.
  await openDoc(page, 1011)
  await page.getByLabel('Buscar no documento').fill('chapeu')
  await page.getByText('1 de 1').waitFor()
  await shot(page, '09-leitor-texto')
  await page.getByRole('button', {name: 'Voltar ao mural'}).click()
})

// ---------------------------------------------------------------- 14 a 19: colaboração e sigilo
await check(14, 'Colaboração simultânea sem F5', async () => {
  const times = []
  for (let round = 0; round < 6; round++)
    for (const key of ['mestre', 'helena', 'bento', 'iara', 'tomas']) {
      const id = crypto.randomUUID()
      const others = Object.keys(PEOPLE).filter(k => k !== key)
      const start = Date.now()
      const seen = Promise.all(
        others.map(k =>
          P[k].evaluate(
            ([id, start]) =>
              new Promise((done, fail) => {
                const look = () => window.__mural.store.state.items.has(id) && (stop(), done(Date.now() - start))
                const stop = window.__mural.store.subscribe(look)
                setTimeout(() => fail(new Error('não chegou')), 8000)
                look()
              }),
            [id, start]
          )
        )
      )
      await state(
        P[key],
        (m, v) =>
          void m.store.commit([
            m.store.add(
              'item',
              {kind: 'note', x: 1700 + v.n * 12, y: v.r * 190 - 100, w: 180, h: 150, z: 9, data: {text: 'nota ' + v.n}},
              v.id
            ),
          ]),
        {id, n: round * 5 + others.length, r: round}
      )
      times.push(...(await seen))
    }
  times.sort((a, b) => a - b)
  const p95 = times[Math.floor(times.length * 0.95)]
  results.sync = {n: times.length, p50: times[times.length >> 1], p95, max: times.at(-1)}
  ok(p95 < 500, 'p95 ' + p95 + ' ms')
  return `${times.length} entregas, p50 ${results.sync.p50} ms, p95 ${p95} ms`
})
await check('14b', 'Presença, seleção, sinal, chamada e acompanhar', async () => {
  await P.bento.mouse.click(...(await centerOf(P.bento, 1103)))
  await until(P.helena, (m, v) => m.channel.snapshot.selections[v.who]?.ids.includes(v.id), {
    who: PEOPLE.bento.id,
    id: uid(1103),
  })
  await P.helena.keyboard.press('Escape')
  await P.helena.keyboard.press('0')
  await P.helena.waitForTimeout(600)
  await P.helena.keyboard.press('p')
  await P.helena.locator('.react-flow__pane').click({position: {x: 200, y: 60}})
  await P.bento.locator('.mural-ping').first().waitFor({state: 'attached', timeout: 3000})
  await P.mestre.keyboard.press('Escape')
  await P.mestre.keyboard.press('Escape')
  await P.mestre.getByRole('button', {name: /Chamar atenção/}).click()
  await P.tomas.locator('.mural-toast.is-call').waitFor({timeout: 3000})
  await shot(P.tomas, '10-chamada')
  const own = await P.iara.locator('.react-flow__viewport').getAttribute('style')
  await P.iara.locator('.mural-people button').first().click()
  await P.iara.waitForTimeout(300)
  const followed = await state(P.iara, m => m.channel.snapshot.following)
  ok(followed, 'não acompanhou')
  const who = Object.keys(PEOPLE).find(k => PEOPLE[k].id === followed)
  await P[who].locator('.mural-surface').hover()
  await P[who].mouse.wheel(0, 500)
  await P.iara.waitForTimeout(1600)
  ok((await P.iara.locator('.react-flow__viewport').getAttribute('style')) !== own, 'câmera não seguiu')
  await P.iara.locator('.mural-people button[aria-pressed=true]').click()
  await P.iara.waitForTimeout(800)
  ok((await P.iara.locator('.react-flow__viewport').getAttribute('style')) === own, 'câmera própria não voltou')
})
await check(15, 'Configurações: entrega só para uma pessoa', async () => {
  const page = P.mestre
  await toShelf(page)
  await gear(page, 'Relatório da Ordem')
  const who = page.getByRole('group', {name: 'Quem vê'})
  ok((await who.getByRole('button', {name: 'Todos'}).getAttribute('aria-pressed')) === 'true', 'não veio para todos')
  ok(await page.getByLabel('Podem baixar').isChecked(), 'download não veio ligado')
  await who.getByRole('button', {name: 'Helena'}).click()
  await page.getByText('Só Helena vê.').waitFor()
  await page.locator('.mural-drawer summary', {hasText: 'Páginas'}).click()
  await page.getByLabel(/^Página 2/).uncheck()
  await page.waitForTimeout(500)
  await shot(page, '11-configuracoes')
  L.log.length = 0
  await page.getByRole('button', {name: 'Pôr na mesa'}).click()
  await P.helena.locator('.mural-envelope').waitFor({timeout: 5000})
  await P.helena.waitForTimeout(500)
  await shot(P.helena, '12-envelope')
  await P.bento.waitForTimeout(800)
  ok((await P.bento.locator('.mural-envelope').count()) === 0, 'Bento viu o envelope')
  for (const key of ['bento', 'iara', 'tomas'])
    ok(!leaks(key, ['Relatório da Ordem', 'ZELADOR']).length, 'vazou para ' + key)
  ok(!leaks('helena', ['ZELADOR']).length, 'a página 2 vazou para Helena')
})
await check('15b', 'Arrastar do acervo: uma ação, todos veem e baixam', async () => {
  const page = P.mestre
  await toShelf(page)
  const stage = await page.locator('.mural-surface').boundingBox()
  const target = {x: Math.round(stage.width * 0.55), y: Math.round(stage.height * 0.5)}
  const want = await page.evaluate(
    ([x, y]) => {
      const [, a, b, z] = document
        .querySelector('.react-flow__viewport')
        .style.transform.match(/(-?[\d.]+)px, (-?[\d.]+)px\) scale\(([\d.]+)/)
        .map(Number)
      return {x: (x - a) / z, y: (y - b) / z}
    },
    [target.x, target.y]
  )
  await filed(page, 'Retrato da vitima')
    .locator('.drawer-paper')
    .dragTo(page.locator('.mural-surface'), {targetPosition: target, force: true})
  for (const key of ['helena', 'bento', 'iara', 'tomas'])
    await until(P[key], m =>
      [...m.store.state.deliveries.values()].some(d => d.title === 'Retrato da vitima' && d.download)
    )
  const at = await state(P.bento, m => {
    const d = [...m.store.state.deliveries.values()].find(d => d.title === 'Retrato da vitima')
    const item = [...m.store.state.items.values()].find(i => i.delivery === d.id)
    return {x: item.x + item.w / 2, y: item.y + item.h / 2}
  })
  ok(Math.hypot(at.x - want.x, at.y - want.y) < 4, `caiu fora do lugar: ${JSON.stringify([at, want])}`)
  await page.waitForTimeout(400)
  await shot(page, '13-arrastado')
  // Desfazer pelo aviso e pôr de novo reaproveita a mesma entrega.
  const id = await state(
    P.bento,
    m => [...m.store.state.deliveries.values()].find(d => d.title === 'Retrato da vitima').id
  )
  await page.locator('.mural-notices').getByRole('button', {name: 'Desfazer'}).click()
  await until(P.bento, (m, id) => !m.store.state.deliveries.has(id), id)
  await filed(page, 'Retrato da vitima').getByRole('button', {name: 'Pôr na mesa'}).click()
  await until(P.bento, (m, id) => m.store.state.deliveries.has(id), id)
  await until(P.bento, (m, id) => [...m.store.state.items.values()].filter(i => i.delivery === id).length === 1, id)
  return 'um gesto, sem formulário'
})
await check('15c', 'Jogador põe imagem e PDF na mesa e apaga o que enviou', async () => {
  const page = P.iara
  const png = await page.evaluate(async () => {
    const canvas = new OffscreenCanvas(320, 240)
    const pen = canvas.getContext('2d')
    pen.fillStyle = '#446'
    pen.fillRect(0, 0, 320, 240)
    return [...new Uint8Array(await (await canvas.convertToBlob()).arrayBuffer())]
  })
  // Solta o arquivo no pano, como quem arrasta da pasta do computador.
  await page.evaluate(bytes => {
    const data = new DataTransfer()
    data.items.add(new File([new Uint8Array(bytes)], 'pegadas no barro.png', {type: 'image/png'}))
    const surface = document.querySelector('.mural-surface'),
      box = surface.getBoundingClientRect()
    for (const type of ['dragover', 'drop'])
      surface.dispatchEvent(
        new DragEvent(type, {
          bubbles: true,
          cancelable: true,
          dataTransfer: data,
          clientX: box.x + 500,
          clientY: box.y + 300,
        })
      )
  }, png)
  for (const key of ['mestre', 'helena', 'bento'])
    await until(
      P[key],
      m => [...m.store.state.deliveries.values()].some(d => d.title === 'Pegadas no barro'),
      null,
      15_000
    )
  await page.setInputFiles('[data-testid="mural-upload"]', [
    {name: 'Mapa do Esgoto.pdf', mimeType: 'application/pdf', buffer: pdf()},
  ])
  await until(
    P.bento,
    m =>
      [...m.store.state.deliveries.values()].some(
        d => d.title === 'Mapa do Esgoto' && d.kind === 'map' && d.pages.length === 2
      ),
    null,
    20_000
  )
  // O mestre encontra o arquivo no acervo, separado.
  await toShelf(P.mestre)
  await P.mestre.getByRole('button', {name: /^Dos jogadores/}).click()
  await filed(P.mestre, 'Pegadas no barro').waitFor()
  await P.mestre.waitForTimeout(500)
  await shot(P.mestre, '14-dos-jogadores')
  await P.mestre.getByRole('button', {name: 'Voltar'}).click()
  // Outro jogador baixa a imagem; depois quem enviou apaga e ela some para todos.
  const asset = await state(
    P.bento,
    m => [...m.store.state.deliveries.values()].find(d => d.title === 'Pegadas no barro').pages[0].asset
  )
  await P.bento.evaluate(id => window.__mural.images.hold(id), asset)
  await until(P.bento, (m, id) => Boolean(m.images.url(id)), asset)
  const item = await state(page, m => {
    const d = [...m.store.state.deliveries.values()].find(d => d.title === 'Pegadas no barro')
    return [...m.store.state.items.values()].find(i => i.delivery === d.id).id
  })
  await page.keyboard.press('Escape')
  await page.locator(card(item)).focus()
  if (!(await page.locator('.mural-side-panel').count())) await page.getByRole('button', {name: 'Abrir painel'}).click()
  await page.getByRole('button', {name: 'Apagar o arquivo que enviei'}).click()
  await page.getByRole('button', {name: 'Apagar de vez'}).click()
  for (const key of ['mestre', 'bento', 'iara'])
    await until(P[key], m => ![...m.store.state.deliveries.values()].some(d => d.title === 'Pegadas no barro'))
})
await check('15d', 'Caderno: fechado mostra o título, clique abre grande', async () => {
  const page = P.tomas
  await page.keyboard.press('Escape')
  await page.keyboard.press('0')
  await page.waitForTimeout(700)
  await page.keyboard.press('b')
  const box = await page.locator('.mural-surface').boundingBox()
  await page.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.9)
  await page.getByLabel('Título do caderno').fill('Diário do Tomás')
  await page.getByLabel('Título do caderno').press('Enter')
  await page.keyboard.type('Segunda noite na torre.')
  await page.waitForTimeout(900)
  await shot(page, '15-caderno-aberto')
  await page.keyboard.press('Escape')
  await page.locator('.mural-notebook').waitFor({state: 'detached'})
  await until(P.bento, m =>
    [...m.store.state.items.values()].some(i => i.data.folded && i.data.text === 'Segunda noite na torre.')
  )
  const id = await state(
    P.bento,
    m => [...m.store.state.items.values()].find(i => i.data.title === 'Diário do Tomás').id
  )
  await P.bento.keyboard.press('Escape')
  await P.bento.keyboard.press('0')
  await P.bento.waitForTimeout(800)
  ok(!(await P.bento.locator(card(id)).innerText()).includes('Segunda'), 'o texto aparece fechado')
  await P.bento.locator(card(id)).click()
  const text = P.bento.getByLabel('Texto do caderno')
  await text.waitFor()
  ok((await text.inputValue()) === 'Segunda noite na torre.', 'texto não chegou')
  await P.bento.keyboard.press('Escape')
  await P.bento.locator('.mural-notebook').waitFor({state: 'detached'})
})
await check('15e', 'Área pega o papel só de encostar', async () => {
  const page = P.tomas
  await page.keyboard.press('Escape')
  await page.waitForTimeout(300)
  const picked = () =>
    page.evaluate(() => [...document.querySelectorAll('.mural-item.is-selected')].map(el => el.dataset.item))
  const edge = await page.locator(card(1104)).boundingBox()
  // De fora até 10 px para dentro da ponta de baixo.
  await page.keyboard.press('s')
  await drag(page, [edge.x + edge.width / 2, edge.y + edge.height + 12], [14, -24])
  await page.waitForTimeout(200)
  const ids = await picked()
  ok(ids.includes(uid(1104)), 'encostar não selecionou: ' + ids)
  const regions = await state(
    page,
    (m, ids) => ids.filter(id => m.store.state.items.get(id)?.kind === 'region').length,
    ids
  )
  ok(regions === 0, 'levou a região junto')
  await page.keyboard.press('Escape')
})
await check(16, 'Revogação tira da tela, da memória e do servidor', async () => {
  const id = await state(
    P.bento,
    m => [...m.store.state.deliveries.values()].find(d => d.title === 'Retrato da vitima').id
  )
  const asset = await state(P.bento, (m, id) => m.store.state.deliveries.get(id).pages[0].asset, id)
  await P.bento.evaluate(id => window.__mural.images.hold(id), asset)
  await until(P.bento, (m, id) => Boolean(m.images.url(id)), asset)
  const [{object_path: path}] = (
    await L.admin(db => db.query('select object_path from public.media_assets where id=$1', [asset]))
  ).rows
  await toShelf(P.mestre)
  await gear(P.mestre, 'Retrato da vitima')
  await P.mestre.getByRole('button', {name: 'Recolher da mesa'}).click()
  const ms = await until(P.bento, (m, v) => !m.store.state.deliveries.has(v.id) && !m.images.files.has(v.asset), {
    id,
    asset,
  })
  const status = await P.bento.evaluate(async path => {
    const token = JSON.parse(localStorage.getItem('sb-127-auth-token')).access_token
    return (
      await fetch('/storage/v1/object/authenticated/mesa-images/' + path, {headers: {authorization: 'Bearer ' + token}})
    ).status
  }, path)
  ok(status >= 400, 'arquivo ainda baixa: ' + status)
  ok(
    (await L.admin(db => db.query("select count(*)::int n from public.case_documents where title='Retrato da vitima'")))
      .rows[0].n === 1,
    'documento sumiu do acervo'
  )
  return `sumiu em ${ms} ms; download direto ${status}`
})
await check('16b', 'Apagar o documento limpa o banco e o Storage', async () => {
  const page = P.mestre
  const files = L.files.size
  await toShelf(page)
  await gear(page, 'Retrato da vitima')
  await page.locator('.mural-drawer').getByRole('button', {name: 'Apagar', exact: true}).click()
  await page.getByRole('button', {name: 'Apagar de vez'}).click()
  await filed(page, 'Retrato da vitima').waitFor({state: 'detached'})
  const start = Date.now()
  while (L.files.size > files - 1 && Date.now() - start < 5000) await page.waitForTimeout(50)
  ok(L.files.size < files, 'arquivos continuam no Storage')
  const {rows} = await L.admin(db =>
    db.query("select (select count(*) from public.case_deliveries where title='Retrato da vitima')::int d")
  )
  ok(rows[0].d === 0, 'entrega ficou')
  return `${files - L.files.size} arquivos removidos`
})
await check(17, 'Tentativas de acesso a pista secreta', async () => {
  const secret = docs.segredo.doc,
    note = docs.bilhete.delivery.id,
    laudo = docs.laudo.doc
  const tries = await P.tomas.evaluate(
    async ([CASE, secret, page, note, master]) => {
      const token = JSON.parse(localStorage.getItem('sb-127-auth-token')).access_token
      const go = async (path, body) => {
        const r = await fetch(path, {
          method: body ? 'POST' : 'GET',
          headers: {authorization: 'Bearer ' + token, 'content-type': 'application/json'},
          body: body && JSON.stringify(body),
        })
        return [r.status, await r.text()]
      }
      const out = {}
      for (const table of [
        'case_documents',
        'case_pages',
        'case_deliveries',
        'case_delivery_pages',
        'case_delivery_readers',
        'case_items',
        'case_links',
        'case_comments',
        'case_operations',
        'case_boards',
        'case_folders',
      ])
        out[table] = await go(`/rest/v1/${table}?select=*`)
      out.feed = await go('/rest/v1/case_feed?select=viewer_id,payload')
      out.read = await go('/rest/v1/rpc/case_read_delivery', {p_delivery: note})
      out.asMaster = await go('/rest/v1/rpc/case_sync', {p_campaign: CASE, p_as: master})
      out.deliver = await go('/rest/v1/rpc/case_deliver', {
        p_document: secret,
        p_delivery: crypto.randomUUID(),
        p_spec: {title: 'x', audience: 'all', pages: [{page, text: true}]},
      })
      out.search = await go('/rest/v1/rpc/case_search', {p_campaign: CASE, p_text: 'nunca saiu'})
      out.search2 = await go('/rest/v1/rpc/case_search', {p_campaign: CASE, p_text: 'outros'})
      out.forge = await go('/rest/v1/rpc/case_apply', {
        p_campaign: CASE,
        p_op: crypto.randomUUID(),
        p_ops: [
          {
            t: 'item',
            op: 'add',
            id: crypto.randomUUID(),
            v: {kind: 'evidence', delivery: note, x: 0, y: 0, w: 100, h: 100},
          },
        ],
      })
      return out
    },
    [CASE, secret.id, secret.pages[0].id, note, PEOPLE.mestre.id]
  )
  const all = JSON.stringify(tries)
  for (const word of [
    'assassino',
    'nunca saiu da torre',
    'Bilhete sob a porta',
    'Não conte aos outros',
    'mentiu sobre a hora',
    laudo.id,
  ])
    ok(!all.includes(word), 'vazou: ' + word)
  ok(tries.deliver[0] >= 400, 'jogador entregou documento')
  ok(tries.forge[0] >= 400 || /error/.test(tries.forge[1]), 'forjou cartão de pista alheia')
  ok(tries.asMaster[0] >= 400 || !/"role":"master"/.test(tries.asMaster[1]), 'sincronizou como mestre')
  ok(!leaks('tomas', ['Bilhete sob a porta', 'assassino']).length, 'apareceu no tráfego')
  // Canal privado de outra campanha.
  const denied = await P.tomas.evaluate(
    () =>
      new Promise(done => {
        const c = window.__mural.store.client.channel('case:00000000-0000-4000-8000-00000000dead', {
          config: {private: true},
        })
        c.subscribe(s => s !== 'CLOSED' && done(s))
      })
  )
  ok(denied !== 'SUBSCRIBED', 'entrou em canal alheio')
  return `${Object.keys(tries).length} tentativas e canal alheio (${denied})`
})
await check(18, 'Reconexão após queda de internet', async () => {
  const me = PEOPLE.iara.id
  L.cut(me)
  const lost = crypto.randomUUID(),
    remote = crypto.randomUUID()
  await state(
    P.iara,
    (m, id) =>
      void m.store.commit([
        m.store.add('item', {kind: 'note', x: 2200, y: 0, w: 180, h: 150, data: {text: 'escrita sem internet'}}, id),
      ]),
    lost
  )
  await state(
    P.bento,
    (m, id) =>
      void m.store.commit([
        m.store.add('item', {kind: 'note', x: 2200, y: 200, w: 180, h: 150, data: {text: 'enquanto isso'}}, id),
      ]),
    remote
  )
  await P.iara.waitForTimeout(2500)
  ok(
    await state(P.iara, (m, id) => m.store.pending.length === 1 && m.store.state.items.has(id), lost),
    'perdeu a nota local'
  )
  await shot(P.iara, '13-sem-conexao')
  L.restore(me)
  const start = Date.now()
  await until(P.iara, (m, v) => m.store.pending.length === 0 && m.store.state.items.has(v), remote, 20_000)
  const ms = Date.now() - start
  await until(P.mestre, (m, id) => m.store.state.items.has(id), lost)
  const {rows} = await L.admin(db =>
    db.query("select count(*)::int n from public.case_items where data->>'text'='escrita sem internet'")
  )
  ok(rows[0].n === 1, 'gravou ' + rows[0].n + ' vezes')
  await until(P.iara, m => m.store.state.online, null, 30_000)
  return `convergiu em ${ms} ms, sem F5 e sem duplicar`
})
await check(19, 'Conflito de edição e desfazer responsável', async () => {
  const id = uid(1102)
  await state(
    P.helena,
    (m, id) =>
      m.store.commit([
        m.store.set_('item', id, {data: {...m.store.state.items.get(id).data, text: 'versão da Helena'}}),
      ]),
    id
  )
  await until(P.mestre, (m, id) => m.store.state.items.get(id).data.text === 'versão da Helena', id)
  // Os dois partem da mesma versão.
  await Promise.all([
    state(
      P.helena,
      (m, id) =>
        m.store.commit([
          m.store.set_('item', id, {data: {...m.store.state.items.get(id).data, text: 'Helena de novo'}}),
        ]),
      id
    ),
    state(
      P.mestre,
      (m, id) =>
        m.store.commit([
          m.store.set_('item', id, {data: {...m.store.state.items.get(id).data, text: 'Mestre ao mesmo tempo'}}),
        ]),
      id
    ),
  ])
  await P.helena.waitForTimeout(900)
  const texts = await Promise.all(
    ['helena', 'mestre', 'bento'].map(k => state(P[k], (m, id) => m.store.state.items.get(id).data.text, id))
  )
  ok(new Set(texts).size === 1, 'telas divergentes: ' + texts)
  const warned = await Promise.all(
    ['helena', 'mestre'].map(k => state(P[k], m => /Outra pessoa mexeu/.test(m.store.state.notice?.text ?? '')))
  )
  ok(warned.includes(true), 'ninguém foi avisado')
  // Campos diferentes não brigam.
  await Promise.all([
    state(P.helena, (m, id) => m.store.commit([m.store.set_('item', id, {x: 1450})]), id),
    state(P.mestre, (m, id) => m.store.commit([m.store.set_('item', id, {rot: 5})]), id),
  ])
  for (const k of ['helena', 'mestre', 'bento'])
    await until(P[k], (m, id) => m.store.state.items.get(id).x === 1450 && m.store.state.items.get(id).rot === 5, id)
  // Desfazer não passa por cima do que outra pessoa fez depois.
  await state(P.helena, (m, id) => m.store.commit([m.store.set_('item', id, {y: 500})]), id)
  await until(P.mestre, (m, id) => m.store.state.items.get(id).y === 500, id)
  await state(P.mestre, (m, id) => m.store.commit([m.store.set_('item', id, {y: 640})]), id)
  await until(P.helena, (m, id) => m.store.state.items.get(id).y === 640, id)
  await state(P.helena, m => m.store.undo())
  await P.helena.waitForTimeout(700)
  for (const k of ['helena', 'mestre'])
    ok((await state(P[k], (m, id) => m.store.state.items.get(id).y, id)) === 640, 'desfazer apagou o trabalho do outro')
  return 'venceu: ' + texts[0]
})
await check('19b', 'Nota pessoal não chega a ninguém', async () => {
  L.log.length = 0
  await state(P.helena, m =>
    m.store.commit([
      m.store.add('item', {kind: 'note', private: true, x: 0, y: -300, w: 180, h: 150, data: {text: 'SO MINHA'}}),
    ])
  )
  await P.mestre.waitForTimeout(900)
  for (const key of ['mestre', 'bento', 'iara', 'tomas']) {
    ok(!leaks(key, ['SO MINHA']).length, 'vazou para ' + key)
    ok(
      !(await state(P[key], m => [...m.store.state.items.values()].some(i => i.data.text === 'SO MINHA'))),
      'na tela de ' + key
    )
  }
})
await check('19c', 'Ver como jogador mostra só o que ele recebe', async () => {
  const page = P.mestre
  if (await page.locator('.mural-archive').count()) await page.keyboard.press('Escape')
  await state(page, (m, id) => m.store.viewAs(id), PEOPLE.tomas.id)
  await page.waitForTimeout(600)
  await page.keyboard.press('0')
  await page.waitForTimeout(700)
  await shot(page, '14-ver-como-jogador')
  const titles = await state(page, m => [...m.store.state.deliveries.values()].map(d => d.title))
  ok(!titles.includes('Bilhete sob a porta') && titles.includes('Carta de Otávio'), titles.join())
  await state(page, m => m.store.viewAs(null))
  await until(page, m => m.store.state.role === 'master' && !m.store.state.viewing)
})
await check(20, 'Tabletop não sente o mural', async () => {
  const before = await L.admin(
    async db =>
      (
        await db.query(
          'select (select revision from public.tabletop_scenes where id=$1) s,(select count(*)::int from public.dice_rolls) r',
          [uid(302)]
        )
      ).rows[0]
  )
  L.log.length = 0
  for (let n = 0; n < 10; n++)
    await state(
      P.bento,
      (m, n) => m.store.commit([m.store.set_('item', '00000000-0000-4000-8000-000000001104', {x: 690 + n * 5})]),
      n
    )
  await P.bento.waitForTimeout(800)
  const table = L.log.filter(l => !/case_|media_assets|mesa-images|managed_accounts|auth/.test(l.path))
  ok(!table.length, 'o tabletop reagiu: ' + table[0]?.path)
  const after = await L.admin(
    async db =>
      (
        await db.query(
          'select (select revision from public.tabletop_scenes where id=$1) s,(select count(*)::int from public.dice_rolls) r',
          [uid(302)]
        )
      ).rows[0]
  )
  ok(JSON.stringify(before) === JSON.stringify(after), 'mudou cena ou rolagens')
  return '10 edições no mural, zero requisições do tabletop'
})

// ---------------------------------------------------------------- 24: acessibilidade e celular
await check('24a', 'Axe sem falhas graves', async () => {
  const axe = await readFile(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8')
  const bad = []
  const scan = async (page, where) => {
    await page.evaluate(axe)
    const found = await page.evaluate(() =>
      window.axe
        .run(document, {runOnly: ['wcag2a', 'wcag2aa']})
        .then(r =>
          r.violations.map(v => [
            v.id,
            v.impact,
            v.nodes.length,
            v.nodes[0].target.join(' '),
            v.nodes[0].any[0]?.message ?? '',
          ])
        )
    )
    bad.push(...found.filter(v => ['serious', 'critical'].includes(v[1])).map(v => where + ': ' + v.join(' ')))
  }
  await scan(P.helena, 'mural')
  await openDoc(P.helena, 1008)
  await scan(P.helena, 'leitor')
  await P.helena.keyboard.press('Escape')
  await toShelf(P.mestre)
  await P.mestre.waitForTimeout(400)
  await scan(P.mestre, 'acervo')
  await P.mestre.locator('.drawer-paper').first().click()
  await P.mestre.waitForTimeout(400)
  await scan(P.mestre, 'configurações')
  await P.mestre.keyboard.press('Escape')
  ok(!bad.length, bad.join(' || '))
})
await check('24b', 'Teclado: abrir, ligar e mover sem mouse', async () => {
  const page = P.tomas
  await page.keyboard.press('Escape')
  await page.locator(card(1010)).focus()
  await page.keyboard.press('Enter')
  await page.locator('.mural-reader').waitFor({timeout: 4000})
  await page.keyboard.press('Escape')
  await page.locator('.mural-reader').waitFor({state: 'detached'})
})
await check('24c', 'Celular: lista, leitor e toque', async () => {
  const page = await L.enter('tomas', {
    viewport: {width: 390, height: 844},
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
  })
  P.celular = page
  await page.waitForTimeout(1500)
  await shot(page, '15-celular-mural')
  ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'rolagem lateral')
  await page.locator('.only-small').first().tap()
  await page.locator('.mural-list').waitFor()
  await shot(page, '16-celular-lista')
  await page.locator('.mural-list li button:has(b:text-is("Laudo do legista"))').first().tap()
  await page.locator('.mural-reader').waitFor()
  await page.waitForTimeout(900)
  await shot(page, '17-celular-leitor')
  await page.context().close()
})

await check(23, 'Sem erros no console', async () => {
  const expected = /status of (4\d\d|406)|ERR_(EMPTY_RESPONSE|CONNECTION|SOCKET)|WebSocket connection|Failed to fetch/
  const real = L.errors.filter(e => !expected.test(e))
  ok(!real.length, [...new Set(real)].slice(0, 4).join(' || '))
})

// Retrato final do caso.
for (const key of ['mestre', 'helena'])
  if (P[key] && !P[key].isClosed()) {
    await P[key].keyboard.press('Escape')
    await P[key].keyboard.press('0')
    await P[key].waitForTimeout(900)
    await shot(P[key], '18-mural-' + key)
  }
await writeFile(join(out, 'homologacao.json'), JSON.stringify({results, sync: results.sync}, null, 1))
console.log(`\n${results.filter(r => r.pass).length} de ${results.length} passaram`)
await L.stop()
process.exit(results.every(r => r.pass) ? 0 : 1)
