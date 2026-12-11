import {defense, skillTotal} from '../../domain/rules/character-calculations.js'
import {originTraining} from '../../domain/rules/origin.js'
import {sheetOverride} from '../../domain/rules/sheet-overrides.js'

export function combatIndicators(sheet, instances = []) {
  const base = defense(sheet, instances)
  const bonus = name => {
    const skill = sheet.skills.find(
      item =>
        item.name
          ?.normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .toLowerCase() === name
    )
    return skill && (skill.training !== 'untrained' || originTraining(sheet, skill))
      ? Math.max(0, skillTotal(sheet, skill, [], instances).total)
      : 0
  }
  const reflexes = bonus('reflexos'),
    fortitude = bonus('fortitude')
  const automatic = {
    base: base.total,
    dodge: Number.isFinite(base.total) ? base.total + reflexes : null,
    block: fortitude,
  }
  // Valores digitados à mão na ficha passam por cima do cálculo.
  const manual = {
    base: sheetOverride(sheet, 'defense'),
    dodge: sheetOverride(sheet, 'dodge'),
    block: sheetOverride(sheet, 'block'),
  }
  const overridden = Object.keys(manual).filter(key => manual[key] !== null)
  return {
    ...automatic,
    ...Object.fromEntries(overridden.map(key => [key, manual[key]])),
    automatic,
    overridden,
    baseCalculation: base,
    reflexes,
    fortitude,
  }
}
