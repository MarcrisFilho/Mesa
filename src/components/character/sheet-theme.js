const affinities = new Set(['sangue', 'morte', 'conhecimento', 'energia', 'medo'])
export function sheetAffinityTheme(sheet) {
  const selected = sheet?.identity?.affinity || sheet?.modules?.official_ability_choices_v1?.affinity_element
  const affinity = typeof selected === 'string' ? selected.toLocaleLowerCase('pt-BR') : ''
  return Number(sheet?.identity?.nex) >= 50 && affinities.has(affinity) ? affinity : 'neutral'
}
const classes = new Set(['combatente', 'especialista', 'ocultista', 'sobrevivente'])
export function sheetClassTheme(sheet) {
  const id = sheet?.identity?.class?.id
  const value = typeof id === 'string' ? id.toLocaleLowerCase('pt-BR') : ''
  return classes.has(value) ? value : 'none'
}
