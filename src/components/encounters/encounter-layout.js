export const encounterGridColumns = 12
const teamGap = 8,
  cardGap = 7,
  teamPadding = 16
const minCardWidth = 146,
  minCardHeight = 88,
  maxCardWidth = 540,
  maxCardHeight = 252

function bestLayout(options) {
  return options.reduce((best, option) => {
    if (!best || option.overflow < best.overflow - 0.01) return option
    return option.overflow <= best.overflow + 0.01 && option.score > best.score ? option : best
  }, null)
}

function fitCards(count, width, height) {
  const maxColumns = Math.max(1, Math.min(count, Math.floor((width + cardGap) / (minCardWidth + cardGap))))
  return bestLayout(
    Array.from({length: maxColumns}, (_, index) => {
      const columns = index + 1,
        rows = Math.ceil(count / columns)
      const cardWidth = Math.min(maxCardWidth, (width + cardGap) / columns - cardGap)
      const rowHeight = (height + cardGap) / rows - cardGap - 2
      const cardHeight = Math.max(minCardHeight, Math.min(maxCardHeight, cardWidth * 0.55 + 20, rowHeight))
      // A largura ajuda a leitura, mas um card muito baixo não ganha só por ser comprido.
      const area = Math.min(cardWidth, cardHeight * 2.15) * cardHeight
      return {
        columns,
        cardHeight,
        cardLimit: Math.min(maxCardWidth, cardWidth * 1.4),
        overflow: Math.max(0, rows * (cardHeight + 2 + cardGap) - cardGap - height),
        score: Math.log(Math.max(1, area)),
      }
    })
  )
}

function teamRows(teams, maxInRow) {
  if (!teams.length) return [[]]
  return Array.from({length: Math.min(teams.length, maxInRow)}, (_, index) => index + 1).flatMap(count =>
    teamRows(teams.slice(count), maxInRow).map(rest => [teams.slice(0, count), ...rest])
  )
}

function columnShares(teams, min, remaining = encounterGridColumns) {
  if (teams === 1) return [[remaining]]
  const shares = []
  for (let span = min; span <= remaining - min * (teams - 1); span++) {
    for (const rest of columnShares(teams - 1, min, remaining - span)) shares.push([span, ...rest])
  }
  return shares
}

function fitTeamRow(teams, unit, minSpan, height) {
  return bestLayout(
    columnShares(teams.length, minSpan).flatMap(spans => {
      // Equipes com a mesma lotação na mesma faixa recebem larguras equivalentes.
      if (
        teams.some((team, i) =>
          teams
            .slice(i + 1)
            .some(
              (other, j) =>
                team.count === other.count &&
                team.collapsed === other.collapsed &&
                Math.abs(spans[i] - spans[i + j + 1]) > 1
            )
        )
      )
        return []
      const solo = teams.findIndex(team => team.count === 1 && !team.collapsed)
      if (
        teams.length === 2 &&
        solo !== -1 &&
        teams[1 - solo].count >= 3 &&
        !teams[1 - solo].collapsed &&
        spans[solo] > spans[1 - solo]
      )
        return []
      const cards = teams.map((team, index) => {
        const span = spans[index],
          width = span * unit - teamGap - teamPadding
        const layout = team.count && !team.collapsed ? fitCards(team.count, width, height) : null
        return {...layout, span}
      })
      const score = cards.reduce((sum, card, index) => sum + Math.sqrt(teams[index].count) * (card.score ?? 0), 0)
      const singleScores = cards
        .filter((card, index) => !teams[index].collapsed && teams[index].count === 1)
        .map(card => card.score)
      const groupScore = Math.max(
        0,
        ...cards.filter((card, index) => teams[index].count > 1).map(card => card.score ?? 0)
      )
      // Em um confronto desigual, reserva espaço para destacar o participante solo.
      const singlePenalty = singleScores.reduce((sum, single) => sum + Math.max(0, groupScore - single) * 8, 0)
      return [{cards, score: score - singlePenalty, overflow: Math.max(0, ...cards.map(card => card.overflow ?? 0))}]
    })
  )
}

export function fitEncounterTeams(width, height, teams) {
  if (!teams.length) return []
  const unit = (width + teamGap) / encounterGridColumns
  const minSpan = Math.min(encounterGridColumns, Math.ceil((187 + teamGap) / unit))
  const maxInRow = Math.floor(encounterGridColumns / minSpan)
  const sameSize = teams.every(team => team.count === teams[0].count && !team.collapsed)
  const together = teams.length <= maxInRow && (teams.length <= 2 || (sameSize && teams[0].count <= 2))
  const arrangements = together
    ? [[teams]]
    : teamRows(teams, maxInRow).filter(
        rows => Math.max(...rows.map(row => row.length)) - Math.min(...rows.map(row => row.length)) <= 1
      )
  const best = bestLayout(
    arrangements.map(rows => {
      const overhead =
        rows.reduce(
          (total, row) =>
            total +
            (row.some(team => team.count && !team.collapsed) ? 51 : row.every(team => team.collapsed) ? 37 : 64),
          0
        ) +
        (rows.length - 1) * teamGap
      const weights = rows.map(row =>
        Math.sqrt(row.reduce((total, team) => total + (team.collapsed ? 0 : team.count), 0))
      )
      const totalWeight = weights.reduce((a, b) => a + b, 0) || 1
      const room = Math.max(0, height - overhead)
      const fitted = rows.map((row, index) => fitTeamRow(row, unit, minSpan, (room * weights[index]) / totalWeight))
      return {
        rows: fitted.map(row => row.cards),
        score: fitted.reduce((sum, row) => sum + row.score, 0) - rows.length * 0.72,
        overflow: fitted.reduce((sum, row) => sum + row.overflow, 0),
      }
    })
  )
  return best.rows.flatMap((row, index) => {
    let start = 1
    return row.map(({span, columns, cardHeight, cardLimit}) => {
      const team = {row: index + 1, start, span, columns, cardHeight, cardLimit}
      start += span
      return team
    })
  })
}
