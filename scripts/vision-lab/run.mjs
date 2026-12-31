// Homologação da visão no Chrome: um mestre e dois jogadores na cena de teste do Bode Rouco.
//   node scripts/vision-lab/run.mjs [pasta-de-saída]     ONLY=3,4 roda só essas etapas (a 1 e a 2 sempre rodam)
import {mkdir, writeFile} from 'node:fs/promises'
import {cpus, totalmem} from 'node:os'
import {join, resolve} from 'node:path'
import {CASE, H, PEOPLE, SCENE, SCENE_B, TOKEN, W, WALLS, openLab} from './lab.mjs'

const out = resolve(process.argv[2] ?? 'vision-lab-out')
await mkdir(out, {recursive: true})
const only = process.env.ONLY?.split(',').map(Number)
const results = [],
  metrics = {}
const L = await openLab()
const limit = 8000
const ok = (value, text) => {
  if (!value) throw new Error(text)
}
const wait = ms => new Promise(done => setTimeout(done, ms))
const until = async (check, text, timeout = 6000) => {
  const start = performance.now()
  for (;;) {
    if (await check()) return Math.round(performance.now() - start)
    if (performance.now() - start > timeout) throw new Error('Tempo esgotado: ' + text)
    await wait(20)
  }
}
const shot = (page, name) => page.screenshot({path: join(out, name + '.png')})

const ENVELOPE = [1148, 116],
  COUNTER = [330, 465],
  ANA = [1080, 580]
const at = async (page, [x, y]) => {
  const box = await page.locator('.tt-world').boundingBox()
  return [box.x + (x / W) * box.width, box.y + (y / H) * box.height]
}
const hasLines = (page, n) =>
  until(
    async () => (await page.locator('.tt-vision-editor line:not(.is-drawing)').count()) === n,
    n + ' trechos no editor'
  )
const click = async (page, point, options) => page.mouse.click(...(await at(page, point)), options)
// Opacidade da máscara num ponto do mapa: 0 mostra, 255 esconde.
const mask = (page, [x, y]) =>
  page.evaluate(
    ([x, y]) => {
      const canvas = document.querySelector('.tt-vision-mask')
      if (!canvas) return 0
      if (!canvas.hasAttribute('data-ready')) return 255
      return canvas.getContext('2d').getImageData(Math.floor(x * canvas.width), Math.floor(y * canvas.height), 1, 1)
        .data[3]
    },
    [x / W, y / H]
  )
// No Escuro a luz é gradual e o que está em linha de visão fica em penumbra (cerca de 237), nunca aceso.
const LIT = 150,
  DIM = 225
const token = (page, name) => page.locator(`.tt-token-hit[aria-label="${name}"]`).count()
const aimAt = async (page, point) => {
  const button = page.getByRole('button', {name: 'Mirar'})
  if ((await button.getAttribute('aria-pressed')) !== 'true') await button.click()
  await click(page, point)
}
const step = async (n, name, work) => {
  if (only && n > 2 && !only.includes(n)) return
  const started = performance.now()
  try {
    const detail = await work()
    results.push({n, name, ok: true, detail})
    console.log(`✔ ${n}. ${name}${detail ? ' — ' + detail : ''} (${Math.round(performance.now() - started)} ms)`)
  } catch (error) {
    results.push({n, name, ok: false, detail: error.message})
    console.log(`✖ ${n}. ${name} — ${error.message.split('\n')[0]}`)
    await Promise.all([shot(master, `falha-${n}-mestre`), shot(ana, `falha-${n}-ana`), shot(bruno, `falha-${n}-bruno`)])
    if (n < 3) {
      console.log(error.message)
      process.exit(1)
    }
  }
}
const setDoor = open => L.rpc('mestre', 'set_tabletop_door', {p_scene: SCENE, p_door: door, p_open: open})
const live = mode => L.rpc('mestre', 'set_tabletop_vision_live', {p_scene: SCENE, p_mode: mode})
const masterPanel = async (page = master) => {
  if (await page.locator('.tt-vision-panel').isVisible()) return
  const tab = page.getByRole('button', {name: 'Mapa', exact: true})
  if (!(await tab.isVisible())) await page.getByRole('button', {name: 'Painel do Mestre', exact: true}).first().click()
  await tab.click()
  await page.locator('.tt-vision-panel').waitFor()
}

