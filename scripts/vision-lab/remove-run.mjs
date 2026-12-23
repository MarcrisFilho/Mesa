// Mestre apaga tokens com Delete, Backspace e lixeira, na bancada local (127.0.0.1).
//   node scripts/vision-lab/remove-run.mjs [pasta para as fotos]
import {join} from 'node:path'
import {H, SCENE, TOKEN, W, openLab, uid} from './lab.mjs'

const shots = process.argv[2]
const L = await openLab()
const wait = ms => new Promise(done => setTimeout(done, ms))
const ok = (value, text) => {
  if (!value) throw new Error(text)
  console.log('✔ ' + text)
}
const spot = id => `.tt-token[data-token="${id}"]`
const saved = async id =>
  (await L.admin(db => db.query('select id from public.tabletop_tokens where id=$1', [id]))).rows.length > 0
const select = (page, id) => page.locator(spot(id) + ' .tt-token-hit').click()
const gone = (page, id) => page.waitForSelector(spot(id), {state: 'detached', timeout: 10_000})
const add = (id, name, x, y) =>
  L.admin(db =>
    db.query(
      'insert into public.tabletop_tokens(id,scene_id,display_name,name_visible,x,y) values($1,$2,$3,true,$4,$5)',
      [id, SCENE, name, x / W, y / H]
    )
  )
try {
  await add(uid(43), 'Zumbi', 400, 600)
  await add(uid(44), 'Cão', 900, 380)
  const [mestre, ana] = await Promise.all(['mestre', 'ana'].map(who => L.enter(who)))
  await Promise.all([mestre, ana].map(page => page.waitForSelector(spot(uid(43)), {timeout: 30_000})))
  await wait(1500)

  await mestre.keyboard.press('Delete')
  await wait(500)
  ok((await mestre.locator('.tt-token').count()) === 5, 'sem token selecionado, Delete não faz nada')

  await select(mestre, TOKEN.envelope)
  await mestre.waitForSelector(spot(TOKEN.envelope) + ' .tt-token-delete')
  ok((await mestre.locator('.tt-token-delete').count()) === 1, 'lixeira aparece só no token clicado')
  if (shots) await mestre.screenshot({path: join(shots, 'lixeira.png')})
  await mestre.evaluate(() => {
    const input = document.body.appendChild(document.createElement('input'))
    input.id = 'campo'
    input.focus()
  })
  await mestre.keyboard.press('Backspace')
  await wait(500)
  ok(await saved(TOKEN.envelope), 'Backspace num campo de texto não apaga o token')
  await mestre.evaluate(() => document.getElementById('campo').remove())

  await mestre.locator('.tt-token-delete').click()
  await gone(mestre, TOKEN.envelope)
  ok(!(await saved(TOKEN.envelope)), 'lixeira apaga o token')
  await gone(ana, TOKEN.envelope)
  ok(true, 'o token some também na tela da jogadora')

  await select(mestre, uid(43))
  await mestre.keyboard.press('Delete')
  await gone(mestre, uid(43))
  ok(!(await saved(uid(43))), 'Delete apaga o token selecionado')

  // Girar e apagar em seguida: a gravação do giro ainda está em envio.
  await select(mestre, uid(44))
  await mestre.locator('.tt-token-mirror').click()
  await mestre.keyboard.press('Backspace')
  await gone(mestre, uid(44))
  ok(!(await saved(uid(44))), 'Backspace apaga mesmo com uma mudança do token ainda em envio')

  await select(ana, TOKEN.ana)
  await ana.waitForSelector(spot(TOKEN.ana) + ' .tt-token-mirror')
  ok((await ana.locator('.tt-token-delete').count()) === 0, 'jogadora não vê a lixeira')
  await ana.keyboard.press('Delete')
  await wait(500)
  ok(await saved(TOKEN.ana), 'Delete da jogadora não apaga')

  await select(mestre, TOKEN.bruno)
  await mestre.keyboard.press('Delete')
  await gone(mestre, TOKEN.bruno)
  const sheet = await L.admin(db => db.query('select id from public.campaign_characters where id=$1', [uid(21)]))
  ok(sheet.rows.length === 1, 'apagar o token de um personagem mantém a ficha')
  ok(!(await mestre.locator('[role=alert]').count()), 'nenhum aviso de erro na tela')
  ok(!L.errors.length, 'nenhum erro no console')
} catch (error) {
  console.log('✖ ' + error.message)
  process.exitCode = 1
} finally {
  if (L.errors.length) console.log('erros:', L.errors.slice(0, 5))
  await L.stop()
  process.exit()
}
