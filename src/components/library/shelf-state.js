/*
 * Coleção de personagens: filtros e lembrança da visita, sem DOM e sem rede.
 * A lembrança vive só na memória da aba e vale para uma conta por vez.
 */
export const CLASS_NAMES = {
  combatente: 'Combatente',
  especialista: 'Especialista',
  ocultista: 'Ocultista',
  sobrevivente: 'Sobrevivente',
}
export const classId = row => (typeof row.class_id === 'string' ? row.class_id.toLocaleLowerCase('pt-BR') : '')
export const className = row => CLASS_NAMES[classId(row)] ?? 'Sem classe'
export const nexLabel = row =>
  row.nex != null && Number.isFinite(Number(row.nex)) ? `NEX ${Number(row.nex)}%` : 'Sem NEX'

const ELEMENTS = {
  sangue: 'Sangue',
  morte: 'Morte',
  conhecimento: 'Conhecimento',
  energia: 'Energia',
  medo: 'Medo',
  realidade: 'Realidade',
}
/* Só a afinidade registrada na ficha; nunca deduzida do tema ou da classe. */
export function affinityLabel(row) {
  const raw = typeof row.affinity === 'string' ? row.affinity : ''
  const id = fold(raw)
  if (!id) return null
  return {id: ELEMENTS[id] ? id : 'outra', label: ELEMENTS[id] ?? raw.trim()}
}
export function initialsOf(name) {
  const words = String(name ?? '')
    .trim()
    .split(/\s+/)
    .filter(word => /\p{L}/u.test(word))
  if (!words.length) return '?'
  const first = [...words[0]].find(ch => /\p{L}/u.test(ch)) ?? ''
  const last = words.length > 1 ? ([...words.at(-1)].find(ch => /\p{L}/u.test(ch)) ?? '') : ''
  return (first + last).toLocaleUpperCase('pt-BR')
}

function fold(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLocaleLowerCase('pt-BR')
    .trim()
}

export const matches = (name, search) => fold(name).includes(fold(search))

export const ORDERS = {
  recent: {label: 'Mais recentes', sort: null},
  name: {label: 'Nome', sort: (a, b) => a.name.localeCompare(b.name, 'pt-BR', {sensitivity: 'base'})},
  nex: {label: 'Maior NEX', sort: (a, b) => (Number(b.nex) || 0) - (Number(a.nex) || 0)},
}

const groupOf = row => (CLASS_NAMES[classId(row)] ? classId(row) : 'none')

/* O servidor já entrega por data; "recentes" mantém essa ordem. */
export function shelve(rows, {search = '', group = '', order = 'recent'} = {}) {
  const kept = rows.filter(row => matches(row.name, search) && (!group || groupOf(row) === group))
  const {sort} = ORDERS[order] ?? ORDERS.recent
  return sort ? kept.sort(sort) : kept
}

/* Classes que existem na coleção, na ordem do livro; "none" reúne as fichas sem classe. */
export function groupsOf(rows) {
  const present = new Set(rows.map(groupOf))
  return [...Object.keys(CLASS_NAMES), 'none'].filter(id => present.has(id))
}

const EMPTY = Object.freeze({search: '', group: '', order: 'recent', selected: null, open: false, scroll: 0})
let visit = {key: null, value: EMPTY}
export const recallVisit = key => (visit.key === key ? visit.value : EMPTY)
export function rememberVisit(key, patch) {
  visit = {key, value: {...recallVisit(key), ...patch}}
}
