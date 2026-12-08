import {originEffects} from './rules/origin.js'
import {contracts, matchesSchema, validateDocument} from './contracts.js'
import {BASIC_SKILLS} from './rules/registry.js'
import {materializeResources} from './rules/character-calculations.js'
import {isValidNex} from './rules/progression.js'
import {validSurvivorSpecialization, ensureSurvivorProficiency} from './rules/survivor-specialization.js'
export function emptySheet() {
  return {
    schema_version: 1,
    rules: {system: 'mesa-manual', version: '1', modules: [], options: {}},
    identity: {},
    attributes: {},
    skills: [],
    resources: {},
    combat: {},
    progression: [],
    effects: [],
    conditions: [],
    annotations: [],
    modules: {},
    extensions: {},
  }
}
export const slug = name =>
  name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
export function basicSkills(existing = []) {
  const result = structuredClone(existing)
  for (const [name, attribute] of BASIC_SKILLS)
    if (!result.some(s => s.id === slug(name) || s.name === name))
      result.push({id: slug(name), name, attribute, training: 'untrained', bonus: 0, penalty: 0, modifiers: []})
  return result
}
export function adaptSheet(raw) {
  if (raw?.schema_version !== undefined) {
    if (!validateDocument('sheet', raw))
      return {
        sheet: null,
        legacy: false,
        error: 'Versão ou estrutura de ficha não suportada. Os dados não foram alterados.',
      }
    try {
      originEffects(raw)
    } catch (e) {
      return {sheet: null, legacy: false, error: e.message + ' Exporte os dados para revisão; nada foi alterado.'}
    }
    return {sheet: structuredClone(raw), legacy: false}
  }
  const sheet = emptySheet(),
    original = raw ?? {}
  // Keep the ENTIRE legacy source in bounded scalar chunks allowed by the deployed v1 contract.
  const encoded = JSON.stringify(original)
  if (encoded.length > 150000)
    return {sheet: null, legacy: true, error: 'Ficha legada extensa: requer conversão assistida. Dados preservados.'}
  const chunks = {format: 'legacy-json-v1'}
  const points = Array.from(encoded)
  for (let i = 0; i < points.length; i += 1800)
    chunks[`part_${String(i / 1800).padStart(3, '0')}`] = points.slice(i, i + 1800).join('')
  sheet.modules.legacy_backup = chunks
  for (const [key, schema] of Object.entries(contracts.sheet.properties))
    if (
      key !== 'schema_version' &&
      key !== 'modules' &&
      Object.hasOwn(original, key) &&
      matchesSchema(schema, original[key])
    )
      sheet[key] = structuredClone(original[key])
  // Recover readable legacy resource values even when extra legacy fields prevent whole-map validation.
  if (original.resources && typeof original.resources === 'object' && !Array.isArray(original.resources)) {
    for (const [key, value] of Object.entries(original.resources)) {
      if (['constructor', 'prototype', '__proto__'].includes(key) || !value || typeof value !== 'object') continue
      const candidate = {current: null, max: null}
      for (const [field, schema] of Object.entries(
        contracts.sheet.properties.resources.additionalProperties.properties
      )) {
        if (Object.hasOwn(value, field) && matchesSchema(schema, value[field]))
          candidate[field] = structuredClone(value[field])
      }
      sheet.resources[key] = candidate
    }
  }
  sheet.modules.mesa_editor_v1 = {adapter_version: 1, resource_rules: 'manual', progression_mode: 'nex'}
  if (!validateDocument('sheet', sheet))
    return {sheet: null, legacy: true, error: 'Não foi possível converter sem perda; solicite revisão desta ficha.'}
  return {sheet, legacy: true}
}
export function restoreLegacy(sheet) {
  const backup = sheet.modules?.legacy_backup
  if (!backup) return null
  return JSON.parse(
    Object.keys(backup)
      .filter(k => k.startsWith('part_'))
      .sort()
      .map(k => backup[k])
      .join('')
  )
}
export function prepareSheetSave(draft, previous) {
  const result = structuredClone(draft)
  if (
    previous.sheet_data?.identity?.nex !== undefined &&
    result.sheet_data.identity?.nex !== previous.sheet_data.identity.nex
  )
    throw new Error('Use Evoluir personagem para alterar o NEX.')
  if ((result.sheet_data.modules?.mesa_editor_v1?.progression_mode ?? 'nex') === 'nex') {
    const nex = result.sheet_data.identity?.nex
    if (
      nex !== null &&
      nex !== undefined &&
      !isValidNex(nex) &&
      !(nex === 0 && result.sheet_data.identity.class?.id === 'sobrevivente')
    )
      throw new Error('NEX inválido no perfil padrão. Use a sequência de 5% a 99%.')
  }
  if (result.sheet_data.identity?.class?.id === 'sobrevivente') {
    if (!validSurvivorSpecialization(result.sheet_data))
      throw new Error('Escolha a especialização inicial de Sobrevivente.')
    ensureSurvivorProficiency(result.sheet_data)
  }
  result.name = result.name.trim()
  if (!result.name || result.name.length > 90 || result.concept.length > 1000)
    throw new Error('Revise nome (até 90) e conceito (até 1.000 caracteres).')
  originEffects(result.sheet_data)
  result.sheet_data = materializeResources(result.sheet_data)
  if (!validateDocument('sheet', result.sheet_data))
    throw new Error('A ficha contém campos inválidos ou excede os limites do contrato. O rascunho foi preservado.')
  const before = previous.sheet_data?.identity ?? {},
    after = result.sheet_data.identity
  const beforeMode = previous.sheet_data?.modules?.mesa_editor_v1 ?? {},
    afterMode = result.sheet_data.modules?.mesa_editor_v1 ?? {}
  const modeFields = mode => [mode.progression_mode, mode.level, mode.steps, mode.resource_rules]
  if (
    JSON.stringify([before.class, before.nex, modeFields(beforeMode)]) !==
    JSON.stringify([after.class, after.nex, modeFields(afterMode)])
  ) {
    result.sheet_data.progression.push({
      id: `change_${crypto.randomUUID().replaceAll('-', '')}`,
      at: new Date().toISOString(),
      kind: 'manual_evolution',
      choices: after.class ? [after.class] : [],
      resource_changes: {},
      notes: JSON.stringify({
        before: {
          class: before.class?.label,
          nex: before.nex,
          level: beforeMode.level,
          mode: beforeMode.progression_mode,
        },
        after: {class: after.class?.label, nex: after.nex, level: afterMode.level, mode: afterMode.progression_mode},
      }),
    })
  }
  if (!validateDocument('sheet', result.sheet_data))
    throw new Error('Histórico excedeu o limite; exporte e revise antes de salvar.')
  return result
}
