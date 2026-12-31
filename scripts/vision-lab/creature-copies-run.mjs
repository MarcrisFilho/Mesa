// Pastas ao adicionar e a mesma criatura várias vezes na mesa, na bancada local (127.0.0.1).
//   node scripts/vision-lab/creature-copies-run.mjs [pasta-de-saída]
import {mkdir} from 'node:fs/promises'
import {join, resolve} from 'node:path'
import {emptySheet} from '../../src/domain/character-sheet.js'
import {blankCreature} from '../../src/domain/rules/creature-sheet.js'
import {CASE, PEOPLE, openLab, uid} from './lab.mjs'

const out = resolve(process.argv[2] ?? 'creature-copies-out')
await mkdir(out, {recursive: true})
const L = await openLab()
let failed = 0,
  page
const ok = (value, text) => {
  if (!value) throw new Error(text)
}
const step = async (name, work) => {
  try {
    await work()
    console.log('✔ ' + name)
  } catch (error) {
    failed++
    console.log('✖ ' + name + ': ' + error.message.split('\n').slice(0, 3).join(' '))
    await page?.screenshot({path: join(out, `falha-${failed}.png`)}).catch(() => {})
  }
}
const until = async (check, text) => {
  for (let n = 0; n < 150; n++) {
    if (await check()) return
    await new Promise(done => setTimeout(done, 40))
  }
  throw new Error('Tempo esgotado: ' + text)
}
await L.admin(async db => {
  for (const [n, name, kind] of [
    [901, 'Zumbi de Sangue', 'creature'],
    [902, 'Aranha do Lodo', 'creature'],
    [903, 'O Condutor', 'creature'],
    [904, 'Helena Duarte', 'npc'],
  ]) {
    const sheet =
      kind === 'npc' ? emptySheet() : {modules: {creature_v1: {...blankCreature(), name, hp: {current: 45, max: 45}}}}
    await db.query(
      'insert into public.campaign_characters(id,campaign_id,kind,name,sheet_data) values($1,$2,$3,$4,$5)',
      [uid(n), CASE, kind, name, sheet]
    )
  }
  for (const [n, parent, kind, name] of [
    [950, null, 'creature', 'Sangue'],
    [951, 950, 'creature', 'Zumbis'],
    [952, null, 'creature', 'Vazia'],
    [953, null, 'full', 'Hospital'],
  ])
    await db.query(
      'insert into public.campaign_npc_folders(id,campaign_id,parent_id,kind,name) values($1,$2,$3,$4,$5)',
      [uid(n), CASE, parent && uid(parent), kind, name]
    )
  for (const [folder, sheet] of [
    [951, 901],
    [950, 902],
    [953, 904],
  ])
    await db.query(
      'insert into public.campaign_npc_folder_items(campaign_id,folder_id,campaign_character_id) values($1,$2,$3)',
      [CASE, uid(folder), uid(sheet)]
    )
})
// O zumbi tem imagem de token própria; a cópia precisa mostrar a mesma.
await (async () => {
  const artist = await L.browser.newPage()
  const data = await artist.evaluate(() => {
    const canvas = Object.assign(document.createElement('canvas'), {width: 128, height: 128})
    const c = canvas.getContext('2d')
    c.fillStyle = '#8e2b2b'
    c.arc(64, 64, 60, 0, 7)
    c.fill()
    return canvas.toDataURL('image/webp', 0.9).split(',')[1]
  })
  await artist.close()
  const bytes = Buffer.from(data, 'base64')
  return L.asUser(PEOPLE.mestre.id, async tx => {
    const {id, object_path: path} = (
      await tx.query(
        "insert into public.media_assets(campaign_character_id,slot,mime_type,byte_size,visibility) values($1,'token','image/webp',$2,'private') returning id,object_path",
        [uid(901), bytes.length]
      )
    ).rows[0]
    await tx.query("insert into storage.objects(bucket_id,name) values('mesa-images',$1)", [path])
    L.files.set(path, bytes)
    await tx.query(
      `update public.campaign_characters set sheet_data=jsonb_set(jsonb_set(sheet_data,'{modules,creature_v1,tokenId}',to_jsonb($2::text)),
       '{modules,token_state_v1}',jsonb_build_object('normal_asset_id',$2::text)) where id=$1`,
      [uid(901), id]
    )
  })
})()
const many = (sql, values) => L.admin(async db => (await db.query(sql, values)).rows)
const zombies = () =>
  many(
    `select c.id,c.name,c.sheet_data#>>'{modules,creature_v1,hp,current}' hp,t.id token,t.x,t.image_asset_id image,i.folder_id folder
     from public.campaign_characters c left join public.tabletop_tokens t on t.campaign_character_id=c.id
     left join public.campaign_npc_folder_items i on i.campaign_character_id=c.id
     where c.name like 'Zumbi%' order by length(c.name),c.name`
  )
