// Homologação das salas no Chrome: o mestre desenha a sala do envelope, Ana fica do lado de fora.
//   node scripts/vision-lab/rooms-run.mjs [pasta-de-saída]
import {mkdir, writeFile} from 'node:fs/promises'
import {join, resolve} from 'node:path'
import {H, PEOPLE, SCENE, TOKEN, W, openLab} from './lab.mjs'

const out = resolve(process.argv[2] ?? 'rooms-lab-out')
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
    if (await check()) return
    if (performance.now() - start > timeout) throw new Error('Tempo esgotado: ' + text)
    await wait(30)
  }
}
const shot = (page, name) => page.screenshot({path: join(out, name + '.png')})
const at = async (page, [x, y]) => {
  const box = await page.locator('.tt-world').boundingBox()
  return [box.x + (x / W) * box.width, box.y + (y / H) * box.height]
}
const click = async (page, point) => page.mouse.click(...(await at(page, point)))
const token = (page, name) => page.locator(`.tt-token-hit[aria-label="${name}"]`).count()
const tokenRow = id =>
  L.admin(async db => (await db.query('select x,y from public.tabletop_tokens where id=$1', [id])).rows[0])

const master = await L.enter('mestre'),
  ana = await L.enter('ana')
for (const page of [master, ana]) page.setDefaultTimeout(8000)
await Promise.all([master, ana].map(page => page.waitForSelector('.tt-token')))

const step = async (n, name, work) => {
  try {
    await work()
    results.push({n, name, ok: true})
    console.log(`✔ ${n}. ${name}`)
  } catch (error) {
    results.push({n, name, ok: false, detail: error.message})
    console.log(`✖ ${n}. ${name} — ${error.message}`)
    await Promise.all([shot(master, `falha-${n}-mestre`), shot(ana, `falha-${n}-ana`)])
  }
}

// Sala do envelope (1148, 116). Um quarto menor dentro dela, no canto esquerdo.
const ROOM = [
  [1000, 40],
  [1400, 200],
]
const INNER = [
  [1000, 40],
  [1100, 200],
]

await step(1, 'Ferramenta Sala: dois cliques, aviso de porta e publicar travado', async () => {
  const tab = master.getByRole('button', {name: 'Cena', exact: true})
  if (!(await tab.isVisible()))
    await master.getByRole('button', {name: 'Painel do Mestre', exact: true}).first().click()
  await tab.click()
  await master.getByRole('button', {name: /Desenhar paredes/}).click()
  await master.locator('.tt-vision-editor-bar').waitFor()
  await master.getByRole('button', {name: 'Sala', exact: true}).click()
  await click(master, ROOM[0])
  await master.mouse.move(...(await at(master, [1300, 160])))
  await shot(master, '01-sala-desenhando')
  await click(master, ROOM[1])
  await until(async () => (await master.locator('.tt-vision-editor line').count()) === 4, '4 paredes da sala')
  await master.getByText(/Uma sala está sem porta/).waitFor()
  ok(await master.getByRole('button', {name: 'Publicar paredes e modo'}).isDisabled(), 'publicar deveria travar')
  ok(
    (await master.getByRole('button', {name: 'Porta', exact: true}).getAttribute('aria-pressed')) === 'true',
    'deveria trocar para Porta'
  )
  await shot(master, '02-sala-sem-porta')
})

await step(2, 'Porta na sala, quarto dentro dela e publicação em Livre', async () => {
  await click(master, [1250, 200])
  await master.getByRole('button', {name: 'Sala', exact: true}).click()
  await click(master, INNER[0])
  await click(master, INNER[1])
  await master.getByText(/Uma sala está sem porta/).waitFor()
  await click(master, [1100, 120])
  await until(async () => !(await master.getByText(/sem porta/).count()), 'aviso sumir')
  await shot(master, '03-salas-com-porta')
  await master.getByRole('button', {name: 'Publicar paredes e modo'}).click()
  await until(
    async () => (await L.rpc('ana', 'read_tabletop_rooms', {p_scene: SCENE})).length === 2,
    'salas publicadas'
  )
  await master.getByRole('button', {name: 'Fechar editor'}).click()
  const rooms = await L.rpc('ana', 'read_tabletop_rooms', {p_scene: SCENE})
  const want = [1000, 40, 1400, 200]
  ok(
    rooms[0].rect.every((value, n) => Math.abs(value - want[n]) < 4),
    'retângulo: ' + rooms[0].rect
  )
  ok(
    rooms.every(room => room.closed && room.doors.length === 1),
    'portas: ' + JSON.stringify(rooms)
  )
})

