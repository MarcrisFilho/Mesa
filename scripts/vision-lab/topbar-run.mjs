// Atalhos do topo do Tabletop: só ícones, com o do painel de batalha, na bancada local (127.0.0.1).
//   node scripts/vision-lab/topbar-run.mjs [pasta das capturas]
import {join} from 'node:path'
import {CASE, openLab, uid} from './lab.mjs'

const out = process.argv[2]
const L = await openLab()
const ok = (value, text) => {
  if (!value) throw new Error(text)
  console.log('✔ ' + text)
}
const shot = async (page, name) => out && (await page.screenshot({path: join(out, name + '.png')}))
const bar = page => page.locator('.tt-header > .tt-master-launch')
const battle = page => page.locator('.tt-battle-launch')
const track = page => page.locator('.encounter-track-window')
const tidy = async page => {
  const boxes = await bar(page).evaluateAll(all => all.map(item => item.getBoundingClientRect().toJSON()))
  return boxes.every(
    (box, n) => box.width <= 40 && box.right <= innerWidth(page) && (!n || box.left >= boxes[n - 1].right)
  )
}
const innerWidth = page => page.viewportSize().width
try {
  const [mestre, ana] = await Promise.all(['mestre', 'ana'].map(who => L.enter(who)))
  await mestre.locator('.pc-launch').waitFor()
  ok((await bar(mestre).count()) === 6 && (await tidy(mestre)), 'mestre tem seis ícones, lado a lado')
  ok((await battle(ana).count()) === 0, 'jogadora sem combate não vê o atalho')
  await shot(mestre, 'mestre-sem-combate')

  for (const name of [
    'Busca rápida (Ctrl+K)',
    'Painel do Mestre',
    'Painel de batalha',
    'Central do Mestre',
    'Mural de Investigação',
  ])
    ok((await mestre.locator('.tt-header').getByRole('button', {name, exact: true}).count()) === 1, 'nome: ' + name)
  await battle(mestre).hover()
  await mestre.waitForTimeout(600)
  const tip = battle(mestre).locator('span').first()
  ok((await tip.evaluate(node => getComputedStyle(node).opacity)) === '1', 'o nome aparece ao passar o mouse')
  await shot(mestre, 'mestre-nome')

  await battle(mestre).click()
  await track(mestre).getByRole('heading', {name: 'Na mesa'}).waitFor()
  ok((await track(mestre).locator('.encounter-card').count()) === 2, 'sem combate, abre as fichas que estão na mesa')
  await battle(mestre).click()

  const encounter = uid(700)
  await L.rpc('mestre', 'save_encounter_v2', {
    p_campaign: CASE,
    p_encounter: encounter,
    p_revision: null,
    p_title: 'Emboscada',
    p_teams: [20, 21].map(n => ({
      id: uid(700 + n),
      name: 'Equipe ' + n,
      color: '#cba177',
      participants: [{id: uid(800 + n), campaign_character_id: uid(n), visibility: 'campaign', instance_number: null}],
    })),
  })
  await L.admin(async db => {
    await db.exec('set session_replication_role=replica')
    await db.query("update public.campaign_encounters set status='active',started_at=now() where id=$1", [encounter])
    await db.exec('set session_replication_role=origin')
  })
  for (const [who, page] of [
    ['mestre2', await L.enter('mestre2')],
    ['ana', await L.enter('ana')],
  ]) {
    await battle(page).locator('.tt-rail-dot').waitFor()
    await shot(page, who + '-com-combate')
    await battle(page).click()
    await track(page).waitFor()
    await shot(page, who + '-batalha')
    ok((await battle(page).getAttribute('aria-expanded')) === 'true', who + ': o ícone abre o painel de batalha')
    await track(page)
      .getByRole('button', {name: /^Fechar/})
      .click()
    ok((await track(page).count()) === 0, who + ': fechar funciona')
    await battle(page).click()
    await track(page).waitFor()
    ok(true, who + ': reabre')
  }
  const small = await L.enter('mestre2', {viewport: {width: 820, height: 700}})
  await battle(small).waitFor()
  ok(await tidy(small), 'cabe em 820 px')
  await shot(small, 'mestre-820')
  const phone = await L.enter('mestre2', {viewport: {width: 780, height: 360}, hasTouch: true, isMobile: true})
  await phone.getByRole('button', {name: 'Menu da mesa'}).tap()
  ok(await battle(phone).getByText('Painel de batalha').isVisible(), 'no menu do celular o nome continua escrito')
  await shot(phone, 'celular-menu')
  ok(!L.errors.length, 'nenhum erro no console')
} catch (error) {
  console.log('✖ ' + error.message)
  process.exitCode = 1
} finally {
  if (L.errors.length) console.log('erros:', L.errors.slice(0, 5))
  await L.stop()
  process.exit()
}