const spot = async (x, y) => {
  const box = await page.locator('.tt-world').boundingBox()
  return [box.x + box.width * x, box.y + box.height * y]
}
const carry = async (source, [x, y]) => {
  await source.scrollIntoViewIfNeeded()
  const box = await source.boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move((box.x + x) / 2, (box.y + y) / 2, {steps: 5})
  await page.mouse.move(x, y, {steps: 5})
  await page.mouse.up()
}
const master = () => page.locator('.tt-master-roster')
const folder = (scope, name) => scope.getByRole('region', {name: 'Pasta ' + name, exact: true})
const tab = (scope, name) => folder(scope, name).locator('> button')
const zombieCard = () => master().locator('.tt-master-card', {hasText: 'Zumbi de Sangue'})
const board = () => page.locator('.encounter-track-window')
const boardCard = name =>
  board()
    .locator('.encounter-card')
    .filter({has: page.getByText(name, {exact: true})})

page = await L.enter('mestre')
page.setDefaultTimeout(6000)
await step('A lista de adicionar mostra as pastas da Central, sem pasta vazia', async () => {
  await page.getByRole('button', {name: 'Painel do Mestre', exact: true}).click()
  await master().getByRole('button', {name: 'Adicionar', exact: true}).click()
  await tab(master(), 'Sangue').waitFor()
  ok((await folder(master(), 'Vazia').count()) === 0, 'pasta vazia apareceu')
  ok((await folder(master(), 'Hospital').count()) === 1, 'pasta de NPC')
  ok((await zombieCard().count()) === 0, 'pasta começou aberta')
  ok((await master().locator('.tt-master-card', {hasText: 'O Condutor'}).count()) === 1, 'criatura solta')
  await page.screenshot({path: join(out, '1-pastas.png')})
  await tab(master(), 'Sangue').click()
  await tab(master(), 'Zumbis').click()
  await zombieCard().waitFor()
})
await step('A mesma criatura entra três vezes, soltando sem esperar', async () => {
  for (const x of [0.15, 0.25, 0.35]) await carry(zombieCard(), await spot(x, 0.7))
  await until(async () => (await zombies()).filter(row => row.token).length === 3, 'três tokens')
  const rows = await zombies()
  ok(rows.map(row => row.name).join() === 'Zumbi de Sangue,Zumbi de Sangue 2,Zumbi de Sangue 3', JSON.stringify(rows))
  ok(
    rows.every((row, n) => Math.abs(row.x - [0.15, 0.25, 0.35][n]) < 0.01),
    'lugar'
  )
  ok(rows[1].image && rows[1].image === rows[2].image, 'imagem: ' + rows.map(row => row.image).join())
  await until(async () => (await zombies()).every(row => row.folder === uid(951)), 'cópias na pasta da original')
  await zombieCard().getByText('3 na mesa').waitFor()
  ok((await zombieCard().count()) === 1, 'as cópias encheram a lista')
  await until(
    async () =>
      (await page.locator('.tt-token[data-token] img').evaluateAll(all => all.filter(i => i.naturalWidth).length)) >= 3,
    'imagem nas cópias'
  )
  await page.screenshot({path: join(out, '2-tres-zumbis.png')})
  await page.getByRole('button', {name: 'Fechar Painel do Mestre'}).click()
})
await step('Cada uma tem a própria vida no painel de combate', async () => {
  await page.locator('.tt-battle-launch').click()
  for (const [name, amount] of [
    ['Zumbi de Sangue', 45],
    ['Zumbi de Sangue 2', 45],
    ['Zumbi de Sangue 3', 7],
  ]) {
    const field = boardCard(name).locator('.health-control input')
    await field.fill(String(amount))
    await field.press('Enter')
  }
  await until(async () => (await zombies()).map(row => row.hp).join() === '0,0,38', 'vidas separadas')
  await page.waitForTimeout(400)
  await page.screenshot({path: join(out, '3-vidas.png')})
})
await step('Com a primeira caída, a próxima chega inteira e de pé', async () => {
  await board().getByText('Colocar na mesa').click()
  const item = board().locator('.board-tray li', {hasText: 'Zumbi de Sangue'})
  // Cada lista começa fechada, mesmo com a pasta aberta na outra.
  await tab(board(), 'Sangue').click()
  await tab(board(), 'Zumbis').click()
  await item.getByText('3 na mesa').waitFor()
  await page.screenshot({path: join(out, '4-lista-do-combate.png')})
  await carry(item, await spot(0.45, 0.7))
  await until(async () => (await zombies()).length === 4 && (await zombies())[3].token, 'quarto zumbi')
  ok((await zombies())[3].hp === '45', 'chegou ferido')
  const [state] = await many('select visual_state from public.tabletop_tokens where id=$1', [
    (await zombies())[3].token,
  ])
  ok(state.visual_state === 'normal', 'chegou caído')
})
await step('Apagar uma cópia e pôr outra reaproveita a ficha, com a vida cheia', async () => {
  const before = await zombies()
  await page.locator(`[data-token="${before[1].token}"] .tt-token-hit`).click()
  await page.keyboard.press('Delete')
  await until(async () => !(await zombies())[1].token, 'token apagado')
  await carry(board().locator('.board-tray li', {hasText: 'Zumbi de Sangue'}), await spot(0.3, 0.8))
  await until(async () => (await zombies())[1].token, 'cópia de volta')
  const after = await zombies()
  ok(after.length === 4, 'criou ficha a mais')
  ok(after[1].id === before[1].id && after[1].hp === '45', JSON.stringify(after[1]))
  const amount = boardCard('Zumbi de Sangue 2').locator('.health-control input')
  await until(
    async () => (await boardCard('Zumbi de Sangue 2').locator('[data-resource=pv] b').innerText()) === '45',
    'vida na tela'
  )
  await amount.fill('5')
  await amount.press('Enter')
  await until(async () => (await zombies())[1].hp === '40', 'dano depois de voltar')
})
await step('NPC continua entrando uma vez só', async () => {
  await tab(board(), 'Hospital').click()
  await carry(board().locator('.board-tray li', {hasText: 'Helena'}), await spot(0.55, 0.7))
  await boardCard('Helena Duarte').waitFor()
  ok((await board().locator('.board-tray li', {hasText: 'Helena'}).count()) === 0, 'NPC repetido')
})
await step('Celular: pastas e vários zumbis cabem na tela', async () => {
  page = await L.enter('mestre2', {viewport: {width: 360, height: 740}, hasTouch: true, isMobile: true})
  page.setDefaultTimeout(6000)
  await page.getByRole('button', {name: 'Painel do Mestre', exact: true}).tap()
  await master().getByRole('button', {name: 'Adicionar', exact: true}).tap()
  await tab(master(), 'Sangue').tap()
  await tab(master(), 'Zumbis').tap()
  await zombieCard().getByText('4 na mesa').waitFor()
  await page.screenshot({path: join(out, '5-celular.png')})
  ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'rolagem lateral')
})
const errors = L.errors.filter(text => !/WebSocket|ERR_/.test(text))
if (errors.length) console.log('Erros no console:\n' + [...new Set(errors)].join('\n').slice(0, 1500))
await L.stop()
process.exit(failed ? 1 : 0)
