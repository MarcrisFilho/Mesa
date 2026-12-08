import {calculateResource, changeCurrent, materializeResources} from './character-calculations.js'
import {validateDocument} from '../contracts.js'

export const VALID_NEX = Object.freeze([...Array.from({length: 19}, (_, i) => (i + 1) * 5), 99])
export const isValidNex = value => Number.isInteger(value) && VALID_NEX.includes(value)
export const getNexIndex = value => VALID_NEX.indexOf(value)
export const getNextNex = value => (isValidNex(value) ? (VALID_NEX[getNexIndex(value) + 1] ?? null) : null)
export const getPreviousNex = value => (isValidNex(value) ? (VALID_NEX[getNexIndex(value) - 1] ?? null) : null)
export const getNexProgression = () => [...VALID_NEX]
export function nexPath(start, end) {
  if (!isValidNex(start) || !isValidNex(end)) throw Error('NEX fora da sequência padrão.')
  const a = getNexIndex(start),
    b = getNexIndex(end),
    step = Math.sign(b - a)
  return step === 0 ? [] : Array.from({length: Math.abs(b - a)}, (_, i) => VALID_NEX[a + (i + 1) * step])
}
export function previewNexProgression(sheet, target) {
  if (sheet.identity?.class?.id === 'sobrevivente') throw Error('Progressão por estágios de Sobrevivente indisponível.')
  if ((sheet.modules?.mesa_editor_v1?.progression_mode ?? 'nex') !== 'nex')
    throw Error('Perfil de progressão diferente de NEX.')
  const before = sheet.identity?.nex,
    path = nexPath(before, target)
  if (!path.length) throw Error('Selecione outro estágio.')
  const next = structuredClone(sheet),
    resources = {}
  for (const key of Object.keys(next.resources))
    resources[key] = {before: calculateResource(sheet, key).effective, current: sheet.resources[key].current}
  if (target === 99)
    for (const [key, resource] of Object.entries(next.resources)) {
      const config = next.modules[`resource_${key}`] ?? {}
      if (config.mode === 'automatic') {
        const at95 = structuredClone(sheet)
        at95.identity.nex = 95
        const maximum = calculateResource(at95, key, [], false).effective
        if (maximum === null) throw Error(`${resource.label ?? key}: máximo automático indisponível no NEX 95%.`)
        next.modules[`resource_${key}`] = {...config, mode: 'manual', manual_base: maximum - (config.adjustment ?? 0)}
      }
    }
  next.identity.nex = target
  let prepared = materializeResources(next)
  for (const key of Object.keys(prepared.resources)) {
    const entry = resources[key]
    entry.after = calculateResource(prepared, key).effective
    entry.gain = entry.before === null || entry.after === null ? 0 : entry.after - entry.before
  }
  for (const [key, entry] of Object.entries(resources)) {
    if (entry.current !== null && entry.gain !== 0)
      prepared = changeCurrent(prepared, key, entry.current + entry.gain, {absolute: true})
  }
  if (!validateDocument('sheet', prepared)) throw Error('Prévia incompatível com o contrato da ficha.')
  return {before, target, path, resources, sheet: prepared, requiresManualAt99: target === 99}
}
