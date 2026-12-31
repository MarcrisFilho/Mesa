// Verificação da bandeja num Chrome de verdade: ficha, janela flutuante, tabletop, rede ruim e celular.
// Uso: node scripts/tray-lab/run.mjs [--sem-build] [--so=grupo,grupo] [--saida=pasta]
import {mkdirSync} from 'node:fs'
import {emptySheet} from '../../src/domain/character-sheet.js'
import {blankCreature} from '../../src/domain/rules/creature-sheet.js'
import {openTrayLab, DANTE, DANTE_LINK, CASE, uid} from './lab.mjs'

const arg = name => process.argv.find(value => value.startsWith(`--${name}=`))?.slice(name.length + 3)
const only = arg('so')?.split(',')
const out = arg('saida')
if (out) mkdirSync(out, {recursive: true})
// Comportamento da rede escolhido pela verificação: uma função por pedido de `dice-roll`.
let network = null
const lab = await openTrayLab({
  rebuild: !process.argv.includes('--sem-build'),
  dir: arg('dir') ?? 'dist',
  answer: call => (call.name === 'dice-roll' ? network?.(call) : undefined),
})
let failed = 0,
  passed = 0
const check = (name, ok, detail) => {
  ok ? passed++ : failed++
  console.log(`${ok ? 'ok ' : 'FALHOU'} ${name}${ok || detail === undefined ? '' : ` -> ${JSON.stringify(detail)}`}`)
}
const same = (name, got, want) => check(name, JSON.stringify(got) === JSON.stringify(want), {got, want})
const SHEET = '/personagens/' + DANTE,
  LINKED = `/campanhas/${CASE}/fichas/${DANTE_LINK}`,
  TABLE = `/campanhas/${CASE}/tabletop`
const problems = []
async function open(who, path = SHEET, {width = 1440, height = 900, visual = '3d', ...options} = {}) {
  const page = await lab.enter(who, null, {viewport: {width, height}, ...options})
  page.setDefaultTimeout(9000)
  page.on('pageerror', error => problems.push(error.message))
  page.on('dialog', dialog => void dialog.accept())
  page.on('request', request => {
    page.asked = (page.asked ?? 0) + 1
    if (request.url().includes('/functions/v1/dice-roll') && request.method() === 'POST')
      (page.sent ??= []).push(request.postDataJSON())
  })
  await page.addInitScript(choice => {
    if (choice && location.protocol.startsWith('http') && !localStorage.getItem('mesa:bandeja-visual'))
      localStorage.setItem('mesa:bandeja-visual', choice)
  }, visual)
  await page.goto(lab.url + path)
  if (path !== TABLE) await page.locator('.character-sheet-view').first().waitFor()
  await page.waitForTimeout(700)
  return page
}
const tray = page => page.locator('.dice-tray')
const phase = page => tray(page).getAttribute('data-phase')
const ready = async page => {
  await page.locator('.dice-stage[data-ready]').waitFor()
  await page.waitForTimeout(450)
}
const shot = (page, name) => out && page.screenshot({path: `${out}/${name}.png`})
const count = async () => (await lab.rolls()).length
const button = (page, name) => page.getByRole('button', {name, exact: true})
const skill = (page, name) => page.getByRole('button', {name: new RegExp(`Rolar ${name}|${name}`)}).first()
const add = (page, sides) => page.getByRole('button', {name: new RegExp(`^Adicionar um d${sides}\\.`)})
const result = async page => {
  await page.locator('.dice-result').waitFor({timeout: 20000})
  return page.evaluate(() => ({
    totals: [...document.querySelectorAll('.dice-result-total')].map(e => Number(e.textContent)),
    faces: [...document.querySelectorAll('.dice-result-faces li')].map(e => e.innerText.replace(/\s+/g, ' ').trim()),
    reading: document.querySelector('.dice-stage canvas')?.dataset.reading ?? null,
  }))
}
const finish = page => button(page, 'Concluir').click()
const range = page => page.locator('.dice-tray-range').innerText()
// Acha um dado sob o ponteiro e o segura. Um toque sem dado não faz nada, então dá para procurar.
async function grab(page) {
  const box = await page.locator('.dice-stage').boundingBox()
  const center = [box.x + box.width / 2, box.y + box.height / 2]
  for (let ring = 0; ring < 9; ring++)
    for (let turn = 0; turn < 8; turn++) {
      const at = [center[0] + Math.cos(turn * 0.785) * ring * 11, center[1] + Math.sin(turn * 0.785) * ring * 11]
      await page.mouse.move(...at)
      await page.mouse.down()
      if ((await phase(page)) === 'held') return {at, center, box}
      await page.mouse.up()
      if (!ring) break
    }
  throw Error('nenhum dado sob o ponteiro')
}
async function shake(page, center, times = 3) {
  for (let i = 0; i < times; i++) {
    await page.mouse.move(center[0] - 70, center[1] - 30, {steps: 5})
    await page.mouse.move(center[0] + 70, center[1] + 40, {steps: 5})
  }
}
async function toss(page) {
  const {center} = await grab(page)
  await shake(page, center)
  await page.mouse.up()
}