await step(3, 'Ana em Livre: a sala fechada cobre o envelope', async () => {
  await ana.locator('.tt-rooms.is-cover polygon').first().waitFor()
  await until(async () => (await token(ana, 'Envelope')) === 0, 'envelope sumir para Ana')
  ok((await token(master, 'Envelope')) === 1, 'mestre perdeu o envelope')
  await master.locator('.tt-room-tag').first().waitFor()
  await shot(ana, '04-ana-sala-fechada')
  await shot(master, '05-mestre-salas')
})

await step(4, 'Ana não entra arrastando nem pelo servidor', async () => {
  const before = await tokenRow(TOKEN.ana)
  const [x, y] = await at(ana, [1080, 580])
  await ana.mouse.move(x, y)
  await ana.mouse.down()
  await ana.mouse.move(...(await at(ana, [1300, 120])), {steps: 8})
  await ana.mouse.up()
  await ana
    .getByText(/Essa sala está fechada/)
    .first()
    .waitFor()
  await wait(400)
  const after = await tokenRow(TOKEN.ana)
  ok(Number(after.x) === Number(before.x), 'token entrou na sala')
  let refused = ''
  try {
    await L.rpc('ana', 'move_tabletop_token', {
      p_token: TOKEN.ana,
      p_x: 1300 / W,
      p_y: 120 / H,
      p_revision: (
        await L.admin(
          async db => (await db.query('select revision from public.tabletop_tokens where id=$1', [TOKEN.ana])).rows[0]
        )
      ).revision,
      p_command: crypto.randomUUID(),
    })
  } catch (error) {
    refused = error.message
  }
  ok(/Sala fechada/.test(refused), 'servidor aceitou: ' + refused)
  await shot(ana, '06-ana-bloqueada')
})

await step(5, 'Mestre abre a porta: Ana vê e entra; o quarto segue oculto', async () => {
  const record = await L.rpc('mestre', 'read_tabletop_vision', {p_scene: SCENE})
  const outer = record.walls.find(wall => wall.kind === 'door' && Math.abs(wall.a[1] - 200) < 4 && wall.a[0] > 1150)
  await L.rpc('mestre', 'set_tabletop_door', {p_scene: SCENE, p_door: outer.id, p_open: true})
  await until(async () => (await token(ana, 'Envelope')) === 1, 'envelope aparecer')
  ok((await ana.locator('.tt-rooms.is-cover polygon').count()) === 1, 'o quarto deveria seguir coberto')
  const [x, y] = await at(ana, [1080, 580])
  await ana.mouse.move(x, y)
  await ana.mouse.down()
  await ana.mouse.move(...(await at(ana, [1300, 150])), {steps: 8})
  await ana.mouse.up()
  await until(async () => Math.abs(Number((await tokenRow(TOKEN.ana)).y) - 150 / H) < 0.02, 'Ana entrar')
  await shot(ana, '07-ana-porta-aberta')
})

await step(55, 'Porta fecha com Ana dentro: ela fica, enxerga a sala e não sai', async () => {
  const record = await L.rpc('mestre', 'read_tabletop_vision', {p_scene: SCENE})
  const outer = record.walls.find(wall => wall.kind === 'door' && Math.abs(wall.a[1] - 200) < 4 && wall.a[0] > 1150)
  await L.rpc('mestre', 'set_tabletop_door', {p_scene: SCENE, p_door: outer.id, p_open: false})
  await until(
    async () => (await L.rpc('ana', 'read_tabletop_rooms', {p_scene: SCENE})).every(room => room.closed),
    'porta fechar'
  )
  await wait(800)
  ok((await token(ana, 'Envelope')) === 1, 'Ana deixou de ver o envelope de dentro da sala')
  ok((await ana.locator('.tt-rooms.is-cover polygon').count()) === 1, 'só o quarto deveria ficar coberto')
  await shot(ana, '07b-ana-dentro-porta-fechada')
  await master
    .getByText(/fechada · 1 jogador dentro/)
    .first()
    .waitFor()
  await shot(master, '07c-mestre-jogador-dentro')
  const before = await tokenRow(TOKEN.ana)
  const [x, y] = await at(ana, [1300, 150])
  await ana.mouse.move(x, y)
  await ana.mouse.down()
  await ana.mouse.move(...(await at(ana, [1300, 400])), {steps: 8})
  await ana.mouse.up()
  await ana
    .getByText(/Essa sala está fechada/)
    .first()
    .waitFor()
  await wait(400)
  ok(Number((await tokenRow(TOKEN.ana)).y) === Number(before.y), 'Ana saiu com a porta fechada')
  await L.rpc('mestre', 'set_tabletop_door', {p_scene: SCENE, p_door: outer.id, p_open: true})
})

