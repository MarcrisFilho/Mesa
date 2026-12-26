// Ambiente da cena no Chrome: matriz de homologação do plano, com mestre (duas sessões) e jogadores.
//   node scripts/vision-lab/ambience-run.mjs [pasta das capturas]     SO=1,4 roda só essas etapas
import {mkdir, readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {CASE, H, PEOPLE, SCENE, SCENE_B, TOKEN, W, WALLS, openLab, uid} from './lab.mjs'

const out = process.argv[2]
if (out) await mkdir(out, {recursive: true})
const only = process.env.SO?.split(',').map(Number)
const L = await openLab()
const wait = ms => new Promise(done => setTimeout(done, ms))
const ok = (value, text) => {
  if (!value) throw new Error(text)
}
const until = async (check, text, timeout = 8000) => {
  const start = performance.now()
  while (!(await check())) {
    if (performance.now() - start > timeout) throw new Error('Tempo esgotado: ' + text)
    await wait(25)
  }
}
const shot = (page, name) => out && page.screenshot({path: join(out, name + '.png')})
let failed = 0
const step = async (n, name, work) => {
  if (only && !only.includes(n)) return
  try {
    const detail = await work()
    console.log(`✔ ${n}. ${name}${detail ? ' (' + detail + ')' : ''}`)
  } catch (error) {
    failed++
    console.log(`✖ ${n}. ${name}: ${error.message.split('\n').slice(0, 3).join(' ')}`)
    await shot(master, 'falha-' + n)
    await master.keyboard.press('Escape')
  }
}
const row = async (scene = SCENE) =>
  (await L.admin(db => db.query('select * from public.tabletop_scene_environment where scene_id=$1', [scene]))).rows[0]
const save = async (period, weather, level, scene = SCENE) =>
  L.rpc('mestre', 'save_tabletop_scene_environment', {
    p_scene: scene,
    p_revision: (await row(scene))?.revision ?? 0,
    p_period: period,
    p_weather: weather,
    p_level: level,
  })
const look = page =>
  page.evaluate(() => {
    const layer = document.querySelector('.tt-ambience')
    return layer ? [layer.dataset.period, layer.dataset.weather, layer.dataset.level].join(' ') : 'sem camada'
  })
const sees = (page, value) => until(async () => (await look(page)) === value, 'ver "' + value + '"')
const button = page => page.locator('.tt-ambience-button'),
  panel = page => page.locator('.tt-ambience-panel')
const choose = (page, label) => panel(page).getByRole('radio', {name: label, exact: true}).check()
const apply = page =>
  panel(page)
    .getByRole('button', {name: /Aplicar/})
    .click()
const canvases = page => page.locator('.tt-ambience canvas').count()
const activate = async scene => {
  const {revision} = (await L.admin(db => db.query('select revision from public.tabletop_scenes where id=$1', [scene])))
    .rows[0]
  await L.rpc('mestre', 'activate_tabletop_scene', {p_scene: scene, p_revision: revision})
}
const spy = page => {
  const seen = {images: 0, saves: 0, reads: 0, other: []}
  page.on('request', request => {
    const url = request.url()
    if (request.method() === 'OPTIONS') return
    if (url.includes('/storage/v1/')) seen.images++
    else if (url.includes('/rpc/save_tabletop_scene_environment')) seen.saves++
    else if (url.includes('/rest/v1/tabletop_scene_environment')) seen.reads++
    else if (url.includes('/rest/v1/')) seen.other.push(url.split('/rest/v1/')[1].slice(0, 60))
  })
  return seen
}

const [master, ana, bruno] = await Promise.all(['mestre', 'ana', 'bruno'].map(who => L.enter(who)))
for (const page of [master, ana, bruno]) page.setDefaultTimeout(8000)
await Promise.all([master, ana, bruno].map(page => page.waitForSelector('.tt-world img')))
await wait(1200)

await step(1, 'Cena antiga: aparência original, sem linha no banco, botão só para o mestre', async () => {
  for (const page of [master, ana, bruno]) await sees(page, 'original clear 0')
  ok(!(await row()), 'abrir a cena criou linha')
  ok((await button(ana).count()) === 0, 'jogadora vê o botão')
  const box = await button(master).boundingBox(),
    stage = await master.locator('.tt-viewport').boundingBox()
  ok(box.width === 40 && box.height === 40, 'alvo de 40 px')
  ok(stage.x + stage.width - box.x - box.width <= 12 && box.y - stage.y <= 12, 'canto superior direito')
  await shot(master, '01-original')
})

await step(2, 'Prévia local, uma gravação ao aplicar, todos recebem sem recarregar nada', async () => {
  const seen = [master, ana, bruno].map(spy)
  await button(master).click()
  await choose(master, 'Noite')
  await choose(master, 'Chuva')
  await choose(master, 'Forte')
  await sees(master, 'night rain 3')
  await wait(500)
  ok((await look(ana)) === 'original clear 0' && !(await row()), 'a prévia saiu do mestre')
  await shot(master, '02-previa')
  await apply(master)
  for (const page of [ana, bruno]) await sees(page, 'night rain 3')
  ok((await panel(master).count()) === 0, 'o painel fecha ao aplicar')
  await wait(700)
  ok(seen[0].saves === 1 && (await row()).revision === 1, 'gravações: ' + seen[0].saves)
  ok(
    seen.every(item => item.reads === 0 && item.images === 0 && item.other.length === 0),
    'leituras a mais: ' + JSON.stringify(seen)
  )
  await shot(ana, '03-noite-chuva-jogadora')
})

await step(3, 'Imagem e rede: dia, noite, neblina e chuva sem baixar mapa nem token', async () => {
  const address = page =>
    page.evaluate(() => [...document.querySelectorAll('.tt-world img')].map(image => image.src).join())
  const before = await address(ana),
    seen = [master, ana].map(spy)
  for (const state of [
    ['day', 'clear', 0],
    ['night', 'clear', 0],
    ['dusk', 'fog', 2],
    ['night', 'rain', 3],
  ]) {
    await save(...state)
    await sees(ana, state.join(' '))
    await sees(master, state.join(' '))
    if (state[1] === 'fog') await shot(ana, '04-entardecer-neblina')
    if (state[0] === 'day') await shot(ana, '05-dia')
  }
  ok((await address(ana)) === before, 'endereço de imagem mudou')
  ok(
    seen.every(item => !item.images && !item.reads && !item.other.length),
    JSON.stringify(seen)
  )
  L.resetStats()
  await wait(4000)
  const quiet = L.meter(PEOPLE.ana.id)
  ok(quiet.http === 0 && quiet.wsIn <= 1, `clima parado gerou tráfego: ${quiet.http} http, ${quiet.wsIn} ws`)
})

await step(4, 'Esc, fechar e clicar fora cancelam; Restaurar pede confirmação; foco volta ao botão', async () => {
  const before = await row()
  for (const leave of [
    () => master.keyboard.press('Escape'),
    () =>
      panel(master)
        .getByRole('button', {name: /Fechar/})
        .click(),
    () => master.mouse.click(700, 860),
  ]) {
    await button(master).click()
    await choose(master, 'Dia')
    await sees(master, 'day rain 3')
    await leave()
    await sees(master, 'night rain 3')
    ok((await panel(master).count()) === 0, 'painel aberto')
  }
  await button(master).click()
  await master.keyboard.press('Escape')
  ok(await button(master).evaluate(node => node === document.activeElement), 'foco não voltou')
  await button(master).click()
  ok(await panel(master).getByRole('button', {name: 'Aplicar à cena'}).isDisabled(), 'aplicar sem mudança')
  await panel(master).getByRole('button', {name: 'Restaurar'}).click()
  await sees(master, 'original clear 0')
  await wait(300)
  ok((await row()).revision === before.revision, 'restaurar gravou sozinho')
  await master.keyboard.press('Escape')
})

await step(5, 'Teclado: abrir, escolher com setas, aplicar', async () => {
  await button(master).focus()
  await master.keyboard.press('Enter')
  await master.keyboard.press('ArrowLeft')
  await sees(master, 'dusk rain 3')
  await master.keyboard.press('Tab')
  await master.keyboard.press('ArrowRight')
  await sees(master, 'dusk fog 3')
  for (let n = 0; n < 3; n++) await master.keyboard.press('Tab')
  ok(
    await master.evaluate(() => document.activeElement.textContent.includes('Aplicar')),
    'ordem do foco: ' + (await master.evaluate(() => document.activeElement.textContent))
  )
  await master.keyboard.press('Enter')
  await sees(ana, 'dusk fog 3')
})

await step(6, 'Duas sessões do mestre: conflito avisado, rascunho preservado, nada sobrescrito', async () => {
  const second = await L.enter('mestre2')
  await sees(second, 'dusk fog 3')
  await button(second).click()
  await choose(second, 'Dia')
  await save('night', 'clear', 0)
  await until(async () => (await panel(second).innerText()).includes('mudou em outra sessão'), 'aviso de conflito')
  await sees(second, 'day fog 3')
  ok((await row()).period === 'night', 'sobrescreveu')
  await shot(second, '06-conflito')
  await panel(second).getByRole('button', {name: 'Aplicar mesmo assim'}).click()
  await sees(ana, 'day fog 3')
  await second.context().close()
})

await step(7, 'Escrita indevida negada no servidor', async () => {
  for (const who of ['ana', 'bruno', 'caio'])
    await L.rpc(who, 'save_tabletop_scene_environment', {
      p_scene: SCENE,
      p_revision: (await row()).revision,
      p_period: 'night',
      p_weather: 'clear',
      p_level: 0,
    }).then(
      () => ok(false, who + ' gravou'),
      error => ok(error.code === '42501', error.message)
    )
})

await step(8, 'Falha de rede ao aplicar: avisa, não repete a escrita e deixa tentar de novo', async () => {
  let blocked = 0
  await master.route('**/rpc/save_tabletop_scene_environment', route => (blocked++, route.abort()))
  await button(master).click()
  await choose(master, 'Noite')
  await apply(master)
  await until(async () => (await panel(master).innerText()).includes('Não foi possível confirmar'), 'aviso de rede')
  await wait(1500)
  ok(blocked === 1, 'tentativas: ' + blocked)
  await master.unroute('**/rpc/save_tabletop_scene_environment')
  await apply(master)
  await sees(ana, 'night fog 3')
  L.errors.splice(0, L.errors.length, ...L.errors.filter(text => !/ERR_FAILED/.test(text)))
})

await step(9, 'Entrada tardia e reconexão sem F5', async () => {
  await save('night', 'rain', 2)
  const late = await L.enter('caio')
  await sees(late, 'night rain 2')
  await late.context().close()
  L.cut(PEOPLE.bruno.id)
  await wait(500)
  await save('dusk', 'clear', 0)
  await wait(500)
  ok((await look(bruno)) === 'night rain 2', 'quem caiu deveria manter o último confirmado')
  L.restore(PEOPLE.bruno.id)
  await until(async () => (await look(bruno)) === 'dusk clear 0', 'reconexão', 40_000)
  L.errors.splice(
    0,
    L.errors.length,
    ...L.errors.filter(text => !/bruno: .*(ERR_|WebSocket|Failed to load)/.test(text))
  )
})

await step(10, 'A → B → A com chuva: cada cena com o seu clima, sem resto', async () => {
  await save('night', 'rain', 3)
  await sees(ana, 'night rain 3')
  await activate(SCENE_B)
  await sees(ana, 'original clear 0')
  ok((await canvases(ana)) === 0, 'chuva ficou na cena B')
  await activate(SCENE)
  await sees(ana, 'night rain 3')
  // Trocas seguidas, sem esperar carregar.
  await activate(SCENE_B)
  await activate(SCENE)
  await wait(1500)
  await sees(ana, 'night rain 3')
  ok((await canvases(ana)) === 1, 'canvas: ' + (await canvases(ana)))
})

await step(11, 'Visão: Livre, Claro e Escuro mostram os mesmos tokens e a mesma máscara em Dia e Noite', async () => {
  const record = await L.rpc('mestre', 'read_tabletop_vision', {p_scene: SCENE, p_known: null})
  await L.rpc('mestre', 'publish_tabletop_vision', {
    p_scene: SCENE,
    p_expected: record.revision,
    p_spec: {mode: 'dark', width: W, height: H, range: 900, aperture: 60, reach: 400, walls: WALLS},
  })
  await L.rpc('ana', 'set_tabletop_light', {p_token: TOKEN.ana, p_enabled: true, p_direction: 270})
  const reading = page =>
    page.evaluate(() => {
      const mask = document.querySelector('.tt-vision-mask')
      let sum = ''
      if (mask) {
        const {data} = mask.getContext('2d').getImageData(0, 0, mask.width, mask.height)
        for (let n = 3; n < data.length; n += 4 * 997) sum += data[n] + ','
      }
      return JSON.stringify([
        [...document.querySelectorAll('.tt-token')].map(node => node.dataset.token).sort(),
        [...document.querySelectorAll('.tt-vision-door')].length,
        sum,
      ])
    })
  for (const mode of ['free', 'clear', 'dark']) {
    await L.rpc('mestre', 'set_tabletop_vision_live', {p_scene: SCENE, p_mode: mode})
    if (mode === 'free') await until(async () => !(await ana.locator('.tt-vision-mask').count()), 'modo Livre')
    else await ana.waitForSelector('.tt-vision-mask[data-ready]')
    await save('day', 'clear', 0)
    await sees(ana, 'day clear 0')
    await wait(900)
    const day = await reading(ana)
    if (mode === 'dark') await shot(ana, '07-escuro-dia')
    await save('night', 'rain', 3)
    await sees(ana, 'night rain 3')
    await wait(900)
    ok((await reading(ana)) === day, 'visão mudou no modo ' + mode)
    if (mode === 'dark') await shot(ana, '08-escuro-noite-chuva')
  }
  const closed = await reading(ana)
  await L.rpc('mestre', 'set_tabletop_door', {p_scene: SCENE, p_door: 'porta', p_open: true})
  await until(async () => (await reading(ana)) !== closed, 'a porta muda a visão')
  ok((await look(ana)) === 'night rain 3', 'a porta mexeu no ambiente')
  await shot(ana, '09-escuro-porta-aberta')
  await L.rpc('mestre', 'set_tabletop_vision_live', {p_scene: SCENE, p_mode: 'free'})
})

await step(12, 'Interação: arrastar, girar, zoom e arrasto do mapa sob chuva, sem remontar nada', async () => {
  await until(async () => (await canvases(master)) === 1, 'chuva no mestre')
  await master.evaluate(() => {
    for (const node of document.querySelectorAll('.tt-world,.tt-world img,.tt-token,.tt-ambience'))
      node.sameNode0 = true
  })
  const hit = master.locator(`[data-token="${TOKEN.envelope}"] .tt-token-hit`)
  const from = await hit.boundingBox()
  await master.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await master.mouse.down()
  await master.mouse.move(from.x - 100, from.y + 90, {steps: 8})
  await master.mouse.up()
  await wait(500)
  const to = await hit.boundingBox()
  ok(Math.abs(to.x - from.x) > 60, 'token não andou')
  await hit.click()
  const rotate = await master.locator('.tt-token-rotate').boundingBox()
  await master.mouse.move(rotate.x + rotate.width / 2, rotate.y + rotate.height / 2)
  await master.mouse.down()
  await master.mouse.move(rotate.x + 90, rotate.y + 90, {steps: 6})
  await master.mouse.up()
  await until(async () => {
    const {rows} = await L.admin(db =>
      db.query('select rotation from public.tabletop_tokens where id=$1', [TOKEN.envelope])
    )
    return Number(rows[0].rotation) !== 0
  }, 'giro gravado')
  // A chuva cobre a parte visível do mapa em cada posição da câmera, inclusive no meio do gesto.
  const covered = () =>
    master.evaluate(() => {
      const box = selector => document.querySelector(selector).getBoundingClientRect()
      const map = box('.tt-ambience'),
        view = box('.tt-viewport'),
        rain = box('.tt-ambience-rain')
      const seen = {
        left: Math.max(map.left, view.left),
        top: Math.max(map.top, view.top),
        right: Math.min(map.right, view.right),
        bottom: Math.min(map.bottom, view.bottom),
      }
      const canvas = document.querySelector('.tt-ambience canvas')
      return {
        fits:
          rain.left <= seen.left + 3 &&
          rain.top <= seen.top + 3 &&
          rain.right >= seen.right - 3 &&
          rain.bottom >= seen.bottom - 3,
        excess: rain.width <= view.width + 2 && rain.height <= view.height + 2,
        pixels: canvas.width * canvas.height,
      }
    })
  await master.mouse.move(900, 480)
  for (let n = 0; n < 6; n++) {
    await master.mouse.wheel(0, -240)
    await wait(40)
    ok((await covered()).fits, 'chuva não cobre durante o zoom')
  }
  await wait(400)
  const near = await covered()
  ok(near.fits && near.excess && near.pixels <= 950_000, JSON.stringify(near))
  await master.mouse.move(700, 800)
  await master.mouse.down()
  await master.mouse.move(850, 700, {steps: 6})
  await wait(60)
  ok((await covered()).fits, 'chuva não cobre durante o arrasto')
  await master.mouse.up()
  await wait(200)
  ok((await covered()).fits, 'chuva não cobre depois do arrasto')
  await shot(master, '10-zoom-chuva')
  await wait(1500)
  const same = await master.evaluate(() =>
    [...document.querySelectorAll('.tt-world,.tt-world img,.tt-token,.tt-ambience')].every(node => node.sameNode0)
  )
  ok(same, 'algum elemento do mapa foi remontado')
})

await step(13, 'Aba oculta, movimento reduzido e preferência do aparelho param a chuva', async () => {
  const hide = value =>
    ana.evaluate(hidden => {
      Object.defineProperty(document, 'hidden', {configurable: true, get: () => hidden})
      document.dispatchEvent(new Event('visibilitychange'))
    }, value)
  ok((await canvases(ana)) === 1, 'deveria chover')
  await hide(true)
  ok((await canvases(ana)) === 0, 'chove com a aba oculta')
  await hide(false)
  ok((await canvases(ana)) === 1, 'não voltou')
  await ana.emulateMedia({reducedMotion: 'reduce'})
  await until(async () => (await canvases(ana)) === 0, 'movimento reduzido')
  ok((await look(ana)) === 'night rain 3', 'a cor deveria ficar')
  await ana.emulateMedia({reducedMotion: 'no-preference'})
  await until(async () => (await canvases(ana)) === 1, 'movimento liberado')
  await ana.getByRole('button', {name: 'Mapa', exact: true}).click()
  const settings = ana.locator('.tt-ambience-settings')
  ok((await settings.innerText()).includes('Noite · Chuva forte'), 'texto do jogador')
  await settings.locator('select').selectOption('static')
  ok((await canvases(ana)) === 0, 'Sem animação ainda chove')
  await shot(ana, '11-jogadora-sem-animacao')
  await settings.locator('select').selectOption('eco')
  const pixels = await ana.evaluate(() => {
    const canvas = document.querySelector('.tt-ambience canvas')
    return canvas.width * canvas.height
  })
  ok(pixels <= 400_000, 'Econômico com ' + pixels)
  ok((await canvases(bruno)) === 1, 'a preferência passou para outro aparelho')
  await ana.reload()
  await sees(ana, 'night rain 3')
  await ana.getByRole('button', {name: 'Mapa', exact: true}).click()
  ok((await ana.locator('.tt-ambience-settings select').inputValue()) === 'eco', 'preferência não ficou guardada')
})

await step(14, 'Combate aberto fica por cima do botão', async () => {
  const encounter = uid(700)
  await L.rpc('mestre', 'save_encounter_v2', {
    p_campaign: CASE,
    p_encounter: encounter,
    p_revision: null,
    p_title: 'Emboscada',
    p_teams: [20, 21].map(n => ({
      id: uid(700 + n),
      name: 'Equipe ' + n,
      color: '#cba177',
      participants: [{id: uid(800 + n), campaign_character_id: uid(n), visibility: 'campaign', instance_number: null}],
    })),
  })
  await L.admin(async db => {
    await db.exec('set session_replication_role=replica')
    await db.query("update public.campaign_encounters set status='active',started_at=now() where id=$1", [encounter])
    await db.exec('set session_replication_role=origin')
  })
  const fresh = await L.enter('mestre2')
  fresh.setDefaultTimeout(6000)
  await fresh
    .getByRole('button', {name: /Painel do Mestre/})
    .first()
    .click()
  await fresh.locator('.tt-master-window').getByText('Combate', {exact: true}).first().click()
  await fresh.getByRole('button', {name: 'Abrir painel do combate'}).first().click()
  const track = fresh.locator('.encounter-track-window')
  await track.waitFor()
  const over = await fresh.evaluate(() => {
    const box = document.querySelector('.tt-ambience-button').getBoundingClientRect()
    return Boolean(
      document.elementFromPoint(box.x + 20, box.y + 20).closest('.encounter-track-window,.tt-master-window')
    )
  })
  await shot(fresh, '12-combate')
  await fresh.context().close()
  ok(over, 'o botão cobre o combate')
})

await step(15, '360 px: painel cabe, alvos de 44 px, sem rolagem lateral, sem falha de acessibilidade', async () => {
  const phone = await L.enter('mestre2', {viewport: {width: 360, height: 740}, hasTouch: true, isMobile: true})
  await button(phone).tap()
  const box = await button(phone).boundingBox()
  ok(box.width >= 44 && box.height >= 44, 'alvo do botão')
  await panel(phone).getByRole('radio', {name: 'Chuva', exact: true}).check()
  const view = await panel(phone).boundingBox()
  ok(view.x >= 0 && view.x + view.width <= 360 && view.y + view.height <= 740, JSON.stringify(view))
  ok(await phone.evaluate(() => document.documentElement.scrollWidth <= 360), 'rolagem lateral')
  await phone.addScriptTag({content: await readFile('node_modules/axe-core/axe.min.js', 'utf8')})
  const issues = await phone.evaluate(async () =>
    (await window.axe.run('.tt-ambience-control')).violations.map(
      item => item.id + ' ' + item.nodes[0].html.slice(0, 90)
    )
  )
  ok(!issues.length, issues.join('; '))
  await shot(phone, '13-celular-mestre')
  const low = await L.enter('mestre2', {viewport: {width: 740, height: 360}, hasTouch: true, isMobile: true})
  await button(low).tap()
  await low.getByRole('button', {name: 'Restaurar'}).scrollIntoViewIfNeeded()
  const flat = await panel(low).boundingBox()
  ok(flat.y >= 0 && flat.y + flat.height <= 360, 'tela baixa: ' + JSON.stringify(flat))
  await phone.context().close()
  await low.context().close()
})

await step(16, '100 ligações e saída do tabletop sem sobra', async () => {
  await sees(bruno, 'night rain 3')
  const cycles = await L.enter('mestre2')
  await until(async () => (await canvases(cycles)) === 1, 'chuva')
  await button(cycles).click()
  const most = await cycles.evaluate(async () => {
    const radios = [...document.querySelectorAll('.tt-ambience-panel input')],
      find = text => radios.find(input => input.parentElement.textContent === text)
    let top = 0
    for (let n = 0; n < 100; n++)
      for (const name of ['Limpo', 'Chuva']) {
        find(name).click()
        await new Promise(done => requestAnimationFrame(done))
        top = Math.max(top, document.querySelectorAll('.tt-ambience canvas').length)
      }
    return top
  })
  ok(most === 1 && (await canvases(cycles)) === 1, 'canvas ao mesmo tempo: ' + most)
  await cycles.keyboard.press('Escape')
  const loops = await cycles.evaluate(async () => {
    // Pedidos de quadro por quadro: um só é o laço da chuva.
    const original = window.requestAnimationFrame
    let asked = 0
    window.requestAnimationFrame = work => (asked++, original(work))
    await new Promise(done => setTimeout(done, 1000))
    window.requestAnimationFrame = original
    return asked
  })
  ok(loops <= 70, 'pedidos de quadro em 1 s: ' + loops)
  const topics = () =>
    [...L.sockets]
      .filter(s => s.user === PEOPLE.mestre.id)
      .flatMap(s => [...s.topics.values()].flatMap(t => t.changes))
      .filter(change => change.table === 'tabletop_scene_environment').length
  const before = topics()
  await cycles.locator('.tt-header .back-link').click()
  await cycles.waitForSelector('.tt-world', {state: 'detached'})
  await until(() => topics() === before - 2, 'assinatura encerrada')
  const idle = await cycles.evaluate(async () => {
    const proto = CanvasRenderingContext2D.prototype,
      original = proto.clearRect
    let draws = 0
    proto.clearRect = function (...args) {
      draws++
      return original.apply(this, args)
    }
    await new Promise(done => setTimeout(done, 700))
    proto.clearRect = original
    return draws
  })
  ok(idle === 0, 'ainda desenha: ' + idle)
  await cycles.context().close()
})

await step(17, 'Falha gráfica: sem canvas 2D a mesa continua jogável', async () => {
  const context = await L.browser.newContext({viewport: {width: 1440, height: 900}})
  await context.addInitScript(
    session => {
      localStorage.setItem('sb-127-auth-token', session)
      localStorage.setItem('mesa:tt-tour-v1', '1')
      const original = HTMLCanvasElement.prototype.getContext
      HTMLCanvasElement.prototype.getContext = function (...args) {
        return this.isConnected ? original.apply(this, args) : null
      }
    },
    JSON.stringify(L.session(PEOPLE.mestre))
  )
  const page = await context.newPage()
  const problems = []
  page.on('pageerror', error => problems.push(error.message))
  await page.goto(`${L.url}/campanhas/${CASE}/tabletop`)
  await page.waitForSelector('.tt-token')
  await sees(page, 'night rain 3')
  ok((await canvases(page)) === 0, 'canvas sem contexto')
  await page.locator(`[data-token="${TOKEN.bruno}"] .tt-token-hit`).click()
  await page.locator('.tt-token.selected').waitFor()
  ok(!problems.length, problems.join())
  await context.close()
})

await step(19, 'Som da chuva: segue a cena de quem joga, obedece ao volume e para sem chuva', async () => {
  await save('original', 'clear', 0)
  const page = await L.enter('ana')
  await page.addInitScript(() => {
    const {connect} = AudioNode.prototype
    AudioNode.prototype.connect = function (target, ...rest) {
      if (target instanceof AudioDestinationNode)
        connect.call(this, (window.meter = Object.assign(target.context.createAnalyser(), {fftSize: 8192})))
      return connect.call(this, target, ...rest)
    }
  })
  await page.reload()
  await page.waitForSelector('.tt-world img')
  const level = async () => {
    const values = []
    for (let i = 0; i < 5; i++) {
      values.push(
        await page.evaluate(() => {
          if (!window.meter) return 0
          const data = new Float32Array(8192)
          window.meter.getFloatTimeDomainData(data)
          return Math.sqrt(data.reduce((sum, value) => sum + value * value, 0) / data.length)
        })
      )
      await wait(100)
    }
    return Math.max(...values)
  }
  await page.locator('.sound-settings-button').click()
  await page.keyboard.press('Escape')
  await wait(400)
  ok((await level()) < 1e-5, 'som em cena sem chuva')
  await save('night', 'rain', 1)
  await sees(page, 'night rain 1')
  await wait(2500)
  const light = await level()
  await save('night', 'rain', 3)
  await sees(page, 'night rain 3')
  await wait(2500)
  const heavy = await level()
  ok(light > 1e-4 && heavy > light * 1.5 && heavy < 0.05, 'níveis: ' + light + ' e ' + heavy)
  await page.locator('.sound-settings-button').click()
  await shot(page, '19-configuracoes')
  await page.getByLabel('Volume: Chuva').fill('10')
  await page.keyboard.press('Escape')
  await wait(800)
  const low = await level()
  ok(low < heavy / 4 && low > 0, 'volume baixo: ' + low)
  await page.locator('.sound-settings-button').click()
  await page.getByRole('button', {name: 'Silenciar tudo'}).click()
  await wait(900)
  ok((await level()) < 1e-5, 'mudo ainda soa')
  await page.getByRole('button', {name: /Ligar/}).click()
  await wait(2500)
  ok((await level()) > 0, 'não voltou depois do mudo')
  await page.keyboard.press('Escape')
  await save('night', 'clear', 0)
  await sees(page, 'night clear 0')
  await wait(3500)
  ok((await level()) < 1e-5, 'a chuva não parou')
  await page.context().close()
  return `leve ${light.toFixed(4)}, forte ${heavy.toFixed(4)}`
})

await step(18, 'Acesso revogado: efeito e dados somem', async () => {
  await L.admin(db =>
    db.query('delete from public.campaign_members where campaign_id=$1 and user_id=$2', [CASE, PEOPLE.bruno.id])
  )
  await save('day', 'rain', 1)
  await wait(800)
  ok((await look(bruno)) !== 'day rain 1', 'recebeu evento sem acesso')
  await bruno.evaluate(() => window.dispatchEvent(new Event('online')))
  await until(async () => (await look(bruno)) === 'sem camada', 'camada retirada')
  L.errors.splice(0, L.errors.length, ...L.errors.filter(text => !/bruno: /.test(text)))
})

// A bancada não tem Edge Functions; a página da campanha consulta uma ao abrir.
L.errors.splice(0, L.errors.length, ...L.errors.filter(text => !/functions\/v1/.test(text)))
if (L.errors.length) {
  failed++
  console.log('erros no console:', L.errors.slice(0, 6))
} else console.log('✔ nenhum erro no console')
await L.stop()
process.exit(failed ? 1 : 0)
