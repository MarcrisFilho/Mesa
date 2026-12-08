import {defense, skillTotal} from '../../domain/rules/character-calculations.js'
import {originTraining} from '../../domain/rules/origin.js'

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
  return {
    base: base.total,
    dodge: Number.isFinite(base.total) ? base.total + reflexes : null,
    block: fortitude,
    baseCalculation: base,
    reflexes,
    fortitude,
  }
}