await step(6, 'Lista de salas, Marcar sala pelo clique e Apagar tudo com desfazer', async () => {
  const tab = master.getByRole('button', {name: 'Cena', exact: true})
  if (!(await tab.isVisible()))
    await master.getByRole('button', {name: 'Painel do Mestre', exact: true}).first().click()
  await tab.click()
  await master.getByRole('button', {name: /Desenhar paredes|Editar paredes/}).click()
  await master.locator('.tt-vision-rooms li').nth(1).waitFor()
  ok((await master.locator('.tt-vision-rooms li').count()) === 2, 'lista deveria ter 2 salas')
  await master.getByRole('button', {name: 'Deixar de ser sala'}).first().click()
  await until(async () => (await master.locator('.tt-vision-rooms li').count()) === 1, 'sala sair da lista')
  await master.getByRole('button', {name: 'Deixar de ser sala'}).first().click()
  await until(async () => !(await master.locator('.tt-vision-rooms li').count()), 'lista vazia')
  // Um clique no salão marca o salão e o quarto que abre para ele, cada um como sala.
  await master.getByRole('button', {name: 'Marcar sala', exact: true}).click()
  await click(master, [1300, 120])
  await until(async () => (await master.locator('.tt-vision-rooms li').count()) === 2, 'salão e quarto marcados')
  await master.getByRole('textbox', {name: 'Nome da sala 2'}).fill('Depósito')
  await master.getByRole('textbox', {name: 'Nome da sala 2'}).press('Enter')
  await shot(master, '08-marcar-sala-lista')
  await master.getByRole('button', {name: 'Apagar tudo'}).click()
  await master.locator('.tt-vision-warning').getByRole('button', {name: 'Apagar tudo'}).click()
  await until(async () => (await master.locator('.tt-vision-editor line').count()) === 0, 'paredes sumirem')
  await master.getByRole('button', {name: 'Desfazer'}).click()
  await until(async () => (await master.locator('.tt-vision-rooms li').count()) === 2, 'desfazer trazer de volta')
  await master.getByRole('button', {name: 'Publicar paredes e modo'}).click()
  await until(
    async () => (await L.rpc('mestre', 'read_tabletop_rooms', {p_scene: SCENE})).some(room => room.name === 'Depósito'),
    'nome publicado'
  )
  const theirs = await L.rpc('ana', 'read_tabletop_rooms', {p_scene: SCENE})
  ok(
    theirs.every(room => !('name' in room)),
    'nome vazou para o jogador'
  )
  await master.getByRole('button', {name: 'Fechar editor'}).click()
  await until(async () => (await master.locator('.tt-room-tag').count()) === 2, 'uma etiqueta por sala')
  await shot(master, '09-mestre-salas-dentro')
})

// Hospital com dois quartos soltos no corredor, vizinhos e com porta entre eles.
const seg = (id, a, b, kind = 'wall') => ({id, a, b, kind, secret: false})
const NESTED = [
  seg('n1', [200, 300], [1500, 300]),
  seg('n2', [1500, 300], [1500, 880]),
  seg('n3', [1500, 880], [880, 880]),
  seg('nd', [880, 880], [800, 880], 'door'),
  seg('n4', [800, 880], [200, 880]),
  seg('n5', [200, 880], [200, 300]),
  seg('d1', [400, 400], [1000, 400]),
  seg('d2', [1000, 400], [1000, 600]),
  seg('d3', [1000, 600], [870, 600]),
  seg('ed', [870, 600], [830, 600], 'door'),
  seg('d4', [830, 600], [570, 600]),
  seg('dd', [570, 600], [530, 600], 'door'),
  seg('d5', [530, 600], [400, 600]),
  seg('d6', [400, 600], [400, 400]),
  seg('m1', [700, 400], [700, 480]),
  seg('de', [700, 480], [700, 520], 'door'),
  seg('m2', [700, 520], [700, 600]),
]