const master = await L.enter('mestre'),
  ana = await L.enter('ana'),
  bruno = await L.enter('bruno')
for (const page of [master, ana, bruno]) page.setDefaultTimeout(limit)
let door = 'porta'
await Promise.all([master, ana, bruno].map(page => page.waitForSelector('.tt-token')))

await step(1, 'Cena antiga abre em Livre, sem máscara nem geometria', async () => {
  for (const page of [ana, bruno]) {
    ok((await token(page, 'Envelope')) === 1, 'envelope deveria aparecer em Livre')
    ok(
      (await page.locator('.tt-vision-mask, .tt-lantern, .tt-vision-door').count()) === 0,
      'controles de visão em Livre'
    )
  }
  const reply = await L.rpc('ana', 'read_tabletop_vision', {p_scene: SCENE})
  ok(!('walls' in reply), 'paredes enviadas em Livre')
  await shot(ana, '01-livre-ana')
})

await step(2, 'Mestre desenha as paredes, corta a porta, desfaz, refaz e publica em Escuro', async () => {
  await masterPanel()
  await shot(master, '02-painel-do-mestre')
  await master.getByRole('button', {name: /Desenhar paredes/}).click()
  await master.locator('.tt-vision-editor-bar').waitFor()
  await click(master, [4, 236])
  await click(master, [800, 236])
  await click(master, [1596, 236])
  await master.keyboard.press('Enter')
  const lines = n => hasLines(master, n)
  await lines(2)
  await master.keyboard.press('Control+z')
  await lines(1)
  await master.keyboard.press('Control+Shift+z')
  await lines(2)
  await master.getByRole('button', {name: 'Porta', exact: true}).click()
  await master.locator('.tt-vision-range input').fill('43')
  await click(master, [1127.5, 236])
  await hasLines(master, 4)
  await shot(master, '03-editor')
  ok((await ana.locator('.tt-vision-mask').count()) === 0, 'rascunho não pode afetar o jogador')
  await master.locator('summary', {hasText: 'Modo e lanterna'}).click()
  await master.getByLabel('Modo ao publicar').selectOption('dark')
  await master.getByLabel('Alcance da luz').fill('800')
  await master.getByLabel('Abertura do feixe').fill('60')
  await master.getByLabel('Distância para pedir porta').fill('400')
  await master.keyboard.press('Tab')
  const started = performance.now()
  await master.getByRole('button', {name: 'Publicar paredes e modo'}).click()
  await Promise.all([ana, bruno].map(page => page.waitForSelector('.tt-vision-mask[data-ready]')))
  const ms = Math.round(performance.now() - started)
  const record = await L.rpc('mestre', 'read_tabletop_vision', {p_scene: SCENE})
  door = record.walls.find(wall => wall.kind === 'door').id
  const {a, b} = record.walls.find(wall => wall.kind === 'door')
  ok(Math.abs(a[1] - 236) < 3 && Math.abs(Math.abs(b[0] - a[0]) - 43) < 1, 'porta fora do lugar: ' + [a, b])
  await master.getByRole('button', {name: 'Fechar editor'}).click()
  // Daqui em diante vale a medida exata da página 22.
  const exact = WALLS.map(wall => (wall.id === 'porta' ? {...wall, id: door} : wall))
  await L.rpc('mestre', 'publish_tabletop_vision', {
    p_scene: SCENE,
    p_expected: record.revision,
    p_spec: {mode: 'dark', width: W, height: H, range: 800, aperture: 60, reach: 400, walls: exact},
  })
  await wait(600)
  metrics.publicacao_ate_os_jogadores_ms = ms
  return `sem F5, ${ms} ms até os dois jogadores`
})

