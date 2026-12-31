// Painel do Mestre e busca rápida, na bancada local (127.0.0.1).
//   node scripts/vision-lab/master-panel-run.mjs [pasta das capturas]
import {mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import {CASE, SCENE, SCENE_B, openLab, uid} from './lab.mjs'
import {emptySheet} from '../../src/domain/character-sheet.js'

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
    const add = (n, kind, name) =>
      db.query('insert into public.campaign_characters(id,campaign_id,kind,name,sheet_data) values($1,$2,$3,$4,$5)', [
        uid(n),
        CASE,
        kind,
        name,
        kind === 'npc' ? emptySheet() : {},
      ])
    await add(301, 'creature', 'Zumbi de Sangue')
    await add(302, 'creature', 'Existido')
    await add(303, 'npc', 'Delegada Rute')
    await db.query(
      "insert into public.tabletop_tokens(id,scene_id,campaign_character_id,display_name,name_visible,x,y) values($1,$2,$3,'Zumbi de Sangue',true,.3,.6)",
      [uid(401), SCENE, uid(301)]
    )
    await db.exec('set session_replication_role=origin')
  })
  const page = await L.enter('mestre')
  page.setDefaultTimeout(8000)
  const panel = page.locator('#tt-master-window'),
    current = () => panel.locator('.tt-master-nav [aria-current]').innerText()
  const finder = page.locator('.tt-finder'),
    search = async text => {
      await page.keyboard.press('Control+k')
      await finder.locator('input').fill(text)
    }
  await page.locator('.tt-token').first().waitFor()

  // Teclas 1 a 5: abre na aba; a mesma tecla fecha.
  await page.keyboard.press('1')
  await panel.waitFor()
  ok((await current()).trim() === 'Personagens', 'tecla 1 abre Personagens')
  ok((await panel.boundingBox()).width <= 490, 'painel estreito: sobra mapa')
  await panel.getByText('Zumbi de Sangue').waitFor()
  await shot(page, '1-personagens')
  await page.keyboard.press('4')
  ok((await current()).trim() === 'Mapa', 'tecla 4 troca para Mapa')
  await panel.locator('.tt-vision-panel').waitFor()
  await panel.getByLabel(/Anotações do mestre sobre/).waitFor()
  await shot(page, '2-mapa')
  await page.keyboard.press('3')
  await panel.locator('.tt-scene-card').first().waitFor()
  await shot(page, '3-cenas')
  await page.keyboard.press('2')
  await panel.locator('.tt-encounter-sidebar').waitFor()
  await shot(page, '4-combate')
  await page.keyboard.press('2')
  await panel.waitFor({state: 'detached'})
  ok(true, 'a mesma tecla fecha o painel')

  // Equipe: um clique leva aos controles do personagem.
  await page.getByRole('button', {name: 'Controlar Ana'}).click()
  await panel.getByRole('heading', {name: 'Ana', level: 3}).waitFor()
  await panel.getByRole('button', {name: 'Diminuir 1 PV'}).waitFor()
  await shot(page, '5-ana')
  ok(true, 'clicar na equipe abre PV, PE e SAN')
  await panel.getByRole('button', {name: 'Voltar à lista'}).click()
  await panel.getByRole('button', {name: 'Abrir ficha de Zumbi de Sangue'}).waitFor()

  // Busca rápida
  await search('')
  await finder.getByRole('option', {name: /Ocultar áreas/}).waitFor()
  await shot(page, '6-busca-vazia')
  await finder.locator('input').fill('zumbi')
  ok((await finder.getByRole('option').count()) === 1, 'busca acha o zumbi da mesa uma vez')
  await shot(page, '7-busca-zumbi')
  await page.keyboard.press('Enter')
  await panel.getByRole('heading', {name: 'Zumbi de Sangue', level: 3}).waitFor()
  ok((await finder.count()) === 0, 'Enter abre os controles e fecha a busca')
  await shot(page, '8-zumbi')
  await search('nevoa')
  await page.keyboard.press('Enter')
  await panel.locator('.tt-fog-tools').waitFor()
  ok((await page.locator('.tt-fog-editor').count()) === 1, 'busca por névoa já entra no desenho de áreas')
  await shot(page, '9-areas')
  await page.keyboard.press('1')
  ok((await page.locator('.tt-fog-editor').count()) === 0, 'sair da aba Mapa encerra o desenho')
  await search('adicionar')
  await page.keyboard.press('Enter')
  await panel.getByText('Existido').waitFor()
  ok(true, 'busca abre a lista de adicionar')
  await search('rute')
  await page.keyboard.press('Escape')
  ok((await finder.count()) === 0 && (await panel.count()) === 1, 'Esc fecha só a busca')
  await search('rua')
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => document.querySelector('.tt-scene-title')?.textContent === 'Rua')
  const live = await L.admin(async db => (await db.query("select id from tabletop_scenes where status='active'")).rows)
  ok(live[0].id === SCENE && live[0].id !== SCENE_B, 'Enter numa cena só mostra ao mestre, sem trocar a dos jogadores')
  await search('200')
  await finder.getByText('Nada com esse nome').waitFor()
  await page.keyboard.press('Escape')

  await page.locator('.tt-center-launch').click()
  await page.locator('#tt-center-window .center-dash').waitFor()
  ok((await page.locator('#tt-center-window .center-hero').count()) === 0, 'Central sem a capa grande dentro da mesa')
  await shot(page, '10-central')

  const ana = await L.enter('ana')
  await ana.keyboard.press('Control+k')
  await ana.keyboard.press('1')
  await ana.waitForTimeout(300)
  ok(
    (await ana.locator('.tt-finder,#tt-master-window,.tt-finder-launch,.tt-member-open').count()) === 0,
    'jogadora não tem busca, atalhos nem painel do mestre'
  )
  const phone = await L.enter('mestre2', {viewport: {width: 360, height: 740}, hasTouch: true, isMobile: true})
  await phone.getByRole('button', {name: 'Painel do Mestre', exact: true}).tap()
  await phone.locator('#tt-master-window').getByText('Zumbi de Sangue').waitFor()
  await phone.waitForTimeout(300)
  await shot(phone, '11-celular')
  ok(
    await phone.evaluate(() => {
      const nav = document.querySelector('.tt-master-nav')
      return document.documentElement.scrollWidth <= innerWidth && nav.scrollWidth <= nav.clientWidth
    }),
    'celular: as cinco abas cabem em 360 px'
  )
  await phone.getByRole('button', {name: 'Fechar Painel do Mestre'}).tap()
  await phone.getByRole('button', {name: 'Menu da mesa'}).tap()
  await phone.getByText('Busca rápida').tap()
  await phone.locator('.tt-finder').waitFor()
  await shot(phone, '12-celular-busca')
  const wide = await L.enter('mestre2', {viewport: {width: 780, height: 360}, hasTouch: true, isMobile: true})
  await wide.getByRole('button', {name: 'Painel do Mestre', exact: true}).tap()
  await wide.waitForTimeout(500)
  await shot(wide, '13-celular-deitado')
  // A bancada não tem a função de excluir campanha, que a Central consulta.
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
