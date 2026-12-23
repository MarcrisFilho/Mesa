// Testes ligados ao que mudou, com saída curta.
//   npm run test:foco                 arquivos alterados no Git (inclui os não commitados)
//   npm run test:foco -- mural dados  testes cujo nome ou conteúdo cita um dos termos
//   npm run test:foco -- --todos      suíte inteira
import {spawnSync} from 'node:child_process'
import {readFileSync, readdirSync} from 'node:fs'
import {basename} from 'node:path'

const git = (...args) => spawnSync('git', args, {encoding: 'utf8'}).stdout.split('\n').filter(Boolean)
const args = process.argv.slice(2)
const all = readdirSync('tests')
  .filter(name => name.endsWith('.test.mjs'))
  .map(name => `tests/${name}`)

let selected = all
if (!args.includes('--todos')) {
  let terms = args
  if (!terms.length) {
    const changed = [...git('diff', '--name-only', 'HEAD'), ...git('ls-files', '--others', '--exclude-standard')]
    terms = [...new Set(changed.length ? changed : git('diff', '--name-only', 'HEAD~1'))]
      .filter(file => /^(src|supabase|scripts|tests)\//.test(file))
      .map(file => `/${basename(file).replace(/\.\w+$/, '')}`)
    console.log(`Alterados: ${terms.join(', ') || 'nenhum arquivo com teste'}`)
  }
  const wanted = terms.map(term => term.toLowerCase())
  selected = all.filter(file => {
    const text = `${file}\n${readFileSync(file, 'utf8')}`.toLowerCase()
    // Nome de arquivo (começa com /) casa inteiro: "/result" não deve achar "/results-page".
    return wanted.some(term => (term[0] === '/' ? new RegExp(`${term}['".]`).test(text) : text.includes(term)))
  })
}
if (!selected.length) {
  console.log('Nenhum teste cita estes termos. Isso não prova que a mudança está coberta.')
  process.exit(0)
}
console.log(`${selected.length} de ${all.length} arquivos de teste`)
const {status} = spawnSync(
  process.execPath,
  ['--test', '--test-force-exit', '--test-reporter=./scripts/ai/reporter.mjs', ...selected],
  {stdio: 'inherit'}
)
process.exit(status ?? 1)