await step(3, 'Bode Rouco: porta fechada, ninguém vê o envelope', async () => {
  await aimAt(ana, ENVELOPE)
  await aimAt(bruno, ENVELOPE)
  await wait(500)
  for (const [name, page] of [
    ['Ana', ana],
    ['Bruno', bruno],
  ]) {
    ok((await token(page, 'Envelope')) === 0, name + ' tem o envelope na tela')
    ok((await mask(page, ENVELOPE)) === 255, name + ' vê o ponto do envelope')
  }
  ok((await mask(ana, [1100, 400])) < LIT, 'o feixe de Ana deveria iluminar o salão')
  await shot(ana, '04-porta-fechada-ana')
  await shot(bruno, '04-porta-fechada-bruno')
})

await step(4, 'Ana pede a porta, mestre aceita, só Ana vê o envelope', async () => {
  await ana.keyboard.press('Escape')
  await bruno.keyboard.press('Escape')
  await ana.getByRole('button', {name: /Porta fechada/}).click()
  await master.locator('.tt-door-requests article').waitFor()
  await shot(master, '05-pedido-de-porta')
  ok((await ana.locator('.tt-vision-door.is-asked').count()) === 1, 'pedido sem retorno para Ana')
  const started = performance.now()
  await master.locator('.tt-door-requests').getByRole('button', {name: 'Abrir', exact: true}).click()
  await until(async () => (await token(ana, 'Envelope')) === 1, 'Ana ver o envelope')
  metrics.porta_aberta_ate_ana_ms = Math.round(performance.now() - started)
  await wait(500)
  ok((await mask(ana, ENVELOPE)) < LIT, 'máscara cobre o envelope para Ana')
  ok((await token(bruno, 'Envelope')) === 0, 'Bruno não pode ver o envelope')
  ok((await mask(bruno, ENVELOPE)) === 255, 'Bruno vê o ponto do envelope')
  await shot(ana, '06-porta-aberta-ana')
  await shot(bruno, '06-porta-aberta-bruno')
  return metrics.porta_aberta_ate_ana_ms + ' ms até Ana'
})

await step(5, 'Ana gira para o balcão e perde o envelope; a arte gira com a lanterna, sem sair do lugar', async () => {
  const art = () =>
    ana
      .locator('.tt-token.is-own')
      .evaluate(node => ['--tt-x', '--tt-y', '--tt-rotation'].map(key => node.style.getPropertyValue(key)))
  const before = JSON.stringify(await art())
  await aimAt(ana, COUNTER)
  await until(async () => (await token(ana, 'Envelope')) === 0, 'envelope sair da tela')
  ok((await mask(ana, ENVELOPE)) >= DIM, 'ponto do envelope iluminado')
  ok(JSON.stringify(await art()) === before, 'o token mudou de posição ou de rotação gravada')
  const turned = await ana
    .locator('.tt-token.is-own')
    .evaluate(node => parseFloat(node.style.getPropertyValue('--tt-aim')) + 90)
  const wanted = (Math.atan2(COUNTER[1] - ANA[1], COUNTER[0] - ANA[0]) * 180) / Math.PI
  ok(Math.abs(((turned - wanted + 540) % 360) - 180) < 1, 'a arte não acompanhou a lanterna: ' + turned)
  await ana.keyboard.press('Escape')
  ok(
    await ana.getByRole('button', {name: 'Mirar'}).evaluate(node => node === document.activeElement),
    'foco não voltou ao botão'
  )
  await shot(ana, '07-balcao-ana')
})