await step(
  7,
  'Hospital com quartos soltos: Marcar sala cria os quartos e a porta entre eles não abre para o corredor',
  async () => {
    const record = await L.rpc('mestre', 'read_tabletop_vision', {p_scene: SCENE})
    await L.rpc('mestre', 'publish_tabletop_vision', {
      p_scene: SCENE,
      p_expected: record.revision,
      p_spec: {mode: 'free', width: W, height: H, range: 800, aperture: 60, reach: 400, walls: NESTED, rooms: []},
    })
    await L.admin(db =>
      db.query('update public.tabletop_tokens set x=$2,y=$3 where id=$1', [TOKEN.ana, 1200 / W, 750 / H])
    )
    await master.reload()
    await master.waitForSelector('.tt-token')
    const tab = master.getByRole('button', {name: 'Cena', exact: true})
    if (!(await tab.isVisible()))
      await master.getByRole('button', {name: 'Painel do Mestre', exact: true}).first().click()
    await tab.click()
    await master.getByRole('button', {name: /Desenhar paredes|Editar paredes/}).click()
    await master.getByRole('button', {name: 'Marcar sala', exact: true}).click()
    await click(master, [1200, 750])
    await until(
      async () => (await master.locator('.tt-vision-rooms li').count()) === 3,
      'hospital e dois quartos marcados'
    )
    // Clicar de novo no corredor não repete nada.
    await click(master, [1200, 750])
    await wait(300)
    ok((await master.locator('.tt-vision-rooms li').count()) === 3, 'marcou repetido')
    await master.getByRole('button', {name: 'Publicar paredes e modo'}).click()
    await until(
      async () => (await L.rpc('mestre', 'read_tabletop_rooms', {p_scene: SCENE})).length === 3,
      'três salas publicadas'
    )
    await master.getByRole('button', {name: 'Fechar editor'}).click()
    await L.rpc('mestre', 'set_tabletop_door', {p_scene: SCENE, p_door: 'nd', p_open: true})
    await L.rpc('mestre', 'set_tabletop_door', {p_scene: SCENE, p_door: 'de', p_open: true})
    const list = await L.rpc('mestre', 'read_tabletop_rooms', {p_scene: SCENE})
    ok(
      list.filter(room => room.closed).length === 2,
      'os dois quartos deveriam seguir fechados: ' + JSON.stringify(list.map(r => r.closed))
    )
    await until(async () => (await master.locator('.tt-room-tag').count()) === 3, 'uma etiqueta por sala')
    await until(
      async () => (await master.locator('.tt-room-tag.is-closed').count()) === 2,
      'quartos fechados no mestre'
    )
    await shot(master, '10-mestre-hospital')
    // Ana no corredor: os dois quartos cobertos, sem linhas; não entra.
    await ana.reload()
    await ana.waitForSelector('.tt-token')
    await until(
      async () => (await ana.locator('.tt-rooms.is-cover polygon').count()) === 2,
      'Ana com dois quartos cobertos'
    )
    ok((await ana.locator('.tt-rooms.is-cover line').count()) === 0, 'tracinhos de porta para o jogador')
    await shot(ana, '11-ana-hospital')
    let refused = false
    try {
      await L.rpc('ana', 'move_tabletop_token', {
        p_token: TOKEN.ana,
        p_x: 550 / W,
        p_y: 500 / H,
        p_revision: (
          await L.admin(
            async db => (await db.query('select revision from public.tabletop_tokens where id=$1', [TOKEN.ana])).rows[0]
          )
        ).revision,
        p_command: crypto.randomUUID(),
      })
    } catch {
      refused = true
    }
    ok(refused, 'Ana entrou no quarto fechado')
  }
)

await step(8, 'Livre: Ana na calçada vê só a porta da entrada e pede para abrir', async () => {
  await L.rpc('mestre', 'set_tabletop_door', {p_scene: SCENE, p_door: 'nd', p_open: false})
  await L.admin(db =>
    db.query('update public.tabletop_tokens set x=$2,y=$3 where id=$1', [TOKEN.ana, 840 / W, 895 / H])
  )
  await ana.reload()
  await ana.waitForSelector('.tt-token')
  await until(async () => (await ana.locator('.tt-rooms.is-cover polygon').count()) === 1, 'hospital coberto')
  await until(async () => (await ana.locator('.tt-vision-door').count()) === 1, 'só a porta da entrada')
  await shot(ana, '12-ana-porta-entrada')
  await ana.locator('.tt-vision-door').first().click()
  await until(
    async () =>
      ((await L.rpc('mestre', 'read_tabletop_vision', {p_scene: SCENE})).requests ?? []).some(
        item => item.door === 'nd'
      ),
    'pedido chegar ao mestre'
  )
})

