// Mede o mural cheio: node scripts/mural-lab/stress.mjs [evidências] [fios] [saída.json]
// Números da bancada: Chrome e banco na mesma máquina, sem a distância até o Supabase.
import {writeFile} from 'node:fs/promises'
import {CASE, PEOPLE, artwork, author, openLab, uid} from './lab.mjs'

const [cards = 100, threads = 150] = process.argv.slice(2, 4).map(Number)
const L = await openLab({rebuild: process.env.REBUILD !== '0'})
const A = author(L.lab)
const art = [
  ...(
    await artwork(L.browser, [
      ['casa', 1, 1600, 1200],
      ['corredor', 2, 1600, 1200],
      ['retrato', 3, 1200, 1500],
      ['retrato', 4, 1200, 1500],
      ['chave', 5, 1600, 1200],
      ['simbolo', 6, 1600, 1200],
      ['mapa', 7, 1600, 1150],
      ['laudo', 8, 1200, 1600],
      ['laudo', 18, 1200, 1600],
      ['carta', 9, 1200, 1600],
      ['jornal', 10, 1200, 1600],
    ])
  ).entries(),
]
const KIND = {
  casa: 'photo',
  corredor: 'photo',
  retrato: 'photo',
  chave: 'photo',
  simbolo: 'photo',
  mapa: 'map',
  laudo: 'medical',
  carta: 'letter',
  jornal: 'clipping',
}
const round = n => Math.round(n * 10) / 10
const rank = (list, p) => round([...list].sort((a, b) => a - b)[Math.min(list.length - 1, Math.floor(list.length * p))])
const brief = list => ({n: list.length, p50: rank(list, 0.5), p95: rank(list, 0.95), max: rank(list, 1)})
const report = {cards, threads, browser: L.browser.version()}

const wide = Math.ceil(Math.sqrt(cards * 1.6))
for (let n = 0; n < cards; n++) {
  const [key, pic] = art[n % art.length],
    many = n % 10 === 7
  const doc = await A.document({
    title: `Pista ${n + 1}`,
    kind: KIND[key.split('-')[0]],
    pages: many
      ? Array.from({length: 6}, (_, p) => ({
          art: art[(n + p) % art.length][1],
          body: `Página ${p + 1} da pista ${n + 1}`,
        }))
      : [{art: pic}],
  })
  const w = pic.w > pic.h ? 270 : 200
  await A.deliver(doc, {
    title: `Pista ${n + 1}`,
    place: {
      id: uid(5000 + n),
      x: (n % wide) * 330,
      y: Math.floor(n / wide) * 350,
      w,
      h: Math.round((w * pic.h) / pic.w) + 40,
      rot: ((n * 7) % 9) - 4,
    },
  })
}
for (let n = 0; n < threads; n += 50)
  await A.apply(
    Array.from({length: Math.min(50, threads - n)}, (_, i) => {
      const a = (n + i) % cards,
        hop = [1, wide, wide + 1, 5][(n + i) % 4]
      return {
        t: 'link',
        op: 'add',
        id: uid(20000 + n + i),
        v: {
          from: uid(5000 + a),
          to: uid(5000 + ((a + hop) % cards)),
          kind: 'observed',
          color: ['red', 'kraft', 'blue', 'amber'][(n + i) % 4],
          width: 2.5,
          title: (n + i) % 3 ? '' : 'ligação ' + (n + i),
        },
      }
    })
  )
for (const key of ['helena', 'bento', 'iara', 'tomas'])
  await A.apply(
    Array.from({length: 5}, (_, n) => ({
      t: 'item',
      op: 'add',
      id: crypto.randomUUID(),
      v: {
        kind: 'note',
        x: -400,
        y: n * 190,
        w: 180,
        h: 150,
        data: {text: `nota ${n} de ${key}`},
        ...(n > 2 && {private: true}),
      },
    })),
    PEOPLE[key].id
  )

// O Postgres de verdade atualiza as estatísticas sozinho (autovacuum); o PGlite, não.
await L.admin(db => db.exec('analyze'))

const keys = Object.keys(PEOPLE)
const total = () =>
  keys.reduce(
    (sum, key) => {
      const s = L.stats.get(PEOPLE[key].id)
      if (s) for (const field of Object.keys(sum)) sum[field] += s[field]
      return sum
    },
    {http: 0, down: 0, up: 0, image: 0, imageBytes: 0, wsIn: 0, wsOut: 0, wsInBytes: 0, wsOutBytes: 0}
  )
const one = key => {
  const {rpc, ...s} = L.stats.get(PEOPLE[key].id) ?? {}
  return {...s, rpc: structuredClone(rpc)}
}