await step(6, 'Token escondido não é clicável nem anunciado; lanterna por teclado', async () => {
  await click(ana, ENVELOPE)
  ok((await ana.locator('.tt-token.selected').count()) === 0, 'selecionou um token escondido')
  ok(!(await ana.locator('.tt-world').innerHTML()).includes('Envelope'), 'nome do alvo no DOM do mapa')
  const dial = ana.getByRole('slider', {name: 'Direção da lanterna'})
  const before = Number(await dial.getAttribute('aria-valuenow'))
  await dial.focus()
  await ana.keyboard.press('ArrowRight')
  await ana.keyboard.press('ArrowRight')
  ok((Number(await dial.getAttribute('aria-valuenow')) - before + 360) % 360 === 10, 'setas não giram 5°')
  await ana.keyboard.press('t')
  ok(await ana.getByRole('button', {name: 'Luz apagada'}).isVisible(), 'tecla T')
  // Ponto fora do círculo de Ana e fora da lanterna de Bruno (que ilumina o salão para Ana).
  await until(async () => (await mask(ana, [1000, 890])) >= DIM, 'só penumbra')
  ok((await ana.locator('.tt-token.is-own').count()) === 1, 'próprio marcador sumiu sem luz')
  await shot(ana, '08-sem-luz-ana')
  await ana.keyboard.press('t')
  await wait(700)
  const saved = (await L.rpc('ana', 'read_tabletop_vision', {p_scene: SCENE})).lights
  ok(JSON.stringify(saved).includes('true'), 'luz não gravada: ' + JSON.stringify(saved))
})

await step(7, 'Bruno longe da porta recebe aviso e nenhum pedido é criado', async () => {
  await L.admin(db => db.query('update public.tabletop_scene_vision set reach_px=100 where scene_id=$1', [SCENE]))
  await setDoor(false)
  await ana.reload()
  await ana.waitForSelector('.tt-vision-mask[data-ready]')
  await aimAt(ana, ENVELOPE)
  await ana.keyboard.press('Escape')
  await ana.getByRole('button', {name: /Porta fechada/}).click()
  ok(await ana.getByText('Chegue mais perto da porta.').isVisible(), 'sem aviso de distância')
  ok((await L.rpc('mestre', 'read_tabletop_vision', {p_scene: SCENE})).requests.length === 0, 'pedido criado')
  await L.admin(db => db.query('update public.tabletop_scene_vision set reach_px=400 where scene_id=$1', [SCENE]))
  await setDoor(true)
  await ana.reload()
  await ana.waitForSelector('.tt-vision-mask[data-ready]')
})

await step(8, 'Sinal de 3 s só para quem vê o ponto', async () => {
  const both = [900, 560]
  await aimAt(ana, both)
  await ana.keyboard.press('Escape')
  await aimAt(bruno, both)
  await bruno.keyboard.press('Escape')
  await wait(900)
  await ana.keyboard.press('p')
  await click(ana, both)
  await bruno.locator('.tt-ping').waitFor({state: 'attached', timeout: 3000})
  const started = performance.now()
  await shot(bruno, '09-sinal-bruno')
  await bruno.locator('.tt-ping').waitFor({state: 'detached', timeout: 6000})
  const life = Math.round(performance.now() - started)
  ok(life > 1800 && life < 3600, 'sinal durou ' + life)
  // Ponto que só Ana vê.
  await aimAt(ana, ENVELOPE)
  await wait(900)
  await ana.keyboard.press('p')
  await click(ana, [1138, 180])
  await wait(1200)
  ok((await ana.locator('.tt-ping').count()) === 1, 'Ana não vê o próprio sinal')
  ok((await bruno.locator('.tt-ping').count()) === 0, 'Bruno recebeu sinal que não vê')
  await ana.keyboard.press('Escape')
  const rows = await L.asUser(
    PEOPLE.bruno.id,
    async tx => (await tx.query("select payload from public.tabletop_vision_notices where kind='signal'")).rows
  )
  ok(!JSON.stringify(rows).includes('0.7'), 'coordenada do sinal chegou a Bruno')
})

