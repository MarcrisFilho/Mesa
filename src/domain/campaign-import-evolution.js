// Evolução do formato "mesa-campanha" versão 2. Refaz as escolhas, marco a marco,
// com as mesmas funções da tela "Evoluir personagem". Os valores finais do arquivo
// são aplicados depois, por quem chama, e por isso nenhum bônus entra duas vezes.
import {isObject, plain, readBoolean, readChoice, readNumber, show, unknownFields} from './homebrew-import.js'
import {findRow} from './campaign-import-catalog.js'
import {SHEET_ATTRIBUTES, SKILL_IDS, readKey, readList} from './campaign-import-readers.js'
import {ATTRIBUTES, TRAINING} from './rules/registry.js'
import {VALID_NEX, previewNexProgression} from './rules/progression.js'
import {progressionMilestones} from './rules/progression-milestones.js'
import {advancementRequirements, applyNexAdvancement, fixedClassAbilities} from './rules/nex-advancement.js'
import {PARANORMAL_ELEMENTS, applyOfficialAbilitySelection} from './rules/official-ability.js'

const POWER_FIELDS = [
  'power',
  'paranormal',
  'element',
  'power_attribute',
  'affinity_version',
  'skills',
  'ritual',
  'item',
]
export const STAGE_FIELDS = [
  'nex',
  'trail',
  ...POWER_FIELDS,
  'attribute',
  'training',
  'versatility',
  'affinity',
  'rituals',
]
export const VERSATILITY_FIELDS = ['trail', ...POWER_FIELDS]
const ATTRIBUTE_NAMES = Object.fromEntries(ATTRIBUTES.map(([key, , name]) => [key, name]))
const GRADES = Object.keys(TRAINING)
const compactId = prefix => `${prefix}_${crypto.randomUUID().replaceAll('-', '')}`

export function findTrail(r, path, raw, context, classId) {
  const rows = context.abilities.filter(row => row.group_name === 'trilha' && row.nex === 10)
  const needle = plain(raw)
  const byTrack = rows.filter(row => plain(row.track) === needle)
  if (byTrack.length) return byTrack.find(row => row.family === classId) ?? byTrack[0]
  const byRow = rows.find(row => plain(row.id) === needle || plain(row.name) === needle)
  if (byRow) return byRow
  const own = rows.filter(row => row.family === classId).map(row => show(row.track))
  r.error(path, `a trilha ${show(raw)} não existe no MESA. Use: ${own.join(', ') || 'uma trilha da classe'}.`)
  return null
}

function readSkillIds(r, path, raw, sheet) {
  return readList(r, path, raw, {max: 10})
    .map((name, index) => {
      const own = sheet.skills.find(skill => skill.id === name || plain(skill.name) === plain(name))
      return own?.id ?? readKey(r, `${path}[${index}]`, name, SKILL_IDS, 'nomes de perícias, ex.: "luta"')
    })
    .filter(Boolean)
}

function instanceNamed(r, path, raw, instances, types) {
  const needle = plain(raw)
  const found = instances.filter(
    row =>
      types.includes(row.data.snapshot.type) && (plain(row.ref) === needle || plain(row.data.snapshot.name) === needle)
  )
  if (!found.length) r.error(path, `${show(raw)} não está nesta ficha. Cite um nome ou "ref" do próprio arquivo.`)
  return found[0]?.id
}

