import {validateDocument} from './contracts.js'
export const TYPES = {
  weapon: 'Arma',
  equipment: 'Equipamento',
  item: 'Item',
  ritual: 'Ritual',
  power: 'Poder',
  ability: 'Habilidade',
  curse: 'Maldição',
  modification: 'Modificação',
  npc: 'NPC',
  creature: 'Criatura',
}
export const ELEMENTS = ['morte', 'sangue', 'conhecimento', 'energia', 'medo', 'realidade']
export const RULES = {system: 'mesa-manual', version: '1', modules: [], options: {}}
export function blankCreation(type) {
  if (!TYPES[type]) throw new Error('Tipo desconhecido.')
  const mechanics = ['npc', 'creature'].includes(type)
    ? {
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
    : {}
  return {
    schema_version: 1,
    name: '',
    type,
    description: '',
    secondary_elements: [],
    rules: structuredClone(RULES),
    mechanics,
    effects: [],
  }
}
export function parseDice(value) {
  if (!value.trim()) return []
  const match = /^(\d{1,3})d(\d{1,4})([+-]\d{1,9})?$/i.exec(value.trim())
  if (!match) throw new Error('Use dados como 2d10+3.')
  const count = Number(match[1]),
    sides = Number(match[2]),
    modifier = Number(match[3] ?? 0)
  if (count < 1 || count > 100 || sides < 2 || sides > 1000 || !Number.isFinite(modifier) || Math.abs(modifier) > 1e9)
    throw new Error('Dados fora dos limites permitidos.')
  return [{count, sides, modifier}]
}
export function diceText(dice = []) {
  return dice
    .map(d => `${d.count}d${d.sides}${d.modifier > 0 ? `+${d.modifier}` : d.modifier < 0 ? d.modifier : ''}`)
    .join(' + ')
}
export function checkCreation(document) {
  if (!validateDocument('creation', document))
    throw new Error(
      'Revise os campos desta Criação. Alguns valores não correspondem ao contrato v1 ou excedem seus limites.'
    )
  return document
}
export function copyCreation(document) {
  const result = structuredClone(document)
  result.name = `${result.name} (cópia)`
  return checkCreation(result)
}
export function newEffect(document) {
  return {
    schema_version: 1,
    id: `effect_${crypto.randomUUID().replaceAll('-', '')}`,
    source: {id: 'manual', version: '1', label: document.name || 'Criação'},
    target: {kind: 'skill', key: 'acrobacia'},
    operation: 'add',
    value: 0,
    bonus_type: 'manual',
    trigger: 'always',
    duration: {unit: 'until_removed'},
    conditions: [],
    priority: 0,
    stacking: 'stack',
    active: true,
  }
}
