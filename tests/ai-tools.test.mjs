import test from 'node:test'
import assert from 'node:assert/strict'
import {outline} from '../scripts/ai/outline.mjs'

test('o índice aponta funções, efeitos e retorno com o intervalo de linhas', () => {
  const source = [
    'function helper() {',
    '}',
    'export default function Page() {',
    '  const save = async value => {',
    '  }',
    '  // Fecha ao sair',
    '  useEffect(() => {',
    '  }, [])',
    '  return (',
    '    <div />',
    '  )',
    '}',
  ].join('\n')
  assert.deepEqual(
    outline(source, '.jsx').map(({line, end, label}) => [line, end, label]),
    [
      [1, 2, 'helper'],
      [3, 12, 'Page'],
      [4, 6, 'save'],
      [7, 8, 'useEffect // Fecha ao sair'],
      [9, 12, 'return'],
    ]
  )
})

test('o índice aponta seções de CSS e objetos de SQL', () => {
  assert.equal(outline('/* Botões */\n.a {\n}\n@media (max-width: 1px) {\n}', '.css').length, 2)
  assert.equal(
    outline('create or replace function public.x()\nreturns void', '.sql')[0].label.includes('public.x'),
    true
  )
})
