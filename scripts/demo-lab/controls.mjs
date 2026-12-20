// Confere se todo controle visível tem explicação própria e gera docs/demo/CONTROLES.md.
// Uso: node scripts/demo-lab/controls.mjs [--pronto]
import {mkdir, readFile, writeFile} from 'node:fs/promises'
import {CONTROLS} from '../../src/demo/help/catalog.js'
import {newVisitor, startBrowser, startSite} from './lab.mjs'

const site = await startSite({rebuild: !process.argv.includes('--pronto')})
const browser = await startBrowser()
const source = await readFile(new URL('../../src/demo/help/catalog.js', import.meta.url), 'utf8')
const {page, log} = await newVisitor(browser, site.origin)
const found = new Map(),
  missing = new Set(),
  broken = []
const scan = async where => {
  await page.waitForTimeout(450)
  const rows = await page.evaluate(async code => {
    window.__catalog ??= await import(URL.createObjectURL(new Blob([code], {type: 'text/javascript'})))
    const {INTERACTIVE, accessibleName, findControl} = window.__catalog
    return [...document.querySelectorAll(INTERACTIVE)]
      .filter(element => element.getClientRects().length && element.closest('.demo, dialog, .mesa-roll-layer'))
      .map(element => [
        findControl(element)?.id ?? null,
        accessibleName(element).slice(0, 60),
        element.className?.toString?.().slice(0, 40),
      ])
  }, source)
  for (const [id, name, look] of rows) {
    if (id) found.set(id, (found.get(id) ?? new Set()).add(where))
    else missing.add(`${where}: «${name}» ${look}`)
  }
}
const attempt = async (what, run) => {
  try {
    await run()
  } catch (error) {
    broken.push(`${what}: ${String(error).split('\n')[0]}`)
  }
}
const openAll = selector =>
  page.evaluate(sel => document.querySelectorAll(sel).forEach(element => element.click()), selector)
const go = async path => {
  await page.goto(site.origin + path)
  await page.waitForTimeout(1200)
}

await go('/demo')
await page.getByRole('button', {name: 'Começar tour completo'}).click()
await page.locator('[data-demo="pasta"]').waitFor()
await scan('Tour completo, início')
await go('/demo/ficha')
await page.getByRole('button', {name: 'Pular etapa'}).click()
await scan('Ficha')
await openAll('.sheet-left details:not([open]) > summary, .sheet-tools summary')
await scan('Ficha, configurações abertas')
for (const tab of ['Combate', 'Habilidades', 'Rituais', 'Inventário', 'Dados', 'Descrição', 'Evolução', 'Tokens'])
  await attempt(tab, async () => {
    await page.getByRole('tab', {name: tab}).click()
    await page.waitForTimeout(300)
    await openAll('.sheet-right [role="tabpanel"]:not([hidden]) details:not([open]) > summary')
    await scan('Ficha, aba ' + tab)
    const keep = page.getByRole('button', {name: 'Guardar papel'})
    if (await keep.isVisible()) await keep.click()
  })
await attempt('perícia', async () => {
  await page.locator('.expand-skill').first().click()
  await openAll('.skill-settings > summary')
  await scan('Ficha, perícia aberta')
})
await go('/demo/tabletop')
await page.getByRole('button', {name: 'Trocar tour'}).click()
await page.getByRole('button', {name: 'Escolher uma área'}).click()
await go('/demo/tabletop')
await scan('Tabletop, jogador')
for (const [key, name] of Object.entries({m: 'Medir', l: 'Laser', a: 'Área', d: 'Desenhar', e: 'Borracha'})) {
  await page.keyboard.press(key)
  await scan('Tabletop, ferramenta ' + name)
}
await page.keyboard.press('v')
for (const name of ['Mapa', 'Dados', 'Combate', 'Meu personagem'])
  await attempt(name, async () => {
    await page.locator('.tt-right-nav').getByRole('button', {name}).click()
    await scan('Tabletop, painel ' + name)
  })
