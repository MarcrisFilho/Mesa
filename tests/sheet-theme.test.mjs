import test from 'node:test'
import assert from 'node:assert/strict'
import {sheetAffinityTheme} from '../src/components/character/sheet-theme.js'

const sheet = (nex, affinity) => ({identity: {nex, affinity}})

test('tema do elemento só a partir de NEX 50% com afinidade válida', () => {
  assert.equal(sheetAffinityTheme(sheet(45, 'sangue')), 'neutral')
  assert.equal(sheetAffinityTheme(sheet(50, 'Sangue')), 'sangue')
  assert.equal(sheetAffinityTheme(sheet(80, null)), 'neutral')
  assert.equal(sheetAffinityTheme(sheet(80, 'fogo')), 'neutral')
  assert.equal(sheetAffinityTheme(null), 'neutral')
})
