// Resolve nomes e ids do arquivo "mesa-campanha" versão 2 contra os catálogos
// oficiais e o homebrew já carregados. Sem rede: quem chama entrega as listas.
import {
  COMMON_FIELDS,
  TYPE_ALIASES,
  TYPE_FIELDS,
  IMPORT_TYPES,
  buildHomebrewDocument,
  isObject,
  plain,
  reporter,
  show,
} from './homebrew-import.js'

const same = (row, needle) => plain(row.id) === needle || plain(row.name) === needle
const nameOf = row => row.name ?? row.document?.name

// Até três nomes parecidos, para a mensagem de erro já sugerir a correção.
export function suggestions(rows, raw) {
  const words = plain(raw)
    .split('_')
    .filter(word => word.length > 2)
  return [
    ...new Set(
      rows
        .map(row => ({
          name: nameOf(row),
          score: words.filter(word => plain(nameOf(row)).includes(word.slice(0, Math.max(4, word.length - 2)))).length,
        }))
        .filter(row => row.score)
        .sort((a, b) => b.score - a.score)
        .map(row => row.name)
    ),
  ].slice(0, 3)
}

export function unknownMessage(what, raw, rows) {
  const near = suggestions(rows, raw)
  return `${what} ${show(raw)} não existe no MESA.${near.length ? ` Parecidos: ${near.map(show).join(', ')}.` : ''}`
}

// Encontra um registro por id ou nome. Nome repetido usa `prefer` para desempatar
// e, se ainda sobrar mais de um, pede o id em vez de escolher em silêncio.
export function findRow(r, path, raw, rows, what, {prefer, optional = false} = {}) {
  if (typeof raw !== 'string' || !raw.trim()) {
    r.error(path, `informe o nome ou o id (${what}).`)
    return null
  }
  const needle = plain(raw)
  let found = rows.filter(row => plain(row.id) === needle)
  if (!found.length) found = rows.filter(row => same(row, needle))
  if (found.length > 1 && prefer) {
    const preferred = found.filter(prefer)
    if (preferred.length) found = preferred
  }
  if (found.length > 1) {
    r.error(path, `${show(raw)} é ambíguo. Use o id: ${found.map(row => show(row.id)).join(' ou ')}.`)
    return null
  }
  if (!found.length && !optional) r.error(path, unknownMessage(what, raw, rows))
  return found[0] ?? null
}

const documentType = raw => {
  const type = plain(raw)
  return IMPORT_TYPES.includes(type) ? type : TYPE_ALIASES[type]
}
export const homebrewFields = raw => {
  const type = documentType(raw)
  return type ? [...COMMON_FIELDS, ...TYPE_FIELDS[type]] : COMMON_FIELDS
}

// Campos que o formato homebrew não tem, mas a ficha aceita no mesmo lugar.
const EXTRA_FIELDS = [
  'costs',
  'cost_pv',
  'cost_sanidade',
  'uses_text',
  'skill',
  'automatic',
  'throwable',
  'defense_bonus',
]
export const CUSTOM_EXTRA_FIELDS = EXTRA_FIELDS

// Monta um documento homebrew dentro de uma ficha, com o caminho completo nos erros.
export function customDocument(r, path, raw) {
  const sub = reporter()
  const source = {...raw}
  const extra = {}
  for (const field of EXTRA_FIELDS)
    if (source[field] !== undefined) {
      extra[field] = source[field]
      delete source[field]
    }
  const type = documentType(source.type)
  if (extra.defense_bonus !== undefined) {
    if (!Number.isInteger(extra.defense_bonus) || Math.abs(extra.defense_bonus) > 100)
      sub.error('defense_bonus', 'deve ser um número inteiro entre -100 e 100.')
    else
      source.effects = [
        ...(Array.isArray(source.effects) ? source.effects : []),
        {target: 'defense', key: 'base', value: extra.defense_bonus, trigger: 'equipped', label: source.name},
      ]
  }
  const document = buildHomebrewDocument(source, sub)
  if (document) {
    const properties = {...document.mechanics.properties}
    for (const [field, kind] of [
      ['automatic', 'boolean'],
      ['throwable', 'boolean'],
      ['skill', 'string'],
      ['uses_text', 'string'],
    ]) {
      if (extra[field] === undefined) continue
      if (typeof extra[field] !== kind)
        sub.error(field, kind === 'boolean' ? 'deve ser true ou false.' : 'deve ser texto.')
      else if (field === 'uses_text') properties.uses = extra[field].slice(0, 2000)
      else if (field === 'skill') properties.skill = plain(extra[field])
      else properties[field] = extra[field]
    }
    const costs = {...document.mechanics.costs}
    const informed = {...(isObject(extra.costs) ? extra.costs : {})}
    if (extra.costs !== undefined && !isObject(extra.costs))
      sub.error('costs', 'use { "pe": 2, "pv": 0, "sanidade": 0 }.')
    if (extra.cost_pv !== undefined) informed.pv = extra.cost_pv
    if (extra.cost_sanidade !== undefined) informed.sanidade = extra.cost_sanidade
    for (const [key, value] of Object.entries(informed)) {
      const cost = {pe: 'pe', pv: 'pv', san: 'sanidade', sanidade: 'sanidade'}[plain(key)]
      if (!cost) sub.error(`costs.${key}`, 'recurso desconhecido. Use: "pe", "pv", "sanidade".')
      else if (!Number.isInteger(value) || value < 0 || value > 1000)
        sub.error(`costs.${key}`, 'deve ser um número inteiro entre 0 e 1000.')
      else costs[cost] = value
    }
    if (Object.keys(costs).length) document.mechanics.costs = costs
    if (Object.keys(properties).length) document.mechanics.properties = properties
  }
  for (const message of sub.errors) r.error('', path ? `${path}.${message}` : message)
  for (const message of sub.warnings) r.warn('', path ? `${path}.${message}` : message)
  return sub.errors.length ? null : type ? document : null
}