function readPower(r, at, raw, context, classId, sheet, instances) {
  if (raw.trail !== undefined) {
    const row = findTrail(r, `${at}.trail`, raw.trail, context, classId)
    for (const field of POWER_FIELDS)
      if (raw[field] !== undefined) r.error(`${at}.${field}`, 'não vale junto com "trail".')
    return row ? {kind: 'trail', id: row.id} : null
  }
  if (raw.power === undefined) {
    for (const field of POWER_FIELDS)
      if (raw[field] !== undefined) r.error(`${at}.${field}`, 'só vale junto com "power".')
    return null
  }
  const row = findRow(
    r,
    `${at}.power`,
    raw.power,
    context.abilities.filter(item => item.group_name === 'poder' && item.family === classId),
    `o poder de ${classId}`
  )
  const selection = {kind: 'power', id: row?.id}
  if (raw.paranormal !== undefined) {
    const power = findRow(
      r,
      `${at}.paranormal`,
      raw.paranormal,
      context.abilities.filter(item => item.group_name === 'poder_paranormal'),
      'o poder paranormal'
    )
    if (power) selection.paranormal_id = power.id
  }
  const element = readChoice(r, `${at}.element`, raw.element, PARANORMAL_ELEMENTS)
  if (element) selection.element = element
  const attribute = readChoice(r, `${at}.power_attribute`, raw.power_attribute, ['Agilidade', 'Força'])
  if (attribute) selection.attribute = attribute
  if (readBoolean(r, `${at}.affinity_version`, raw.affinity_version)) selection.affinity = true
  if (raw.skills !== undefined) selection.skill_ids = readSkillIds(r, `${at}.skills`, raw.skills, sheet)
  if (raw.ritual !== undefined)
    selection.ritual_id = instanceNamed(r, `${at}.ritual`, raw.ritual, instances, ['ritual'])
  if (raw.item !== undefined)
    selection.item_id = instanceNamed(r, `${at}.item`, raw.item, instances, ['item', 'equipment'])
  return row ? selection : null
}

// Só lê e resolve os rituais de cada marco; a ficha cria as instâncias antes de evoluir.
export function readRitualPick(r, at, raw, context) {
  const value = typeof raw === 'string' ? {official: raw} : raw
  if (!isObject(value)) {
    r.error(at, 'use o nome do ritual ou { "official": "...", "element": "..." }.')
    return null
  }
  unknownFields(r, at, value, ['official', 'element'])
  const row = findRow(r, `${at}.official`, value.official, context.rituals, 'o ritual oficial')
  if (!row) return null
  const options = row.element === 'Varia' ? (row.data?.elementos ?? PARANORMAL_ELEMENTS) : [row.element]
  if (row.element === 'Varia' && value.element === undefined) {
    r.error(`${at}.element`, `${row.name} exige um elemento: ${options.map(show).join(', ')}.`)
    return null
  }
  const element = readChoice(r, `${at}.element`, value.element, options) ?? row.element
  return {row, element}
}

export function readEvolution(r, raw, {classId, nex, trail, context}) {
  const stages = new Map()
  if (classId && classId !== 'sobrevivente') for (const value of VALID_NEX) if (value <= nex) stages.set(value, {})
  readList(r, 'evolution', raw, {max: 20}).forEach((item, index) => {
    const at = `evolution[${index}]`
    if (!isObject(item)) return r.error(at, 'use um objeto { "nex": 15, "power": "..." }.')
    unknownFields(r, at, item, STAGE_FIELDS)
    const value = readNumber(r, `${at}.nex`, item.nex, {min: 5, max: 99, integer: true})
    if (item.nex === undefined) return r.error(`${at}.nex`, 'campo obrigatório.')
    if (value === undefined) return
    if (!classId || classId === 'sobrevivente')
      return r.error(at, 'a evolução exige "class": combatente, especialista ou ocultista.')
    if (!VALID_NEX.includes(value)) return r.error(`${at}.nex`, `use um marco da sequência: ${VALID_NEX.join(', ')}.`)
    if (value > nex) return r.error(`${at}.nex`, `o marco ${value}% passa do NEX ${nex}% da ficha.`)
    if (stages.get(value).raw) return r.error(`${at}.nex`, `o marco ${value}% aparece duas vezes.`)
    stages.set(value, {raw: item, at})
  })
  if (trail !== undefined && classId && nex >= 10) {
    const stage = stages.get(10)
    if (stage && !stage.raw?.trail)
      stages.set(10, {at: stage.at ?? 'trail', raw: {...stage.raw, trail}, fromIdentity: true})
    else if (stage && plain(stage.raw.trail) !== plain(trail))
      r.error('trail', `difere da trilha escolhida no marco 10% (${show(stage.raw.trail)}).`)
  }
  for (const [value, stage] of stages) {
    stage.nex = value
    stage.rituals = stage.raw
      ? readList(r, `${stage.at}.rituals`, stage.raw.rituals, {max: 10})
          .map((item, index) => readRitualPick(r, `${stage.at}.rituals[${index}]`, item, context))
          .filter(Boolean)
      : []
  }
  return [...stages.values()]
}

