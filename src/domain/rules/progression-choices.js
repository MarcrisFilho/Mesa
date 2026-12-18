// Escolhas feitas em cada marco de NEX, lidas do histórico da ficha.
// Retorna Map(nex → nomes). A última passagem pelo mesmo marco prevalece.
export function progressionChoices(sheet) {
  const result = new Map()
  for (const entry of sheet?.progression ?? []) {
    if (entry.kind !== 'nex_progression') continue
    const match = /(?:→|em)\s*(\d{1,2})%/.exec(entry.notes ?? '')
    const labels = (entry.choices ?? []).map(choice => choice.label ?? choice.id).filter(Boolean)
    if (match && labels.length) result.set(Number(match[1]), labels)
  }
  return result
}
