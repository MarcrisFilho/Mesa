// Homologação do modo presencial no Chrome: mestre, TV e jogador em janelas separadas, banco local.
//   node scripts/vision-lab/presentation-run.mjs [pasta-de-saída]
import {mkdir, writeFile} from 'node:fs/promises'
import {join, resolve} from 'node:path'
import {CASE, H, PEOPLE, SCENE, SCENE_B, TOKEN, W, WALLS, openLab, uid} from './lab.mjs'

const out = resolve(process.argv[2] ?? 'presentation-lab-out')
await mkdir(out, {recursive: true})
const L = await openLab()
const results = []
const ok = (value, text) => {
  if (!value) throw new Error(text)
}
const wait = ms => new Promise(done => setTimeout(done, ms))
const until = async (check, text, timeout = 8000) => {
  const start = performance.now()
  for (;;) {
    if (await check()) return Math.round(performance.now() - start)
    if (performance.now() - start > timeout) throw new Error('Tempo esgotado: ' + text)
    await wait(30)
  }
}
const shot = (page, name) => page.screenshot({path: join(out, name + '.png')})
// O canal ao vivo da bancada sai na próxima chamada de alguém: `flush` faz as vezes do WAL.
const flush = () => L.asUser(PEOPLE.mestre.id, tx => tx.query('select 1'))
const change = async (sql, args) => {
  await L.admin(db => db.query(sql, args))
  await flush()
}
const SECRETS = ['TOKEN-SECRETO', 'NOTA-SECRETA', uid(49), 'DIARIO-SECRETO']

