import test from 'node:test'
import assert from 'node:assert/strict'
import {seededCatalog} from './helpers/official-catalogs.mjs'
import {ritualCardData, ritualCatalogData} from '../src/components/character/ritual-card-data.js'

const catalog = await seededCatalog('20261119120000_official_rituals.sql', 'official_rituals')
const record = id => catalog.find(entry => entry.id === id).data

test('o card mostra os dados de cada versão oficial uma vez e mantém seus custos', () => {
  const ritual = ritualCardData({record: record('cicatrizacao')})
  assert.deepEqual([ritual.name, ritual.element, ritual.circle], ['Cicatrização', 'morte', 1])
  assert.deepEqual(
    ritual.versions.map(({name, cost, extra, dice}) => [name, cost, extra, dice]),
    [
      ['Normal', 1, false, [{label: '3d8+3', sides: 8}]],
      ['Discente', 2, true, [{label: '5d8+5', sides: 8}]],
      ['Verdadeiro', 9, true, [{label: '7d8+7', sides: 8}]],
    ]
  )
  const noDice = ritualCardData({record: record('cineraria')})
  assert.equal(noDice.element, 'medo')
  assert.equal(noDice.versions.length, 3)
  assert.ok(noDice.versions.every(version => version.dice.length === 0))
})

test('o ritual salvo funciona com snapshot, elemento escolhido ou dados manuais', () => {
  const official = record('amaldicoar_arma')
  const snapshot = {
    name: 'Amaldiçoar Arma',
    element: 'energia',
    origin: {id: 'manual-catalog-ritual:amaldicoar_arma'},
    mechanics: {circle: 1, extensions: {catalog_json: JSON.stringify(official)}},
  }
  const selected = ritualCardData({snapshot, record: ritualCatalogData(snapshot, new Map())})
  assert.equal(selected.element, 'energia')
  assert.equal(selected.versions[0].dice[0].label, '1d6')
  assert.equal(ritualCardData({record: official}).elementLabel, 'Variável')
  const simple = ritualCardData({snapshot: {name: 'Silêncio', description: 'Permaneça imóvel.', mechanics: {}}})
  assert.deepEqual(
    simple.versions.map(version => version.name),
    ['Normal']
  )
  assert.deepEqual(simple.versions[0].dice, [])
  const custom = ritualCardData({
    snapshot: {
      name: 'Ritual pessoal',
      description: 'Role 2d8 + 3 ou 1d6 − 2.',
      mechanics: {
        variants: [
          {id: 'discente', description: 'Amplia a área.', effects: [{dice: {count: 3, sides: 10, modifier: 5}}]},
        ],
      },
    },
  })
  assert.deepEqual(
    custom.versions.map(version => version.dice.map(die => die.label)),
    [['2d8+3', '1d6-2'], ['3d10+5']]
  )
})
