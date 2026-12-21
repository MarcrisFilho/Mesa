import test from 'node:test'
import assert from 'node:assert/strict'
import {INK, defaultSize, inkKey, textLook} from '../src/mural/looks.js'

test('formatação do texto vira estilo do papel', () => {
  assert.deepEqual(textLook({}, 'note'), {})
  assert.deepEqual(
    textLook({align: 'center', size: 36, ink: 'red', bold: true, italic: true, underline: true}, 'note'),
    {
      textAlign: 'center',
      fontWeight: 700,
      fontStyle: 'italic',
      textDecoration: 'underline',
      fontSize: 36,
      lineHeight: 1.2,
      color: INK.red,
    }
  )
  // No texto livre e no giz, tamanho e cor ficam na caixa, não no parágrafo.
  assert.deepEqual(textLook({size: 50, color: 'blue', align: 'right'}, 'text'), {textAlign: 'right'})
  assert.equal(inkKey({kind: 'text'}), 'color')
  assert.equal(inkKey({kind: 'note'}), 'ink')
  assert.equal(defaultSize({kind: 'note', data: {typed: true}}), 14)
  assert.equal(defaultSize({kind: 'note', data: {folded: true}}), 30)
})
