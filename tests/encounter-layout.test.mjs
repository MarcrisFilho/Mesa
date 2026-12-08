import assert from 'node:assert/strict'
import test from 'node:test'
import {encounterGridColumns, fitEncounterTeams} from '../src/components/encounters/encounter-layout.js'

const fit = (width, height, counts) =>
  fitEncounterTeams(
    width,
    height,
    counts.map(count => ({count}))
  )
const cardWidth = (width, team) =>
  Math.min(team.cardLimit, (((width + 8) * team.span) / encounterGridColumns - 24 + 7) / team.columns - 7)
const cardArea = (width, team) => cardWidth(width, team) * team.cardHeight

test('reservas menores ampliam os cards sem reduzir a legibilidade das equipes cheias', () => {
  for (const [width, height] of [
    [660, 546],
    [1190, 835],
    [347, 590],
  ]) {
    const duel = fit(width, height, [1, 1])
    const uneven = fit(width, height, [5, 1])
    const crowded = fit(width, height, [10, 6])
    assert.ok(cardArea(width, duel[0]) > cardArea(width, crowded[0]))
    assert.ok(cardArea(width, uneven[1]) > cardArea(width, uneven[0]))
    assert.ok(crowded.every(team => team.columns > 1))
  }
})

test('altura disponível altera as colunas e recolher uma equipe libera área', () => {
  const width = 660
  const tall = fit(width, 546, [5, 5])
  const short = fit(width, 315, [5, 5])
  assert.ok(short[0].columns > tall[0].columns)
  const expanded = fit(width, 546, [10, 6])
  const collapsed = fitEncounterTeams(width, 546, [{count: 10}, {count: 6, collapsed: true}])
  assert.ok(collapsed[0].span > expanded[0].span)
  assert.equal(collapsed[1].columns, undefined)
})

test('as faixas de duas a quatro equipes mantêm ordem e usam todas as colunas', () => {
  for (const width of [347, 660, 1190]) {
    for (const counts of [
      [1, 1],
      [5, 1],
      [5, 5],
      [10, 6],
      [2, 2, 2],
      [1, 2, 1, 2],
      [7, 6, 7, 6],
    ]) {
      const teams = fit(width, 546, counts)
      assert.equal(teams.length, counts.length)
      let row = 1,
        start = 1
      for (const team of teams) {
        if (row !== team.row) {
          assert.equal(start, encounterGridColumns + 1)
          assert.equal(team.row, row + 1)
          row++
          start = 1
        }
        assert.equal(team.start, start)
        start += team.span
        assert.ok(team.cardHeight >= 88 && team.cardHeight <= 252)
        assert.ok(cardWidth(width, team) >= 146)
      }
      assert.equal(start, encounterGridColumns + 1)
    }
  }
})
