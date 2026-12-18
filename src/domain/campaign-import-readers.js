// Leitores usados pelas versões 1 e 2 do formato "mesa-campanha".
import {isObject, plain, show, unknownFields} from './homebrew-import.js'
import {ATTRIBUTES, BASIC_SKILLS, TRAINING} from './rules/registry.js'

export const TRAINING_LEVELS = Object.keys(TRAINING)
export const TRAINING_ALIASES = {nao_treinado: 'untrained', treinado: 'trained', veterano: 'veteran'}
export const SHEET_ATTRIBUTES = Object.fromEntries(
  ATTRIBUTES.flatMap(([key, short, name]) => [
    [key, key],
    [plain(short), key],
    [plain(name), key],
  ])
)
export const SKILL_IDS = Object.fromEntries(BASIC_SKILLS.map(([name]) => [plain(name), plain(name)]))

export function readList(r, path, raw, {max = 60} = {}) {
  if (raw === undefined || raw === null) return []
  if (!Array.isArray(raw)) {
    r.error(path, 'deve ser uma lista [ ... ].')
    return []
  }
  if (raw.length > max) r.error(path, `no máximo ${max} itens.`)
  return raw.slice(0, max)
}
export function readMap(r, path, raw) {
  if (raw === undefined || raw === null) return {}
  if (!isObject(raw)) {
    r.error(path, 'deve ser um objeto { "chave": valor }.')
    return {}
  }
  return raw
}
export function readKey(r, path, raw, table, hint) {
  const key = table[plain(raw)]
  if (!key) r.error(path, `${show(raw)} não existe. Use: ${hint}.`)
  return key
}
export function namedItems(r, path, raw, fields, max = 60) {
  return readList(r, path, raw, {max}).flatMap((item, index) => {
    const at = `${path}[${index}]`
    if (!isObject(item)) {
      r.error(at, `use um objeto { ${fields.map(f => `"${f}"`).join(', ')} }.`)
      return []
    }
    unknownFields(r, at, item, fields)
    return [[item, at]]
  })
}