const groups = {
  async livre() {
    const page = await open('ana')
    await page.getByRole('tab', {name: /Dados/}).click()
    await ready(page)
    same('Dados abre vazia', await phase(page), 'empty')
    check('sem dados, Lançar fica indisponível', await button(page, 'Lançar').isDisabled())
    for (let i = 0; i < 3; i++) await add(page, 20).click()
    check(
      'três cliques no d20 mostram 3d20, 3 a 60',
      /3d20[\s\S]*mínimo 3 • máximo 60/.test(await range(page)),
      await range(page)
    )
    await button(page, 'Remover um d20').click()
    check('remover um deixa 2d20', /2d20/.test(await range(page)))
    await add(page, 20).click()
    await ready(page)
    await shot(page, 'livre-3d20')
    await button(page, 'Limpar').click()
    same('limpar esvazia', await phase(page), 'empty')
    for (const sides of [6, 6, 8]) await add(page, sides).click()
    await page.getByLabel('Valor do modificador').fill('3')
    await page.keyboard.press('Enter')
    check(
      '2d6+1d8+3 vai de 6 a 23',
      /2d6\+1d8\+3[\s\S]*mínimo 6 • máximo 23/.test(await range(page)),
      await range(page)
    )
    same('montar não rola nada', [await count(), page.sent?.length ?? 0], [0, 0])
    await button(page, 'Limpar').click()
    for (let i = 0; i < 3; i++) await add(page, 20).click()
    await ready(page)
    lab.next(3, 9, 18)
    await toss(page)
    const sum = await result(page)
    same('soma livre de 3, 9 e 18 dá 30', sum.totals, [30])
    same('as faces de cima são as oficiais', sum.reading, 'd20=3 d20=9 d20=18')
    await shot(page, 'livre-resultado')
    await button(page, 'Preparar novamente').click()
    await ready(page)
    same('Preparar novamente recompõe sem lançar', [await phase(page), await count()], ['ready', 1])
    await page.locator('.dice-tray-formula summary').click()
    await page.getByLabel('Fórmula', {exact: true}).fill('1d100+2d3+1')
    await page.keyboard.press('Enter')
    await ready(page)
    check(
      'face sem malha aparece identificada',
      /1d100 sem modelo 3D/.test(await page.locator('.dice-stage').innerText())
    )
    lab.next(2, 3, 77)
    await button(page, 'Lançar').click()
    const odd = await result(page)
    same('fórmula com d100 e d3 continua válida', [odd.totals, odd.faces.length], [[83], 3])
    await finish(page)
    await page.getByLabel('Fórmula', {exact: true}).fill('30d6')
    await page.keyboard.press('Enter')
    await ready(page)
    await button(page, 'Lançar').click()
    const many = await result(page)
    same(
      '30 dados: uma resolução, todas as faces no cartão',
      [many.totals, many.faces.length, await count()],
      [[90], 30, 3]
    )
    await page.context().close()
  },

  async pericia() {
    const page = await open('ana')
    const origin = skill(page, 'Percepção')
    await origin.focus()
    await page.keyboard.press('Enter')
    await ready(page)
    const before = page.asked
    await page.keyboard.press('Enter')
    await page.keyboard.press(' ')
    await page.waitForTimeout(10_000)
    same(
      'Percepção: dez segundos parada, zero registros e zero rede',
      [await phase(page), await count(), page.asked - before],
      ['ready', 0, 0]
    )
    check(
      'mostra 3d20 • manter o maior • +5, 6 a 25',
      /3d20 • manter o maior • \+5[\s\S]*mínimo 6 • máximo 25/.test(await tray(page).innerText())
    )
    await shot(page, 'percepcao-preparada')
    await page.keyboard.press('Escape')
    same('Escape cancela sem efeito', [await tray(page).count(), await count()], [0, 0])
    check('o foco volta para a perícia', await origin.evaluate(node => node === document.activeElement))
    await origin.click()
    await ready(page)
    const frames = () => page.locator('.dice-stage canvas').getAttribute('data-frames').then(Number)
    const still = await frames()
    await page.waitForTimeout(600)
    same('em repouso nada é desenhado', await frames(), still)
    // Clique parado, clique duplo e botão direito não lançam.
    const {at} = await grab(page)
    await page.waitForTimeout(300)
    await page.mouse.up()
    await page.mouse.dblclick(...at)
    await page.mouse.click(...at, {button: 'right'})
    same('clique parado e duplo devolvem os dados', [await phase(page), await count()], ['ready', 0])
    await page.waitForTimeout(500)
    // Escape com os dados na mão.
    const held = await grab(page)
    await shake(page, held.center, 1)
    await page.keyboard.press('Escape')
    same('Escape com os dados na mão devolve', await phase(page), 'ready')
    await page.mouse.up()
    same('soltar depois do Escape não lança', [await phase(page), await count()], ['ready', 0])
    await page.waitForTimeout(500)
    const again = await grab(page)
    await page.locator('.dice-stage').dispatchEvent('pointercancel', {pointerId: 1, bubbles: true})
    same('pointercancel devolve', await phase(page), 'ready')
    await page.mouse.up()
    await page.waitForTimeout(500)
    await grab(page)
    const calm = page.asked
    await shake(page, again.center, 5)
    same('agitar não faz nenhum pedido', page.asked - calm, 0)
    // Fora do hexágono, fora da janela da bandeja: o gesto capturado continua valendo.
    await page.mouse.move(200, 200, {steps: 6})
    same('fora da bandeja ainda está na mão', await phase(page), 'held')
    await shot(page, 'percepcao-na-mao')
    lab.next(3, 9, 18)
    await page.mouse.up()
    await page.mouse.up()
    const got = await result(page)
    same('mesmas faces, maior +5 dá 23', got.totals, [23])
    same('o 18 vale e os outros são descartados', got.faces, ['3 d20 descartado', '9 d20 descartado', '18 d20 mantido'])
    same('malha e servidor concordam', got.reading, 'd20=3 d20=9 d20=18')
    same('um lançamento, um pedido, um registro', [page.sent.length, await count()], [1, 1])
    await shot(page, 'percepcao-resultado')
    await finish(page)
    check('fechar devolve o foco à origem', await origin.evaluate(node => node === document.activeElement))
    // Soltura lenta.
    await origin.click()
    await ready(page)
    const slow = await grab(page)
    await page.mouse.move(slow.center[0] + 40, slow.center[1], {steps: 8})
    await page.waitForTimeout(500)
    await page.mouse.up()
    check('soltar devagar deixa os dados caírem', ['sent', 'moving'].includes(await phase(page)))
    await result(page)
    await finish(page)
    // Atributo zero: 2d20 e o menor.
    await page
      .getByRole('button', {name: /intelecto/i})
      .first()
      .click()
    await ready(page)
    check(
      'atributo zero prepara 2d20, manter o menor',
      /2d20 • manter o menor/.test(await tray(page).innerText()),
      await tray(page).innerText()
    )
    lab.next(17, 4)
    await page.locator('.dice-tray-throw').focus()
    await page.keyboard.press('Enter')
    same('teclado no botão lança; vale o menor', (await result(page)).totals, [4])
    await finish(page)
    // A ficha muda com a bandeja aberta.
    await origin.click()
    await ready(page)
    await page
      .getByRole('button', {name: /^Aumentar.*vantage|vantagens? \+|Mais.*vantage/i})
      .first()
      .click()
    await page.waitForTimeout(500)
    check(
      'mudar a ficha refaz a prévia e pede novo gesto',
      /4d20/.test(await tray(page).innerText()) && /A ficha mudou/.test(await tray(page).innerText()),
      await tray(page).innerText()
    )
    await button(page, 'Lançar').click()
    same('e o lançamento usa a conta nova', (await result(page)).faces.length, 4)
    await finish(page)
    // Outra ação com uma já preparada.
    await origin.click()
    await skill(page, 'Vontade').click()
    check('outra ação oferece manter ou substituir', await button(page, 'Substituir').isVisible())
    await button(page, 'Manter Percepção').click()
    check('manter conserva', /Percepção/.test(await page.locator('.dice-tray-action').innerText()))
    await skill(page, 'Vontade').click()
    await button(page, 'Substituir').click()
    check('substituir troca', /Vontade/.test(await page.locator('.dice-tray-action').innerText()))
    same('nunca há duas bandejas', await tray(page).count(), 1)
    // Recolher mantém o preparo; mover pelo cabeçalho não mexe nos dados.
    await button(page, 'Recolher bandeja').click()
    await button(page, 'Reabrir bandeja').click()
    same('recolher mantém o preparo', await phase(page), 'ready')
    const head = await page.locator('.dice-tray-head strong').boundingBox()
    await page.mouse.move(head.x + 5, head.y + 5)
    await page.mouse.down()
    await page.mouse.move(300, 60, {steps: 6})
    await page.mouse.up()
    const moved = await tray(page).boundingBox()
    check('o cabeçalho move a janela sem lançar', moved.x < 400 && (await phase(page)) === 'ready', moved)
    await page.context().close()
  },

  async ataque() {
    const page = await open('ana', LINKED)
    const stored = async () =>
      lab.admin(
        async db =>
          (
            await db.query('select sheet_data->$2->$3->>$4 v from public.characters where id=$1', [
              DANTE,
              'resources',
              'pe',
              'current',
            ])
          ).rows[0].v
      )
    const pe = Number(await stored())
    const start = await count()
    const attack = async (...faces) => {
      await page.getByRole('button', {name: 'Rolar ataque de Katana'}).click()
      await ready(page)
      lab.next(...faces)
    }
    await attack(3, 9, 12)
    const text = await tray(page).innerText()
    check('o ataque prepara só o acerto', /3d20 • manter o maior • \+5/.test(text) && !/1d10/.test(text), text)
    check('mostra quem vê', /A campanha vê/.test(text))
    await page.waitForTimeout(1500)
    same('preparar o ataque não registra nada', [await count(), page.sent?.length ?? 0], [start, 0])
    await shot(page, 'ataque-preparado')
    await toss(page)
    const hit = await result(page)
    same('primeiro só o acerto: 17', [hit.totals, await count()], [[17], start + 1])
    check('embaixo, o botão de dano', await button(page, 'Rolar dano').isVisible())
    await shot(page, 'ataque-resultado')
    await button(page, 'Rolar dano').click()
    await ready(page)
    check('o dano espera outro gesto', /1d10/.test(await tray(page).innerText()) && (await count()) === start + 1)
    lab.next(7)
    await toss(page)
    const harm = await result(page)
    same('dano 10, em registro próprio', [harm.totals, harm.reading, await count()], [[10], 'd10=7', start + 2])
    same('sem crítico não há festa', await page.locator('.dice-crit-stamp').count(), 0)
    await finish(page)
    // Crítico: acerto em destaque, F5 no meio, dano multiplicado.
    await attack(20, 4, 11)
    await button(page, 'Lançar').click()
    const crit = await result(page)
    same(
      'crítico: 25 com o carimbo',
      [crit.totals, await page.locator('.dice-crit-stamp').innerText()],
      [[25], 'CRÍTICO!']
    )
    await page.waitForTimeout(260)
    await shot(page, 'critico-animacao')
    await page.waitForTimeout(1200)
    await shot(page, 'critico')
    const rows = await count()
    await page.reload()
    await result(page)
    same('F5 no crítico recupera o mesmo acerto', [(await result(page)).totals, await count()], [[25], rows])
    await button(page, 'Rolar dano crítico').click()
    await ready(page)
    check('dano crítico prepara 2d10', /2d10/.test(await tray(page).innerText()), await tray(page).innerText())
    await shot(page, 'critico-dano-preparado')
    lab.next(5, 6)
    await toss(page)
    const boom = await result(page)
    same('dano crítico 14, igual aos dados', [boom.totals, boom.reading], [[14], 'd10=5 d10=6'])
    same('dano crítico também comemora', await page.locator('.dice-crit-stamp').innerText(), 'DANO CRÍTICO!')
    await page.waitForTimeout(260)
    await shot(page, 'critico-dano-animacao')
    await finish(page)
    // A ficha muda entre o acerto e o dano: o crítico não se perde.
    await attack(20, 4, 11)
    await button(page, 'Lançar').click()
    await result(page)
    await lab.admin(db => db.query('update public.characters set revision=revision+1 where id=$1', [DANTE]))
    await button(page, 'Rolar dano crítico').click()
    await ready(page)
    lab.next(5, 6)
    await button(page, 'Lançar').click()
    await page.getByText(/continua valendo/).waitFor()
    await ready(page)
    lab.next(5, 6)
    await button(page, 'Lançar').click()
    same('ficha mudou no meio: o dano crítico sai do mesmo jeito', (await result(page)).totals, [14])
    await finish(page)
    await page.reload()
    await page.locator('.character-sheet-view').first().waitFor()
    await page.waitForTimeout(700)
    await page.getByRole('button', {name: 'Rolar dano avulso de Katana'}).click()
    await ready(page)
    lab.next(8)
    await button(page, 'Lançar').click()
    same('dano avulso espera o próprio lançamento', (await result(page)).totals, [11])
    await finish(page)
    // Ataque pago, com duplo clique no botão.
    await page.getByRole('button', {name: /Antielemento · 2 PE/}).click()
    await page.getByRole('button', {name: 'Atacar com Antielemento'}).click()
    await ready(page)
    check('avisa o custo antes', /2 PE ao lançar/.test(await tray(page).innerText()))
    same('preparar não cobra', Number(await stored()), pe)
    const paidFrom = await lab.rolls()
    lab.next(3, 9, 12, 7)
    await button(page, 'Lançar').dblclick()
    same('ataque pago também mostra só o acerto', (await result(page)).totals, [17])
    const fresh = async () => {
      const old = new Set(paidFrom.map(row => row.id))
      return (await lab.rolls()).filter(row => !old.has(row.id)).length
    }
    same('cobra uma vez, um registro', [Number(await stored()), await fresh()], [pe - 2, 1])
    await button(page, 'Rolar dano').click()
    await ready(page)
    await button(page, 'Lançar').click()
    const paid = await result(page)
    same('o dano pago aparece no segundo gesto, sem cobrar de novo', [paid.totals, paid.reading], [[10], 'd10=7'])
    same('sem novo registro', [Number(await stored()), await fresh()], [pe - 2, 1])
    await finish(page)
    await page.waitForTimeout(500)
    await page.getByRole('button', {name: /Acerto confirmado · rolar 4d8/}).click()
    await ready(page)
    check(
      'depois do acerto confirmado, os extras pedem outro gesto',
      /4d8/.test(await tray(page).innerText()) && (await fresh()) === 1
    )
    await button(page, 'Lançar').click()
    same('extras somam', (await result(page)).totals, [12])
    await finish(page)
    await page.getByRole('tab', {name: /Rituais/}).click()
    await page
      .getByRole('button', {name: /^Rolar 1d6/})
      .first()
      .click()
    await ready(page)
    check('ritual usa o mesmo preparo', /1d6/.test(await tray(page).innerText()))
    await button(page, 'Lançar').click()
    same('ritual rola uma vez', [(await result(page)).totals, await fresh()], [[3], 3])
    await page.context().close()
  },

  // O mestre rola ameaças e NPCs na mesma bandeja, na ficha e no painel de combate.
  async mestre() {
    const [threat, npc] = [uid(8801), uid(8802)]
    const claw = {type: 'Corpo a corpo', range: 'Curto', attribute: '', extraDice: 0, sides: 20, modifier: 0}
    await lab.admin(async db => {
      const creature = {
        ...blankCreature(),
        name: 'Enraizado',
        hp: {current: 60, max: 60},
        defense: 18,
        attacks: [
          {...claw, id: uid(8803), name: 'Garras Estalantes', dice: 4, bonus: 5, damage: '5d4', critical: '19/x2'},
        ],
      }
      const helena = emptySheet()
      helena.resources = {pv: {current: 18, max: 18}}
      for (const [id, kind, name, sheet] of [
        [
          threat,
          'creature',
          'Enraizado',
          {modules: {creature_v1: creature, creature_profile_v1: {primaryElement: 'morte'}}},
        ],
        [npc, 'npc', 'Helena', helena],
      ]) {
        await db.query(
          'insert into public.campaign_characters(id,campaign_id,kind,name,sheet_data) values($1,$2,$3,$4,$5)',
          [id, CASE, kind, name, sheet]
        )
        await db.query(
          `insert into public.tabletop_tokens(scene_id,campaign_character_id,display_name,x,y)
           select id,$1,$2,0.5,0.5 from public.tabletop_scenes where campaign_id=$3 and status='active'`,
          [id, name, CASE]
        )
      }
    })
    const page = await open('mestre', TABLE)
    await page.locator('.tt-battle-launch').click()
    const card = page.locator('.encounter-card', {hasText: 'Enraizado'})
    await card.getByRole('button', {name: /^Ataques e habilidades/}).click()
    await card.getByRole('button', {name: 'Atacar com Garras Estalantes'}).click()
    await ready(page)
    same('combate: Atacar só prepara', [await phase(page), await count()], ['ready', 0])
    await shot(page, 'mestre-atacar')
    lab.next(19, 19, 16, 5)
    await button(page, 'Lançar').click()
    const hit = await result(page)
    same('19 na margem 19: 24', hit.totals, [24])
    check('aparece o carimbo de crítico', await page.locator('.dice-crit-stamp').isVisible())
    await page.waitForTimeout(1200)
    await shot(page, 'mestre-critico')
    lab.next(4, 4, 4, 4, 4, 4, 4, 4, 4, 4)
    await button(page, 'Rolar dano crítico').click()
    await ready(page)
    check('o dano crítico já vem com 10d4', /10d4/.test(await tray(page).innerText()))
    await shot(page, 'mestre-dano-critico-pronto')
    await button(page, 'Lançar').click()
    same('dano crítico soma os dez dados', (await result(page)).totals, [40])
    await page.waitForTimeout(1200)
    await shot(page, 'mestre-dano-critico')
    await finish(page)
    const [a, b] = await lab.rolls()
    same(
      'gravado: acerto e dano ligados',
      [a.action_type, b.action_type, b.critical_source_roll_id],
      ['attack', 'damage', a.id]
    )
    same('só o mestre vê', [a.visibility, b.visibility], ['master', 'master'])
    // Acerto comum: o botão é o do dano normal.
    await card.getByRole('button', {name: 'Atacar com Garras Estalantes'}).click()
    await ready(page)
    lab.next(18, 2, 2, 2)
    await button(page, 'Lançar').click()
    await result(page)
    check('sem crítico, Rolar dano', await button(page, 'Rolar dano').isVisible())
    await button(page, 'Rolar dano').click()
    await ready(page)
    check('com 5d4', /\b5d4/.test(await tray(page).innerText()))
    await page.keyboard.press('Escape')
    // A vida mudou entre o acerto e o dano: o crítico continua valendo, como soma.
    await card.getByRole('button', {name: 'Atacar com Garras Estalantes'}).click()
    await ready(page)
    lab.next(20, 2, 2, 2)
    await button(page, 'Lançar').click()
    await result(page)
    await lab.admin(db =>
      db.query(
        "update public.campaign_characters set sheet_data=jsonb_set(sheet_data,'{modules,creature_v1,hp,current}','50') where id=$1",
        [threat]
      )
    )
    await button(page, 'Rolar dano crítico').click()
    await ready(page)
    await button(page, 'Lançar').click()
    await page.locator('.dice-tray-notice').waitFor()
    await button(page, 'Lançar').click()
    await result(page)
    same('ficha mudou: dez dados mesmo assim', (await lab.rolls()).at(-1).result.dice.length, 10)
    await finish(page)
    // NPC com ficha completa, no mesmo painel.
    const helena = page.locator('.encounter-card', {hasText: 'Helena'})
    await helena.getByRole('button', {name: /^Ataques e habilidades/}).click()
    await helena
      .getByRole('button', {name: /^Dados|Rolar dano avulso/})
      .first()
      .waitFor()
    await helena.getByRole('button', {name: /Rolar dano avulso/}).click()
    await ready(page)
    same('NPC no painel também usa a bandeja', await phase(page), 'ready')
    await shot(page, 'mestre-npc')
    await page.keyboard.press('Escape')
    // Ficha aberta por cima do mapa.
    await card.getByRole('button', {name: /^Abrir ficha/}).click()
    const sheet = page.locator('dialog.tt-sheet-modal')
    await sheet.getByRole('button', {name: 'Atacar com Garras Estalantes'}).click()
    await ready(page)
    check('na ficha aberta, a bandeja fica dentro da janela', (await sheet.locator('.dice-tray').count()) === 1)
    await shot(page, 'mestre-ficha')
    await page.keyboard.press('Escape')
    const phone = await open('mestre', TABLE, {width: 390, height: 844, visual: 'leve'})
    await phone.goto(`${lab.url}/campanhas/${CASE}/fichas/${threat}`)
    await button(phone, 'Atacar com Garras Estalantes').click()
    await phone.waitForTimeout(600)
    same('no celular, a ficha da ameaça abre a bandeja', await phase(phone), 'ready')
    await shot(phone, 'mestre-celular')
  },
  async mesa() {
    const [page, other, master] = await Promise.all([open('ana', TABLE), open('bruno', TABLE), open('mestre', TABLE)])
    await page
      .getByRole('button', {name: /Abrir ficha/})
      .first()
      .click()
    const sheet = page.locator('dialog.tt-sheet-modal')
    await sheet.locator('.character-sheet-view').waitFor()
    await page.waitForTimeout(700)
    const start = await count()
    await sheet
      .getByRole('button', {name: /Percepção/})
      .first()
      .click()
    await ready(page)
    check('na ficha flutuante a bandeja fica dentro da janela', (await sheet.locator('.dice-tray').count()) === 1)
    await page.waitForTimeout(10_000)
    same('dez segundos na janela: nada registrado', await count(), start)
    await shot(page, 'janela-percepcao')
    await page.keyboard.press('Escape')
    same('Escape fecha a bandeja, não a ficha', [await tray(page).count(), await sheet.count()], [0, 1])
    await sheet
      .getByRole('button', {name: /Percepção/})
      .first()
      .click()
    await ready(page)
    lab.next(3, 9, 18)
    const spied = []
    await other.exposeFunction('spy', text => spied.push(text)).catch(() => {})
    await toss(page)
    same('janela: 23', (await result(page)).totals, [23])
    await finish(page)
    await page.getByRole('button', {name: 'Fechar ficha'}).click()
    await page.waitForTimeout(400)
    // Livre sobre o mapa: nem token nem câmera se mexem.
    const world = () =>
      page.evaluate(() =>
        [...document.querySelectorAll('[style*="matrix"],[style*="translate"],.tt-token')]
          .filter(e => !e.closest('.dice-tray'))
          .map(e => e.getAttribute('style'))
          .join('|')
      )
    const tokens = () =>
      lab.admin(async db => (await db.query('select id,x,y from public.tabletop_tokens order by id')).rows)
    await page.getByRole('button', {name: 'Dados', exact: true}).first().click()
    await ready(page)
    await add(page, 20).click()
    await add(page, 6).click()
    await page.waitForTimeout(900)
    const [map, placed] = [await world(), JSON.stringify(await tokens())]
    const {center} = await grab(page)
    await shake(page, center, 3)
    await page.mouse.move(420, 380, {steps: 8})
    lab.next(6, 11)
    await page.mouse.up()
    // O histórico de quem lançou espera os dados pararem.
    await page.waitForTimeout(500)
    const early = await page.locator('.tt-roll-history').innerText()
    const free = await result(page)
    same('livre no tabletop soma', free.totals, [17])
    check('o histórico não adianta o resultado de quem lançou', !/Rolagem manual[\s\S]*17/.test(early), early)
    await page.waitForTimeout(400)
    check(
      'depois do cartão, o histórico mostra uma vez',
      (await page.locator('.tt-roll-history').innerText()).split('17').length === 2,
      await page.locator('.tt-roll-history').innerText()
    )
    await shot(page, 'tabletop-livre')
    same('mapa e tokens parados', [await world(), JSON.stringify(await tokens())], [map, placed])
    await finish(page)
    // Rolagem do mestre é secreta: outro jogador não a recebe.
    await master.getByRole('button', {name: 'Painel do Mestre'}).click()
    await master
      .locator('button', {hasText: /^Dados$/})
      .first()
      .click()
    await ready(master)
    await add(master, 12).click()
    await ready(master)
    check('mestre vê o aviso de sigilo', /Só o mestre vê/.test(await tray(master).innerText()))
    lab.next(12)
    await button(master, 'Lançar').click()
    await result(master)
    await other.getByRole('button', {name: 'Dados', exact: true}).first().click()
    await other.waitForTimeout(1500)
    const seen = await other.locator('.tt-roll-history').innerText()
    check('outro jogador vê as rolagens da campanha', /23/.test(seen) && /17/.test(seen), seen)
    check('e não vê a do mestre', !/12/.test(seen), seen)
    const visibility = (await lab.rolls()).at(-1).visibility
    same('gravada só para o mestre', visibility, 'master')
    for (const each of [page, other, master]) await each.context().close()
  },

  // Todas as 60 faces dos seis dados, em lançamentos mistos e repetidos, com o valor imposto só nesta bancada.
  async faces() {
    const page = await open('ana')
    await page.getByRole('tab', {name: /Dados/}).click()
    await ready(page)
    await page.locator('.dice-tray-formula summary').click()
    const every = [4, 6, 8, 10, 12, 20].flatMap(sides => Array.from({length: sides}, (_, i) => [sides, i + 1]))
    for (let turn = 0; turn < 6; turn++) {
      const dice = every.filter((_, index) => index % 6 === turn)
      const formula = [...new Set(dice.map(([sides]) => sides))]
        .map(sides => `${dice.filter(die => die[0] === sides).length}d${sides}`)
        .join('+')
      await page.getByLabel('Fórmula', {exact: true}).fill(formula)
      await page.keyboard.press('Enter')
      await ready(page)
      lab.next(...dice.map(die => die[1]))
      await page.locator('.dice-stage canvas').evaluate(node => delete node.dataset.reading)
      await button(page, 'Lançar').click()
      const got = await result(page)
      same(
        `${formula}: malha, cartão e servidor iguais`,
        [got.reading, got.faces],
        [
          dice.map(([sides, value]) => `d${sides}=${value}`).join(' '),
          dice.map(([sides, value]) => `${value} d${sides}`),
        ]
      )
      await finish(page)
    }
    await page.context().close()
  },

  async acessos() {
    const page = await open('ana')
    await page.getByLabel('Mais opções').click()
    await button(page, 'Bandeja de dados').click()
    await ready(page)
    same('o menu da ficha abre a bandeja vazia', await phase(page), 'empty')
    await add(page, 8).click()
    await skill(page, 'Percepção').click()
    check('perícia com soma montada pergunta antes', await button(page, 'Substituir').isVisible())
    await button(page, 'Cancelar sem lançar').click()
    // Layout próprio, com o bloco Dados: abre pelo botão, não sozinha.
    await button(page, 'Trocar layout').click()
    await page.locator('.layout-card', {hasText: 'Combate'}).first().click()
    await button(page, 'Usar layout').click()
    await page.locator('.layout-gallery').waitFor({state: 'detached'})
    await page.waitForTimeout(600)
    same('trocar o layout não abre a bandeja', await tray(page).count(), 0)
    await page
      .getByRole('button', {name: /Percepção/})
      .first()
      .click()
    await ready(page)
    lab.next(3, 9, 18)
    await button(page, 'Lançar').click()
    same('no layout personalizado a perícia também espera e dá 23', (await result(page)).totals, [23])
    await finish(page)
    await button(page, 'Abrir bandeja').first().click()
    await ready(page)
    same('o bloco Dados abre a mesma bandeja', [await phase(page), await tray(page).count()], ['empty', 1])
    await shot(page, 'layout-proprio')
    await page.context().close()
  },

  // O áudio é gravado na saída da página: confere o que soa de verdade, não só o que foi pedido.
  async sons() {
    const page = await open('ana')
    await page.evaluate(() => {
      window.heard = []
      const {start} = AudioBufferSourceNode.prototype
      AudioBufferSourceNode.prototype.start = function (...args) {
        window.heard.push(Number(this.buffer.duration.toFixed(2)))
        return start.apply(this, args)
      }
      const {connect} = AudioNode.prototype
      AudioNode.prototype.connect = function (target, ...rest) {
        if (target instanceof AudioDestinationNode) {
          const meter = (window.meter = target.context.createAnalyser())
          meter.fftSize = 2048
          connect.call(this, meter)
        }
        return connect.call(this, target, ...rest)
      }
      window.loudest = 0
      setInterval(() => {
        if (!window.meter) return
        const data = new Float32Array(2048)
        window.meter.getFloatTimeDomainData(data)
        window.loudest = Math.max(window.loudest, ...data.map(Math.abs))
      }, 30)
    })
    const DICE = 0.16,
      CRITICAL = 2.1,
      NATURAL = 1.3
    const taken = () =>
      page.evaluate(() => ({list: window.heard.splice(0), peak: [window.loudest, (window.loudest = 0)][0]}))
    const times = (list, length) => list.filter(value => value === length).length
    const roll = async (name, ...faces) => {
      await skill(page, name).click()
      await ready(page)
      lab.next(...faces)
      await button(page, 'Lançar').click()
      const got = await result(page)
      await page.waitForTimeout(500)
      return {got, sound: await taken()}
    }
    const plain = await roll('Percepção', 3, 9, 18)
    check('os dados batem na bandeja com som', times(plain.sound.list, DICE) >= 3 && plain.sound.peak > 0.02, plain)
    same(
      'sem 20, sem festa',
      [times(plain.sound.list, NATURAL), await page.locator('.dice-crit-stamp').count()],
      [0, 0]
    )
    await finish(page)
    const natural = await roll('Percepção', 3, 20, 18)
    same(
      '20 no dado: 25, carimbo e um sino só',
      [
        natural.got.totals,
        await page.locator('.dice-crit-stamp').innerText(),
        times(natural.sound.list, NATURAL),
        times(natural.sound.list, CRITICAL),
      ],
      [[25], '20 NATURAL!', 1, 0]
    )
    check(
      'leitor de tela ouve o 20 natural',
      /20 natural!/.test(await tray(page).getByRole('status').first().innerText())
    )
    await shot(page, 'vinte-natural')
    await finish(page)
    // Atributo zero: vale o menor, então um 20 descartado não comemora.
    await page
      .getByRole('button', {name: /intelecto/i})
      .first()
      .click()
    await ready(page)
    lab.next(20, 4)
    await button(page, 'Lançar').click()
    await result(page)
    same('20 descartado não comemora', await page.locator('.dice-crit-stamp').count(), 0)
    await finish(page)
    // Configurações.
    await page.getByRole('button', {name: 'Configurações', exact: true}).click()
    const panel = page.getByRole('dialog', {name: 'Configurações de som'})
    await panel.waitFor()
    await shot(page, 'configuracoes-som')
    await taken()
    await panel.getByRole('button', {name: 'Ouvir: Crítico e 20 natural'}).click()
    await page.waitForTimeout(400)
    same('ouvir toca o crítico', (await taken()).list, [CRITICAL])
    await panel.getByLabel('Volume: Dados').fill('0')
    same('o volume fica guardado', await page.evaluate(() => JSON.parse(localStorage['mesa:sons']).dice), 0)
    check('som zerado não tem amostra', await panel.getByRole('button', {name: 'Ouvir: Dados'}).isDisabled())
    await panel.getByLabel('Volume: Dados').fill('70')
    await panel.getByRole('button', {name: 'Silenciar tudo'}).click()
    await page.keyboard.press('Escape')
    same('Escape fecha as configurações', await panel.count(), 0)
    await page.waitForTimeout(2200)
    await taken()
    const mute = await roll('Percepção', 3, 20, 18)
    same('mudo: a animação fica e nada soa', [mute.sound.list, mute.sound.peak < 0.001], [[], true])
    await finish(page)
    await page.reload()
    await page.getByRole('button', {name: 'Configurações (sons desligados)'}).waitFor()
    check('continua mudo depois de recarregar', true)
    await page.context().close()
    // Visual leve: mesmo som, sem o 3D.
    const phone = await open('ana', SHEET, {width: 360, height: 740, visual: 'leve'})
    const wide = await phone.evaluate(() => document.documentElement.scrollWidth)
    check('o topo cabe em 360 px', wide <= 360, wide)
    await phone.getByRole('button', {name: 'Configurações', exact: true}).click()
    const box = await phone.getByRole('dialog', {name: 'Configurações de som'}).boundingBox()
    check('o painel cabe em 360 px', box.x >= 0 && box.x + box.width <= 360, box)
    await shot(phone, 'configuracoes-celular')
    await phone.context().close()
  },

  async rede() {
    const page = await open('ana')
    const start = await count()
    // Resposta lenta: os dados não param nem mostram número antes dela.
    network = () => new Promise(done => setTimeout(done, 3500))
    await skill(page, 'Percepção').click()
    await ready(page)
    await page.locator('.dice-stage canvas').evaluate(node => delete node.dataset.reading)
    lab.next(3, 9, 18)
    await toss(page)
    await page.waitForTimeout(2400)
    check(
      'sem resposta: Aguardando resultado, sem cartão nem face parada',
      (await page.locator('.dice-stage-wait').isVisible()) &&
        !(await page.locator('.dice-result').count()) &&
        !(await page.locator('.dice-stage canvas').getAttribute('data-reading'))
    )
    await shot(page, 'aguardando')
    same('chega e confere', (await result(page)).reading, 'd20=3 d20=9 d20=18')
    await finish(page)
    // A resposta se perde depois de gravada: repete o mesmo id.
    let lost = 0
    network = ({route}) => {
      if (lost++) return undefined
      void route.abort('connectionreset')
      return false
    }
    await skill(page, 'Percepção').click()
    await ready(page)
    lab.next(2, 10, 15, 20, 20, 20)
    page.sent = []
    await button(page, 'Lançar').click()
    same('resposta perdida: o resultado gravado volta', (await result(page)).totals, [20])
    same(
      'dois pedidos, um id, um registro',
      [page.sent.length, new Set(page.sent.map(b => b.command_id)).size, await count()],
      [2, 1, start + 2]
    )
    await finish(page)
    // F5 com o lançamento no ar.
    network = ({route}) => {
      void route.abort('connectionreset')
      return false
    }
    await skill(page, 'Percepção').click()
    await ready(page)
    lab.next(5, 6, 13, 20, 20, 20)
    await button(page, 'Lançar').click()
    await page.waitForTimeout(600)
    network = null
    await page.reload()
    same('F5 recupera o mesmo lançamento', (await result(page)).totals, [18])
    same('sem rolar de novo', await count(), start + 3)
    await finish(page)
    await page.reload()
    await page.locator('.character-sheet-view').first().waitFor()
    await page.waitForTimeout(700)
    same('depois disso a bandeja não volta sozinha', await tray(page).count(), 0)
    // Sem rede por mais tempo que as tentativas, e a volta.
    network = ({route}) => {
      void route.abort('connectionreset')
      return false
    }
    await skill(page, 'Percepção').click()
    await ready(page)
    lab.next(7, 8, 9, 20, 20, 20)
    await button(page, 'Lançar').click()
    await button(page, 'Consultar de novo').waitFor({timeout: 12000})
    await shot(page, 'incerto')
    network = null
    await page.evaluate(() => window.dispatchEvent(new Event('online')))
    same('reconexão traz o mesmo resultado', (await result(page)).totals, [14])
    same('ainda um registro', await count(), start + 4)
    await finish(page)
    // Fechar depois de enviar só esconde.
    network = () => new Promise(done => setTimeout(done, 1500))
    await skill(page, 'Percepção').click()
    await ready(page)
    lab.next(1, 2, 16)
    await button(page, 'Lançar').click()
    await page.keyboard.press('Escape')
    same('fechar esconde', await tray(page).count(), 0)
    await page.locator('.mesa-roll-card').waitFor()
    check('e o resultado aparece no aviso', /21/.test(await page.locator('.mesa-roll-card').innerText()))
    same('sem repetir', await count(), start + 5)
    network = null
    // Recusa clara do servidor.
    await page.route(/dice-roll$/, route =>
      route.fulfill({
        status: 422,
        headers: {'access-control-allow-origin': '*'},
        json: {error: 'Perícia indisponível.'},
      })
    )
    await page.waitForTimeout(300)
    await skill(page, 'Percepção').click()
    await ready(page)
    await button(page, 'Lançar').click()
    await page.locator('.dice-tray-notice').waitFor()
    same(
      'recusa devolve os dados e explica',
      [await phase(page), await page.locator('.dice-tray-notice').innerText(), await count()],
      ['ready', 'Perícia indisponível.', start + 5]
    )
    await page.context().close()
  },

  async leve() {
    // Movimento reduzido.
    const calm = await open('ana', SHEET, {visual: '', reducedMotion: 'reduce'})
    await skill(calm, 'Percepção').click()
    await ready(calm)
    same('movimento reduzido usa o visual leve', await calm.locator('.dice-stage').getAttribute('data-visual'), 'leve')
    lab.next(3, 9, 18)
    const die = await calm.locator('[data-die]').first().boundingBox()
    await calm.mouse.move(die.x + 30, die.y + 30)
    await calm.mouse.down()
    await calm.mouse.move(die.x + 80, die.y + 60, {steps: 6})
    await shot(calm, 'leve-na-mao')
    await calm.mouse.up()
    same('mesmo gesto e mesma conta', (await result(calm)).totals, [23])
    await shot(calm, 'leve')
    await calm.context().close()
    // Sem WebGL.
    const flat = await open('ana')
    await flat.evaluate(() => {
      const real = HTMLCanvasElement.prototype.getContext
      HTMLCanvasElement.prototype.getContext = function (kind, ...rest) {
        return kind.startsWith('webgl') ? null : real.call(this, kind, ...rest)
      }
    })
    await skill(flat, 'Percepção').click()
    await flat.locator('.dice-stage[data-visual=leve]').waitFor()
    lab.next(3, 9, 18)
    await button(flat, 'Lançar').click()
    same('sem WebGL a jogada continua', (await result(flat)).totals, [23])
    await flat.context().close()
    // O 3D cai com os dados no ar.
    const crash = await open('ana')
    await skill(crash, 'Percepção').click()
    await ready(crash)
    network = () => new Promise(done => setTimeout(done, 700))
    lab.next(3, 9, 18)
    const before = await count()
    await button(crash, 'Lançar').click()
    await crash
      .locator('.dice-stage canvas')
      .evaluate(node => node.getContext('webgl2').getExtension('WEBGL_lose_context').loseContext())
    same(
      'queda do 3D no meio: resultado confirmado, sem novo sorteio',
      [(await result(crash)).totals, await count()],
      [[23], before + 1]
    )
    network = null
    await finish(crash)
    await crash.reload()
    // O arquivo da cena não carrega.
    await crash.route(/dice-scene/, route => route.abort())
    await crash.locator('.character-sheet-view').first().waitFor()
    await crash.waitForTimeout(600)
    await skill(crash, 'Percepção').click()
    await crash.locator('.dice-stage[data-visual=leve]').waitFor()
    check('falha ao baixar o 3D cai no visual leve', await button(crash, 'Lançar').isEnabled())
    await crash.context().close()
    // Abrir e fechar muitas vezes não acumula contextos nem camadas.
    const many = await open('ana')
    const warnings = []
    many.on('console', message => /context/i.test(message.text()) && warnings.push(message.text()))
    for (let i = 0; i < 20; i++) {
      await skill(many, 'Percepção').click()
      await many.locator('.dice-stage[data-ready]').waitFor()
      await many.keyboard.press('Escape')
    }
    same('vinte aberturas: sem sobra', [warnings, await many.locator('.dice-tray-host, canvas').count()], [[], 0])
    await many.context().close()
  },

  // O número que para na bandeja é o do resultado, mesmo com resposta lenta e a cena reaproveitada.
  async numeros() {
    const page = await open('ana')
    await page.getByRole('tab', {name: /Dados/}).click()
    await ready(page)
    await add(page, 20).click()
    await add(page, 6).click()
    await ready(page)
    for (const [wait, d6, d20] of [
      [0, 2, 7],
      [1800, 5, 1],
      [1800, 3, 13],
      [400, 6, 20],
    ]) {
      network = wait ? () => new Promise(done => setTimeout(done, wait)) : null
      lab.next(d6, d20)
      await button(page, 'Lançar').click()
      const got = await result(page)
      same(
        `resposta em ${wait} ms: dado e cartão iguais`,
        [got.reading, got.totals],
        [`d6=${d6} d20=${d20}`, [d6 + d20]]
      )
      await button(page, 'Preparar novamente').click()
      await ready(page)
    }
    network = null
    await page.context().close()
  },

  // Nome da perícia abre os dados; o grau abre a troca rápida.
  async graus() {
    const page = await open('ana')
    const grade = name => page.getByRole('button', {name: new RegExp(`^Grau de ${name}:`)})
    const pickGrade = label => page.getByRole('menuitemradio', {name: new RegExp(`^${label}`)}).click()
    const before = await count()
    await button(page, 'Percepção').click()
    await ready(page)
    check('clicar no nome abre a bandeja com 3d20', /Percepção[\s\S]*3d20/.test(await tray(page).innerText()))
    same('sem rolar', await count(), before)
    await page.keyboard.press('Escape')
    await grade('Atletismo').click()
    await shot(page, 'grau')
    await pickGrade('Veterano')
    same('trocou para veterano', await grade('Atletismo').innerText(), 'Veterano')
    same('a janelinha fechou', await page.locator('.grade-menu').count(), 0)
    const passed = []
    for (let i = 0; i < 6; i++) {
      await grade('Artes').click()
      await grade('Religião').click()
      await page.waitForTimeout(120)
      passed.push(
        await page
          .locator('.grade-menu')
          .getAttribute('aria-label', {timeout: 500})
          .catch(() => 'fechou')
      )
      if (i < 5) await page.keyboard.press('Escape')
      if (i < 5) await page.waitForTimeout(420)
    }
    same('um clique passa para outra perícia, sempre', [...new Set(passed)], ['Grau de Religião'])
    await pickGrade('Expert')
    await grade('Religião').click()
    await grade('Religião').click()
    same('clicar de novo fecha', await page.locator('.grade-menu').count(), 0)
    await page.waitForTimeout(450)
    await grade('Religião').click()
    await page.keyboard.press('ArrowUp')
    await page.keyboard.press('Enter')
    same('pelo teclado', await grade('Religião').innerText(), 'Veterano')
    await grade('Religião').click()
    await page.keyboard.press('Escape')
    same('Escape fecha', await page.locator('.grade-menu').count(), 0)
    await page.waitForTimeout(3000)
    await page.reload()
    await grade('Atletismo').waitFor()
    same(
      'ficou gravado',
      [await grade('Atletismo').innerText(), await grade('Religião').innerText()],
      ['Veterano', 'Veterano']
    )
    await page.context().close()
    const phone = await open('ana', SHEET, {width: 390, height: 844, hasTouch: true, isMobile: true})
    const last = phone.getByRole('button', {name: /^Grau de Vontade:/})
    await last.scrollIntoViewIfNeeded()
    await last.tap()
    const box = await phone.locator('.grade-menu').boundingBox()
    check(
      'no celular cabe na tela',
      box.x >= 0 && box.x + box.width <= 390 && box.y >= 0 && box.y + box.height <= 844,
      box
    )
    await shot(phone, 'grau-celular')
    await phone.context().close()
  },

  // Os dados seguem a cor da ficha: o elemento ou, antes do NEX 50%, a classe.
  async cores() {
    const paint = (nex, affinity, id) =>
      lab.admin(async db => {
        await db.exec('alter table public.characters disable trigger user')
        await db.query(
          `update public.characters set sheet_data=jsonb_set(sheet_data,'{identity}',
             (sheet_data->'identity') - 'affinity' || jsonb_strip_nulls(jsonb_build_object('nex',$2::int,'affinity',$3::text,
               'class',(sheet_data->'identity'->'class') || jsonb_build_object('id',$4::text)))) where id=$1`,
          [DANTE, nex, affinity, id]
        )
        await db.exec('alter table public.characters enable trigger user')
      })
    const {rows} = await lab.admin(db =>
      db.query("select sheet_data->'identity' as identity from public.characters where id=$1", [DANTE])
    )
    const cases = [
      ['sangue', 50, 'sangue', 'combatente'],
      ['morte', 50, 'morte', 'combatente'],
      ['conhecimento', 50, 'conhecimento', 'combatente'],
      ['energia', 50, 'energia', 'combatente'],
      ['medo', 50, 'medo', 'combatente'],
      ['combatente', 20, null, 'combatente'],
      ['especialista', 20, null, 'especialista'],
      ['ocultista', 20, null, 'ocultista'],
    ]
    for (const [theme, ...identity] of cases) {
      await paint(...identity)
      const page = await open('ana')
      await skill(page, 'Percepção').click()
      await ready(page)
      same(`ficha de ${theme}: dados de ${theme}`, await tray(page).getAttribute('data-theme'), theme)
      await shot(page, `cor-${theme}`)
      await page.context().close()
    }
    await paint(50, 'energia', 'combatente')
    const attack = await open('ana')
    await attack.getByRole('button', {name: 'Rolar ataque de Katana'}).click()
    await ready(attack)
    await shot(attack, 'cor-ataque')
    await attack.context().close()
    const light = await open('ana', SHEET, {visual: 'leve'})
    await skill(light, 'Percepção').click()
    await ready(light)
    same(
      'visual leve com a mesma cor',
      await light
        .locator('.dice-light-die .dice-glyph-outline')
        .first()
        .evaluate(node => getComputedStyle(node).fill),
      'rgb(122, 62, 198)'
    )
    await shot(light, 'cor-leve')
    await light.context().close()
    const table = await open('ana', TABLE)
    await table.getByRole('button', {name: 'Dados', exact: true}).first().click()
    await ready(table)
    await add(table, 20).click()
    await table.waitForTimeout(500)
    same('Dados do Tabletop usa a cor da própria ficha', await tray(table).getAttribute('data-theme'), 'energia')
    await shot(table, 'cor-mesa')
    await table.context().close()
    await lab.admin(async db => {
      await db.exec('alter table public.characters disable trigger user')
      await db.query(
        "update public.characters set sheet_data=jsonb_set(sheet_data,'{identity}',$2::jsonb) where id=$1",
        [DANTE, JSON.stringify(rows[0].identity)]
      )
      await db.exec('alter table public.characters enable trigger user')
    })
  },

  async celular() {
    const phone = await open('ana', SHEET, {
      width: 390,
      height: 844,
      hasTouch: true,
      isMobile: true,
      deviceScaleFactor: 2,
    })
    const before = await count()
    const target = skill(phone, 'Percepção')
    await target.scrollIntoViewIfNeeded()
    await target.tap()
    await ready(phone)
    const box = await tray(phone).boundingBox()
    check(
      'painel inferior, largura inteira',
      Math.abs(box.width - 390) < 1 && Math.abs(box.y + box.height - 844) < 2,
      box
    )
    await shot(phone, 'celular-percepcao')
    const cdp = await phone.context().newCDPSession(phone)
    const touch = (type, ...points) =>
      cdp.send('Input.dispatchTouchEvent', {type, touchPoints: points.map(([x, y, id]) => ({x, y, id}))})
    const stage = await phone.locator('.dice-stage').boundingBox()
    const c = [stage.x + stage.width / 2, stage.y + stage.height / 2]
    let at
    for (const [dx, dy] of [
      [0, -18],
      [0, 0],
      [-20, 12],
      [20, 12],
      [0, -30],
      [-28, 18],
      [28, 18],
    ]) {
      at = [c[0] + dx, c[1] + dy]
      await touch('touchStart', [...at, 1])
      if ((await phase(phone)) === 'held') break
      await touch('touchEnd')
    }
    same('o dedo pega os dados', await phase(phone), 'held')
    await touch('touchMove', [at[0] + 6, at[1] + 4, 1])
    await touch('touchEnd')
    same('toque curto não lança', [await phase(phone), await count()], ['ready', before])
    await phone.waitForTimeout(500)
    const scrolled = await phone.evaluate(() => scrollY)
    await touch('touchStart', [...at, 1])
    if ((await phase(phone)) !== 'held')
      await touch('touchEnd').then(() => touch('touchStart', [at[0] + 8, at[1] + 6, 1]))
    await touch('touchMove', [at[0] + 40, at[1] - 30, 1])
    await touch('touchStart', [at[0] + 40, at[1] - 30, 1], [c[0] - 90, c[1] + 60, 2])
    await touch('touchMove', [at[0] - 50, at[1] + 30, 1], [c[0] - 90, c[1] - 90, 2])
    // Um toque a menos na lista: o segundo dedo saiu.
    await touch('touchMove', [at[0] - 49, at[1] + 30, 1])
    same('o segundo dedo é ignorado', [await phase(phone), await count()], ['held', before])
    lab.next(3, 9, 18)
    for (let i = 0; i < 4; i++) await touch('touchMove', [at[0] - 50 + i * 25, at[1] + 30 - i * 12, 1])
    await touch('touchEnd')
    same('lançar com o dedo', (await result(phone)).totals, [23])
    same('a página não rolou durante o gesto', await phone.evaluate(() => scrollY), scrolled)
    await shot(phone, 'celular-resultado')
    await finish(phone)
    await phone.evaluate(() => scrollBy(0, 200))
    check('com a bandeja fechada a página rola', (await phone.evaluate(() => scrollY)) !== scrolled || scrolled > 0)
    await phone.getByRole('tab', {name: /Dados/}).tap()
    await ready(phone)
    for (const sides of [20, 20, 6]) await add(phone, sides).tap()
    await ready(phone)
    const small = await phone.locator('.dice-tray button:visible').evaluateAll(all =>
      all
        .map(b => [b.getAttribute('aria-label') ?? b.textContent, b.getBoundingClientRect()])
        .filter(([, r]) => r.width < 36 || r.height < 36)
        .map(([n]) => n)
    )
    same('controles com tamanho de toque', small, [])
    const throwing = await phone.locator('.dice-tray-throw').boundingBox()
    check('Lançar fica visível no celular', throwing.y + throwing.height <= 844, throwing)
    await shot(phone, 'celular-livre')
    await phone.context().close()
    const narrow = await open('ana', SHEET, {width: 800, height: 560})
    await skill(narrow, 'Percepção').click()
    await ready(narrow)
    const fit = await tray(narrow).boundingBox()
    check('janela baixa: o painel cabe inteiro', fit.y >= 0 && fit.y + fit.height <= 560, fit)
    const go = await narrow.locator('.dice-tray-throw').boundingBox()
    check('e o botão fica à vista', go.y + go.height <= 560, go)
    await shot(narrow, 'janela-baixa')
    await narrow.context().close()
  },
}

for (const [name, run] of Object.entries(groups)) {
  if (only && !only.includes(name)) continue
  console.log(`# ${name}`)
  network = null
  lab.next()
  try {
    await run()
  } catch (cause) {
    check(`${name} terminou`, false, cause.message.split('\n').slice(0, 6).join(' | '))
    if (out)
      for (const context of lab.browser.contexts())
        for (const page of context.pages()) await page.screenshot({path: `${out}/erro-${name}.png`}).catch(() => {})
  }
  for (const context of lab.browser.contexts()) await context.close().catch(() => {})
}
same('nenhum erro de página', problems, [])
console.log(`${passed} ok, ${failed} falha(s)`)
await lab.stop()
process.exit(failed ? 1 : 0)
