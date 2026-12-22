// Lanternas no estilo do Tabletop Simulator, na bancada local (127.0.0.1): feixe, sombra da arte,
// luzes somadas, penumbra, giro da peça e tudo ao vivo na tela dos outros.
//   node scripts/vision-lab/lantern-shots.mjs [pasta-de-saída]
import {mkdir} from 'node:fs/promises'
import {join, resolve} from 'node:path'
import {CASE, H, PEOPLE, SCENE, TOKEN, W, openLab} from './lab.mjs'

const out = resolve(process.argv[2] ?? 'lantern-out')
await mkdir(out, {recursive: true})
const L = await openLab()
const wait = ms => new Promise(done => setTimeout(done, ms))
const ok = (value, text) => {
  if (!value) throw new Error(text)
  console.log('✔ ' + text)
}
const walls = [
  [0, 300, 620, 300],
  [620, 300, 620, 0],
  [560, 640, 1600, 640],
  [560, 640, 560, 900],
].map(([ax, ay, bx, by], n) => ({id: 'p' + n, a: [ax, ay], b: [bx, by], kind: 'wall', secret: false}))
const mask = (page, [x, y]) =>
  page.evaluate(
    ([x, y]) => {
      const canvas = document.querySelector('.tt-vision-mask')
      if (!canvas?.hasAttribute('data-ready')) return 255
      return canvas.getContext('2d').getImageData(Math.floor(x * canvas.width), Math.floor(y * canvas.height), 1, 1)
        .data[3]
    },
    [x / W, y / H]
  )
const aimOf = (page, id) =>
  page.evaluate(
    id => parseFloat(document.querySelector(`[data-token="${id}"]`)?.style.getPropertyValue('--tt-aim')),
    id
  )