await step(9, 'Ruído chega com texto e direção, sem origem', async () => {
  await masterPanel()
  await master.getByPlaceholder('Algo arranha a madeira').fill('Passos na sala ao lado')
  await master.getByRole('button', {name: 'Escolher origem'}).click()
  await master.waitForSelector('.tt-vision-aim')
  await click(master, [1400, 120])
  await Promise.all([ana, bruno].map(page => page.locator('.tt-noise').waitFor({timeout: 4000})))
  await shot(ana, '10-ruido-ana')
  const said = await ana.locator('.tt-noise').innerText()
  const rows = await L.asUser(
    PEOPLE.ana.id,
    async tx => (await tx.query("select payload from public.tabletop_vision_notices where kind='noise'")).rows
  )
  ok(rows.length && !/"(x|y)"/.test(JSON.stringify(rows)), 'payload com origem: ' + JSON.stringify(rows))
  return said.replace('\n', ' / ')
})

await step(10, 'Oculto manual prevalece sobre a visão', async () => {
  await L.asUser(PEOPLE.mestre.id, tx =>
    tx.query("update public.tabletop_tokens set visibility='master' where id=$1", [TOKEN.envelope])
  )
  await aimAt(ana, ENVELOPE)
  await ana.keyboard.press('Escape')
  await until(async () => (await token(ana, 'Envelope')) === 0, 'token oculto sair')
  ok((await mask(ana, ENVELOPE)) < LIT, 'o ponto deveria estar iluminado')
  await L.asUser(PEOPLE.mestre.id, tx =>
    tx.query("update public.tabletop_tokens set visibility='campaign' where id=$1", [TOKEN.envelope])
  )
  await until(async () => (await token(ana, 'Envelope')) === 1, 'token voltar')
})

await step(11, 'Ver como: prévia do mestre não muda a tela do jogador', async () => {
  await masterPanel()
  await master.getByLabel('Ver como').selectOption({label: 'Ana'})
  await master.waitForSelector('.tt-vision-mask[data-ready]')
  await master.keyboard.press('Escape')
  await wait(500)
  const direction = JSON.stringify((await L.rpc('ana', 'read_tabletop_vision', {p_scene: SCENE})).lights)
  await aimAt(master, COUNTER)
  await wait(900)
  ok((await token(master, 'Envelope')) === 0, 'prévia mostra o envelope')
  ok((await token(ana, 'Envelope')) === 1, 'tela de Ana mudou')
  ok(
    JSON.stringify((await L.rpc('ana', 'read_tabletop_vision', {p_scene: SCENE})).lights) === direction,
    'prévia gravou a luz'
  )
  await shot(master, '11-ver-como')
  await master.getByRole('button', {name: 'Sair da prévia'}).click()
  ok((await token(master, 'Envelope')) === 1, 'mestre não voltou à visão completa')
})

await step(12, 'Zoom e arraste da câmera mantêm a máscara alinhada', async () => {
  await ana.mouse.move(...(await at(ana, [900, 400])))
  for (let n = 0; n < 5; n++) await ana.mouse.wheel(0, -240)
  await wait(400)
  const boxes = await ana.evaluate(() =>
    ['.tt-map', '.tt-vision-mask'].map(q => document.querySelector(q).getBoundingClientRect().toJSON())
  )
  ok(
    boxes[0].width > 900 && ['x', 'y', 'width', 'height'].every(key => Math.abs(boxes[0][key] - boxes[1][key]) < 0.5),
    JSON.stringify(boxes)
  )
  await shot(ana, '12-zoom-ana')
  await ana.getByRole('button', {name: 'Centralizar'}).click()
  await wait(300)
  const own = await ana.locator('.tt-token.is-own').boundingBox()
  const stage = await ana.locator('.tt-viewport').boundingBox()
  ok(Math.abs(own.x + own.width / 2 - stage.x - stage.width / 2) < 4, 'centralizar não centralizou')
  for (let n = 0; n < 8; n++) await ana.mouse.wheel(0, 240)
})

