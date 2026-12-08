// Compartilhada por defesa, carga, perícias, máximos e efeitos. Campos
// narrativos não entram na chave; valores usados por effectContext entram.
export function calculationSignature(sheet, instances = []) {
  if (!sheet) return ''
  return JSON.stringify([
    sheet.rules,
    sheet.identity,
    sheet.attributes,
    sheet.skills,
    sheet.resources,
    sheet.combat,
    sheet.progression,
    sheet.effects,
    sheet.conditions,
    sheet.modules,
    sheet.extensions,
    instances,
  ])
}