try {
  // Arte recortada, vista de cima e olhando para baixo, como as do vídeo.
  const artist = await L.browser.newPage()
  const art = await artist.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 256
    const c = canvas.getContext('2d')
    const blob = (color, x, y, rx, ry) => {
      c.fillStyle = color
      c.beginPath()
      c.ellipse(x, y, rx, ry, 0, 0, 7)
      c.fill()
    }
    blob('#3b4538', 128, 130, 54, 62)
    blob('#4d5a48', 82, 150, 18, 44)
    blob('#4d5a48', 172, 150, 18, 44)
    blob('#6b4a33', 128, 62, 40, 42)
    blob('#d9ab8a', 128, 78, 26, 24)
    c.fillStyle = '#22252a'
    c.fillRect(150, 150, 14, 100)
    blob('#26282c', 108, 205, 14, 34)
    return canvas.toDataURL('image/webp', 0.95).split(',')[1]
  })
  await artist.close()
  const bytes = Buffer.from(art, 'base64')
  await L.asUser(PEOPLE.mestre.id, async tx => {
    const {id, object_path: path} = (
      await tx.query(
        `insert into public.media_assets(campaign_id,slot,mime_type,byte_size,visibility) values($1,'token','image/webp',$2,'private') returning id,object_path`,
        [CASE, bytes.length]
      )
    ).rows[0]
    await tx.query("insert into storage.objects(bucket_id,name) values('mesa-images',$1)", [path])
    L.files.set(path, bytes)
    await tx.query('update public.tabletop_tokens set image_asset_id=$1 where scene_id=$2', [id, SCENE])
  })
  const put = (id, x, y) =>
    L.admin(db => db.query('update public.tabletop_tokens set x=$2,y=$3,size=1.5 where id=$1', [id, x / W, y / H]))
  await put(TOKEN.ana, 1240, 470)
  await put(TOKEN.bruno, 860, 430)
  await put(TOKEN.envelope, 1000, 520)
  const record = await L.rpc('mestre', 'read_tabletop_vision', {p_scene: SCENE, p_known: null})
  await L.rpc('mestre', 'publish_tabletop_vision', {
    p_scene: SCENE,
    p_expected: record.revision,
    p_spec: {mode: 'dark', width: W, height: H, range: 900, aperture: 60, reach: 400, walls},
  })
  await L.rpc('ana', 'set_tabletop_light', {p_token: TOKEN.ana, p_enabled: true, p_direction: 180})
  await L.rpc('bruno', 'set_tabletop_light', {p_token: TOKEN.bruno, p_enabled: true, p_direction: 180})
  const [ana, bruno, master] = await Promise.all(['ana', 'bruno', 'mestre'].map(key => L.enter(key)))
  await Promise.all(
    [ana, bruno, master].map(page => page.waitForSelector('.tt-vision-mask[data-ready]', {timeout: 30_000}))
  )
  await wait(1500)
  await ana.screenshot({path: join(out, '1-ana.png')})
  await bruno.screenshot({path: join(out, '2-bruno.png')})
  await master.screenshot({path: join(out, '3-mestre.png')})

  const bright = async (page, at) => 255 - (await mask(page, at))
  ok((await bright(ana, [1130, 440])) > (await bright(ana, [1000, 400])) + 15, 'o feixe é mais forte perto da ponta')
  ok((await bright(ana, [1130, 440])) > 150 && (await bright(ana, [1240, 380])) < 130, 'a luz nasce na frente da peça')
  const dim = await bright(ana, [1400, 350])
  ok(dim > 8 && dim < 40, 'penumbra no que a pessoa tem em linha de visão: ' + dim)
  ok((await bright(ana, [300, 150])) === 0, 'atrás da parede continua preto')
  ok((await bright(ana, [905, 545])) < (await bright(ana, [905, 440])), 'o objeto no feixe faz sombra')
  ok(Math.abs((await aimOf(ana, TOKEN.ana)) - 90) < 1, 'a peça de Ana gira com a lanterna')

  // Bruno mira segurando a roda: Ana vê o giro antes de ele soltar.
  const at = async (page, [x, y]) => {
    const box = await page.locator('.tt-world').boundingBox()
    return [box.x + (x / W) * box.width, box.y + (y / H) * box.height]
  }
  await bruno.mouse.move(...(await at(bruno, [700, 430])))
  await bruno.mouse.down({button: 'middle'})
  const seen = new Set()
  for (let step = 0; step <= 20; step++) {
    const turn = Math.PI - (step / 20) * Math.PI
    await bruno.mouse.move(...(await at(bruno, [860 + Math.cos(turn) * 160, 430 - Math.sin(turn) * 120])))
    await wait(70)
    seen.add(Math.round(await aimOf(ana, TOKEN.bruno)))
  }
  const saved = () =>
    L.admin(async db =>
      Number(
        (await db.query('select direction from public.tabletop_token_lights where token_id=$1', [TOKEN.bruno])).rows[0]
          .direction
      )
    )
  ok(seen.size > 8, 'Ana viu o giro de Bruno ao vivo, em ' + seen.size + ' ângulos')
  ok((await saved()) === 180, 'nada gravado enquanto ele segura')
  await wait(700)
  await ana.screenshot({path: join(out, '4-ana-ve-bruno-girar.png')})
  await bruno.mouse.up({button: 'middle'})
  await wait(900)
  ok(Math.abs((((await saved()) + 180) % 360) - 180) < 2, 'gravou uma vez ao soltar')

  // Q e E giram 15 graus.
  await ana.keyboard.press('q')
  await wait(1000)
  ok(Math.abs((await aimOf(ana, TOKEN.ana)) - 75) < 1, 'Q girou 15 graus')

  // Ana arrasta a peça: a luz anda junto e Bruno acompanha.
  const start = await at(ana, [1240, 470])
  await ana.mouse.move(...start)
  await ana.mouse.down()
  const xs = new Set()
  for (let step = 1; step <= 16; step++) {
    await ana.mouse.move(...(await at(ana, [1240 - step * 5, 470 - step * 8])))
    await wait(70)
    xs.add(
      await bruno.evaluate(
        id => document.querySelector(`[data-token="${id}"]`)?.style.getPropertyValue('--tt-live-x'),
        TOKEN.ana
      )
    )
  }
  await ana.screenshot({path: join(out, '5-ana-arrastando.png')})
  ok(xs.size > 5, 'Bruno viu a peça de Ana andar, em ' + xs.size + ' posições')
  // Do outro lado da parede a luz não vai junto.
  await ana.mouse.move(...(await at(ana, [1240, 800])), {steps: 4})
  await wait(300)
  ok((await bright(ana, [1240, 840])) === 0, 'arrastar por cima da parede não mostra o outro lado')
  await ana.mouse.move(...(await at(ana, [1160, 340])), {steps: 4})
  await ana.mouse.up()
  await wait(3200)
  ok((await bright(ana, [1160, 340])) > 60, 'a luz ficou onde a peça foi solta')
  ok(
    !(await bruno.locator(`[data-token="${TOKEN.ana}"][data-walking]`).count()),
    'a posição confirmada assumiu na tela de Bruno'
  )

  // Custo de desenhar enquanto gira.
  for (const [name, page] of [
    ['Ana', ana],
    ['mestre', master],
  ]) {
    const p95 = await page.evaluate(async () => {
      const canvas = document.querySelector('.tt-vision-mask'),
        times = []
      let last = performance.now()
      for (let n = 0; n < 60; n++) {
        window.dispatchEvent(new KeyboardEvent('keydown', {key: n % 2 ? 'q' : 'e', bubbles: true}))
        await new Promise(requestAnimationFrame)
        const now = performance.now()
        times.push(now - last)
        last = now
      }
      return [canvas.width, times.sort((a, b) => a - b)[56].toFixed(1)]
    })
    console.log(`quadro girando, ${name}: P95 ${p95[1]} ms, máscara de ${p95[0]} px`)
  }
} catch (error) {
  console.log('✖ ' + error.message)
  process.exitCode = 1
} finally {
  if (L.errors.length) console.log('erros:', L.errors.slice(0, 5))
  await L.stop()
  process.exit()
}