// ------------------------------------------------------------ primeira abertura
const P = {}
L.resetStats()
report.open = {}
for (const key of keys) {
  const start = Date.now()
  P[key] = await L.enter(key)
  await P[key].waitForFunction(
    () => window.__mural?.store.state.status === 'ready' && document.querySelector('.mural-item')
  )
  report.open[key] = Date.now() - start
}
await P.tomas.waitForTimeout(4000)
report.firstOpen = {player: one('helena'), master: one('mestre')}

// ------------------------------------------------------------ parado
L.resetStats()
await P.mestre.waitForTimeout(15_000)
report.idle15s = total()

// ------------------------------------------------------------ quadros por segundo
const frames = async (page, act) => {
  await page.evaluate(() => {
    window.__f = []
    let last = performance.now()
    const tick = now => {
      window.__f.push(now - last)
      last = now
      window.__r = requestAnimationFrame(tick)
    }
    window.__r = requestAnimationFrame(tick)
  })
  await act()
  const list = (await page.evaluate(() => (cancelAnimationFrame(window.__r), window.__f))).slice(2)
  const span = list.reduce((a, b) => a + b, 0)
  return {
    fps: round((list.length * 1000) / span),
    p95: rank(list, 0.95),
    max: rank(list, 1),
    over34ms: list.filter(t => t > 34).length,
    frames: list.length,
  }
}
const page = P.helena
await page.bringToFront()
const pan = p => async () => {
  await p.mouse.move(700, 450)
  await p.mouse.down({button: 'middle'}).catch(() => {})
  for (let n = 0; n < 90; n++) {
    await p.mouse.move(700 + Math.sin(n / 9) * 320, 450 + Math.cos(n / 7) * 200)
    await p.waitForTimeout(8)
  }
  await p.mouse.up({button: 'middle'})
}
const zoom = p => async () => {
  await p.mouse.move(700, 450)
  for (let n = 0; n < 60; n++) {
    await p.mouse.wheel(0, n % 30 < 15 ? -90 : 90)
    await p.waitForTimeout(16)
  }
}
await page.keyboard.press('0')
await page.waitForTimeout(1200)
report.fitPan = await frames(page, pan(page))
report.fitZoom = await frames(page, zoom(page))
await page.keyboard.press('0')
await page.mouse.move(400, 400)
for (let n = 0; n < 8; n++) {
  await page.mouse.wheel(0, -140)
  await page.waitForTimeout(40)
}
await page.waitForTimeout(800)
report.nearPan = await frames(page, pan(page))
report.nodesNear = await page.locator('.mural-item').count()
report.nearDrag = await frames(page, async () => {
  const id = await page.evaluate(() => {
    const box = [...document.querySelectorAll('.mural-item')]
      .map(e => [e.dataset.item, e.getBoundingClientRect()])
      .find(([, r]) => r.x > 120 && r.y > 100 && r.right < 1000 && r.bottom < 780)
    return box && [box[1].x + box[1].width / 2, box[1].y + box[1].height / 2]
  })
  if (!id) return
  await page.mouse.move(...id)
  await page.mouse.down()
  for (let n = 0; n < 70; n++) {
    await page.mouse.move(id[0] + Math.sin(n / 8) * 120, id[1] + Math.cos(n / 8) * 90)
    await page.waitForTimeout(8)
  }
  await page.mouse.up()
})

// ------------------------------------------------------------ resposta local e entrega remota
await page.waitForTimeout(800)
const local = [],
  remote = []
L.resetStats()
const before = total()
for (let n = 0; n < 40; n++) {
  const key = keys[n % 5]
  const id = uid(5000 + ((n * 7) % cards))
  const others = keys.filter(k => k !== key)
  const x = (((n * 7) % cards) % wide) * 330 + 1 + n / 10
  const seen = others.map(k =>
    P[k].evaluate(
      ([id, x]) =>
        new Promise((done, fail) => {
          const {store} = window.__mural
          const look = () => store.state.items.get(id)?.x === x && (stop(), done(Date.now()))
          const stop = store.subscribe(look)
          setTimeout(() => fail(new Error('não chegou')), 10_000)
          look()
        }),
      [id, x]
    )
  )
  const start = await P[key].evaluate(
    ([id, x]) => {
      const {store} = window.__mural,
        at = performance.now(),
        when = Date.now()
      void store.commit([store.set_('item', id, {x})])
      // Síncrono: estado e cartões já atualizados; o quadro seguinte pinta.
      return new Promise(done => requestAnimationFrame(() => setTimeout(() => done([when, performance.now() - at]))))
    },
    [id, x]
  )
  local.push(start[1])
  for (const at of await Promise.all(seen)) remote.push(Math.max(0, at - start[0]))
}
await page.waitForTimeout(1500)
report.localCrowded = brief(local)
report.remote = brief(remote)
report.edits40 = total()
report.perEdit = Object.fromEntries(
  Object.entries(report.edits40).map(([k, v]) => [k, round((v - (before[k] ?? 0)) / 40)])
)