await attempt('token', async () => {
  await page.locator('.tt-token-hit').click()
  await scan('Tabletop, token selecionado')
})
await attempt('ficha na mesa', async () => {
  await page.getByRole('button', {name: 'Abrir ficha'}).click()
  await scan('Tabletop, ficha aberta')
  await page.getByRole('button', {name: 'Fechar ficha'}).click()
})
await attempt('painel recolhido', async () => {
  await page.getByRole('button', {name: 'Recolher painel'}).click()
  await scan('Tabletop, painel recolhido')
})
await page.getByRole('button', {name: 'Simular mestre'}).click()
await page.getByRole('button', {name: 'Painel do Mestre'}).click()
for (const index of [0, 1, 2, 3])
  await attempt('mestre ' + index, async () => {
    const tab = page.locator('.tt-master-nav button').nth(index)
    const name = (await tab.innerText()).trim()
    await tab.click()
    await scan('Mestre, aba ' + name)
    if (index === 2) {
      await page.getByRole('button', {name: 'Iniciar combate'}).click()
      await scan('Mestre, combate em andamento')
      await page.getByRole('button', {name: 'Encerrar combate'}).click()
    }
  })
await go('/demo/mural')
await page.waitForTimeout(1500)
await scan('Mural')
await attempt('painel', async () => {
  const open = page.locator('.mural-top').getByRole('button', {name: 'Abrir painel'})
  if (await open.isVisible()) await open.click()
  for (const name of ['Conversas', 'Pessoas', 'Lugares', 'Detalhes']) {
    await page.locator('.mural-tabs').getByText(name, {exact: false}).first().click()
    await scan('Mural, aba ' + name)
  }
})
for (const name of [/^Nova nota/, /^Desenho/])
  await attempt(String(name), async () => {
    await page.locator('.mural-rail').getByRole('button', {name}).click()
    await scan('Mural, gaveta de ' + (String(name).includes('nota') ? 'notas' : 'desenho'))
    await page.keyboard.press('Escape')
  })
await attempt('papel', async () => {
  await page.keyboard.press('v')
  await page.locator('.react-flow__node').first().click()
  await scan('Mural, papel selecionado')
  await page.locator('.react-flow__node').first().click({button: 'right'})
  await scan('Mural, menu do papel')
  await page.keyboard.press('Escape')
  await page.getByRole('button', {name: 'Abrir no leitor (Enter)'}).click()
  await page.locator('.reader-top').waitFor()
  await scan('Mural, leitor')
  await page.getByRole('button', {name: 'Fechar leitor'}).click()
})
await attempt('arquivo', async () => {
  await page.getByRole('button', {name: /Arquivo de pistas/}).click()
  await page.waitForTimeout(600)
  await scan('Mural, arquivo')
})

const never = CONTROLS.filter(control => !found.has(control.id)).map(control => control.id)
console.log('Sem explicação própria:', missing.size ? [...missing].join('\n  ') : 'nenhum')
console.log('No inventário, mas não vistos:', never.join(', ') || 'nenhum')
console.log('Passos que falharam:', broken.join('\n  ') || 'nenhum')
console.log('Rede externa:', log.outside.length, 'Erros:', log.errors)

const NAME = {ficha: 'Ficha', tabletop: 'Tabletop', mural: 'Mural de investigação', guia: 'Guia e moldura'}
const ROLE = {player: 'Jogador', master: 'Mestre', any: 'Os dois'}
const cell = text => String(text || '—').replaceAll('|', '\\|')
const lines = [
  '# Controles da demonstração',
  '',
  'Gerado por `node scripts/demo-lab/controls.mjs` a partir de `src/demo/help/catalog.js`. Não edite à mão.',
  '',
  `São ${CONTROLS.length} entradas. Uma entrada pode cobrir vários controles iguais, como os dados das 28 perícias.`,
  'O alvo é o elemento com o nome acessível indicado, dentro da área. "Só explicação" quer dizer que o clique mostra a ajuda e não executa.',
]
for (const module of Object.keys(NAME)) {
  lines.push(
    '',
    '## ' + NAME[module],
    '',
    '| ID | Controle | Papel | Função | Efeito | Quando funciona | Teclado | Na demo | Visto em |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- |'
  )
  for (const control of CONTROLS.filter(item => item.module === module))
    lines.push(
      '| ' +
        [
          '`' + control.id + '`',
          control.label,
          ROLE[control.role],
          control.does,
          control.effect,
          control.needs || 'Sempre que está na tela.',
          control.keys,
          control.mode === 'do' ? 'Executa' : 'Só explicação',
          [...(found.get(control.id) ?? [])].slice(0, 3).join('; ') || 'Não apareceu na varredura de 1440 px',
        ]
          .map(cell)
          .join(' | ') +
        ' |'
    )
}
await mkdir('docs/demo', {recursive: true})
await writeFile('docs/demo/CONTROLES.md', lines.join('\n') + '\n')
await browser.close()
await site.close()
process.exit(missing.size || broken.length ? 1 : 0)