const raiseCount = (stages, id) =>
  stages.reduce(
    (total, stage) =>
      total +
      (stage.choices.training ?? []).filter(value => value === id).length +
      [stage.choices.ability, stage.choices.versatility].filter(choice => choice?.skill_ids?.includes(id)).length,
    0
  )

function reference(id, label) {
  return {id, version: '1', label, source: 'mesa-campanha'}
}

// `sheet` já traz os valores finais. Devolve a ficha com escolhas, histórico e eventos.
export function replayEvolution(r, {sheet: finalSheet, stages, context, instances, ritualInstances}) {
  const classId = finalSheet.identity.class.id
  const rules = context.abilities
  // 1. Lê as escolhas de cada marco, com os nomes já resolvidos.
  for (const stage of stages) {
    const {raw, at} = stage
    stage.choices = {}
    if (!raw) continue
    const trailStage = stage.nex === 10
    if (raw.trail !== undefined && !trailStage) r.error(`${at}.trail`, 'a trilha principal é escolhida no marco 10%.')
    const ability = readPower(r, at, raw, context, classId, finalSheet, instances)
    if (ability) stage.choices.ability = ability
    const attribute =
      raw.attribute === undefined
        ? undefined
        : readKey(
            r,
            `${at}.attribute`,
            raw.attribute,
            SHEET_ATTRIBUTES,
            '"agility", "strength", "intellect", "presence", "vigor"'
          )
    if (attribute) stage.choices.attribute = attribute
    if (raw.training !== undefined) stage.choices.training = readSkillIds(r, `${at}.training`, raw.training, finalSheet)
    if (raw.versatility !== undefined) {
      if (!isObject(raw.versatility)) r.error(`${at}.versatility`, 'use { "power": "..." } ou { "trail": "..." }.')
      else {
        unknownFields(r, `${at}.versatility`, raw.versatility, VERSATILITY_FIELDS)
        const value = readPower(r, `${at}.versatility`, raw.versatility, context, classId, finalSheet, instances)
        if (value) stage.choices.versatility = value
      }
    }
    const affinity = readChoice(r, `${at}.affinity`, raw.affinity, PARANORMAL_ELEMENTS)
    if (affinity) stage.choices.affinity_element = affinity
    if (stage.rituals.length) stage.choices.rituals = stage.rituals.map(({row, element}) => ({id: row.id, element}))
    const needs = stage.nex === 5 ? null : advancementNeeds(finalSheet, stage.nex)
    for (const [field, allowed] of [
      ['attribute', needs?.attribute],
      ['training', needs?.training],
      ['versatility', stage.nex === 50],
      ['affinity', stage.nex === 50],
      ['power', needs?.stage === 'power'],
      ['rituals', classId === 'ocultista'],
    ])
      if (raw[field] !== undefined && !allowed)
        r.error(`${at}.${field}`, `o marco ${stage.nex}% de ${classId} não concede esta escolha.`)
  }
  if (r.errors.length) return null

  // 2. Volta ao NEX 5% retirando o que as próprias escolhas vão devolver.
  let sheet = structuredClone(finalSheet)
  sheet.identity.nex = 5
  for (const stage of stages) if (stage.choices.attribute) sheet.attributes[stage.choices.attribute].base -= 1
  for (const attribute of Object.values(sheet.attributes)) attribute.base = Math.max(0, attribute.base)
  for (const skill of sheet.skills)
    skill.training = GRADES[Math.max(0, GRADES.indexOf(skill.training) - raiseCount(stages, skill.id))] ?? 'untrained'
  for (const key of ['pv', 'pe', 'sanidade']) {
    sheet.resources[key] = {current: 0, max: null}
    sheet.modules[`resource_${key}`] = {mode: 'automatic', adjustment: 0}
  }

  const events = []
  const milestones = new Map(progressionMilestones(classId).map(row => [row.nex, row.label]))
  const known = new Set(stages.flatMap(stage => stage.rituals.map(ritual => ritualInstances.get(ritual))))
  const available = instances.filter(row => !known.has(row))
  const skillName = id => finalSheet.skills.find(skill => skill.id === id)?.name ?? id
  const record = (stage, before, result) => {
    const at = new Date().toISOString()
    const details = [stage.choices.ability, stage.choices.versatility].flatMap(choice => [
      ...(choice?.skill_ids ?? []).map(id => reference(`training:${id}`, `Treinamento: ${skillName(id)}`)),
      ...(choice?.element ? [reference(`element:${plain(choice.element)}`, `Elemento: ${choice.element}`)] : []),
    ])
    const chosen = [
      ...details,
      ...(result.attribute
        ? [reference(`attribute:${result.attribute}`, `+1 ${ATTRIBUTE_NAMES[result.attribute]}`)]
        : []),
      ...result.training.map(id => reference(`training:${id}`, `Treinamento: ${skillName(id)}`)),
      ...(result.affinityElement ? [reference('affinity', `Afinidade: ${result.affinityElement}`)] : []),
    ]
    sheet.progression.push({
      id: compactId('progression'),
      at,
      kind: 'nex_progression',
      choices: [...result.references, ...chosen],
      resource_changes: {},
      notes: `${before === null ? 'Início em ' : `NEX ${before}% → `}${stage.nex}%. Importado por JSON.`,
    })
    if (before === null) return
    events.push({
      before_nex: before,
      after_nex: stage.nex,
      path: [stage.nex],
      snapshot: {
        schema_version: 1,
        rule: 'mesa-nex-interactive-2026-11',
        imported: true,
        before,
        after: stage.nex,
        path: [stage.nex],
        resources: {},
        class: classId,
        choices: result.references,
        ability_selection: result.abilitySelection,
        versatility_selection: result.versatilitySelection,
        attribute: result.attribute,
        training: result.training,
        rituals: result.rituals,
        benefits: [],
        at,
      },
    })
  }

  // 3. Aplica marco a marco com as regras da tela de evolução.
  for (const stage of stages) {
    const picked = stage.rituals.map(({row, element}) => ({
      id: row.id,
      element,
      key: `${row.id}:${element}`,
      name: row.name,
      kind: 'normal',
    }))
    if (stage.nex === 5) {
      const references = [
        ...fixedClassAbilities(rules, classId, milestones.get(5) ?? '').map(row => ({
          id: row.id,
          version: '1',
          label: row.name,
          source: 'official_abilities',
        })),
        ...picked.map(ritual => ({id: ritual.id, version: '1', label: ritual.name, source: 'official_rituals'})),
      ]
      if (classId === 'ocultista' && picked.length !== 3)
        r.warn('evolution', `NEX 5%: ocultista escolhe 3 rituais iniciais; vieram ${picked.length}.`)
      record(stage, null, {references, training: [], attribute: null, affinityElement: null})
      available.push(...stage.rituals.map(ritual => ritualInstances.get(ritual)))
      continue
    }
    const before = sheet.identity.nex
    const missing = missingChoices(sheet, stage)
    let result
    try {
      if (missing.length) throw new Error(`faltou informar ${missing.join(', ')}`)
      const warnings = []
      result = applyNexAdvancement({
        sheet,
        preview: previewNexProgression(sheet, stage.nex),
        choices: stage.choices,
        abilities: rules,
        events,
        rituals: context.rituals,
        instances: available,
        warnings,
      })
      warnings.forEach(message => r.warn('evolution', `NEX ${stage.nex}%: ${message}`))
    } catch (cause) {
      // Marco incompleto ou fora da regra não impede um NPC: guarda o que veio e avisa.
      r.warn('evolution', `NEX ${stage.nex}% (${milestones.get(stage.nex)}): ${cause.message.replace(/\.$/, '')}.`)
      result = applyPartially(r, {sheet, stage, rules, events, instances, picked, classId, milestones})
      if (!result) return null
    }
    sheet = result.sheet
    record(stage, before, result)
    available.push(...stage.rituals.map(ritual => ritualInstances.get(ritual)))
  }
  return {sheet, events}
}

