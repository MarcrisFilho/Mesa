// Montagem do combate e pastas de criaturas, na bancada local (127.0.0.1).
//   node scripts/vision-lab/combat-mount-run.mjs [pasta-de-saída]
import {mkdir} from 'node:fs/promises'
import {join, resolve} from 'node:path'
import {CASE, PEOPLE, openLab} from './lab.mjs'
import {emptySheet} from '../../src/domain/character-sheet.js'

const out = resolve(process.argv[2] ?? 'combat-mount-out')
await mkdir(out, {recursive: true})
const L = await openLab()
const wait = ms => new Promise(done => setTimeout(done, ms))
let failed = 0
const check = (name, ok, detail = '') => {
  if (!ok) failed++
  console.log((ok ? '✓ ' : '✗ ') + name, ok ? '' : detail)
}
const query = (sql, args = []) => L.asUser(PEOPLE.mestre.id, async tx => (await tx.query(sql, args)).rows)
// Arrasto com o mouse de verdade, para o navegador disparar os eventos nativos.
// `to` pode ser uma função: o alvo que só aparece depois que o arrasto começa.
async function dragTo(page, from, to) {
  await from.scrollIntoViewIfNeeded()
  const a = await from.boundingBox()
  await page.mouse.move(a.x + Math.min(90, a.width / 2), a.y + 10)
  await page.mouse.down()
  await page.mouse.move(a.x + 120, a.y + 20, {steps: 4})
  await wait(100)
  const b = await (typeof to === 'function' ? to() : to).boundingBox({timeout: 5000})
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, {steps: 8})
  return async () => {
    await page.mouse.up()
    await wait(250)
  }
}
try {
  await L.admin(async db => {
    const add = async (kind, name) =>
      (
        await db.query(
          'insert into public.campaign_characters(campaign_id,kind,name,sheet_data) values($1,$2,$3,$4) returning id',
          [CASE, kind, name, kind === 'npc' ? emptySheet() : {}]
        )
      ).rows[0].id
    for (const name of ['Zumbi de Sangue', 'Aranha do Lodo', 'A Estaladora', 'O Condutor', 'O Consumido', 'Existido'])
      await add('creature', name)
    for (let n = 1; n <= 30; n++) await add('creature', 'Rato ' + String(n).padStart(2, '0'))
    const boss = await add('npc', 'Bala'),
      folder = (
        await db.query(
          "insert into public.campaign_npc_folders(campaign_id,name,kind) values($1,'Gangue do Bala','full') returning id",
          [CASE]
        )
      ).rows[0].id
    await db.query(
      'insert into public.campaign_npc_folder_items(campaign_id,folder_id,campaign_character_id) values($1,$2,$3)',
      [CASE, folder, boss]
    )
    await add('npc', 'Delegada Rute')
  })
  const page = await L.enter('mestre')
  page.setDefaultTimeout(8000)
  await page.goto(`${L.url}/campanhas/${CASE}?aba=criaturas`)
  await page.waitForSelector('.cr-card', {timeout: 30_000})

  // 1. Pastas na aba Criaturas
  const newFolder = async name => {
    await page.getByRole('button', {name: 'Nova pasta'}).click()
    await page.getByLabel('Nome da nova pasta').fill(name)
    await page.keyboard.press('Enter')
    await page.getByRole('region', {name: 'Pasta ' + name}).waitFor()
  }
  await newFolder('Sangue')
  await newFolder('Lodo')
  const card = name => page.locator('.npc-drag').filter({has: page.getByRole('heading', {name, exact: true})})
  const chip = name => page.locator('.npc-drop-strip b', {hasText: name})
  const drop = await dragTo(page, card('Rato 30'), () => chip('Sangue'))
  await page.screenshot({path: join(out, '1b-arrastando-criatura.png')})
  await drop()
  await page.getByLabel('Pasta de A Estaladora').selectOption({label: 'Sangue'})
  await wait(300)
  await page.getByLabel('Pasta de Zumbi de Sangue').selectOption({label: 'Sangue'})
  await wait(300)
  await page.getByLabel('Pasta de Aranha do Lodo').selectOption({label: 'Lodo'})
  await wait(300)
  const stored = await query(
    `select f.name folder,c.name from public.campaign_npc_folder_items i join public.campaign_npc_folders f on f.id=i.folder_id
     join public.campaign_characters c on c.id=i.campaign_character_id where f.kind='creature' order by 1,2`
  )
  check(
    'criaturas guardadas nas pastas (arrasto e seletor)',
    stored.map(row => row.folder + '/' + row.name).join() ===
      'Lodo/Aranha do Lodo,Sangue/A Estaladora,Sangue/Rato 30,Sangue/Zumbi de Sangue',
    JSON.stringify(stored)
  )
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.screenshot({path: join(out, '1-criaturas.png')})

  // 2. Montar o combate no Painel do Mestre do Tabletop
  await page.goto(`${L.url}/campanhas/${CASE}/tabletop?aba=combate`)
  await page.waitForSelector('.tt-world', {timeout: 30_000})
  await wait(1200)
  if (!(await page.locator('.encounter-planner').count()))
    await page
      .getByRole('button', {name: /preparar|planejar|montar|novo combate/i})
      .first()
      .click()
  await page.getByRole('button', {name: 'Novo combate'}).click()
  await page.getByLabel('Título do combate').fill('Emboscada')
  await page.getByRole('button', {name: 'Continuar'}).click()
  await page.getByLabel('Nome da equipe 1').fill('Ordem')
  await page.getByLabel('Nome da equipe 2').fill('Monstros')
  await page.getByRole('button', {name: 'Continuar'}).click()
  await page.waitForSelector('.encounter-folder-tab')
  await page.screenshot({path: join(out, '2-montar.png')})
  const teams = page.locator('.encounter-compose-team'),
    row = name => page.locator('.encounter-catalog-list li').filter({has: page.getByText(name, {exact: true})}),
    target = n => page.locator('.encounter-targets button').nth(n),
    names = n => teams.nth(n).locator('.encounter-compose-member strong').allInnerTexts()
  check('pasta fechada não mostra as fichas', !(await row('A Estaladora').count()))
  const filters = page.getByRole('group', {name: 'Tipo de participante'})
  await filters.getByRole('button', {name: 'Criaturas'}).click()
  await page.locator('.encounter-folder-tab', {hasText: 'Sangue'}).click()
  const release = await dragTo(page, row('A Estaladora'), target(1))
  await page.screenshot({path: join(out, '3-arrastando.png')})
  await release()
  await (
    await dragTo(page, row('A Estaladora'), target(1))
  )()
  check(
    'mesma criatura duas vezes vira #1 e #2',
    (await names(1)).join() === 'A Estaladora #1,A Estaladora #2',
    await names(1)
  )
  await filters.getByRole('button', {name: 'NPCs com ficha'}).click()
  await page.locator('.encounter-folder-tab', {hasText: 'Gangue do Bala'}).click()
  await (
    await dragTo(page, row('Bala'), target(0))
  )()
  await (
    await dragTo(page, row('Bala'), target(1))
  )()
  check('NPC entra uma vez só', (await names(0)).join() === 'Bala' && (await names(1)).length === 2)
  await filters.getByRole('button', {name: 'Personagens dos jogadores'}).click()
  await row('Ana').getByRole('button').click()
  check('+ usa a equipe selecionada', (await names(0)).join() === 'Bala,Ana', await names(0))
  await (
    await dragTo(page, teams.nth(0).locator('li').first(), teams.nth(1).locator('.encounter-compose-heading'))
  )()
  check('arrastar troca de equipe', (await names(0)).join() === 'Ana' && (await names(1)).includes('Bala'))
  await filters.getByRole('button', {name: 'Todos'}).click()
  await page.getByLabel('Buscar participante por nome').fill('zumbi')
  await page.keyboard.press('Enter')
  check('busca acha dentro da pasta e mostra o caminho', (await row('Zumbi de Sangue').innerText()).includes('Sangue'))
  check('Enter na busca não salva', await page.locator('.encounter-mount').count())
  await page.getByLabel('Buscar participante por nome').fill('')
  await page.screenshot({path: join(out, '4-montado.png')})
  for (const [width, height] of [
    [1100, 760],
    [360, 760],
  ]) {
    await page.setViewportSize({width, height})
    await wait(400)
    const overflow = await page.locator('.encounter-mount').evaluate(el => el.scrollWidth - el.clientWidth)
    check('sem corte lateral em ' + width + ' px', overflow <= 1, overflow)
    await page.locator('.encounter-compose').scrollIntoViewIfNeeded()
    await page.screenshot({path: join(out, '5-' + width + '.png')})
  }
  await page.setViewportSize({width: 1440, height: 900})
  await page.getByRole('button', {name: 'Criar combate'}).click()
  await wait(1000)
  const [saved] = await query(
    'select count(*)::int n from public.encounter_participants p join public.campaign_encounters e on e.id=p.encounter_id where e.title=$1',
    ['Emboscada']
  )
  check('combate salvo com os 4 participantes', saved.n === 4, JSON.stringify(saved))
  // 3. Tela larga na Central: equipes e fichas lado a lado
  await page.setViewportSize({width: 1920, height: 950})
  await page.goto(`${L.url}/campanhas/${CASE}?aba=combate`)
  await page.getByRole('button', {name: 'Editar Emboscada'}).click()
  await page.getByRole('button', {name: 'Continuar'}).click()
  await page.getByRole('button', {name: 'Continuar'}).click()
  await page.waitForSelector('.encounter-folder-tab')
  await page.locator('.encounter-folder-tab', {hasText: 'Sangue'}).click()
  const left = await page.locator('.encounter-compose').boundingBox(),
    right = await page.locator('.encounter-catalog').boundingBox()
  check('lado a lado na tela larga', right.x >= left.x + left.width, JSON.stringify([left, right]))
  await page.screenshot({path: join(out, '6-largo.png')})
  // A bancada não tem Edge Functions: a consulta de exclusão da Central responde 404.
  const errors = L.errors.filter(text => !text.includes('/functions/v1/'))
  check('sem erros no navegador', !errors.length, errors.join('\n'))
} finally {
  await L.stop()
}
process.exitCode = failed ? 1 : 0
