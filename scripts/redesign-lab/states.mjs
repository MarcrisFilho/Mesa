// Estados internos (abas, janelas, assistentes) com dados inventados:
// node scripts/redesign-lab/states.mjs <pasta> [larguras] [filtro] [--sem-build]
import {mkdir} from 'node:fs/promises'
import {join, resolve} from 'node:path'
import {CASE, openLab, uid} from './lab.mjs'

const [folder = 'output/redesign', sizes = '1440,360', only = ''] = process.argv
  .slice(2)
  .filter(a => !a.startsWith('--'))
const FICHA = `/personagens/${uid(200)}`
const CAMPANHA = `/campanhas/${CASE}`
const press = name => page => page.getByRole('button', {name}).first().click()
const STATES = [
  ...['Cenas', 'Combate', 'Personagens', 'Criaturas', 'Homebrew', 'Mural e pistas', 'Histórico', 'Configurações'].map(
    name => [
      `campanha-${name.split(' ')[0].toLowerCase()}`,
      'mestre',
      CAMPANHA,
      page => page.locator('.center-tabs').getByText(name, {exact: true}).click(),
    ]
  ),
  ...['Habilidades', 'Rituais', 'Inventário', 'Dados', 'Descrição', 'Evolução', 'Tokens'].map(name => [
    `ficha-${name.toLowerCase()}`,
    'ana',
    FICHA,
    async page => {
      if (page.viewportSize().width < 900) await press('Conteúdo')(page)
      await page.locator('.sheet-tabs').getByText(name, {exact: true}).click()
    },
  ]),
  ['ficha-pericias', 'ana', FICHA, async page => page.viewportSize().width < 900 && press('Perícias')(page)],
  ['criar-personagem', 'novo', '/app?modo=jogador', press(/criar personagem|novo personagem|criar ficha/i)],
  ['nova-campanha', 'mestre', '/app?modo=mestre', press(/nova campanha|criar campanha/i)],
  ['homebrew-nova', 'ana', '/homebrew', press('Nova criação')],
  ['homebrew-importar', 'ana', '/homebrew', press('Importar JSON')],
  [
    'dossie',
    'novo',
    '/app?modo=jogador',
    async page => {
      await press(/criar personagem|novo personagem|criar ficha/i)(page)
      await press('Abrir dossiê')(page)
    },
  ],
  [
    'criar-npc',
    'mestre',
    CAMPANHA,
    async page => {
      await press('Criar NPC')(page)
      await page.locator('.cast-create').last().click()
    },
  ],
  [
    'nova-criatura',
    'mestre',
    CAMPANHA,
    async page => {
      await press('Nova criatura')(page)
      await press('Criar criatura')(page)
    },
  ],
  [
    'novo-combate',
    'mestre',
    CAMPANHA,
    async page => {
      await page.locator('.center-tabs').getByText('Combate', {exact: true}).click()
      await press('Novo combate')(page)
    },
  ],
  ['painel-mestre', 'mestre', `${CAMPANHA}/tabletop`, press('Painel do Mestre')],
  ['mural-janela', 'mestre', `${CAMPANHA}/tabletop`, page => page.locator('.tt-mural-launch').click()],
]
const out = resolve(folder)
await mkdir(out, {recursive: true})
const lab = await openLab({rebuild: !process.argv.includes('--sem-build')})
try {
  for (const width of sizes.split(',').map(Number))
    for (const [name, who, path, act] of STATES) {
      if (only && !only.split(',').some(part => name.startsWith(part))) continue
      const page = await lab.enter(who, path, {viewport: {width, height: width < 500 ? 780 : 900}})
      page.setDefaultTimeout(6000)
      let note = 'ok'
      await page.waitForTimeout(1500)
      try {
        await act(page)
      } catch (error) {
        note = `FALHOU: ${error.message.split('\n')[0]}`
      }
      await page.waitForTimeout(1300)
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
      await page.screenshot({
        path: join(out, `${name}-${width}.png`),
        fullPage: !/painel|mural/.test(name) && !(width < 900 && name.startsWith('ficha')),
      })
      console.log(name, width, note, wide > 0 ? `rolagem lateral de ${wide}px` : '')
      await page.context().close()
    }
  console.log(lab.errors.length ? [...new Set(lab.errors)].join('\n') : 'console limpo')
} finally {
  await lab.stop()
}