// Compara definições ignorando os ids sorteados dos efeitos.
const comparable = document =>
  JSON.stringify(document, (key, value) =>
    key === 'id' && /^(effect|roll|variation)_/.test(value) ? undefined : value
  )
const sorted = value =>
  Array.isArray(value)
    ? value.map(sorted)
    : isObject(value)
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map(key => [key, sorted(value[key])])
        )
      : value
const equalDocuments = (a, b) => comparable(sorted(a)) === comparable(sorted(b))

// Lê "homebrew" da raiz do arquivo. Definição idêntica a uma já existente na
// campanha reaproveita o registro; nunca altera nem substitui o que existe.
export function readDefinitions(raw, {models = [], campaignId = null} = {}) {
  const definitions = []
  if (raw === undefined || raw === null) return {error: '', definitions}
  if (!Array.isArray(raw)) return {error: 'O campo "homebrew" da raiz deve ser uma lista.', definitions}
  if (raw.length > 100) return {error: 'O campo "homebrew" aceita até 100 definições.', definitions}
  const ids = new Set()
  raw.forEach((item, index) => {
    const r = reporter()
    const at = `homebrew[${index}]`
    let document = null
    let key = ''
    if (!isObject(item)) r.error(at, 'use um objeto { "id": ..., "type": ..., "name": ... }.')
    else {
      const {id, ...entry} = item
      key = typeof id === 'string' ? plain(id) : plain(item.name)
      if (id !== undefined && typeof id !== 'string') r.error(`${at}.id`, 'deve ser texto.')
      if (!key) r.error(`${at}.id`, 'informe um id ou nome.')
      if (ids.has(key)) r.error(`${at}.id`, `identificador repetido: ${show(key)}.`)
      ids.add(key)
      document = customDocument(r, at, entry)
    }
    const twin =
      document &&
      models.find(model => model.campaign_id === campaignId && campaignId && equalDocuments(model.document, document))
    const homonym =
      document &&
      !twin &&
      models.some(model => model.document.type === document.type && plain(model.document.name) === plain(document.name))
    if (twin) r.warn(at, 'já existe igual na biblioteca da campanha; será reaproveitada.')
    if (homonym)
      r.warn(at, 'já existe outra criação com este nome; a existente não será alterada e uma nova será criada.')
    definitions.push({
      index,
      key,
      name: document?.name ?? item?.name ?? at,
      document: r.errors.length ? null : document,
      id: twin?.id ?? crypto.randomUUID(),
      existing: Boolean(twin),
      ok: !r.errors.length && Boolean(document),
      errors: r.errors,
      warnings: r.warnings,
    })
  })
  return {error: '', definitions}
}

// Busca uma criação citada por uma ficha: primeiro no arquivo, depois na biblioteca.
export function findCreation(r, path, raw, context, types) {
  if (typeof raw !== 'string' || !raw.trim()) {
    r.error(path, 'informe o id ou o nome da criação homebrew.')
    return null
  }
  const needle = plain(raw)
  const own = context.definitions.filter(item => item.key === needle || plain(item.name) === needle)
  const exact = own.filter(item => item.key === needle)
  const local = exact.length ? exact : own
  if (local.length > 1) {
    r.error(path, `${show(raw)} aparece mais de uma vez em "homebrew"; cite o id.`)
    return null
  }
  let found = null
  if (local.length) {
    if (!local[0].ok) {
      r.error(path, `a definição ${show(raw)} em "homebrew" tem erros.`)
      return null
    }
    found = {sourceId: local[0].id, document: local[0].document}
  } else {
    const byId = context.models.filter(model => model.id === raw.trim())
    let rows = byId.length ? byId : context.models.filter(model => plain(model.document?.name) === needle)
    const typed = rows.filter(model => types.includes(model.document.type))
    if (typed.length) rows = typed
    const inCampaign = rows.filter(model => context.campaignId && model.campaign_id === context.campaignId)
    if (rows.length > 1 && inCampaign.length === 1) rows = inCampaign
    if (rows.length > 1) {
      r.error(
        path,
        `há ${rows.length} criações chamadas ${show(raw)}. Use o id: ${rows.map(row => show(row.id)).join(' ou ')}.`
      )
      return null
    }
    if (rows.length)
      found = {
        sourceId: context.campaignId && rows[0].campaign_id === context.campaignId ? rows[0].id : null,
        document: rows[0].document,
      }
  }
  if (!found) {
    r.error(path, unknownMessage('a criação homebrew', raw, [...context.definitions, ...context.models]))
    return null
  }
  if (!types.includes(found.document.type)) {
    r.error(path, `${show(raw)} é do tipo "${found.document.type}"; aqui só entra ${types.map(show).join(', ')}.`)
    return null
  }
  return {...found, document: structuredClone(found.document)}
}
