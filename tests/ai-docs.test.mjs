import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync, globSync, readFileSync} from 'node:fs'

const docs = ['CLAUDE.md', 'AGENTS.md', ...globSync('docs/ai/**/*.md')].filter(file => !file.endsWith('_REPORT.md'))
const ROOTS = ['', 'src/', 'src/components/character/', 'src/components/tabletop/', 'docs/', 'docs/ai/']
const ENDINGS = ['', '.jsx', '.js', '.css', '.mjs', '*']

test('os caminhos citados em CLAUDE.md e docs/ai existem', () => {
  const missing = []
  for (const file of docs) {
    const text = readFileSync(file, 'utf8').replace(/```[\s\S]*?```/g, '')
    for (const [, path] of text.matchAll(/`([\w.@-]+(?:\/[\w.*-]+)+\/?)`/g)) {
      if (/^(claude|dist)\//.test(path)) continue
      const found = ROOTS.some(root =>
        ENDINGS.some(end => {
          const target = root + path + end
          return target.includes('*') ? globSync(target).length > 0 : existsSync(target)
        })
      )
      if (!found) missing.push(`${file}: ${path}`)
    }
  }
  assert.deepEqual(missing, [])
})

test('o CLAUDE.md continua curto e sem carregar outros arquivos', () => {
  const text = readFileSync('CLAUDE.md', 'utf8')
  assert.ok(text.split('\n').length <= 150)
  assert.doesNotMatch(text, /(^|\s)@[\w./-]+\.md/)
})