// O vídeo de 26/12: Sala desenhada por cima de paredes que já existem, e um mapa antigo com paredes
// repetidas cobrindo a porta.
const HOTEL = [
  seg('t', [200, 300], [1400, 300]),
  seg('r', [1400, 300], [1400, 800]),
  seg('b1', [1400, 800], [540, 800]),
  seg('hp', [540, 800], [460, 800], 'door'),
  seg('b2', [460, 800], [200, 800]),
  seg('l', [200, 800], [200, 300]),
  seg('m', [800, 300], [800, 800]),
]
const doorCovered = walls =>
  walls.some(
    wall =>
      wall.kind === 'wall' &&
      Math.abs(wall.a[1] - 800) < 10 &&
      Math.abs(wall.b[1] - 800) < 10 &&
      Math.min(wall.a[0], wall.b[0]) < 539 &&
      Math.max(wall.a[0], wall.b[0]) > 461
  )
const openEditor = async () => {
  const tab = master.getByRole('button', {name: 'Cena', exact: true})
  if (!(await tab.isVisible()))
    await master.getByRole('button', {name: 'Painel do Mestre', exact: true}).first().click()
  await tab.click()
  await master.getByRole('button', {name: /Desenhar paredes|Editar paredes/}).click()
}
const republish = async (walls, rooms = []) => {
  const record = await L.rpc('mestre', 'read_tabletop_vision', {p_scene: SCENE})
  await L.rpc('mestre', 'publish_tabletop_vision', {
    p_scene: SCENE,
    p_expected: record.revision,
    p_spec: {mode: 'free', width: W, height: H, range: 800, aperture: 60, reach: 400, walls, rooms},
  })
  await master.reload()
  await master.waitForSelector('.tt-token')
}

await step(9, 'Sala por cima de paredes prontas: reaproveita as paredes e a porta fica na borda', async () => {
  await republish(HOTEL)
  await openEditor()
  await master.getByRole('button', {name: 'Sala', exact: true}).click()
  await click(master, [206, 294])
  await click(master, [806, 806])
  await until(async () => (await master.locator('.tt-vision-rooms li').count()) === 1, 'sala criada')
  ok(!(await master.locator('.tt-vision-rooms li').first().innerText()).includes('sem porta'), 'sala ficou sem porta')
  await shot(master, '13-sala-sobre-paredes')
  await master.getByRole('button', {name: 'Publicar paredes e modo'}).click()
  await until(
    async () => (await L.rpc('mestre', 'read_tabletop_rooms', {p_scene: SCENE})).length === 1,
    'sala publicada'
  )
  const record = await L.rpc('mestre', 'read_tabletop_vision', {p_scene: SCENE})
  ok(record.walls.length === HOTEL.length, 'criou paredes repetidas: ' + record.walls.length)
  ok(!doorCovered(record.walls), 'porta coberta')
  await master.getByRole('button', {name: 'Fechar editor'}).click()
})

await step(10, 'Mapa antigo com paredes repetidas: o editor arruma ao abrir e a sala ganha a porta', async () => {
  const messy = [
    ...HOTEL,
    seg('d1', [200, 304], [800, 304]),
    seg('d2', [800, 304], [796, 796]),
    seg('d3', [796, 796], [200, 796]),
    seg('d4', [200, 796], [200, 304]),
  ]
  // A sala do jeito antigo ficava sem porta e o servidor recusava; publica só as paredes.
  await republish(messy)
  await openEditor()
  await until(async () => (await master.getByText(/Arrumei paredes repetidas/).count()) > 0, 'aviso de arrumação')
  await master.getByRole('button', {name: 'Marcar sala', exact: true}).click()
  await click(master, [500, 500])
  await until(async () => (await master.locator('.tt-vision-rooms li').count()) === 1, 'sala marcada')
  await master.getByRole('button', {name: 'Publicar paredes e modo'}).click()
  await until(
    async () => (await L.rpc('mestre', 'read_tabletop_rooms', {p_scene: SCENE})).length >= 1,
    'sala publicada'
  )
  const record = await L.rpc('mestre', 'read_tabletop_vision', {p_scene: SCENE})
  ok(!doorCovered(record.walls), 'porta continuou coberta')
  await shot(master, '14-mapa-arrumado')
  await master.getByRole('button', {name: 'Fechar editor'}).click()
})

const noise = /ERR_|WebSocket|Failed to fetch|status of (4|5)/
const errors = L.errors.filter(text => !noise.test(text))
await writeFile(join(out, 'resultado.json'), JSON.stringify({results, errors}, null, 2))
console.log('Erros de página:', errors)
console.log(`${results.filter(item => item.ok).length}/${results.length} etapas`)
await L.stop()
process.exit(results.every(item => item.ok) && !errors.length ? 0 : 1)