// Tudo o que chega à TV, por HTTP e pelo canal ao vivo, fica guardado para procurar segredo.
const heard = []
const calls = []
const listen = (page, name) => {
  page.on('response', async response => {
    const url = response.url()
    if (!/\/(rest|auth|functions|storage)\//.test(url)) return
    calls.push({page: name, url: url.replace(/^https?:\/\/[^/]+/, ''), at: Date.now()})
    if (/\/rest\//.test(url)) heard.push(name + ' ' + url + ' ' + (await response.text().catch(() => '')))
  })
  page.on('websocket', socket => socket.on('framereceived', ({payload}) => heard.push(name + ' ws ' + payload)))
}

await L.admin(async db => {
  await db.query(
    "insert into public.tabletop_tokens(id,scene_id,display_name,visibility,x,y) values($1,$2,'TOKEN-SECRETO','master',0.5,0.7)",
    [uid(49), SCENE]
  )
  await db.query("insert into public.tabletop_tokens(id,scene_id,display_name,x,y) values($1,$2,'Porteiro',0.5,0.5)", [
    uid(48),
    SCENE_B,
  ])
  await db.query("update public.tabletop_scenes set description='NOTA-SECRETA' where id=$1", [SCENE])
})

const master = await L.enter('mestre'),
  ana = await L.enter('ana')
for (const page of [master, ana]) page.setDefaultTimeout(8000)
listen(master, 'mestre')
await Promise.all([master, ana].map(page => page.waitForSelector('.tt-token')))
let tv, tv2

const step = async (n, name, work) => {
  try {
    const detail = await work()
    results.push({n, name, ok: true, detail})
    console.log(`✔ ${n}. ${name}${detail ? ' (' + detail + ')' : ''}`)
  } catch (error) {
    results.push({n, name, ok: false, detail: error.message.split('\n')[0]})
    console.log(`✖ ${n}. ${name}: ${error.message.split('\n')[0]}`)
    await Promise.all([shot(master, `falha-${n}-mestre`), tv && shot(tv, `falha-${n}-tv`)]).catch(() => {})
  }
}
const frame = page => page.locator('.tv-page .tv-frame:not(.is-next)')
const tokensOn = page =>
  page.evaluate(() =>
    [...document.querySelectorAll('.tv-page .tv-frame:not(.is-next) .tt-token')].map(e => e.dataset.token).sort()
  )
const spot = (page, id) =>
  page.evaluate(
    key => document.querySelector(`.tv-page [data-token="${key}"]`)?.style.getPropertyValue('--tt-x') ?? '',
    id
  )
const same = (a, b) => JSON.stringify(a) === JSON.stringify([...b].sort())
const button = name => master.getByRole('button', {name, exact: true})
const panel = master.locator('#tt-presentation-window')
const move = (id, x) => change('update public.tabletop_tokens set x=$1 where id=$2', [x, id])

await step(1, 'Mestre inicia pelo botão e a TV abre em outra janela, em espera', async () => {
  await master.locator('.pc-launch').click()
  const popup = master.waitForEvent('popup')
  await button('Iniciar sessão e abrir a tela').click()
  tv = await popup
  tv.setDefaultTimeout(8000)
  listen(tv, 'tv')
  await tv.setViewportSize({width: 1920, height: 1080})
  await tv.waitForSelector('.tv-waiting')
  await until(() => tv.getByText('A sessão vai começar.').isVisible(), 'espera')
  ok(new URL(tv.url()).pathname === `/campanhas/${CASE}/tv`, 'endereço da TV')
  ok(!/token|cena|session/i.test(tv.url().split('/tv')[1] ?? ''), 'segredo no endereço')
  await until(() => panel.getByText(/TV conectada/).isVisible(), 'TV conectada no painel')
  await shot(tv, '01-espera')
  await shot(master, '01-painel')
})

await step(2, 'Publicar a cena leva mapa, tokens e HUD; token oculto não existe na TV', async () => {
  await button('Publicar esta cena').click()
  const took = await until(async () => (await tokensOn(tv)).length > 0, 'cena na TV')
  ok(same(await tokensOn(tv), Object.values(TOKEN)), 'tokens: ' + (await tokensOn(tv)))
  ok(
    (await frame(tv)
      .locator('.tt-map')
      .evaluate(e => e.naturalWidth)) > 0,
    'mapa'
  )
  ok((await frame(tv).locator('.tv-hud li').count()) === 2, 'HUD')
  await until(async () => (await frame(tv).locator('.tv-hud .tv-bar').count()) === 6, 'PV, SAN e PE dos dois')
  const corner = await frame(tv).locator('.tv-hud').boundingBox(),
    whole = tv.viewportSize()
  ok(corner.width < whole.width * 0.35 && corner.height < whole.height * 0.2, 'HUD grande: ' + JSON.stringify(corner))
  ok(await panel.getByText(/A TV acompanha na hora/).isVisible(), 'publicar leva ao que os jogadores veem')
  const html = await tv.content()
  for (const secret of SECRETS) ok(!html.includes(secret), 'na TV: ' + secret)
  await wait(500)
  await shot(tv, '02-cena-a')
  await shot(master, '02-painel')
  return took + ' ms'
})

await step(3, 'Mestre abre outra cena, a Central e uma ficha: a TV não muda', async () => {
  const before = await tv.evaluate(() => document.querySelector('.tv-page').innerHTML)
  const since = calls.filter(call => call.page === 'tv').length
  await master.goto(`${L.url}/campanhas/${CASE}/tabletop?cena=${SCENE_B}`)
  await master.waitForSelector(`[data-token="${uid(48)}"]`)
  ok(/TV no ar/.test(await master.locator('.pc-launch').innerText()), 'selo de outra cena')
  await change('update public.tabletop_tokens set x=0.6 where id=$1', [uid(48)])
  await master.goto(`${L.url}/campanhas/${CASE}`)
  await master.waitForSelector('.center-layout')
  await master.goto(`${L.url}/campanhas/${CASE}/fichas/${uid(20)}`)
  await wait(1200)
  ok((await tv.evaluate(() => document.querySelector('.tv-page').innerHTML)) === before, 'a TV mudou')
  const extra = calls.filter(call => call.page === 'tv').length - since
  ok(extra === 0, extra + ' pedidos da TV')
  await master.goto(`${L.url}/campanhas/${CASE}/tabletop?cena=${SCENE}`)
  await master.waitForSelector(`[data-token="${TOKEN.ana}"]`)
  return 'nenhum pedido novo da TV'
})

await step(4, 'Ao vivo: mover token do jogador chega à TV; o oculto não gera aviso', async () => {
  await until(async () => /Esta cena está na TV/.test(await master.locator('.pc-launch').innerText()), 'selo no ar')
  await move(TOKEN.ana, 0.4)
  const took = await until(async () => (await spot(tv, TOKEN.ana)) === '40%', 'movimento')
  const since = calls.filter(call => call.page === 'tv').length
  await move(uid(49), 0.2)
  await wait(700)
  ok(calls.filter(call => call.page === 'tv').length === since, 'token oculto acordou a TV')
  return took + ' ms'
})

await step(5, 'Congelada: a TV espera, o painel avisa e publicar atualiza', async () => {
  await master.locator('.pc-launch').click()
  await panel.getByRole('checkbox', {name: /^Ao vivo/}).click()
  await panel.getByRole('tab', {name: /^Preparar/}).click()
  await until(async () => /congelada/.test(await master.locator('.pc-launch').innerText()), 'selo congelada')
  await move(TOKEN.ana, 0.45)
  await until(async () => /há mudanças/.test(await master.locator('.pc-launch').innerText()), 'pendente')
  await wait(400)
  ok((await spot(tv, TOKEN.ana)) === '40%', 'a TV andou congelada')
  await shot(master, '05-pendente')
  await button('Publicar mudanças').click()
  await until(async () => (await spot(tv, TOKEN.ana)) === '45%', 'publicar mudanças')
  await panel.getByRole('checkbox', {name: /^Ao vivo/}).click()
  await until(
    async () => /Esta cena está na TV/.test(await master.locator('.pc-launch').innerText()),
    'ao vivo de novo'
  )
})

await step(6, 'Tela preta: some na hora e a resposta do servidor vem sem cena', async () => {
  const from = heard.length
  // Uma leitura feita antes do clique e entregue depois não pode trazer a cena de volta.
  let late
  const asked = new Promise(done => (late = done))
  const slow = async route => {
    const response = await route.fetch()
    late()
    await wait(400)
    await route.fulfill({response})
  }
  await tv.route('**/rpc/read_presentation', slow, {times: 1})
  await tv.evaluate(() => window.dispatchEvent(new Event('online')))
  await asked
  await button('Tela preta').click()
  const took = await until(() => tv.locator('.tv-black').isVisible(), 'preto')
  await wait(600)
  ok(await tv.locator('.tv-black').isVisible(), 'a resposta atrasada tirou o preto')
  ok((await tokensOn(tv)).length === 0 && !(await tv.locator('.tt-map').count()), 'restou cena no DOM')
  const replies = heard.slice(from).filter(text => text.startsWith('tv') && text.includes('read_presentation'))
  // Uma leitura pedida antes do clique pode chegar depois: ela tem revisão menor e a TV já a descarta.
  const read = replies.map(text => ({
    revision: Number(text.match(/"revision":\s*(\d+)/)?.[1]),
    black: /"blackout":\s*true/.test(text),
    scene: /"(scene|hud|combat|roll)"/.test(text),
  }))
  const dark = read.filter(item => item.black)
  const seen = JSON.stringify(read)
  ok(dark.length && dark.every(item => !item.scene), 'cena na resposta preta: ' + seen)
  ok(
    read.every(item => item.black || item.revision < Math.min(...dark.map(d => d.revision))),
    'resposta com cena depois do preto: ' + seen
  )
  ok(read.length > dark.length, 'a leitura atrasada não aconteceu')
  await shot(tv, '06-preto')
  await button('Retomar').click()
  await until(async () => (await tokensOn(tv)).length === 3, 'retomar')
  return took + ' ms com uma leitura atrasada de propósito'
})

await step(7, 'Prévia de outra cena é só do mestre; publicar troca mapa e tokens juntos', async () => {
  await panel.getByRole('tab', {name: /^Preparar/}).click()
  await panel.locator('.pc-scene select').selectOption(SCENE_B)
  await until(() => panel.locator(`.pc-monitor [data-token="${uid(48)}"]`).count(), 'prévia')
  ok(same(await tokensOn(tv), Object.values(TOKEN)), 'a prévia vazou')
  // Observa cada mudança do DOM da TV: nunca pode haver token das duas cenas no mesmo quadro visível.
  await tv.evaluate(
    ([a, b]) => {
      window.mixed = 0
      new MutationObserver(() => {
        const ids = [...document.querySelectorAll('.tv-frame:not(.is-next)')].map(f =>
          [...f.querySelectorAll('[data-token]')].map(e => e.dataset.token)
        )
        if (ids.length > 1 || (ids[0]?.includes(a) && ids[0].includes(b))) window.mixed++
      }).observe(document.querySelector('.tv-page'), {childList: true, subtree: true, attributes: true})
    },
    [TOKEN.ana, uid(48)]
  )
  await shot(master, '07-previa')
  await button('Publicar esta cena').click()
  const took = await until(async () => same(await tokensOn(tv), [uid(48)]), 'cena B')
  ok((await tv.evaluate(() => window.mixed)) === 0, 'quadro misturado')
  await wait(500)
  await shot(tv, '07-cena-b')
  return took + ' ms'
})

await step(8, 'Enquadramento: arrastar e aproximar em “O que os jogadores veem” move a TV', async () => {
  await panel.getByRole('tab', {name: 'O que os jogadores veem'}).click()
  const box = await panel.locator('.pc-monitor').boundingBox()
  const scaleOf = () =>
    tv.evaluate(() => Number(document.querySelector('.tv-page .tt-world').style.transform.match(/scale\(([\d.]+)/)[1]))
  ok((await scaleOf()) === 1, 'começa no mapa inteiro')
  await master.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  for (let n = 0; n < 6; n++) await master.mouse.wheel(0, -120)
  await until(async () => (await scaleOf()) > 1.5, 'zoom')
  // Durante o gesto a TV anda sem esperar o banco: nada é gravado enquanto a roda não para.
  await wait(700)
  ok(
    calls.some(call => call.url.includes('set_presentation') && call.page === 'mestre'),
    'o gesto não foi gravado'
  )
  const saved = () => calls.filter(call => call.url.includes('set_presentation') && call.page === 'mestre').length
  const idle = saved(),
    start = await scaleOf()
  let followed = false
  for (let n = 0; n < 12; n++) {
    await master.mouse.wheel(0, n < 6 ? -30 : 30)
    await wait(60)
    if (saved() === idle && (await scaleOf()) !== start) followed = true
  }
  ok(followed, 'a TV só andou depois de gravar')
  await wait(700)
  const before = await tv.evaluate(() => document.querySelector('.tv-page .tt-world').style.transform)
  await master.mouse.down()
  await master.mouse.move(box.x + box.width / 2 + 60, box.y + box.height / 2 + 20, {steps: 12})
  await master.mouse.up()
  await until(
    async () => (await tv.evaluate(() => document.querySelector('.tv-page .tt-world').style.transform)) !== before,
    'arrasto'
  )
  await wait(700)
  await shot(tv, '08-zoom')
  await shot(master, '08-painel')
  await panel.getByRole('button', {name: 'Mapa inteiro'}).click()
  await until(async () => (await scaleOf()) === 1, 'mapa inteiro')
})

await step(9, 'Escuro: a TV junta a visão dos jogadores e cobre o resto', async () => {
  await L.admin(db =>
    db.query('update public.tabletop_tokens set x=$1,y=$2 where id=$3', [1080 / W, 580 / H, TOKEN.ana])
  )
  await L.admin(db =>
    db.query(
      `insert into public.tabletop_scene_vision(scene_id,mode,walls,width,height,map_asset_id,range_px,reach_px)
       select id,'dark',$2::jsonb,width,height,map_asset_id,600,400 from public.tabletop_scenes where id=$1
       on conflict(scene_id) do update set mode='dark',walls=excluded.walls,width=excluded.width,height=excluded.height,map_asset_id=excluded.map_asset_id`,
      [SCENE, JSON.stringify(WALLS)]
    )
  )
  const control = await L.rpc('mestre', 'read_presentation_control', {p_campaign: CASE})
  await L.rpc('mestre', 'publish_presentation', {
    p_campaign: CASE,
    p_control: control.control,
    p_scene: SCENE,
    p_camera: {x: 0.5, y: 0.5, zoom: 1},
  })
  await until(() => tv.locator('.tv-frame:not(.is-next) .tt-vision-mask[data-ready]').count(), 'máscara')
  ok(same(await tokensOn(tv), [TOKEN.ana, TOKEN.bruno]), 'o envelope atrás da parede apareceu')
  const alpha = await tv.evaluate(
    ([w, h]) => {
      const mask = document.querySelector('.tv-frame:not(.is-next) .tt-vision-mask'),
        c = mask.getContext('2d')
      const at = (x, y) => c.getImageData((x / w) * mask.width, (y / h) * mask.height, 1, 1).data[3]
      return {atras: at(1148, 116), ana: at(1080, 580), bruno: at(689, 685)}
    },
    [W, H]
  )
  ok(alpha.atras === 255 && alpha.ana < 200 && alpha.bruno < 200, JSON.stringify(alpha))
  await wait(500)
  await shot(tv, '09-escuro')
  return JSON.stringify(alpha)
})

const mask = () =>
  tv.evaluate(
    ([w, h, x, y]) => {
      const element = document.querySelector('.tv-frame:not(.is-next) .tt-vision-mask'),
        c = element.getContext('2d')
      const at = (px, py) => c.getImageData((px / w) * element.width, (py / h) * element.height, 1, 1).data[3]
      return {leste: at(x + 260, y), oeste: at(x - 260, y)}
    },
    [W, H, 689, 685]
  )
await step('9b', 'A lanterna que o jogador gira aparece girando na TV, antes de soltar', async () => {
  const lit = await mask()
  ok(lit.leste < 160 && lit.oeste > lit.leste, 'lanterna padrão acesa para leste: ' + JSON.stringify(lit))
  const player = await L.enter('bruno')
  await player.goto(`${L.url}/campanhas/${CASE}/tabletop`)
  await player.waitForSelector('.tt-vision-mask[data-ready]')
  await wait(800)
  const writes = () => calls.filter(call => call.url.includes('set_tabletop_light')).length
  listen(player, 'jogador')
  await player.keyboard.press('g')
  const own = await player.locator(`[data-token="${TOKEN.bruno}"]`).boundingBox()
  const cx = own.x + own.width / 2,
    cy = own.y + own.height / 2
  await player.mouse.move(cx + 90, cy)
  await player.mouse.down()
  await player.mouse.move(cx, cy + 90, {steps: 5})
  await player.mouse.move(cx - 90, cy, {steps: 5})
  const took = await until(async () => {
    const now = await mask()
    return now.oeste < 160 && now.leste > now.oeste
  }, 'giro na TV')
  ok(writes() === 0, 'só apareceu depois de gravar')
  // Outra parte da cena muda no meio do gesto: a lanterna não volta para trás.
  await move(TOKEN.ana, 0.67)
  await wait(500)
  ok((await mask()).oeste < 160, 'a lanterna voltou no meio do giro')
  await shot(tv, '09-lanterna')
  await player.mouse.up()
  await until(() => writes() === 1, 'gravar ao soltar')
  await wait(500)
  ok((await mask()).oeste < 160, 'a direção final ficou')
  // Congelada: o giro não passa.
  await panel.getByRole('checkbox', {name: /^Ao vivo/}).click()
  await wait(700)
  await player.mouse.move(cx - 90, cy)
  await player.mouse.down()
  await player.mouse.move(cx + 90, cy, {steps: 6})
  await wait(900)
  ok((await mask()).oeste < 160, 'girou com a TV congelada')
  await player.mouse.up()
  await panel.getByRole('checkbox', {name: /^Ao vivo/}).click()
  await until(async () => (await mask()).leste < 160, 'ao vivo de novo')
  await player.context().close()
  return took + ' ms'
})

await step(10, 'TV sem rede guarda a imagem e se acerta sozinha na volta', async () => {
  const context = await L.browser.newContext({viewport: {width: 1024, height: 768}})
  await context.addInitScript(
    session => localStorage.setItem('sb-127-auth-token', session),
    JSON.stringify(L.session(PEOPLE.mestre))
  )
  tv2 = await context.newPage()
  listen(tv2, 'tv')
  await tv2.goto(`${L.url}/campanhas/${CASE}/tv`)
  await until(async () => (await tokensOn(tv2)).length === 2, 'segunda TV')
  await until(() => panel.getByText(/2 telas conectadas/).count(), 'duas telas no painel')
  await wait(400)
  await shot(tv2, '10-tv-4x3')
  await context.setOffline(true)
  await wait(300)
  await L.rpc('mestre', 'set_presentation', {
    p_campaign: CASE,
    p_control: (await L.rpc('mestre', 'read_presentation_control', {p_campaign: CASE})).control,
    p_patch: {camera: {x: 0.6, y: 0.6, zoom: 2}},
  })
  await wait(700)
  ok((await tokensOn(tv2)).length === 2, 'perdeu a imagem sem rede')
  await context.setOffline(false)
  return (
    (await until(
      async () =>
        /scale\(2\)/.test(await tv2.evaluate(() => document.querySelector('.tv-page .tt-world').style.transform)),
      'volta da rede',
      40000
    )) + ' ms'
  )
})

await step(11, 'Combate: rodada e vez sem inimigo oculto; rolagem só a pública', async () => {
  await L.admin(async db => {
    await db.query(
      `insert into public.campaign_encounters(id,campaign_id,title,combat_v2,status,round_number,turn_index,created_by)
       values($1,$2,'TITULO-SECRETO',true,'active',3,0,$3)`,
      [uid(60), CASE, PEOPLE.mestre.id]
    )
    await db.query(
      "insert into public.encounter_teams(id,encounter_id,position,name,color) values($1,$2,1,'A','#aa3333')",
      [uid(62), uid(60)]
    )
    await db.query(
      "insert into public.encounter_participants(id,encounter_id,campaign_character_id,display_name,kind,visibility,turn_order,team_id) values($1,$2,$3,'Ana','player_character','campaign',0,$4)",
      [uid(61), uid(60), uid(20), uid(62)]
    )
    await db.query('update public.campaign_encounters set turn_index=0,round_number=4 where id=$1', [uid(60)])
  })
  await flush()
  await until(() => tv.getByText('Rodada 4').count(), 'rodada')
  ok(/Vez de Ana/.test(await tv.locator('.tv-combat').innerText()), 'vez')
  await L.admin(db =>
    db.query(
      `insert into public.dice_rolls(id,actor_id,command_id,request_hash,campaign_character_id,campaign_id,visibility,action_type,name,result)
       values($1,$2,$1,repeat('a',64),$3,$4,'campaign','skill','Percepção','{"name":"Percepção","total":23}')`,
      [uid(80), PEOPLE.ana.id, uid(20), CASE]
    )
  )
  await flush()
  await until(() => tv.locator('.tv-roll').count(), 'rolagem')
  await shot(tv, '11-combate')
  await panel.locator('.pc-hud summary').click()
  await panel.getByText('Completo', {exact: true}).click()
  await until(() => frame(tv).locator('.tv-hud.is-full .tv-face').count(), 'HUD completo')
  await wait(500)
  await shot(tv, '11-completo')
  ok(!heard.some(text => text.startsWith('tv') && text.includes('TITULO-SECRETO')), 'título do combate')
})

await step(12, 'Jogador e visitante não abrem a TV', async () => {
  const page = await ana.context().newPage()
  listen(page, 'ana')
  await page.goto(`${L.url}/campanhas/${CASE}/tv`)
  await until(() => page.getByText('Esta tela só abre na conta do mestre').count(), 'recusa')
  ok(!(await page.locator('.tt-world').count()), 'mapa para a jogadora')
  ok(!heard.some(text => text.startsWith('ana') && text.includes('"scene"')), 'projeção para a jogadora')
  await shot(page, '12-jogadora')
  await page.close()
  ok(!(await ana.locator('.pc-launch').count()), 'botão para a jogadora')
  const guest = await (await L.browser.newContext()).newPage()
  await guest.goto(`${L.url}/campanhas/${CASE}/tv`)
  await until(() => guest.getByText('Entre no MESA com a conta do mestre').count(), 'visitante')
  await guest.close()
})

await step(13, 'Comando velho de outra janela é recusado e o painel se acerta', async () => {
  const {control} = await L.rpc('mestre', 'read_presentation_control', {p_campaign: CASE})
  const error = await L.rpc('mestre', 'set_presentation', {
    p_campaign: CASE,
    p_control: control - 1,
    p_patch: {blackout: true},
  }).catch(cause => cause)
  ok(error?.code === '40001', 'aceitou revisão velha')
})

await step(14, 'Encerrar: todas as TVs voltam ao neutro', async () => {
  await button('Encerrar sessão presencial').click()
  await button('Encerrar').click()
  const took = await until(async () => {
    const texts = await Promise.all(
      [tv, tv2].map(page =>
        page
          .locator('.tv-waiting')
          .innerText()
          .catch(() => '')
      )
    )
    return texts.every(text => text.includes('A sessão ainda não começou'))
  }, 'neutro')
  ok(!(await tv.locator('.tt-world').count()), 'restou mapa')
  await shot(tv, '14-encerrada')
  return took + ' ms'
})

await step(15, 'Nada secreto passou pela rede ou pelo canal da TV; só rotas esperadas', async () => {
  const mine = heard.filter(text => text.startsWith('tv '))
  ok(mine.length > 10, 'nada foi gravado')
  for (const secret of SECRETS) ok(!mine.some(text => text.includes(secret)), 'vazou: ' + secret)
  const routes = [
    ...new Set(
      calls.filter(call => call.page === 'tv').map(call => call.url.split('?')[0].replace(/[0-9a-f-]{36}.*$/, '…'))
    ),
  ]
  const strange = routes.filter(
    url => !/rpc\/read_presentation(_control)?$|media_assets$|managed_accounts$|\/storage\/|\/auth\/|account/.test(url)
  )
  ok(!strange.length, 'rotas: ' + strange.join(' '))
  const sizes = mine.filter(text => text.includes('rpc/read_presentation')).map(text => text.length)
  return `${sizes.length} leituras da projeção, a maior com ${Math.max(...sizes)} caracteres; rotas: ${routes.join(' ')}`
})

const noise = L.errors.filter(text => !/ERR_INTERNET_DISCONNECTED|WebSocket|Failed to fetch|40[0-9]/.test(text))
console.log('\nErros de console:', noise.length ? noise.slice(0, 5) : 'nenhum')
await writeFile(join(out, 'resultado.json'), JSON.stringify({results, noise}, null, 2))
await L.stop()
process.exit(results.every(item => item.ok) && !noise.length ? 0 : 1)
