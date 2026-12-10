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

// ---------------------------------------------------------------------------
// Homebrew: textos de apoio da tela e regras para levar uma criação à ficha.
// ---------------------------------------------------------------------------

export const ELEMENT_LABELS = {
  morte: 'Morte',
  sangue: 'Sangue',
  conhecimento: 'Conhecimento',
  energia: 'Energia',
  medo: 'Medo',
  realidade: 'Realidade',
}

// Ordem e textos dos cartões de "Nova criação".
export const TYPE_GROUPS = [
  {
    title: 'Para a ficha',
    types: [
      ['ritual', 'Efeito paranormal com círculo, custo e variações.'],
      ['ability', 'Habilidade de classe, trilha, origem ou geral.'],
      ['power', 'Poder paranormal ou de classe, com custo em PE.'],
      ['weapon', 'Dano, crítico, alcance e categoria.'],
      ['equipment', 'Proteção, acessório ou munição, com espaços.'],
      ['item', 'Consumível ou objeto com usos e categoria.'],
    ],
  },
  {
    title: 'Para melhorar equipamentos',
    types: [
      ['modification', 'Melhoria aplicada a uma arma, equipamento ou item.'],
      ['curse', 'Maldição paranormal aplicada a um item.'],
    ],
  },
  {
    title: 'Para a mesa do mestre',
    types: [
      ['npc', 'Personagem do mestre com atributos e perícias.'],
      ['creature', 'Ameaça com PV, defesa e ataques.'],
    ],
  },
]

// Tipos que a ficha aceita em cada aba de "Adicionar".
export const SHEET_HOMEBREW_TYPES = {
  inventory: ['weapon', 'equipment', 'item'],
  abilities: ['ability', 'power'],
  rituals: ['ritual'],
}

// Custo de PE sugerido por círculo (Ordem Paranormal RPG).
export const RITUAL_COST_BY_CIRCLE = {1: 1, 2: 3, 3: 6, 4: 10}

export const CATEGORY_OPTIONS = ['0', 'I', 'II', 'III', 'IV']

export function suggestedRitualCost(circle) {
  return RITUAL_COST_BY_CIRCLE[circle] ?? null
}

// Valores iniciais que ajudam sem amarrar: tudo continua editável.
export function starterCreation(type) {
  const document = blankCreation(type)
  if (type === 'ritual') Object.assign(document.mechanics, {circle: 1, costs: {pe: 1}})
  if (type === 'weapon') document.mechanics.critical = {threshold: 20, multiplier: 2}
  if (['ability', 'power'].includes(type)) document.mechanics.costs = {}
  return document
}

// Rolagens de ritual do Homebrew. Ficam como efeitos "modify_dice" que nunca
// se aplicam sozinhos à ficha (gatilho próprio e inativos): a ficha e a função
// de dados já leem esses dados como as expressões roláveis de cada versão.
export const RITUAL_ROLL_TRIGGER = 'ritual_roll'
export const isRitualRoll = effect => effect?.trigger === RITUAL_ROLL_TRIGGER
export function ritualRollEffect(label = 'Dano', dice = {count: 1, sides: 6, modifier: 0}) {
  return {
    schema_version: 1,
    id: `roll_${crypto.randomUUID().replaceAll('-', '')}`,
    source: {id: 'homebrew-roll', version: '1', label},
    target: {kind: 'damage', key: 'ritual_roll'},
    operation: 'modify_dice',
    dice,
    bonus_type: 'ritual_roll',
    trigger: RITUAL_ROLL_TRIGGER,
    duration: {unit: 'instant'},
    conditions: [],
    priority: 0,
    stacking: 'stack',
    active: false,
  }
}
export const ritualRolls = effects => (effects ?? []).filter(isRitualRoll)

// Antes de salvar: rolagem sem nome recebe "Rolagem" (o contrato exige nome).
export function tidyRitualRolls(document) {
  const fix = effects =>
    (effects ?? []).map(effect =>
      isRitualRoll(effect) && !effect.source.label.trim()
        ? {...effect, source: {...effect.source, label: 'Rolagem'}}
        : effect
    )
  document.effects = fix(document.effects)
  for (const variant of document.mechanics?.variants ?? []) variant.effects = fix(variant.effects)
  return document
}

// Uma linha curta com os números principais, usada na lista e na ficha.
export function homebrewSummary(document) {
  const m = document?.mechanics ?? {}
  const parts = []
  const pe = m.costs?.pe
  if (document?.type === 'ritual') {
    if (Number.isFinite(m.circle) && m.circle > 0) parts.push(`${m.circle}º círculo`)
    if (Number.isFinite(pe)) parts.push(`${pe} PE`)
    const rolls = ritualRolls(document.effects).map(effect => diceText([effect.dice]))
    if (rolls.length) parts.push(rolls.join(' / '))
    if (m.execution) parts.push(m.execution)
    if (m.range) parts.push(m.range)
  } else if (['ability', 'power'].includes(document?.type)) {
    if (m.type) parts.push(m.type)
    if (Number.isFinite(pe)) parts.push(`${pe} PE`)
    if (m.activation) parts.push(m.activation)
  } else if (document?.type === 'weapon') {
    const damage = diceText(m.damage ?? [])
    if (damage) parts.push(damage)
    if (m.critical?.threshold || m.critical?.multiplier)
      parts.push([m.critical.threshold, m.critical.multiplier && `x${m.critical.multiplier}`].filter(Boolean).join('/'))
    if (m.range) parts.push(m.range)
    if (m.category) parts.push(`Cat. ${m.category}`)
  } else if (['equipment', 'item'].includes(document?.type)) {
    if (m.category) parts.push(`Cat. ${m.category}`)
    if (Number.isFinite(m.slots)) parts.push(`${m.slots} espaço${m.slots === 1 ? '' : 's'}`)
    if (Number.isFinite(m.uses)) parts.push(`${m.uses} uso${m.uses === 1 ? '' : 's'}`)
  } else if (document?.type === 'curse') {
    if (m.application) parts.push(m.application)
  } else if (document?.type === 'modification') {
    const targets = (m.compatible_equipment ?? []).map(type => TYPES[type]).filter(Boolean)
    parts.push(targets.length ? targets.join(', ') : 'Qualquer item')
  }
  return parts.join(' · ')
}

// Decide como a criação entra na ficha. O banco só aceita o vínculo com o
// modelo quando ele é da mesma biblioteca da ficha (pessoal com pessoal, ou
// da mesma campanha). Nos outros casos a ficha recebe uma cópia independente,
// que é exatamente o que um cadastro manual já faz.
export function homebrewInstancePlan(model, target, campaignId = null) {
  const personalSheet = Object.hasOwn(target ?? {}, 'character_id')
  const linked = personalSheet ? !model.campaign_id : Boolean(campaignId) && model.campaign_id === campaignId
  const snapshot = structuredClone(model.document)
  return {sourceCreationId: linked ? model.id : null, snapshot}
}
