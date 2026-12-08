const affinities = new Set(['sangue', 'morte', 'conhecimento', 'energia', 'medo'])
export function sheetAffinityTheme(sheet) {
  const selected = sheet?.identity?.affinity || sheet?.modules?.official_ability_choices_v1?.affinity_element
  const affinity = typeof selected === 'string' ? selected.toLocaleLowerCase('pt-BR') : ''
  return Number(sheet?.identity?.nex) >= 50 && affinities.has(affinity) ? affinity : 'neutral'
}
