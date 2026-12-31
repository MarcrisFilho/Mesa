// Tokens no combate: arrastar a ficha para o mapa, vida na hora, botão no token, com e sem iniciativa.
//   node scripts/vision-lab/tokens-combat-run.mjs [pasta-de-saída]
import {mkdir} from 'node:fs/promises'
import {join, resolve} from 'node:path'
import {emptySheet} from '../../src/domain/character-sheet.js'
import {blankCreature} from '../../src/domain/rules/creature-sheet.js'
import {CASE, SCENE, TOKEN, openLab, uid} from './lab.mjs'

const out = resolve(process.argv[2] ?? 'tokens-combat-out')
await mkdir(out, {recursive: true})
const L = await openLab()
let failed = 0
const ok = (value, text) => {
  if (!value) throw new Error(text)
}
let page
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
const sheets = [
  [901, 'Zumbi de Sangue', 'creature', 45],
  [902, 'Aranha do Lodo', 'creature', 52],
  [903, 'Helena Duarte', 'npc', 18],
]
await L.admin(async db => {
  for (const [n, name, kind, pv] of sheets) {
    const sheet = kind === 'npc' ? emptySheet() : {modules: {creature_v1: {...blankCreature(), name}}}
    if (kind === 'npc') sheet.resources = {pv: {current: pv, max: pv}}
    else
      Object.assign(sheet.modules.creature_v1, {
        hp: {current: pv, max: pv},
        defense: 17,
        movement: 9,
        attacks: [
          {
            id: '7d3f0a52-6b1e-4c1f-9a55-2f0c8e1b7a01',
            name: 'Garra',
            type: 'Corte',
            range: 'Corpo a corpo',
            damage: '2d6+3',
            critical: '19/x2',
            attribute: '',
            extraDice: 0,
            dice: 2,
            sides: 20,
            bonus: 5,
            modifier: 0,
          },
        ],
      })
    await db.query(
      'insert into public.campaign_characters(id,campaign_id,kind,name,sheet_data) values($1,$2,$3,$4,$5)',
      [uid(n), CASE, kind, name, sheet]
    )
  }
})
const one = (sql, values) => L.admin(async db => (await db.query(sql, values)).rows[0])
const creatureHp = async n =>
  (
    await one("select sheet_data#>>'{modules,creature_v1,hp,current}' v from public.campaign_characters where id=$1", [
      uid(n),
    ])
  ).v
const panel = p => p.locator('.encounter-track-window')
const card = (p, name) => panel(p).locator('.encounter-card', {hasText: name})
const pv = async (p, name) => Number(await card(p, name).locator('[data-resource=pv] b').innerText())
const spot = async (p, x, y) => {
  const box = await p.locator('.tt-world').boundingBox()
  return [box.x + box.width * x, box.y + box.height * y]
}
const carry = async (p, source, [x, y], shot) => {
  await source.scrollIntoViewIfNeeded()
  const box = await source.boundingBox()
  await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await p.mouse.down()
  await p.mouse.move((box.x + x) / 2, (box.y + y) / 2, {steps: 6})
  await p.mouse.move(x, y, {steps: 6})
  if (shot) await p.screenshot({path: join(out, shot + '.png')})
  await p.mouse.up()
}