// ------------------------------------------------------------ reconexão e recarga
L.resetStats()
L.cut(PEOPLE.bento.id)
await P.bento.waitForTimeout(1500)
L.restore(PEOPLE.bento.id)
await P.bento.waitForFunction(() => window.__mural.store.state.online, null, {timeout: 40_000})
await P.bento.waitForTimeout(1500)
report.reconnect = one('bento')
L.resetStats()
await P.iara.reload()
await P.iara.waitForFunction(
  () => window.__mural?.store.state.status === 'ready' && document.querySelector('.mural-item')
)
await P.iara.waitForTimeout(2500)
report.reload = one('iara')

// ------------------------------------------------------------ memória: abrir, navegar e fechar o leitor 25 vezes
const cdp = await page.context().newCDPSession(page)
await cdp.send('HeapProfiler.enable')
await cdp.send('Performance.enable')
const memory = async () => {
  await cdp.send('HeapProfiler.collectGarbage')
  await page.waitForTimeout(200)
  await cdp.send('HeapProfiler.collectGarbage')
  const got = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(m => [m.name, m.value]))
  const files = await page.evaluate(() => [...window.__mural.images.files.values()].length)
  return {heapMB: round(got.JSHeapUsedSize / 1048576), nodes: got.Nodes, listeners: got.JSEventListeners, files}
}
const cycle = async times => {
  await page.keyboard.press('0')
  await page.waitForTimeout(700)
  for (let n = 0; n < times; n++) {
    await page
      .locator('.mural-item')
      .nth(n % 5)
      .focus()
    await page.keyboard.press('Enter')
    await page.locator('.mural-reader').waitFor()
    await page.waitForTimeout(120)
    await page.keyboard.press('Escape')
    await page.locator('.mural-reader').waitFor({state: 'detached'})
    await page.mouse.wheel(n % 2 ? 200 : -200, n % 4 < 2 ? 200 : -200)
    await page.waitForTimeout(60)
  }
}
await cycle(8)
await page.waitForTimeout(500)
const base = await memory()
await cycle(25)
report.memory = {after8: base, after33: await memory()}

// ------------------------------------------------------------ resposta local com uma janela só, como na casa de cada um
for (const key of keys) if (P[key] !== page) await P[key].context().close()
const alone = []
await page.keyboard.press('0')
await page.bringToFront()
await page.waitForTimeout(2500)
for (let n = 0; n < 30; n++) {
  // Até o cartão mudar no documento. O quadro seguinte não entra: este Chrome sem janela pula um
  // quadro por segundo até em página vazia (200 a 400 ms), o que nada diz sobre o mural.
  const at = await page.evaluate(
    ([id, x]) =>
      new Promise(done => {
        const {store} = window.__mural,
          at = performance.now()
        const watch = new MutationObserver(() => (watch.disconnect(), done(performance.now() - at)))
        watch.observe(document.querySelector('.react-flow__nodes'), {
          subtree: true,
          attributes: true,
          attributeFilter: ['style'],
        })
        void store.commit([store.set_('item', id, {x})])
      }),
    [uid(5000 + ((n * 7) % cards)), (((n * 7) % cards) % wide) * 330 + 20 + n]
  )
  alone.push(at)
  await page.waitForTimeout(120)
}
report.local = brief(alone)

// ------------------------------------------------------------ celular emulado, processador 4x mais lento
const phone = await L.enter('tomas', {
  viewport: {width: 390, height: 844},
  isMobile: true,
  hasTouch: true,
  deviceScaleFactor: 2,
})
const slow = await phone.context().newCDPSession(phone)
await phone.waitForTimeout(2500)
await slow.send('Emulation.setCPUThrottlingRate', {rate: 4})
const swipe = async () => {
  for (let turn = 0; turn < 3; turn++) {
    await slow.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [{x: 200, y: 300}]})
    for (let n = 1; n <= 30; n++) {
      await slow.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{x: 200 + (turn % 2 ? -1 : 1) * n * 5, y: 300 + n * 4}],
      })
      await phone.waitForTimeout(8)
    }
    await slow.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []})
  }
}
report.phonePan = await frames(phone, swipe)
report.errors = L.errors.filter(e => !/ERR_|WebSocket|status of|Failed to fetch/.test(e)).slice(0, 5)
if (process.argv[4]) {
  await page.keyboard.press('0')
  await page.waitForTimeout(1200)
  await page.screenshot({path: process.argv[4].replace('.json', '.png')})
  await writeFile(process.argv[4], JSON.stringify(report, null, 1))
}
console.log(JSON.stringify(report, null, 1))
await L.stop()
process.exit(0)