await step(13, 'Conexão cai: tela cobre; volta sem F5 e sem canal duplicado', async () => {
  const before = [...L.sockets].filter(s => s.user === PEOPLE.ana.id).length
  L.cut(PEOPLE.ana.id)
  const ms = await until(
    async () => (await mask(ana, ANA)) === 255 || (await ana.locator('.tt-vision-cover').count()) > 0,
    'cobrir sem conexão',
    45_000
  )
  await shot(ana, '13-sem-conexao')
  await setDoor(false)
  L.restore(PEOPLE.ana.id)
  const back = await until(async () => (await ana.locator('.tt-vision-cover').count()) === 0, 'voltar sozinho', 60_000)
  await until(async () => (await token(ana, 'Envelope')) === 0, 'porta fechada durante a queda')
  const after = [...L.sockets].filter(s => s.user === PEOPLE.ana.id).length
  ok(after <= before, `conexões: ${before} antes, ${after} depois`)
  await setDoor(true)
  metrics.queda_coberta_ms = ms
  metrics.reconexao_ms = back
  return `cobriu em ${ms} ms, voltou em ${back} ms`
})

await step(14, 'Dois mestres publicam: um vence, o outro recebe conflito e escolhe', async () => {
  const second = await L.enter('mestre2')
  for (const page of [master, second]) {
    await masterPanel(page)
    await page.getByRole('button', {name: /Editar paredes/}).click()
    await page.locator('.tt-vision-editor-bar').waitFor()
    await page.getByRole('button', {name: 'Parede', exact: true}).click()
  }
  await click(master, [200, 600])
  await click(master, [400, 600])
  await master.keyboard.press('Enter')
  await click(second, [200, 800])
  await click(second, [400, 800])
  await second.keyboard.press('Enter')
  await master.getByRole('button', {name: 'Publicar paredes e modo'}).click()
  await second.getByText('A versão publicada mudou desde este rascunho.').waitFor({timeout: 5000})
  await shot(second, '14-conflito')
  ok(await second.getByRole('button', {name: 'Publicar paredes e modo'}).isDisabled(), 'deixou publicar por cima')
  await second.getByRole('button', {name: 'Usar a publicada'}).click()
  await hasLines(second, 4)
  // Restaurar a revisão anterior pelo histórico.
  await second.locator('summary', {hasText: 'Versões publicadas'}).click()
  await second.locator('.tt-vision-history button', {hasText: 'Restaurar'}).first().click()
  await hasLines(second, 3)
  await shot(second, '15-historico')
  for (const page of [master, second]) await page.getByRole('button', {name: 'Fechar editor'}).click()
  await second.context().close()
})

await step(15, 'Troca de cena: sem vazamento, nova cena em Livre, volta coberta até validar', async () => {
  const activate = async scene => {
    const {revision} = await L.admin(
      async db => (await db.query('select revision from public.tabletop_scenes where id=$1', [scene])).rows[0]
    )
    await L.rpc('mestre', 'activate_tabletop_scene', {p_scene: scene, p_revision: revision})
  }
  await activate(SCENE_B)
  await until(async () => (await ana.locator('.tt-vision-mask').count()) === 0, 'cena nova em Livre', 10_000)
  // Qualquer quadro com o envelope visível antes da máscara conta como vazamento.
  await bruno.evaluate(() => {
    window.__leak = 0
    const look = () => {
      const seen = [...document.querySelectorAll('.tt-token')].some(node => node.innerHTML.includes('Envelope'))
      if (seen) window.__leak++
      window.__raf = requestAnimationFrame(look)
    }
    look()
  })
  await activate(SCENE)
  await bruno.waitForSelector('.tt-vision-mask[data-ready]', {timeout: 10_000})
  await wait(800)
  ok(
    (await bruno.evaluate(() => (cancelAnimationFrame(window.__raf), window.__leak))) === 0,
    'envelope apareceu durante a troca'
  )
  await ana.waitForSelector('.tt-vision-mask[data-ready]')
})

