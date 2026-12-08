const skillId = name =>
  name
    .replace(/\s*\([^)]*\)$/, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')

export const OFFICIAL_ORIGIN_VERSION = 'ordem-origins-v1'

export function officialOriginId(sheet) {
  const origin = sheet.identity?.origin
  return origin?.version === OFFICIAL_ORIGIN_VERSION && /^official_[a-z0-9_]+$/.test(origin.id ?? '')
    ? origin.id.slice(9)
    : null
}

// Catalog rows come from the read-only database. Apply a snapshot so sheets remain
// readable even while offline or if a later catalog edition changes.
export function applyOfficialOrigin(sheet, row, choices = []) {
  if (
    !row ||
    !/^[a-z][a-z0-9_]{1,79}$/.test(row.id) ||
    !row.name?.trim() ||
    !row.description?.trim() ||
    !row.power_name?.trim() ||
    !row.power_description?.trim() ||
    !Array.isArray(row.trained_skills)
  )
    throw new Error('Origem oficial incompleta.')
  const names = row.id === 'amnesico' ? choices : row.trained_skills
  if (names.length !== 2 || names.some(name => typeof name !== 'string') || new Set(names).size !== 2)
    throw new Error('Escolha duas perícias diferentes para a origem.')
  const ids = names.map(name => skillId(name))
  if (new Set(ids).size !== 2) throw new Error('Escolha duas perícias diferentes para a origem.')
  if (!ids.every(id => sheet.skills.some(skill => skill.id === id)))
    throw new Error('Perícia da origem ausente na ficha.')
  sheet.identity.origin = {id: `official_${row.id}`, version: OFFICIAL_ORIGIN_VERSION, label: row.name}
  sheet.modules.origin_v1 = {
    description: row.description,
    ability: `${row.power_name}: ${row.power_description}`,
    skill_1: ids[0],
    skill_2: ids[1],
    effects: '[]',
    ...(row.id === 'chef' ? {skill_2_specialty: 'cozinheiro'} : {}),
  }
  return sheet
}

export function officialResourceBonus(sheet, key, mode) {
  const nex = sheet.identity?.nex
  if (mode !== 'automatic' || !Number.isInteger(nex) || nex < 5 || nex > 95 || nex % 5 !== 0) return 0
  const steps = nex / 5
  const id = officialOriginId(sheet)
  if (id === 'desgarrado' && key === 'pv') return steps
  if (id === 'vitima' && key === 'sanidade') return steps
  if (id === 'universitario' && key === 'pe') return Math.ceil(steps / 2)
  return 0
}

export function officialInitialResource(sheet, key, mode, classInitial) {
  if (mode === 'automatic' && key === 'sanidade' && officialOriginId(sheet) === 'cultista_arrependido')
    return classInitial / 2
  return classInitial
}

export function officialFlatEffects(sheet) {
  const id = officialOriginId(sheet)
  const configured =
    id === 'policial'
      ? {kind: 'defense', key: 'base', value: 2, id: 'patrulha'}
      : id === 'lutador'
        ? {kind: 'damage', key: 'melee', value: 2, id: 'mao_pesada'}
        : null
  if (!configured) return []
  const {kind, key, value, id: effectId} = configured
  return [
    {
      instanceId: `official-origin:${id}`,
      type: 'origin',
      name: sheet.identity.origin.label,
      rules: sheet.rules,
      effect: {
        schema_version: 1,
        id: `official_${effectId}`,
        source: {id: `official_${id}`, version: '1', label: sheet.identity.origin.label},
        target: {kind, key},
        operation: 'add',
        value,
        bonus_type: 'origin',
        trigger: 'always',
        duration: {unit: 'until_removed'},
        conditions: [],
        priority: 0,
        stacking: 'stack',
        active: true,
      },
    },
  ]
}
