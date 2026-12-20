// Capturas das telas com dados inventados: node scripts/redesign-lab/shots.mjs <pasta> [larguras] [filtro] [--sem-build]
import {mkdir} from 'node:fs/promises'
import {join, resolve} from 'node:path'
import {CASE, openLab, uid} from './lab.mjs'

const [folder = 'output/redesign', sizes = '1440,768,360', only = ''] = process.argv
  .slice(2)
  .filter(a => !a.startsWith('--'))
const SCREENS = [
  ['entrada', null, '/'],
  ['entrada-login', null, '/auth'],
  ['personagens', 'ana', '/app?modo=jogador'],
  ['personagens-vazio', 'novo', '/app?modo=jogador'],
  ['campanhas', 'mestre', '/app?modo=mestre'],
  ['ficha', 'ana', `/personagens/${uid(200)}`],
  ['campanha-mestre', 'mestre', `/campanhas/${CASE}`],
  ['campanha-jogador', 'ana', `/campanhas/${CASE}`],
  ['excluir', 'mestre', `/campanhas/${CASE}/excluir`],
  ['homebrew', 'ana', '/homebrew'],
  ['homebrew-item', 'ana', `/homebrew/${uid(60)}`],
  ['convite', 'bruno', '/convite/codigo-inexistente'],
  ['tabletop-mestre', 'mestre', `/campanhas/${CASE}/tabletop`],
  ['tabletop-jogador', 'ana', `/campanhas/${CASE}/tabletop`],
  ['mural', 'mestre', `/campanhas/${CASE}/mural`],
]
const out = resolve(folder)
await mkdir(out, {recursive: true})
const lab = await openLab({
  rebuild: !process.argv.includes('--sem-build'),
  args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'],
})
try {
  for (const width of sizes.split(',').map(Number))
    for (const [name, who, path] of SCREENS) {
      if (only && !only.split(',').includes(name)) continue
      const page = await lab.enter(who, path, {viewport: {width, height: width < 500 ? 780 : width < 900 ? 1024 : 900}})
      await page.waitForTimeout(2600)
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
      const fixed = /tabletop|mural/.test(name)
      await page.screenshot({path: join(out, `${name}-${width}.png`), fullPage: !fixed})
      console.log(name, width, wide > 0 ? `rolagem lateral de ${wide}px` : 'ok')
      await page.context().close()
    }
  console.log(lab.errors.length ? [...new Set(lab.errors)].join('\n') : 'console limpo')
} finally {
  await lab.stop()
}