await step(16, 'Sem token e acesso revogado', async () => {
  const caio = await L.enter('caio')
  await caio.getByText('Você não está nesta cena').waitFor()
  ok((await caio.locator('.tt-token').count()) === 0, 'tokens visíveis para quem não tem marcador')
  await shot(caio, '16-sem-token')
  await L.admin(db =>
    db.query('delete from public.campaign_members where campaign_id=$1 and user_id=$2', [CASE, PEOPLE.caio.id])
  )
  await L.rpc('caio', 'read_tabletop_vision', {p_scene: SCENE}).then(
    () => ok(false, 'leu a visão sem acesso'),
    error => ok(error.code === '42501', error.message)
  )
  await caio.context().close()
})

await step(17, 'Girar 10 s: quadros, pedidos, imagens e gravações', async () => {
  await aimAt(ana, ENVELOPE)
  await wait(1200)
  const measure = async (name, motion) => {
    L.resetStats()
    await ana.evaluate(() => {
      window.__frames = []
      let last = performance.now()
      const tick = now => {
        window.__frames.push(now - last)
        last = now
        window.__raf = requestAnimationFrame(tick)
      }
      window.__raf = requestAnimationFrame(tick)
    })
    const until = performance.now() + 10_000
    await motion(until)
    const frames = await ana.evaluate(() => (cancelAnimationFrame(window.__raf), window.__frames.slice(2)))
    const duringMotion = structuredClone(L.meter(PEOPLE.ana.id))
    frames.sort((a, b) => a - b)
    metrics[name] = {
      quadros: frames.length,
      p50_ms: +frames[frames.length >> 1].toFixed(1),
      p95_ms: +frames[Math.floor(frames.length * 0.95)].toFixed(1),
      pedidos: duringMotion.http,
      imagens: duringMotion.image,
      mensagens_enviadas: duringMotion.wsOut,
      rpc: Object.fromEntries(Object.entries(duringMotion.rpc).map(([key, value]) => [key, value.n])),
    }
  }
  await measure('mira_parada', until => wait(until - performance.now()))
  await measure('mira_girando', async until => {
    const [cx, cy] = await at(ana, ANA)
    await ana.mouse.move(cx + 120, cy)
    await ana.mouse.down()
    for (let n = 0; performance.now() < until; n++)
      await ana.mouse.move(cx + Math.cos(n / 25) * 120, cy + Math.sin(n / 25) * 120)
    await ana.mouse.up()
  })
  await ana.keyboard.press('Escape')
  await measure('token_arrastando', async until => {
    const [cx, cy] = await at(ana, ANA)
    await ana.mouse.move(cx, cy)
    await ana.mouse.down()
    for (let n = 0; performance.now() < until; n++)
      await ana.mouse.move(cx + Math.sin(n / 25) * 80, cy + Math.sin(n / 40) * 40)
    const own = await ana.locator('.tt-token.is-own').boundingBox()
    await ana.mouse.move(cx, cy, {steps: 4})
    await wait(60)
    const home = await ana.locator('.tt-token.is-own').boundingBox()
    ok(Math.hypot(own.x - home.x, own.y - home.y) > 3, 'o token não acompanhou o arraste')
    await ana.mouse.up()
  })
  ok(metrics.token_arrastando.imagens === 0, 'baixou imagem ao arrastar')
  await wait(500)
  const spin = metrics.mira_girando
  ok(spin.imagens === 0, 'baixou imagem ao girar')
  ok((spin.rpc.set_tabletop_light ?? 0) <= 1, 'gravou durante o giro: ' + JSON.stringify(spin.rpc))
  return `P95 ${spin.p95_ms} ms, ${spin.pedidos} pedido(s), ${spin.imagens} imagens`
})

