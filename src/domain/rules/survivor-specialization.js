export const SURVIVOR_SPECIALIZATIONS = Object.freeze({
  durao: 'Durão',
  esperto: 'Esperto',
  esoterico: 'Esotérico',
})

export const survivorSpecializationId = sheet => sheet?.modules?.survivor_specialization_v1?.id ?? ''
export const validSurvivorSpecialization = sheet =>
  Object.hasOwn(SURVIVOR_SPECIALIZATIONS, survivorSpecializationId(sheet))
export const survivorSpecializationBonus = (sheet, key, mode) =>
  mode === 'automatic' &&
  sheet?.identity?.class?.id === 'sobrevivente' &&
  key === 'pv' &&
  survivorSpecializationId(sheet) === 'durao'
    ? 4
    : 0
export function ensureSurvivorProficiency(sheet) {
  if (sheet.identity?.class?.id === 'sobrevivente')
    sheet.combat.proficiencies = [...new Set([...(sheet.combat.proficiencies ?? []), 'Armas simples'])]
  return sheet
}
