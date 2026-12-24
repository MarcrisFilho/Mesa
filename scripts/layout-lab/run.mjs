// Verificação do editor de layout num navegador de verdade, com fichas inventadas e banco em memória.
// Uso: node scripts/layout-lab/run.mjs [--sem-build] [--so=nome] [--saida=pasta]
import {mkdirSync} from 'node:fs'
import {openLayoutLab, DANTE, DANTE_LINK, LIA, CASE, uid} from './lab.mjs'

const arg = name => process.argv.find(value => value.startsWith(`--${name}=`))?.slice(name.length + 3)
const only = arg('so')
const out = arg('saida')
if (out) mkdirSync(out, {recursive: true})
const lab = await openLayoutLab({rebuild: !process.argv.includes('--sem-build')})
const results = []
const check = (name, ok, detail = '') => {
  results.push(Boolean(ok))
  console.log(`${ok ? 'ok ' : 'FALHOU'} ${name}${ok || detail === '' ? '' : ` -> ${JSON.stringify(detail)}`}`)
}
const same = (name, got, want) => check(name, JSON.stringify(got) === JSON.stringify(want), {got, want})
const SHEET = '/personagens/' + DANTE
const pages = []
async function open(who, path = SHEET, width = 1440, height = 900, options = {}) {
  const page = await lab.enter(who, path, {viewport: {width, height}, ...options})
  page.setDefaultTimeout(12000)
  page.problems = []
  page.on('pageerror', error => page.problems.push(error.message))
  page.on('dialog', dialog => {
    page.asked = dialog.message()
    void (page.refuse ? dialog.dismiss() : dialog.accept())
  })
  pages.push(page)
  await ready(page)
  return page
}
const ready = page => page.locator('.character-sheet-view').first().waitFor()
const settle = page => page.waitForTimeout(350)
const shot = (page, name) => out && page.screenshot({path: `${out}/${name}.png`})
const stored = (who, column = 'character_id', id = DANTE) =>
  lab.admin(async db => {
    const {rows} = await db.query(
      `select p.revision,p.document from public.sheet_layout_preferences p join public.managed_accounts a on a.user_id=p.user_id
       where a.username=$1 and p.${column}=$2`,
      [who, id]
    )
    return rows[0] ?? null
  })
const gallery = page => page.getByRole('button', {name: 'Trocar layout'}).click()
async function pick(page, name) {
  await gallery(page)
  await page.locator('.layout-card', {hasText: name}).first().click()
  await page.getByRole('button', {name: 'Usar layout'}).click()
  await page.locator('.layout-gallery').waitFor({state: 'detached'})
  await settle(page)
}
const node = (page, block) =>
  page.locator(`.layout-canvas [data-node]`, {has: page.locator(`.layout-handle[aria-label^="Mover ${block}"]`)})
const places = page =>
  page.evaluate(() =>
    Object.fromEntries(
      [...document.querySelectorAll('.layout-surface [data-node]')].map(element => [
        element.getAttribute('aria-label'),
        [element.offsetLeft, element.offsetTop, element.offsetWidth].map(Math.round),
      ])
    )
  )
async function drag(page, from, to, steps = 10) {
  const box = await from.boundingBox()
  const start = [box.x + Math.min(14, box.width / 2), box.y + box.height / 2]
  await page.mouse.move(...start)
  await page.mouse.down()
  await page.mouse.move(start[0] + 8, start[1] + 8)
  const end = typeof to === 'function' ? await to(start) : to
  await page.mouse.move(...end, {steps})
  return () => page.mouse.up()
}
async function cell(page, x, y) {
  const box = await page.locator('.layout-canvas').boundingBox()
  const cols = 12
  const scale = await page.evaluate(() => {
    const canvas = document.querySelector('.layout-canvas')
    return canvas.getBoundingClientRect().width / canvas.offsetWidth
  })
  return [box.x + (box.width / cols) * (x + 0.4), box.y + (80 * y + 18) * scale]
}
const library = page => page.locator('.layout-panel-tabs button').first().click()
async function add(page, block, at) {
  await library(page)
  if (!at) return page.getByRole('button', {name: `Adicionar ${block}`, exact: true}).click()
  await page.getByRole('button', {name: `Escolher lugar para ${block}`}).click()
  await page.mouse.click(...(await cell(page, ...at)))
}
const save = async page => {
  await page.getByRole('button', {name: /^(Salvar e usar|Salvar para esta janela)$/}).click()
  await page.locator('.layout-editor').waitFor({state: 'detached'})
  await settle(page)
}
const reset = (who, id = who === 'bruno' ? uid(300) : LIA) =>
  lab.admin(db =>
    db.query(
      'delete from public.sheet_layout_preferences where user_id=(select user_id from public.managed_accounts where username=$1) and (character_id=$2 or campaign_character_id=$3)',
      [who, id, DANTE_LINK]
    )
  )

