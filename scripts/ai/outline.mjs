// Índice de um arquivo grande: símbolos e seções com intervalo de linhas, sem o código.
//   npm run outline -- src/pages/TabletopPage.jsx [filtro]
// Lê a indentação do Prettier (0 e 2 espaços); não interpreta a sintaxe.
import {readFileSync} from 'node:fs'
import {extname} from 'node:path'
import {pathToFileURL} from 'node:url'

const SCRIPT = [
  /^( {0,2})(?:export )?(?:default )?(?:async )?function\*? (\w+)/,
  /^( {0,2})(?:export )?(?:const|let) (\w+) = (?:async )?(?:\([^)]*\)|\w+) =>/,
  /^( {0,2})(?:export )?(?:const|let) (\w+) = (?:async )?\($/,
  /^( {0,2})(?:export )?(?:const|let) (\w+) = (?:lazy|memo|forwardRef|useCallback|useMemo|useQuery|useMutation)\(/,
  /^(?:export )?()(?:class|const) ([A-Z]\w+)/,
]
const EFFECT = /^( {2})(use(?:Layout)?Effect)\(/
const JSX_NODE = /^( {6,10})<([A-Z]\w+|main|header|section|aside|nav|footer)\b(.*)/
const SQL =
  /^()(create (?:or replace )?(?:function|table|policy|trigger|view|(?:unique )?index)|alter table|drop \w+)\s+(?:if (?:not )?exists )?([\w."]+)/i

export function outline(source, extension) {
  const lines = source.split('\n')
  const found = []
  const add = (index, depth, label) => found.push({line: index + 1, depth, label})
  lines.forEach((text, index) => {
    if (extension === '.css') {
      const comment = text.match(/^\/\*+\s*(.*?)\s*(?:\*\/)?$/)
      if (comment) add(index, 0, `/* ${(comment[1] || lines[index + 1] || '').trim().slice(0, 90)}`)
      else if (/^@(media|supports|keyframes|layer|import)/.test(text)) add(index, 1, text.replace(/\s*\{$/, ''))
    } else if (extension === '.sql') {
      const match = text.match(SQL)
      if (match) add(index, 0, `${match[2].toLowerCase()} ${match[3]}`)
    } else {
      const symbol = SCRIPT.map(pattern => text.match(pattern)).find(Boolean)
      if (symbol) return add(index, symbol[1].length / 2, symbol[2])
      if (/^ {2}return \($/.test(text)) return add(index, 1, 'return')
      if (EFFECT.test(text)) {
        const note = lines[index - 1]?.match(/^ {2}\/\/ (.*)/)
        return add(index, 1, `useEffect${note ? ` // ${note[1].slice(0, 70)}` : ''}`)
      }
      const node = text.match(JSX_NODE)
      if (!node) return
      const name = `${node[3]} ${lines[index + 1] ?? ''}`.match(/(?:className|id|aria-label)="([^"]+)"/)
      add(index, 2, `<${node[2]}${name ? ` ${name[1]}` : ''}>`)
    }
  })
  return found.map((item, index) => {
    const next = found.slice(index + 1).find(other => other.depth <= item.depth)
    return {...item, end: next ? next.line - 1 : lines.length}
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [file, filter] = process.argv.slice(2)
  if (!file) {
    console.error('Uso: npm run outline -- <arquivo> [filtro]')
    process.exit(1)
  }
  const items = outline(readFileSync(file, 'utf8'), extname(file)).filter(
    item => !filter || item.label.toLowerCase().includes(filter.toLowerCase())
  )
  for (const {line, end, depth, label} of items) console.log(`${'  '.repeat(depth)}${line}-${end} ${label}`)
  if (!items.length) console.log('Nada encontrado. Use git grep -n no arquivo.')
}
