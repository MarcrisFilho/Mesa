// Capturas da janela da cena na Central do Mestre, na bancada local da visão (127.0.0.1).
//   node scripts/vision-lab/scene-window-shots.mjs [pasta-de-saída]
import {mkdir} from 'node:fs/promises'
import {join, resolve} from 'node:path'
import {CASE, H, PEOPLE, SCENE, W, WALLS, openLab} from './lab.mjs'

const out = resolve(process.argv[2] ?? 'scene-window-out')
await mkdir(out, {recursive: true})
const L = await openLab()
const wait = ms => new Promise(done => setTimeout(done, ms))
try {
  // NPCs narrativos em pastas, como na aba Personagens da campanha.
  await L.asUser(PEOPLE.mestre.id, async tx => {
    const folder = async (name, order) =>
      (
        await tx.query(
          "insert into public.campaign_npc_folders(campaign_id,name,sort_order,kind) values($1,$2,$3,'narrative') returning id",
          [CASE, name, order]
        )
      ).rows[0].id
    const hospital = await folder('Hospital', 1),
      gang = await folder('Gangue do Bala', 2)
    for (const [name, place] of [
      ['Enfermeira Sônia', hospital],
      ['Dr. Arlindo', hospital],
      ['Bala - Ruan Ribeiro', gang],
      ['Kiko - Henrique Soares', gang],
      ['Nega - Neide Camargo', null],
    ]) {
      const {id} = (
        await tx.query('insert into public.narrative_npcs(campaign_id,name) values($1,$2) returning id', [CASE, name])
      ).rows[0]
      if (place)
        await tx.query(
          'insert into public.campaign_npc_folder_items(campaign_id,folder_id,narrative_npc_id) values($1,$2,$3)',
          [CASE, place, id]
        )
    }
  })
  const record = await L.rpc('mestre', 'read_tabletop_vision', {p_scene: SCENE, p_known: null})
  await L.rpc('mestre', 'publish_tabletop_vision', {
    p_scene: SCENE,
    p_expected: record.revision,
    p_spec: {mode: 'clear', width: W, height: H, range: 800, aperture: 60, reach: 400, walls: WALLS},
  })
  const page = await L.enter('mestre')
  await page.goto(`${L.url}/campanhas/${CASE}?aba=cenas`)
  await page.waitForSelector('.sd-card', {timeout: 30_000})
  await page.screenshot({path: join(out, '1-quadro.png')})
  await page.getByRole('button', {name: 'Abrir a cena Bode Rouco'}).click()
  await page.waitForSelector('.sw .sw-frame img', {timeout: 15_000})
  await wait(600)
  await page.screenshot({path: join(out, '2-janela-cena.png')})
  await page.getByRole('tab', {name: /Personagens/}).click()
  await wait(300)
  await page.screenshot({path: join(out, '3-personagens.png')})
  console.log('pastas de NPC na aba:', await page.locator('.sd-cast-folder summary').allInnerTexts())
  await page.getByRole('tab', {name: /Notas/}).click()
  await page.locator('.sw-notes textarea:not([disabled])').fill('O Dr. Arlindo esconde a chave no armário da recepção.')
  await page.locator('.sw-notes textarea').blur()
  await wait(1500)
  console.log('nota:', await page.locator('.tt-scene-notes-status').innerText())
  await page.screenshot({path: join(out, '3b-notas.png')})
  await page.getByRole('tab', {name: /Áreas ocultas/}).click()
  const frame = await page.locator('.sw-frame').boundingBox()
  const at = (x, y) => [frame.x + (x / W) * frame.width, frame.y + (y / H) * frame.height]
  await page.mouse.move(...at(80, 260))
  await page.mouse.down()
  await page.mouse.move(...at(500, 400), {steps: 8})
  await page.mouse.up()
  await wait(800)
  await page.screenshot({path: join(out, '4-areas-ocultas.png')})
  const areas = await page.locator('.sw-list li:not(.sw-list-empty)').count()
  console.log('areas na lista:', areas)
  await page.getByRole('tab', {name: /Paredes e luz/}).click()
  await wait(500)
  await page.screenshot({path: join(out, '5-paredes-resumo.png')})
  await page.getByRole('button', {name: /Editar paredes e portas/}).click()
  await page.waitForSelector('.sw .tt-vision-editor', {timeout: 10_000})
  await page.getByRole('button', {name: 'Parede', exact: true}).click()
  await page.mouse.click(...at(300, 600))
  await page.mouse.click(...at(300, 880))
  await page.keyboard.press('Escape')
  await wait(300)
  const lines = await page.locator('.sw .tt-vision-editor line:not(.is-drawing)').count()
  console.log('trechos no editor:', lines, '(publicado:', WALLS.length + ')')
  const stillOpen = await page.locator('.sw').count()
  console.log('janela aberta depois do Esc no editor:', stillOpen === 1)
  await page.screenshot({path: join(out, '6-editor-paredes.png')})
  console.log('botão Sala visível:', await page.getByRole('button', {name: 'Sala', exact: true}).isVisible())
  console.log(
    'botão Marcar sala visível:',
    await page.getByRole('button', {name: 'Marcar sala', exact: true}).isVisible()
  )
  await page.mouse.move(...at(300, 700))
  for (let n = 0; n < 6; n++) {
    await page.mouse.wheel(0, -120)
    await wait(60)
  }
  await wait(300)
  console.log('zoom:', await page.locator('.sw-zoom output').textContent())
  await page.screenshot({path: join(out, '6b-editor-zoom.png')})
  await page.getByRole('button', {name: 'Mapa inteiro'}).click()
  await wait(200)
  await page.getByRole('button', {name: /Publicar paredes/}).click()
  await wait(1200)
  const after = await L.rpc('mestre', 'read_tabletop_vision', {p_scene: SCENE, p_known: null})
  console.log('paredes publicadas:', after.walls.length)
  await page.getByRole('button', {name: 'Fechar editor'}).click()
  await page.getByRole('button', {name: 'Escuro'}).click()
  await wait(800)
  const dark = await L.rpc('mestre', 'read_tabletop_vision', {p_scene: SCENE, p_known: null})
  console.log('modo depois do clique:', dark.mode)
  await page.screenshot({path: join(out, '7-paredes-escuro.png')})
  await page.setViewportSize({width: 820, height: 1000})
  await wait(400)
  await page.screenshot({path: join(out, '8-estreito.png')})
  await page.getByRole('button', {name: 'Fechar janela da cena'}).click()
  await wait(300)
  console.log('janela fechada:', (await page.locator('.sw').count()) === 0)
  console.log('erros:', L.errors.length ? L.errors : 'nenhum')
} finally {
  await L.stop()
}
