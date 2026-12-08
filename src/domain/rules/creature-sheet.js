import {parseDiceExpression} from '../dice/engine.js'

export const CREATURE_ATTRIBUTES = ['agi', 'for', 'int', 'pre', 'vig']
export const CREATURE_TESTS = ['Percepção', 'Iniciativa', 'Fortitude', 'Reflexos', 'Vontade']
export const CREATURE_RESISTANCES = [
  'dano',
  'balístico',
  'corte',
  'eletricidade',
  'fogo',
  'frio',
  'impacto',
  'mental',
  'conhecimento',
  'energia',
  'medo',
  'morte',
  'sangue',
  'perfuração',
  'químico',
]
const test = () => ({dice: null, sides: 20, bonus: 0, modifier: 0, attribute: '', extraDice: 0})
export const blankCreature = () => ({
  name: '',
  type: '',
  size: '',
  vd: null,
  elements: '',
  hp: {current: null, max: null},
  attributes: Object.fromEntries(CREATURE_ATTRIBUTES.map(key => [key, null])),
  defense: null,
  movement: null,
  alternativeMovement: [],
  senses: '',
  tests: Object.fromEntries(CREATURE_TESTS.map(name => [name, test()])),
  extraSkills: [],
  resistances: {},
  immunities: '',
  vulnerabilities: '',
  attacks: [],
  abilities: [],
  appearance: '',
  behavior: '',
  history: '',
})

export function creatureDocument(row) {
  const source = row.sheet_data?.modules?.creature_v1 ?? {},
    base = blankCreature()
  return {
    ...base,
    ...source,
    name: source.name ?? row.name,
    portraitId: source.portraitId ?? row.sheet_data?.modules?.mesa_editor_v1?.portrait_asset_id ?? null,
    tokenId: source.tokenId ?? row.sheet_data?.modules?.token_state_v1?.normal_asset_id ?? null,
    hp: {...base.hp, ...source.hp},
    attributes: {...base.attributes, ...source.attributes},
    tests: Object.fromEntries(CREATURE_TESTS.map(name => [name, {...base.tests[name], ...source.tests?.[name]}])),
    extraSkills: Array.isArray(source.extraSkills) ? source.extraSkills : [],
    alternativeMovement: Array.isArray(source.alternativeMovement) ? source.alternativeMovement : [],
    attacks: Array.isArray(source.attacks) ? source.attacks : [],
    abilities: Array.isArray(source.abilities) ? source.abilities : [],
    resistances: {...base.resistances, ...source.resistances},
  }
}

const integer = (value, min, max) => Number.isInteger(value) && value >= min && value <= max
const optionalInteger = (value, min, max) => value === null || integer(value, min, max)
const text = (value, max) => typeof value === 'string' && value.length <= max
const named = (value, max = 90) => text(value, max) && Boolean(value.trim())

// A ligação ao atributo e os dados extras são escolhas explícitas do mestre.
// Não há incremento universal de dados de ameaça presumido pelo MESA.
export function creatureTestProfile(config, attributes) {
  if (!config || typeof config !== 'object') throw Error('Configure dados e modificadores válidos antes de rolar.')
  const attribute = config.attribute ?? '',
    extraDice = config.extraDice ?? 0
  if (!['', ...CREATURE_ATTRIBUTES].includes(attribute) || !integer(extraDice, 0, 100))
    throw Error('Configure dados e modificadores válidos antes de rolar.')
  const linked = attribute ? attributes?.[attribute] : null
  const count = attribute ? (integer(linked, 0, 100) ? linked + extraDice : NaN) : config.dice
  const sides = config.sides,
    bonus = config.bonus,
    modifier = config.modifier
  if (
    !integer(count, 1, 100) ||
    !integer(sides, 2, 1000) ||
    !integer(bonus, -1000000, 1000000) ||
    !integer(modifier, -1000000, 1000000) ||
    Math.abs(bonus + modifier) > 1000000 ||
    !optionalInteger(config.dice, 1, 100)
  )
    throw Error('Configure dados e modificadores válidos antes de rolar.')
  const expression = `${count}d${sides}${bonus + modifier >= 0 ? '+' : ''}${bonus + modifier}`
  parseDiceExpression(expression)
  return {count, sides, bonus, modifier, attribute, extraDice, selection: 'highest', expression}
}
export const creatureTestExpression = (config, attributes) => creatureTestProfile(config, attributes).expression