page = await L.enter('mestre')
page.setDefaultTimeout(6000)
await step('Sem combate, o ícone abre "Na mesa" com os jogadores; o token sem ficha fica de fora', async () => {
  await page.locator('.tt-battle-launch').click()
  await card(page, 'Ana').waitFor()
  ok((await panel(page).locator('.encounter-card').count()) === 2, 'só Ana e Bruno')
  ok((await panel(page).getByText('Envelope').count()) === 0, 'token independente apareceu')
})
await step('Arrastar da lista põe o token no ponto certo e a ficha entra no painel sozinha', async () => {
  await panel(page).getByText('Colocar na mesa').click()
  await page.waitForTimeout(300)
  await carry(page, page.locator('.board-tray li', {hasText: 'Zumbi'}), await spot(page, 0.3, 0.6), '1-arrastando')
  await card(page, 'Zumbi de Sangue').waitFor()
  const row = await one('select x,y from public.tabletop_tokens where campaign_character_id=$1', [uid(901)])
  ok(Math.abs(row.x - 0.3) < 0.01 && Math.abs(row.y - 0.6) < 0.01, `caiu em ${row.x}, ${row.y}`)
  ok((await pv(page, 'Zumbi')) === 45, 'vida inicial')
})
await step('Dois arrastes seguidos, sem esperar, gravam os dois', async () => {
  await carry(page, page.locator('.board-tray li', {hasText: 'Aranha'}), await spot(page, 0.42, 0.7))
  await carry(page, page.locator('.board-tray li', {hasText: 'Helena'}), await spot(page, 0.2, 0.75))
  await card(page, 'Aranha').waitFor()
  await card(page, 'Helena').waitFor()
  await page.waitForTimeout(400)
  await page.screenshot({path: join(out, '2-na-mesa.png')})
})
await step('Esc e soltar fora do mapa cancelam', async () => {
  await page.locator('.tt-token-hit[title="Aranha do Lodo"]').click()
  await page.keyboard.press('Delete')
  await card(page, 'Aranha').waitFor({state: 'detached'})
  const item = page.locator('.board-tray li', {hasText: 'Aranha'})
  await item.scrollIntoViewIfNeeded()
  const box = await item.boundingBox()
  const [x, y] = await spot(page, 0.4, 0.6)
  await page.mouse.move(box.x + 30, box.y + 10)
  await page.mouse.down()
  await page.mouse.move(x, y, {steps: 5})
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await carry(page, item, [700, 75])
  await page.waitForTimeout(400)
  ok((await page.locator('.tt-token-hit[title="Aranha do Lodo"]').count()) === 0, 'o token entrou mesmo cancelado')
  ok((await panel(page).evaluate(node => getComputedStyle(node).opacity)) === '1', 'a janela ficou apagada')
  await carry(page, item, await spot(page, 0.42, 0.7))
  await card(page, 'Aranha').waitFor()
})
await step('Vida da criatura: botões, valor digitado e cura, tudo gravado na ficha', async () => {
  const zombie = card(page, 'Zumbi')
  await zombie.getByRole('button', {name: /^Tirar 5 /}).click()
  await zombie.getByRole('button', {name: /^Tirar 1 /}).click()
  ok((await pv(page, 'Zumbi')) === 39, 'botões')
  const field = zombie.locator('.health-control input')
  await field.fill('12')
  await page.screenshot({path: join(out, '3-digitando.png')})
  await field.press('Enter')
  ok((await pv(page, 'Zumbi')) === 27, 'dano digitado')
  await field.fill('+100')
  await field.press('Enter')
  ok((await pv(page, 'Zumbi')) === 45, 'cura para no máximo')
  await field.fill('20')
  await zombie.getByRole('button', {name: 'Tirar 20'}).click()
  await until(async () => (await creatureHp(901)) === '25', 'vida na ficha: ' + (await creatureHp(901)))
})
await step('Vida do NPC e do jogador gravam pela ficha deles', async () => {
  await card(page, 'Helena')
    .getByRole('button', {name: /^Tirar 5 /})
    .click()
  await card(page, 'Ana')
    .getByRole('button', {name: /^Tirar 5 /})
    .click()
  await card(page, 'Ana')
    .getByRole('button', {name: /^Tirar 1 /})
    .click()
  const value = async (table, n) =>
    (await one(`select sheet_data#>>'{resources,pv,current}' v from public.${table} where id=$1`, [uid(n)])).v
  await until(async () => (await value('campaign_characters', 903)) === '13', 'NPC')
  await until(async () => (await value('characters', 70)) === '6', 'jogador')
  await page.waitForTimeout(500)
  ok((await pv(page, 'Helena')) === 13 && (await pv(page, 'Ana')) === 6, 'tela')
})
await step('O jogador que muda a própria vida aparece no painel do mestre', async () => {
  await L.admin(db =>
    db.query("update public.characters set sheet_data=jsonb_set(sheet_data,'{resources,pv,current}','9') where id=$1", [
      uid(70),
    ])
  )
  await L.flush()
  await until(async () => (await pv(page, 'Ana')) === 9, 'vida nova da Ana')
  await card(page, 'Ana')
    .getByRole('button', {name: /^Tirar 1 /})
    .click()
  await until(async () => (await pv(page, 'Ana')) === 8, 'dano depois da mudança')
})
await step('Ataques e ficha completa abrem do cartão', async () => {
  await card(page, 'Zumbi')
    .getByRole('button', {name: /^Ataques e habilidades/})
    .click()
  await card(page, 'Zumbi').getByText('Defesa 17').waitFor()
  await card(page, 'Zumbi').getByRole('button', {name: 'Atacar com Garra'}).waitFor()
  await page.waitForTimeout(300)
  await page.screenshot({path: join(out, '4-ataques.png')})
  await card(page, 'Zumbi')
    .getByRole('button', {name: /^Abrir ficha/})
    .click()
  const sheet = page.locator('.tt-sheet-modal')
  await sheet.locator('.cs-hp strong').waitFor()
  ok(/^25/.test(await sheet.locator('.cs-hp strong').innerText()), 'a ficha mostra outra vida')
  await sheet.getByRole('button', {name: 'Fechar ficha'}).click()
  await panel(page)
    .getByRole('button', {name: /^Fechar/})
    .click()
})
await step('O botão do token abre o cartão dele com o campo de dano pronto', async () => {
  await page.locator('.tt-token-hit[title="Aranha do Lodo"]').click()
  await page.waitForTimeout(200)
  await page.screenshot({path: join(out, '5-botao-no-token.png')})
  await page.locator('.tt-token-fight').click()
  await panel(page).locator('.encounter-card[data-picked]', {hasText: 'Aranha'}).waitFor()
  await page.keyboard.type('10')
  await page.keyboard.press('Enter')
  await until(async () => (await pv(page, 'Aranha')) === 42, 'dano digitado direto')
  await panel(page)
    .getByRole('button', {name: /^Fechar/})
    .click()
  await page.locator(`[data-token="${TOKEN.envelope}"] .tt-token-hit`).click()
  ok((await page.locator('.tt-token-fight').count()) === 0, 'token sem ficha ganhou o botão')
})
await step('Com iniciativa, a vida é a do participante e quem ficou fora continua listado', async () => {
  const encounter = uid(700)
  await until(async () => (await creatureHp(902)) === '42', 'vida na ficha')
  await L.rpc('mestre', 'save_encounter_v2', {
    p_campaign: CASE,
    p_encounter: encounter,
    p_revision: null,
    p_title: 'Emboscada',
    p_teams: [
      [710, 'Agentes', 20],
      [711, 'Lodo', 902],
    ].map(([id, name, sheet]) => ({
      id: uid(id),
      name,
      color: '#c8a572',
      participants: [
        {
          id: uid(1000 + sheet),
          campaign_character_id: uid(sheet),
          visibility: 'campaign',
          instance_number: sheet === 902 ? 1 : null,
        },
      ],
    })),
  })
  await L.admin(async db => {
    await db.query(
      "update public.encounter_participants set initiative_total=10,turn_order=case when kind='creature' then 1 else 2 end,instance_pv_current=case when kind='creature' then 42 end,instance_pv_max=case when kind='creature' then 52 end where encounter_id=$1",
      [encounter]
    )
    await db.query("update public.campaign_encounters set status='active',started_at=now() where id=$1", [encounter])
    await db.query(
      'insert into public.encounter_live_state(campaign_id,encounter_id) values($1,$2) on conflict(campaign_id) do update set encounter_id=excluded.encounter_id,revision=encounter_live_state.revision+1',
      [CASE, encounter]
    )
    await db.query(
      `insert into public.encounter_live_cards(participant_id,encounter_id,campaign_id,card)
       select p.id,p.encounter_id,$2,private.encounter_card(p,false) from public.encounter_participants p
       where p.encounter_id=$1 and p.kind<>'player_character' on conflict do nothing`,
      [encounter, CASE]
    )
  })
  page = await L.enter('mestre2')
  page.setDefaultTimeout(6000)
  await page.locator('.tt-battle-launch .tt-rail-dot').waitFor()
  await page.locator('.tt-token-hit[title="Aranha do Lodo"]').click()
  await page.locator('.tt-token-fight').click()
  await panel(page).locator('.encounter-team .encounter-card[data-picked]', {hasText: 'Aranha'}).waitFor()
  await page.keyboard.type('2')
  await page.keyboard.press('Enter')
  const instance = async () =>
    (await one('select instance_pv_current v from public.encounter_participants where id=$1', [uid(1902)])).v
  await until(async () => (await instance()) === 40, 'vida do participante')
  await card(page, 'Aranha')
    .getByRole('button', {name: /^Tirar 1 /})
    .click()
  await card(page, 'Aranha')
    .getByRole('button', {name: /^Tirar 1 /})
    .click()
  await until(async () => (await instance()) === 38, 'dois toques rápidos')
  ok((await creatureHp(902)) === '42', 'a ficha mudou junto')
  await panel(page).getByText('Criaturas fora da iniciativa').waitFor()
  ok(
    (await card(page, 'Zumbi').count()) === 1 && (await card(page, 'Aranha').count()) === 1,
    'cartão repetido ou faltando'
  )
  await page.waitForTimeout(500)
  await page.screenshot({path: join(out, '6-com-iniciativa.png')})
})
await step('Jogador não recebe o botão, a vida das criaturas nem os controles', async () => {
  const ana = await L.enter('ana')
  ana.setDefaultTimeout(6000)
  await ana.locator(`[data-token="${TOKEN.ana}"] .tt-token-hit`).click()
  ok((await ana.locator('.tt-token-fight').count()) === 0, 'botão no jogador')
  await ana.locator('.tt-battle-launch').click()
  await panel(ana).waitFor()
  ok((await ana.locator('.health-control, .board-group').count()) === 0, 'controles no jogador')
})
await step('Painel do Mestre: adicionar também é arrastando, inclusive o token independente', async () => {
  await L.admin(db => db.query('delete from public.tabletop_tokens where campaign_character_id=$1', [uid(903)]))
  page = await L.enter('mestre')
  page.setDefaultTimeout(6000)
  await page.getByRole('button', {name: 'Painel do Mestre', exact: true}).click()
  await page.locator('.tt-master-window').getByText('Personagens', {exact: true}).first().click()
  await page.locator('.tt-master-roster').getByRole('button', {name: 'Adicionar', exact: true}).click()
  await carry(
    page,
    page.locator('.tt-master-card', {hasText: 'Helena'}),
    await spot(page, 0.6, 0.6),
    '7-painel-do-mestre'
  )
  await page.locator('.tt-token-hit[title="Helena Duarte"]').waitFor()
  await page.locator('.tt-master-free summary').click()
  await page.getByPlaceholder('Nome do token').fill('Barril')
  await carry(page, page.locator('.tt-master-free-token'), await spot(page, 0.7, 0.6))
  await page.locator('.tt-token-hit[title="Barril"]').waitFor()
  ok(
    (
      await one(
        "select count(*)::int v from public.tabletop_tokens where scene_id=$1 and display_name='Barril' and campaign_character_id is null",
        [SCENE]
      )
    ).v === 1,
    'token independente'
  )
})
await step('Celular: segurar e arrastar com o dedo', async () => {
  await L.admin(db => db.query('delete from public.tabletop_tokens where campaign_character_id=$1', [uid(903)]))
  await L.rpc('mestre', 'end_encounter_v2', {
    p_campaign: CASE,
    p_encounter: uid(700),
    p_revision: Number((await one('select revision v from public.campaign_encounters where id=$1', [uid(700)])).v),
  })
  page = await L.enter('mestre2', {viewport: {width: 390, height: 780}, hasTouch: true, isMobile: true})
  page.setDefaultTimeout(6000)
  await page.getByRole('button', {name: /menu/i}).first().click()
  await page.locator('.tt-battle-launch').click()
  await panel(page).waitFor()
  await page.waitForTimeout(400)
  await page.screenshot({path: join(out, '8-celular.png')})
  await panel(page).getByText('Colocar na mesa').click()
  const item = page.locator('.board-tray li', {hasText: 'Helena'})
  await item.scrollIntoViewIfNeeded()
  const box = await item.boundingBox()
  const [x, y] = await spot(page, 0.5, 0.5)
  const touch = await page.context().newCDPSession(page)
  const at = (type, px, py) =>
    touch.send('Input.dispatchTouchEvent', {type, touchPoints: type === 'touchEnd' ? [] : [{x: px, y: py}]})
  const from = [box.x + box.width / 2, box.y + box.height / 2]
  await at('touchStart', ...from)
  await page.waitForTimeout(320)
  for (let n = 1; n <= 6; n++)
    await at('touchMove', from[0] + ((x - from[0]) * n) / 6, from[1] + ((y - from[1]) * n) / 6)
  await page.screenshot({path: join(out, '9-celular-arrastando.png')})
  await at('touchEnd')
  await card(page, 'Helena').waitFor()
  ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'rolagem lateral')
})
const errors = L.errors.filter(text => !/WebSocket|ERR_/.test(text))
if (errors.length) console.log('Erros no console:\n' + [...new Set(errors)].join('\n').slice(0, 1500))
await L.stop()
process.exit(failed ? 1 : 0)
