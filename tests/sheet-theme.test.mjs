import test from 'node:test'
import assert from 'node:assert/strict'
import {sheetAffinityTheme} from '../src/components/character/sheet-theme.js'

test('tema permanece neutro antes de 50 e sem afinidade válida', () => {
  for (const sheet of [
    undefined,
    {},
    {identity: {nex: 49, affinity: 'sangue'}},
    {identity: {nex: 99}},
    {identity: {nex: 50, affinity: 'desconhecido'}},
  ])
    assert.equal(sheetAffinityTheme(sheet), 'neutral')
})
test('tema usa afinidade escolhida, sem alterar ficha ou exigir desenvolvimento mecânico', () => {
  for (const affinity of ['sangue', 'morte', 'conhecimento', 'energia', 'medo']) {
    assert.equal(sheetAffinityTheme({identity: {nex: 50, affinity}}), affinity)
  }
  const sheet = {identity: {nex: 50}, modules: {official_ability_choices_v1: {affinity_element: 'Energia'}}}
  const previous = structuredClone(sheet)
  assert.equal(sheetAffinityTheme(sheet), 'energia')
  assert.deepEqual(sheet, previous)
  assert.equal(sheetAffinityTheme({...sheet, identity: {nex: 45}}), 'neutral')
})

const sheetAt = (nex, affinity) => ({identity: {nex, affinity}})

test('tema do elemento só a partir de NEX 50% com afinidade válida', () => {
  assert.equal(sheetAffinityTheme(sheetAt(45, 'sangue')), 'neutral')
  assert.equal(sheetAffinityTheme(sheetAt(50, 'Sangue')), 'sangue')
  assert.equal(sheetAffinityTheme(sheetAt(80, null)), 'neutral')
  assert.equal(sheetAffinityTheme(sheetAt(80, 'fogo')), 'neutral')
  assert.equal(sheetAffinityTheme(null), 'neutral')
})

test('cor da classe para fichas sem elemento', async () => {
  const {sheetClassTheme} = await import('../src/components/character/sheet-theme.js')
  for (const id of ['combatente', 'especialista', 'ocultista', 'sobrevivente'])
    assert.equal(sheetClassTheme({identity: {class: {id}}}), id)
  assert.equal(sheetClassTheme({identity: {class: {id: 'Ocultista'}}}), 'ocultista')
  assert.equal(sheetClassTheme({identity: {class: {id: 'mago'}}}), 'none')
  assert.equal(sheetClassTheme({identity: {}}), 'none')
  assert.equal(sheetClassTheme(undefined), 'none')
})
