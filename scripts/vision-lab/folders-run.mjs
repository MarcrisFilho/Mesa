// Toda pasta começa fechada, na bancada local (127.0.0.1).
//   node scripts/vision-lab/folders-run.mjs [pasta das capturas]
import {mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import {CASE, SCENE_B, openLab, uid} from './lab.mjs'
import {emptySheet} from '../../src/domain/character-sheet.js'
import {blankCreature} from '../../src/domain/rules/creature-sheet.js'

const out = process.argv[2]
if (out) await mkdir(out, {recursive: true})
const L = await openLab()
let failed = 0
const ok = (value, text) => {
  if (!value) failed++
  console.log((value ? '✔ ' : '✖ ') + text)
}
const shot = async (page, name) => out && (await page.screenshot({path: join(out, name + '.png')}))
try {
  await L.admin(async db => {
    await db.exec('set session_replication_role=replica')
    for (const [n, parent, name] of [
      [960, null, 'Cidade'],
      [961, 960, 'Hospital'],
    ])
      await db.query('insert into public.tabletop_scene_folders(id,campaign_id,parent_id,name) values($1,$2,$3,$4)', [
        uid(n),
        CASE,
        parent && uid(parent),
        name,
      ])
    await db.query('update public.tabletop_scenes set folder_id=$1 where id=$2', [uid(961), SCENE_B])
    for (const [n, kind, name, folder, folderKind] of [
      [901, 'creature', 'Zumbi', 970, 'creature'],
      [904, 'npc', 'Delegada Rute', 971, 'full'],
    ]) {
      const sheet = kind === 'npc' ? emptySheet() : {modules: {creature_v1: {...blankCreature(), name}}}
      await db.query(
        'insert into public.campaign_characters(id,campaign_id,kind,name,sheet_data) values($1,$2,$3,$4,$5)',
        [uid(n), CASE, kind, name, sheet]
      )
      await db.query('insert into public.campaign_npc_folders(id,campaign_id,kind,name) values($1,$2,$3,$4)', [
        uid(folder),
        CASE,
        folderKind,
        'Pasta de ' + name,
      ])
      await db.query(
        'insert into public.campaign_npc_folder_items(campaign_id,folder_id,campaign_character_id) values($1,$2,$3)',
        [CASE, uid(folder), uid(n)]
      )
    }
    await db.exec('set session_replication_role=origin')
  })
  const page = await L.enter('mestre')
  page.setDefaultTimeout(8000)

  // Tabletop, aba Cenas do Painel do Mestre.
  const panel = page.locator('#tt-master-window'),
    toggle = (scope, name) => scope.locator('.tt-folder-toggle', {hasText: name})
  await page.locator('.tt-token').first().waitFor()
  await page.keyboard.press('3')
  await toggle(panel, 'Cidade').waitFor()
  ok((await panel.locator('.tt-scene-card').count()) === 1, 'Tabletop: só a cena solta aparece')
  await shot(page, '1-painel-cenas')
  await toggle(panel, 'Cidade').click()
  ok((await toggle(panel, 'Hospital').getAttribute('aria-expanded')) === 'false', 'Tabletop: subpasta também fechada')
  await toggle(panel, 'Hospital').click()
  ok((await panel.locator('.tt-scene-card').count()) === 2, 'Tabletop: abrir mostra a cena')
  await page.keyboard.press('1')
  await page.keyboard.press('3')
  await toggle(panel, 'Cidade').waitFor()
  ok((await toggle(panel, 'Hospital').count()) === 0, 'Tabletop: ao voltar, a pasta está fechada')
  await panel.getByRole('button', {name: 'Nova subpasta em Cidade'}).click()
  await panel.getByLabel('Nome da subpasta em Cidade').waitFor()
  ok(true, 'Tabletop: criar subpasta abre a pasta')

  // Central do Mestre, aba Cenas.
  await page.goto(`${L.url}/campanhas/${CASE}?aba=cenas`)
  const board = page.locator('.sd-board'),
    tree = page.locator('.sd-tree')
  await board.locator('.sd-card').first().waitFor()
  ok((await board.locator('.sd-card').count()) === 1, 'Central: só a cena solta aparece')
  ok((await board.locator('.sd-folder-tile').count()) === 1, 'Central: a pasta principal aparece fechada')
  ok(/1 cenas?$/.test(await board.locator('.sd-folder-tile').innerText()), 'Central: a pasta conta a cena da subpasta')
  ok((await tree.getByText('Hospital').count()) === 0, 'Central: subpasta escondida na lateral')
  await shot(page, '2-central-cenas')
  await page.getByLabel('Buscar cena').fill('o')
  ok((await board.locator('.sd-folder-tile').count()) === 0, 'Central: a busca olha dentro das pastas')
  await page.getByLabel('Buscar cena').fill('')
  await board.locator('.sd-folder-tile').click()
  await tree.getByText('Hospital').click()
  ok((await board.locator('.sd-card').count()) === 1, 'Central: abrir a subpasta mostra a cena')
  await board.locator('.sd-card-hit').click()
  await page.getByRole('tab', {name: /Personagens/}).click()
  await page.locator('.sd-cast-folder').first().waitFor()
  ok(
    (await page.locator('.sd-cast-folder:not([open])').count()) === 2,
    'Janela da cena: pastas de NPC e criatura fechadas'
  )
  await shot(page, '3-janela-da-cena')

  // Central do Mestre, NPCs e criaturas.
  for (const [slug, name] of [
    ['personagens', 'Delegada Rute'],
    ['criaturas', 'Zumbi'],
  ]) {
    await page.goto(`${L.url}/campanhas/${CASE}?aba=${slug}`)
    const tab = toggle(page, 'Pasta de ' + name)
    await tab.waitFor()
    ok((await page.locator('.npc-drag').count()) === 0, slug + ': pasta fechada')
    await shot(page, '4-' + slug)
    await tab.click()
    ok((await page.locator('.npc-drag').count()) === 1, slug + ': abrir mostra a ficha')
  }
  const errors = L.errors.filter(text => !text.includes('campaign-deletion'))
  ok(!errors.length, 'nenhum erro no console')
} catch (error) {
  failed++
  console.log('✖ ' + error.message)
} finally {
  if (L.errors.length) console.log('erros:', L.errors.slice(0, 5))
  await L.stop()
  process.exit(failed ? 1 : 0)
}