await step(18, 'Celular com toque', async () => {
  const phone = await L.enter('ana', {
    viewport: {width: 390, height: 844},
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 2,
  })
  await phone.waitForSelector('.tt-vision-mask[data-ready]')
  // No celular a lanterna fica no polegar: arrastar em volta do controle aponta, soltar grava.
  const cdp = await phone.context().newCDPSession(phone)
  const touch = (type, points) =>
    cdp.send('Input.dispatchTouchEvent', {type, touchPoints: points.map(([x, y]) => ({x, y}))})
  const aimBy = async ([px, py]) => {
    const [x, y] = await at(phone, [px, py]),
      [ox, oy] = await at(phone, ANA),
      turn = Math.atan2(y - oy, x - ox),
      box = await phone.locator('.tt-stick').boundingBox(),
      cx = box.x + box.width / 2,
      cy = box.y + box.height / 2
    await touch('touchStart', [[cx + Math.cos(turn) * 40, cy + Math.sin(turn) * 40]])
    for (const far of [45, 50, 55]) {
      await touch('touchMove', [[cx + Math.cos(turn) * far, cy + Math.sin(turn) * far]])
      await wait(30)
    }
    await touch('touchEnd', [])
  }
  await aimBy(COUNTER)
  await until(async () => (await token(phone, 'Envelope')) === 0, 'apontar por toque')
  await aimBy(ENVELOPE)
  await until(async () => (await token(phone, 'Envelope')) === 1, 'voltar por toque')
  await shot(phone, '17-celular-ana')
  const targets = await phone
    .locator('.tt-hud button,.tt-stick')
    .evaluateAll(list => list.map(node => node.getBoundingClientRect()).map(box => Math.min(box.width, box.height)))
  ok(targets.length > 5, 'controles do celular ausentes')
  ok(!targets.some(size => size < 43), 'alvos menores que 44 px: ' + targets)
  await phone.context().close()
})

await step(19, 'Claro mostra 360° até a parede; Livre devolve o mapa inteiro', async () => {
  await live('clear')
  await until(async () => (await mask(ana, [200, 800])) < 30 && (await mask(bruno, [1500, 800])) < 30, 'modo Claro')
  ok((await mask(ana, [200, 100])) === 255, 'Claro atravessa parede')
  await shot(ana, '18-claro-ana')
  await live('free')
  await until(async () => (await bruno.locator('.tt-vision-mask').count()) === 0, 'modo Livre')
  ok((await token(bruno, 'Envelope')) === 1, 'Livre não mostra tudo')
  // Regressão: mover o próprio marcador continua como antes.
  const [x, y] = await at(ana, ANA)
  await ana.mouse.move(x, y)
  await ana.mouse.down()
  await ana.mouse.move(x + 60, y + 20, {steps: 6})
  await ana.mouse.up()
  await until(async () => {
    const row = await L.admin(
      async db => (await db.query('select x from public.tabletop_tokens where id=$1', [TOKEN.ana])).rows[0]
    )
    return Math.abs(Number(row.x) - ANA[0] / W) > 0.02
  }, 'mover o próprio token')
})

const noise = /ERR_|WebSocket|Failed to fetch|status of (4|5)/
const errors = L.errors.filter(text => !noise.test(text))
metrics.maquina = {
  processador: cpus()[0].model.trim(),
  nucleos: cpus().length,
  memoria_gb: Math.round(totalmem() / 2 ** 30),
  navegador: 'Chrome ' + L.browser.version() + ' sem janela',
  rede: 'local, 127.0.0.1',
}
await writeFile(
  join(out, 'resultado.json'),
  JSON.stringify({results, metrics, errors, ruido: L.errors.length - errors.length}, null, 2)
)
console.log(JSON.stringify(metrics, null, 1), '\nErros de página:', errors)
console.log(`${results.filter(item => item.ok).length}/${results.length} etapas`)
await L.stop()
process.exit(results.every(item => item.ok) && !errors.length ? 0 : 1)