function advancementNeeds(sheet, nex) {
  try {
    const needs = advancementRequirements(sheet, nex)
    return {stage: needs.stage, attribute: needs.attribute, training: needs.trainingCount > 0}
  } catch {
    return {stage: 'power', attribute: [20, 50, 80, 95].includes(nex), training: [35, 70].includes(nex)}
  }
}

function missingChoices(sheet, {nex, choices}) {
  const needs = advancementNeeds(sheet, nex)
  return [
    needs.stage === 'trail' && !choices.ability && 'a trilha',
    needs.stage === 'power' && !choices.ability && 'o poder',
    needs.attribute && !choices.attribute && 'o atributo',
    needs.training && !choices.training && 'as perícias do grau de treinamento',
    nex === 50 && !choices.versatility && 'a versatilidade',
  ].filter(Boolean)
}

function applyPartially(r, {sheet, stage, rules, events, instances, picked, classId, milestones}) {
  const {choices, nex} = stage
  let next = previewNexProgression(sheet, nex).sheet
  const references = []
  const selections = {}
  for (const [field, versatility] of [
    ['ability', false],
    ['versatility', true],
  ]) {
    if (!choices[field]) continue
    try {
      const applied = applyOfficialAbilitySelection({
        sheet: next,
        preview: {...previewNexProgression(sheet, nex), sheet: next},
        selection: choices[field],
        rows: rules,
        events,
        knownRituals: instances,
        versatility,
        warnings: [],
      })
      next = applied.sheet
      references.push(...applied.references)
      selections[field] = applied.selection
    } catch (cause) {
      r.error(`${stage.at}${versatility ? '.versatility' : ''}`, cause.message)
      return null
    }
  }
  if (choices.attribute) next.attributes[choices.attribute].base += 1
  if (choices.affinity_element)
    next.modules.official_ability_choices_v1 = {
      ...next.modules.official_ability_choices_v1,
      affinity_element: choices.affinity_element,
    }
  const track = next.identity.path?.label
  const fixed = [40, 65, 99].includes(nex)
    ? rules.filter(
        row => row.family === classId && row.group_name === 'trilha' && row.track === track && row.nex === nex
      )
    : []
  for (const row of fixed)
    next.modules.official_ability_choices_v1 = {
      ...next.modules.official_ability_choices_v1,
      [`trail_nex_${nex}`]: row.id,
    }
  for (const row of [...fixed, ...fixedClassAbilities(rules, classId, milestones.get(nex) ?? '')])
    references.push({id: row.id, version: '1', label: row.name, source: 'official_abilities'})
  for (const ritual of picked)
    references.push({id: ritual.id, version: '1', label: ritual.name, source: 'official_rituals'})
  return {
    sheet: next,
    references,
    abilitySelection: selections.ability ?? null,
    versatilitySelection: selections.versatility ?? null,
    rituals: picked,
    training: choices.training ?? [],
    attribute: choices.attribute ?? null,
    affinityElement: choices.affinity_element ?? null,
  }
}