export function validateCreature(doc) {
  if (!named(doc?.name)) throw Error('Informe um nome de até 90 caracteres.')
  for (const key of ['type', 'size']) if (!text(doc[key], 90)) throw Error('Tipo ou tamanho inválido.')
  if (
    !optionalInteger(doc.vd, 0, 1000000) ||
    !optionalInteger(doc.defense, 0, 1000000) ||
    !optionalInteger(doc.movement, 0, 1000000)
  )
    throw Error('VD, Defesa ou deslocamento inválido.')
  for (const key of ['current', 'max'])
    if (!optionalInteger(doc.hp?.[key], 0, 1000000)) throw Error('PV fora dos limites.')
  for (const key of CREATURE_ATTRIBUTES)
    if (!optionalInteger(doc.attributes?.[key], 0, 100)) throw Error('Atributo fora dos limites.')
  for (const [key, max] of [
    ['elements', 500],
    ['senses', 2000],
    ['immunities', 2000],
    ['vulnerabilities', 2000],
    ['appearance', 10000],
    ['behavior', 10000],
    ['history', 10000],
  ])
    if (!text(doc[key], max)) throw Error('Texto da ameaça fora dos limites.')
  for (const name of CREATURE_TESTS) {
    const config = doc.tests?.[name]
    if (!config) throw Error('Perícia básica ausente.')
    if (config.dice != null || config.attribute) creatureTestProfile(config, doc.attributes)
  }
  if (
    !Array.isArray(doc.alternativeMovement) ||
    doc.alternativeMovement.length > 30 ||
    doc.alternativeMovement.some(item => !text(item?.type, 90) || !optionalInteger(item?.meters, 0, 1000000))
  )
    throw Error('Deslocamento alternativo inválido.')
  if (
    !Array.isArray(doc.extraSkills) ||
    doc.extraSkills.length > 60 ||
    !Array.isArray(doc.attacks) ||
    doc.attacks.length > 60 ||
    !Array.isArray(doc.abilities) ||
    doc.abilities.length > 60
  )
    throw Error('Lista da ameaça fora dos limites.')
  const skillNames = new Set(CREATURE_TESTS.map(name => name.toLocaleLowerCase('pt-BR')))
  for (const skill of doc.extraSkills) {
    if (!named(skill?.name)) throw Error('Nome da perícia adicional obrigatório.')
    const key = skill.name.trim().toLocaleLowerCase('pt-BR')
    if (skillNames.has(key)) throw Error('Perícia adicional duplicada.')
    skillNames.add(key)
    creatureTestProfile(skill, doc.attributes)
  }
  for (const attack of doc.attacks) {
    if (
      !named(attack?.name) ||
      !text(attack?.type, 90) ||
      !text(attack?.range, 90) ||
      !text(attack?.critical, 90) ||
      !text(attack?.damage, 120)
    )
      throw Error('Ataque inválido.')
    creatureTestProfile(attack, doc.attributes)
    if (attack.damage) parseDiceExpression(attack.damage)
  }
  for (const ability of doc.abilities)
    if (!named(ability?.name) || !text(ability?.description, 10000)) throw Error('Habilidade inválida.')
  for (const [key, value] of Object.entries(doc.resistances ?? {}))
    if (!CREATURE_RESISTANCES.includes(key) || !optionalInteger(value, 0, 1000000)) throw Error('Resistência inválida.')
  return true
}