const scenarios = {
  // O exemplo de aceite do pedido, começando do zero.
  async aceite() {
    const page = await open('ana')
    const before = lab.calls.length
    await gallery(page)
    await page.getByRole('button', {name: 'Começar do zero'}).click()
    await page.getByRole('heading', {name: 'Nenhum bloco na ficha'}).waitFor()
    check(
      'começar do zero oferece adicionar e restaurar',
      await page.getByRole('button', {name: 'Restaurar original'}).isVisible()
    )
    await add(page, 'Atributos')
    await add(page, 'Retrato', [8, 0])
    await add(page, 'Identidade', [8, 4])
    await add(page, 'Inventário', [4, 0])
    await add(page, 'Dados', [4, 4])
    await add(page, 'Rituais', [4, 8])
    same(
      'busca da biblioteca ignora acento',
      await (async () => {
        await library(page)
        await page.getByLabel('Buscar bloco').fill('pericias')
        const found = await page.locator('.layout-library li').count()
        await page.getByLabel('Buscar bloco').fill('')
        return found
      })(),
      1
    )
    // Junta arrastando sobre "Juntar em abas".
    let drop = await drag(page, node(page, 'Dados').locator('.layout-handle'), async () => {
      const target = await node(page, 'Inventário').locator('.layout-join').boundingBox()
      return [target.x + 60, target.y + 14]
    })
    check('juntar em abas fica destacado', await page.locator('.layout-join[data-over]').isVisible())
    await shot(page, 'editor-juntar')
    await drop()
    await page.locator('.layout-inspector').getByText('Abas do grupo').waitFor()
    await node(page, 'Rituais').locator('.layout-handle').click()
    await page.getByLabel('Agrupar com').selectOption({label: 'Inventário / Dados'})
    same('grupo com três abas, na ordem', await page.locator('.layout-canvas [data-chip]').allTextContents(), [
      'Inventário',
      'Dados',
      'Rituais',
    ])
    // Tira Dados do grupo e põe abaixo.
    drop = await drag(page, page.locator('[data-chip="dice"]'), () => cell(page, 4, 9))
    await drop()
    same('Dados saiu do grupo', await page.locator('.layout-canvas [data-chip]').allTextContents(), [
      'Inventário',
      'Rituais',
    ])
    // Oculta o retrato e traz de volta.
    await node(page, 'Retrato').locator('.layout-handle').click()
    await page.locator('.layout-inspector').getByRole('button', {name: 'Ocultar'}).click()
    same('retrato oculto', await node(page, 'Retrato').count(), 0)
    await add(page, 'Retrato', [8, 0])
    same('retrato de volta', await node(page, 'Retrato').count(), 1)
    await page.getByLabel('Nome do layout').fill('Mesa de sábado')
    await shot(page, 'editor')
    await save(page)
    const layout = await places(page)
    check('Atributos à esquerda', layout.Atributos?.[0] === 0, layout)
    check(
      'Retrato e Identidade à direita',
      layout.Retrato[0] > 800 && layout.Identidade[0] === layout.Retrato[0],
      layout
    )
    check('Dados abaixo do grupo', layout.Dados[1] > layout['Inventário / Rituais'][1], layout)
    await shot(page, 'aceite')
    await page.reload()
    await page.locator('.layout-surface').waitFor()
    await page.waitForTimeout(900)
    same('F5 mantém a organização', await places(page), layout)
    const other = await open('ana')
    await other.locator('.layout-surface').waitFor()
    await other.waitForTimeout(900)
    same('nova sessão mostra a mesma organização', await places(other), layout)
    const master = await open('mestre', `/campanhas/${CASE}/fichas/${DANTE_LINK}`)
    await master.locator('.sheet-regions').waitFor()
    same('o mestre continua na própria visualização', await master.locator('.layout-surface').count(), 0)
    same('editar não disparou nenhuma ação de jogo', lab.calls.length, before)
    // Outro personagem da mesma conta não é afetado.
    await other.goto(lab.url + '/personagens/' + LIA)
    await other.locator('.sheet-regions').waitFor()
    same('segundo personagem segue na original', await other.locator('.layout-surface').count(), 0)
  },

  async original() {
    const page = await open('ana', '/personagens/' + LIA)
    const html = () =>
      page
        .locator('.character-sheet-view')
        .evaluate(element => element.outerHTML.replace(/(:r|_r_|«r)[0-9a-z]+(:|_|»)/g, ''))
    await page.waitForTimeout(700)
    const before = await html()
    await pick(page, 'Combate')
    await pick(page, 'Ficha original')
    await page.waitForTimeout(700)
    same('voltar à original devolve a mesma ficha', (await html()) === before, true)
    // Editar a original, cancelar, salvar como, duplicar, renomear, excluir.
    await gallery(page)
    await page.getByRole('button', {name: 'Editar atual'}).click()
    await page.locator('.layout-canvas').waitFor()
    same('a original vira 7 áreas editáveis', await page.locator('.layout-canvas [data-node]').count(), 7)
    await node(page, 'Perícias').locator('.layout-handle').click()
    await page.locator('.layout-inspector').getByRole('button', {name: 'Ocultar'}).click()
    page.refuse = true
    await page.getByRole('button', {name: 'Cancelar'}).click()
    check(
      'sair com mudança pede confirmação',
      /Sair sem salvar/.test(page.asked) && (await page.locator('.layout-editor').isVisible())
    )
    page.refuse = false
    await page.getByRole('button', {name: 'Cancelar'}).click()
    await page.locator('.sheet-regions').waitFor()
    await page.waitForTimeout(500)
    same('cancelar volta à original', (await html()) === before, true)
    await gallery(page)
    await page.locator('.layout-card', {hasText: 'Rituais'}).click()
    await page.getByRole('button', {name: 'Personalizar'}).click()
    await page.getByRole('button', {name: 'Salvar como'}).click()
    await page.getByLabel('Nome da cópia').fill('Ritualista')
    await page.getByRole('button', {name: 'Salvar cópia e usar'}).click()
    await page.locator('.layout-surface').waitFor()
    await gallery(page)
    await page.locator('.layout-card', {hasText: 'Ritualista'}).click()
    await page.getByRole('button', {name: 'Duplicar'}).click()
    await page.locator('.layout-card', {hasText: 'Ritualista (cópia)'}).click()
    await page.getByRole('button', {name: 'Renomear'}).click()
    await page.getByLabel('Nome do layout').fill('Só leitura')
    await page.getByRole('button', {name: 'Salvar nome'}).click()
    await page.locator('.layout-card', {hasText: 'Só leitura'}).waitFor()
    await shot(page, 'galeria')
    await page.locator('.layout-card', {hasText: /^Ritualista/}).click()
    await page.getByRole('button', {name: 'Excluir'}).click()
    await page.getByText('Layout excluído.').waitFor()
    const doc = (await stored('ana', 'character_id', LIA)).document
    same(
      'excluir o ativo volta à original e mantém os outros',
      [doc.active.full, doc.layouts.map(entry => entry.name)],
      ['original', ['Só leitura']]
    )
    await page.keyboard.press('Escape')
    await page.locator('.sheet-regions').waitFor()
  },

  async rolagens() {
    // Bruno tem a própria ficha; aqui a de Dante é usada pelo mestre, com o mesmo fluxo da original.
    const page = await open('mestre', `/campanhas/${CASE}/fichas/${DANTE_LINK}`)
    const roll = async () => {
      const from = lab.calls.length
      for (const [tab, selector] of [
        ['Ataques', '.attribute-wheel-agility'],
        ['Ataques', '.skill-compact .dice-action'],
        ['Ataques', '.attack-entry:nth-of-type(2) .attack-hit, .attack-entry + .attack-entry .attack-hit'],
        [
          'Rituais',
          '.ritual-roll, .rituals-panel .ritual-card button:has-text("1d6"), .rituals-panel button:has-text("1d6")',
        ],
      ]) {
        const target = page.getByRole('tab', {name: tab === 'Ataques' ? /^(Ataques|Combate)$/ : tab})
        if (await target.count()) await target.first().click()
        const button = page.locator(selector).first()
        await button.waitFor()
        await page.waitForTimeout(150)
        const count = lab.calls.length
        await button.click()
        for (let i = 0; i < 40 && lab.calls.length === count; i++) await page.waitForTimeout(100)
        await page.waitForTimeout(250)
      }
      return lab.calls
        .slice(from)
        .filter(call => call.user === 'mestre')
        .map(({name, body: {command_id, ...body}, status, reply}) => ({name, body, status, total: reply.result?.total}))
    }
    await page.locator('.attack-entry').nth(1).waitFor()
    const original = await roll()
    same(
      'na original, quatro cliques fazem quatro rolagens',
      original.map(call => [call.body.type, call.status]),
      [
        ['attribute', 200],
        ['skill', 200],
        ['attack', 200],
        ['ritual', 200],
      ]
    )
    await pick(page, 'Equilibrado')
    await gallery(page)
    await page.getByRole('button', {name: 'Editar atual'}).click()
    await page.locator('.layout-canvas').waitFor()
    await page.waitForTimeout(400)
    await page.locator('[data-chip="inventory"]').click()
    await page.getByRole('button', {name: 'Ocultar Inventário'}).click()
    await save(page)
    await page.locator('.attack-entry').nth(1).waitFor()
    same(
      'sem o Inventário, a Katana continua gerando um ataque só',
      [
        await page.locator('.attack-entry', {hasText: 'Katana'}).count(),
        await page.locator('[data-block="inventory"]').count(),
      ],
      [1, 0]
    )
    same('as quatro rolagens no layout são iguais às da original', await roll(), original)
    // Recurso, condição e carga continuam sendo os mesmos controles.
    const pv = () =>
      lab.admin(
        async db =>
          (
            await db.query("select sheet_data->'resources'->'pv'->>'current' v from public.characters where id=$1", [
              DANTE,
            ])
          ).rows[0].v
      )
    const before = Number(await pv())
    await page.locator('[data-block="resources"] .resource-quick button', {hasText: '-1'}).first().click()
    await page.waitForTimeout(900)
    same('um clique em -1 PV tira 1 uma vez', Number(await pv()), before - 1)
    const condition = page.locator('[data-block="conditions"] input[type="checkbox"]').first()
    const marked = await condition.isChecked()
    await condition.click()
    await page.waitForTimeout(900)
    await page.reload()
    await condition.waitFor()
    same('condição alternada no layout fica gravada na ficha', await condition.isChecked(), !marked)
    await condition.click()
    await page.waitForTimeout(900)
    const katana = page.locator('.attack-entry', {hasText: 'Katana'})
    await katana.locator('.attack-settings summary').first().click()
    await katana.getByRole('button', {name: 'Personalizar equipamento'}).click()
    check(
      'o ataque ainda abre o equipamento com o Inventário oculto',
      await page
        .getByRole('dialog')
        .first()
        .waitFor({timeout: 4000})
        .then(
          () => true,
          () => false
        )
    )
    await reset('mestre', DANTE)
  },

  async modelos() {
    await reset('ana', DANTE)
    const page = await open('ana')
    for (const name of ['Equilibrado', 'Combate', 'Investigação', 'Rituais']) {
      await pick(page, name)
      await page.waitForTimeout(500)
      const state = await page.evaluate(() => {
        const surface = document.querySelector('.layout-surface')
        const nodes = [...surface.querySelectorAll('[data-node]')]
        const boxes = nodes.map(element => element.getBoundingClientRect())
        return {
          blocks: nodes.reduce(
            (sum, element) => sum + Math.max(1, element.querySelectorAll('.layout-tabs [role="tab"]').length),
            0
          ),
          overlap: boxes.some((a, i) =>
            boxes.some(
              (b, j) =>
                j > i && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1
            )
          ),
        }
      })
      same(`${name}: os 16 blocos, sem sobreposição`, state, {blocks: 16, overlap: false})
      if (out)
        await page.screenshot({
          path: `${out}/modelo-${name.toLowerCase().replace('ç', 'c').replace('ã', 'a')}.png`,
          fullPage: true,
        })
    }
    await reset('ana', DANTE)
  },

  async larguras() {
    const page = await open('bruno', '/personagens/' + uid(300))
    await pick(page, 'Combate')
    // Largura útil pedida: ajusta a janela até a área da ficha ter exatamente esse tamanho.
    for (const [target, band] of [
      [390, 'narrow'],
      [679, 'narrow'],
      [680, 'medium'],
      [1079, 'medium'],
      [1080, 'wide'],
      [1366, 'wide'],
    ]) {
      let width = target
      for (let i = 0; i < 5; i++) {
        await page.setViewportSize({width, height: 900})
        await page.waitForTimeout(200)
        const usable = await page.evaluate(() => document.querySelector('.layout-surface').offsetWidth)
        if (usable === target) break
        width += target - usable
      }
      const state = await page.evaluate(() => {
        const nodes = [...document.querySelectorAll('.layout-surface [data-node]')].map(e => e.getBoundingClientRect())
        const cut = [...document.querySelectorAll('.layout-block')].flatMap(block => {
          const edge = block.getBoundingClientRect()
          return [...block.querySelectorAll('button, input, select')]
            .filter(
              e => e.checkVisibility({visibilityProperty: true}) && !e.closest('details:not([open]) > :not(summary)')
            )
            .filter(e => e.getBoundingClientRect().right > edge.right + 2)
            .map(e => block.dataset.block + ':' + (e.getAttribute('aria-label') ?? e.className))
        })
        return {
          usable: document.querySelector('.layout-surface').offsetWidth,
          band: document.querySelector('.layout-surface').dataset.band,
          overlap: nodes.some((a, i) =>
            nodes.some(
              (b, j) =>
                j > i && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1
            )
          ),
          sideways: document.documentElement.scrollWidth > innerWidth,
          cut,
        }
      })
      same(`${target} px úteis: faixa, sem sobreposição, sem rolagem lateral, sem comando cortado`, state, {
        usable: target,
        band,
        overlap: false,
        sideways: false,
        cut: [],
      })
      if (target === 390) await shot(page, 'estreita-390')
    }
    await reset('bruno')
  },

  async janela() {
    const page = await open('bruno', '/personagens/' + uid(300))
    await pick(page, 'Investigação')
    await page.goto(`${lab.url}/campanhas/${CASE}/tabletop`)
    await page.getByRole('button', {name: 'Abrir ficha'}).first().click()
    const frame = page.locator('.tt-sheet-window')
    await frame.locator('.layout-surface').waitFor()
    same(
      'na janela, Trocar layout fica na barra fixa',
      await frame.locator('.tt-sheet-window-bar .layout-trigger').count(),
      1
    )
    check('a janela herda a ficha completa', await frame.locator('[aria-label="Retrato / Identidade"]').count())
    await page.addStyleTag({content: '.tt-sheet-window{width:546px!important}'})
    await page.waitForTimeout(600)
    const narrow = await frame.locator('.layout-surface').evaluate(e => [e.offsetWidth, e.dataset.band])
    check('janela de 520 px em monitor largo usa a faixa estreita', narrow[0] <= 522 && narrow[1] === 'narrow', narrow)
    await shot(page, 'janela-520')
    const camera = () =>
      page.evaluate(() =>
        [...document.querySelectorAll('.tt-token, [class*="tt-world"], [class*="tt-stage"]')]
          .map(e => e.style.transform + e.style.left)
          .join('|')
      )
    const map = await camera()
    await frame.getByRole('button', {name: 'Trocar layout'}).click()
    await page.locator('.layout-gallery').waitFor()
    check(
      'a galeria diz qual é o contexto',
      /^Janela do tabletop/.test(await page.locator('.layout-gallery-head p').textContent())
    )
    await page.getByRole('button', {name: 'Editar atual'}).click()
    await page.locator('.layout-canvas').waitFor()
    await page.waitForTimeout(300)
    same(
      'o editor abre na largura simulada da janela',
      await page.locator('.layout-bands [aria-pressed="true"]').textContent(),
      'Estreitaautomática · esta tela'
    )
    const drop = await drag(page, page.locator('.layout-canvas .layout-handle').nth(2), ([x, y]) => [x, y - 260])
    await drop()
    for (const key of ['ArrowDown', 'ArrowUp', 'v', 'm']) await page.keyboard.press(key)
    same('arrastar e teclar no editor não mexe no mapa', await camera(), map)
    await shot(page, 'editor-janela')
    await save(page)
    let doc = (await stored('bruno', 'character_id', uid(300))).document
    check(
      'salvar na janela cria um layout próprio dela',
      doc.active.full === 'preset:investigacao' && doc.active.window.startsWith('layout:'),
      doc.active
    )
    same('e registra só a variante estreita', [Boolean(doc.layouts[0].narrow), doc.layouts[0].medium], [true, null])
    const own = doc.active.window
    await page.goto(lab.url + '/personagens/' + uid(300))
    await page.locator('.layout-surface').waitFor()
    await pick(page, 'Rituais')
    same('mudar a completa não altera a janela', (await stored('bruno', 'character_id', uid(300))).document.active, {
      full: 'preset:rituais',
      window: own,
    })
    await page.goto(`${lab.url}/campanhas/${CASE}/tabletop`)
    await page.getByRole('button', {name: 'Abrir ficha'}).first().click()
    await frame.locator('.layout-surface').waitFor()
    await frame.getByRole('button', {name: 'Trocar layout'}).click()
    await page.getByRole('button', {name: 'Voltar a herdar da ficha completa'}).click()
    await page.locator('.layout-gallery').waitFor({state: 'detached'})
    same('voltar a herdar', (await stored('bruno', 'character_id', uid(300))).document.active.window, 'inherit')
    await reset('bruno')
  },

  async falhas() {
    const first = await open('ana', '/personagens/' + LIA)
    await pick(first, 'Equilibrado')
    const second = await open('ana', '/personagens/' + LIA)
    const edit = async (page, block = 'Condições') => {
      await gallery(page)
      await page.getByRole('button', {name: 'Editar atual'}).click()
      await page.locator('.layout-canvas').waitFor()
      await node(page, block).locator('.layout-handle').click()
      await page.locator('.layout-inspector').getByRole('button', {name: 'Ocultar'}).click()
    }
    await edit(first)
    await edit(second)
    await second.getByLabel('Nome do layout').fill('Segunda aba')
    await save(second)
    await first.getByLabel('Nome do layout').fill('Primeira aba')
    await first.getByRole('button', {name: 'Salvar e usar'}).click()
    await first.getByRole('button', {name: 'Salvar como cópia'}).waitFor()
    check('duas abas: a segunda gravação avisa e mantém o rascunho', await first.locator('.layout-editor').isVisible())
    await shot(first, 'conflito')
    await first.getByRole('button', {name: 'Salvar como cópia'}).click()
    await first.locator('.layout-editor').waitFor({state: 'detached'})
    const doc = (await stored('ana', 'character_id', LIA)).document
    check(
      'a cópia preserva o que a outra aba salvou',
      ['Segunda aba', 'Primeira aba'].every(name => doc.layouts.some(entry => entry.name === name)),
      doc.layouts.map(entry => entry.name)
    )
    // Sem rede.
    await edit(second, 'Recursos')
    await second.context().setOffline(true)
    await second.getByRole('button', {name: 'Salvar e usar'}).click()
    await second.getByText(/Não foi salvo/).waitFor()
    check('sem rede: avisa e mantém o rascunho', await second.locator('.layout-editor').isVisible())
    await second.context().setOffline(false)
    await second.getByRole('button', {name: 'Salvar e usar'}).click()
    await second.waitForTimeout(800)
    // A aba 1 gravou antes, então aqui o caminho certo é o de conflito, sem sobrescrever.
    check(
      'com a rede de volta, tentar de novo não passa por cima da outra aba',
      await second.getByRole('button', {name: 'Descartar e recarregar'}).isVisible()
    )
    await second.getByRole('button', {name: 'Descartar e recarregar'}).click()
    await second.locator('.layout-surface').waitFor()
    // Preferências fora do ar: a ficha abre mesmo assim.
    const page = await lab.enter('ana', null, {viewport: {width: 1440, height: 900}})
    pages.push(page)
    page.problems = []
    await page.route('**/rest/v1/sheet_layout_preferences*', route => route.fulfill({status: 500, body: '{}'}))
    await page.goto(lab.url + '/personagens/' + LIA)
    await page.locator('.sheet-regions').waitFor({timeout: 12000})
    check(
      'preferências fora do ar: abre a original com aviso',
      await page.getByText('Seus layouts não carregaram').isVisible()
    )
    await page.unroute('**/rest/v1/sheet_layout_preferences*')
    await page.getByRole('button', {name: 'Tentar novamente'}).click()
    await page.locator('.layout-surface, .layout-notice').first().waitFor()
    // Formato futuro: original na tela, arquivo intacto.
    await lab.admin(db =>
      db.query(
        `update public.sheet_layout_preferences set document=jsonb_set(document,'{layouts,0,format}','9') where character_id=$1`,
        [LIA]
      )
    )
    const before = (await stored('ana', 'character_id', LIA)).document
    const future = await open('ana', '/personagens/' + LIA)
    await future.waitForTimeout(500)
    await pick(future, 'Combate')
    const after = (await stored('ana', 'character_id', LIA)).document
    same('layout de versão futura continua guardado sem mudança', after.layouts[0], before.layouts[0])
  },

  async mestre() {
    const page = await open('ana')
    await page.locator('.resources-panel, .layout-surface').first().waitFor()
    await gallery(page)
    await page.locator('.layout-card', {hasText: 'Combate'}).click()
    await page.getByRole('button', {name: 'Personalizar'}).click()
    await page.locator('.layout-canvas').waitFor()
    await node(page, 'Perícias').locator('.layout-handle').click()
    await page.locator('.layout-inspector').getByRole('button', {name: 'Ocultar'}).click()
    const master = await open('mestre', `/campanhas/${CASE}/fichas/${DANTE_LINK}`)
    const pe = () => page.locator('[data-block="resources"] .resource-title').nth(1).textContent()
    const before = await pe()
    await master.locator('.resource-tracker').nth(1).locator('.resource-quick button', {hasText: '-1'}).click()
    for (let i = 0; i < 40 && (await pe()) === before; i++) await page.waitForTimeout(150)
    check('mudança do mestre aparece durante a edição', (await pe()) !== before, before)
    const changed = await pe()
    check('e o rascunho continua lá', (await node(page, 'Perícias').count()) === 0)
    await save(page)
    same('salvar o layout não desfaz a mudança do mestre', await pe(), changed)
    await page.reload()
    await page.locator('.layout-surface').waitFor()
    await page.waitForTimeout(500)
    same('nem depois do F5', await pe(), changed)
  },

  async teclado() {
    const page = await open('ana', '/personagens/' + LIA)
    await gallery(page)
    await page.locator('.layout-card', {hasText: 'Equilibrado'}).click()
    await page.getByRole('button', {name: 'Personalizar'}).click()
    await page.locator('.layout-canvas').waitFor()
    const read = name =>
      node(page, name).evaluate(e => [e.offsetLeft, e.offsetTop, e.offsetWidth, e.offsetHeight].map(Math.round))
    const handle = node(page, 'Condições').locator('.layout-handle')
    const start = await read('Condições')
    await handle.focus()
    await page.keyboard.press('ArrowDown')
    check('seta move uma linha', (await read('Condições'))[1] === start[1] + 80, await read('Condições'))
    await page.keyboard.press('Shift+ArrowDown')
    check('Shift e seta aumentam a altura', (await read('Condições'))[3] === start[3] + 80)
    await page.keyboard.press('Control+z')
    await page.keyboard.press('Control+z')
    same('Ctrl+Z desfaz passo a passo', await read('Condições'), start)
    await page.keyboard.press('Control+Shift+z')
    check('Ctrl+Shift+Z refaz', (await read('Condições'))[1] === start[1] + 80)
    await page.keyboard.press('Control+z')
    // Colisão em cadeia, Escape e desfazer de um gesto.
    const skills = await read('Perícias')
    let drop = await drag(page, node(page, 'Atributos').locator('.layout-handle'), ([x, y]) => [x, y + 150])
    check(
      'mostra quem será empurrado',
      /Vai empurrar para baixo: .*Perícias/.test(await page.locator('.layout-status').textContent())
    )
    await shot(page, 'editor-arrastando')
    await page.keyboard.press('Escape')
    await drop()
    same(
      'Escape cancela o gesto',
      [await read('Perícias'), await page.locator('.layout-editor').isVisible()],
      [skills, true]
    )
    drop = await drag(page, node(page, 'Atributos').locator('.layout-handle'), ([x, y]) => [x, y + 150])
    await drop()
    check('soltar empurra', (await read('Perícias'))[1] > skills[1])
    await page.getByRole('button', {name: 'Desfazer', exact: true}).click()
    same('um desfazer reverte o gesto inteiro', await read('Perícias'), skills)
    // Fixar e redimensionar pela borda.
    await handle.click()
    await page.getByLabel('Fixar posição').check()
    await handle.focus()
    await page.keyboard.press('ArrowDown')
    check('bloco fixo explica por que não move', /está fixo/.test(await page.locator('.layout-status').textContent()))
    await page.getByLabel('Fixar posição').uncheck()
    const size = await read('Retrato')
    drop = await drag(page, node(page, 'Retrato').locator('[data-edge="s"]'), ([x, y]) => [x, y + 130])
    await drop()
    check('a borda de baixo aumenta a altura', (await read('Retrato'))[3] > size[3])
    // Recolher, altura limitada e prévia.
    await node(page, 'Perícias').locator('.layout-handle').click()
    await page.getByLabel('Altura do conteúdo').selectOption('limited')
    await page.getByLabel('Linha').fill('5')
    await page.getByLabel('Linha').press('Enter')
    await save(page)
    const box = page.locator('.layout-surface [data-node]', {has: page.locator('[data-block="skills"]')})
    const limited = await box.evaluate(e => e.offsetHeight)
    await box.getByRole('button', {name: 'Expandir Perícias'}).click()
    check('altura limitada rola por dentro e pode expandir', (await box.evaluate(e => e.offsetHeight)) > limited)
    // Abas em jogo.
    const doc = await stored('ana', 'character_id', LIA)
    const tab = page.getByRole('tab', {name: 'Inventário'})
    const below = () => page.locator('.layout-surface [aria-label="Condições"]').evaluate(e => e.offsetTop)
    const top = await below()
    await tab.focus()
    await page.keyboard.press('ArrowRight')
    same(
      'seta troca de aba com foco',
      await page.evaluate(() => [
        document.activeElement.textContent,
        document.activeElement.getAttribute('aria-selected'),
      ]),
      ['Dados', 'true']
    )
    same('trocar de aba não move o vizinho', await below(), top)
    await page.keyboard.press('ArrowLeft')
    same('trocar de aba não grava nada', (await stored('ana', 'character_id', LIA)).revision, doc.revision)
    await reset('ana')
  },

  async toque() {
    const page = await open('bruno', '/personagens/' + uid(300), 390, 844, {hasTouch: true, isMobile: true})
    await page.getByRole('button', {name: 'Trocar layout'}).tap()
    await page.locator('.layout-card', {hasText: 'Combate'}).tap()
    await shot(page, 'galeria-390')
    await page.getByRole('button', {name: 'Personalizar'}).tap()
    await page.locator('.layout-canvas').waitFor()
    await page.waitForTimeout(400)
    const order = () =>
      page.locator('.layout-canvas [data-node]').evaluateAll(all => all.map(e => e.getAttribute('aria-label')))
    const before = await order()
    const client = await page.context().newCDPSession(page)
    const touch = (type, x, y) =>
      client.send('Input.dispatchTouchEvent', {type, touchPoints: type === 'touchEnd' ? [] : [{x, y}]})
    const grip = await page.locator('.layout-canvas .layout-handle').first().boundingBox()
    const x = grip.x + 20,
      y = grip.y + 15
    await touch('touchStart', x, y)
    for (let i = 1; i <= 8; i++) await touch('touchMove', x, y + i * 28)
    await touch('touchEnd')
    // Toques sintéticos colados no fim de um arrasto não viram clique no Chromium; uma pessoa demora mais que isso.
    await page.waitForTimeout(1000)
    const after = await order()
    check('arrastar com o dedo muda a ordem', after[0] === before[1] && after.length === before.length, {before, after})
    check(
      'sem rolagem lateral no editor',
      await page.evaluate(() => document.querySelector('.layout-editor').scrollWidth <= innerWidth)
    )
    await page.getByRole('button', {name: 'Usar ordem automática'}).tap()
    await page.getByText('Esta largura voltou à ordem automática.').waitFor()
    same('voltar à ordem automática', await order(), before)
    await page.getByRole('button', {name: 'Mover depois'}).tap()
    await save(page)
    check(
      'salvou com ajuste só da estreita',
      Boolean((await stored('bruno', 'character_id', uid(300))).document.layouts[0].narrow)
    )
    await reset('bruno')
  },

  async rede() {
    const page = await open('ana', '/personagens/' + LIA)
    await page.waitForTimeout(900)
    const count = async work => {
      const from = lab.log.length
      await work()
      await page.waitForTimeout(500)
      return lab.log.slice(from).map(entry => `${entry.method} ${entry.path.split('?')[0].replace('/rest/v1/', '')}`)
    }
    const reads = await count(() => page.reload().then(() => ready(page)))
    console.log('     abrir a ficha:', reads.join(', '))
    same('abrir a ficha lê a preferência uma vez', reads.filter(entry => /sheet_layout/.test(entry)).length, 1)
    await pick(page, 'Equilibrado')
    await gallery(page)
    const silent = await count(async () => {
      await page.locator('.layout-card', {hasText: 'Combate'}).click()
      await page.locator('.layout-card', {hasText: 'Equilibrado'}).click()
      await page.getByRole('button', {name: 'Personalizar'}).click()
      await page.locator('.layout-canvas').waitFor()
      for (let i = 0; i < 3; i++) {
        const drop = await drag(
          page,
          node(page, 'Atributos').locator('.layout-handle'),
          ([x, y]) => [x + 60, y + 90 + i * 20],
          25
        )
        await drop()
      }
      await page.getByRole('button', {name: 'Prévia'}).click()
      await page.getByRole('button', {name: 'Voltar a editar'}).click()
      await page.setViewportSize({width: 1200, height: 900})
      await page.setViewportSize({width: 1440, height: 900})
    })
    same('galeria, arrasto, prévia e largura não fazem nenhum pedido', silent, [])
    same('salvar é um pedido só', await count(() => save(page)), ['POST rpc/save_sheet_layout_preferences'])
    const tabs = await count(async () => {
      for (const name of ['Dados', 'Inventário', 'Dados', 'Inventário', 'Rituais', 'Ataques'])
        await page.getByRole('tab', {name}).first().click()
    })
    console.log('     trocar abas:', tabs.join(', ') || 'nada')
    check(
      'trocar de aba não relê inventário nem retrato',
      !tabs.some(entry => /media_assets|storage|content_instances/.test(entry)),
      tabs
    )
    await reset('ana')
  },
}

// Grupos que não dividem conta nem ficha rodam ao mesmo tempo.
const lanes = [
  ['aceite', 'mestre', 'rolagens'],
  ['original', 'falhas', 'teclado', 'rede', 'modelos'],
  ['larguras', 'janela', 'toque'],
]
await Promise.all(
  lanes.map(async lane => {
    for (const name of lane) {
      if (only && !only.split(',').includes(name)) continue
      const mark = pages.length
      try {
        await scenarios[name]()
      } catch (error) {
        check(`${name}: ${error.message.split('\n').slice(0, 4).join(' ')}`, false)
        if (out)
          for (const [i, page] of pages.slice(mark).entries())
            if (!page.isClosed()) await page.screenshot({path: `${out}/erro-${name}-${i}.png`}).catch(() => {})
      }
    }
  })
)
const problems = pages.flatMap(page => page.problems ?? [])
same('nenhum erro de JavaScript nas páginas', problems, [])
console.log(`${results.filter(Boolean).length} de ${results.length} verificações passaram`)
await lab.stop()
process.exit(results.every(Boolean) ? 0 : 1)
