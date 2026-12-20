import {applyOp, itemTitle} from '../../domain/mural-state.js'
import {MATCH_TIME, REGISTER_TEXT, SIZES, TICKET_TEXT} from '../case/documents.js'

// Servidor do mural em miniatura. Responde às mesmas chamadas do produto (case_sync, case_apply,
// case_read_delivery, case_search) sobre o estado local da demo.
const LISTS = ['items', 'links', 'marks', 'comments']
const LIST_OF = {item: 'items', link: 'links', mark: 'marks', comment: 'comments'}
const RIGHTS = {
  move: true,
  create: true,
  link: true,
  draw: true,
  edit_others: true,
  delete_others: false,
  upload: false,
}
const LIMIT = 400
const TEXT_KINDS = new Set(['note', 'text', 'question', 'hypothesis'])

export function createMural({uuid, now, ids}) {
  const at = now()
  const page = (name, text) => ({
    id: uuid(),
    asset: uuid(),
    preview: null,
    w: SIZES[name].w,
    h: SIZES[name].h,
    text: true,
    label: '',
    body: text,
  })
  const delivery = (title, kind, pages) => ({
    id: uuid(),
    title,
    kind,
    description: '',
    author: ids.master,
    at,
    pages,
    download: false,
    reserved: false,
    fixed: false,
  })
  const ticket = delivery('Bilhete amassado', 'note', [page('ticket', TICKET_TEXT)])
  const register = delivery('Registro de chegadas', 'document', [page('register', REGISTER_TEXT)])
  const card = (source, place) => ({
    id: uuid(),
    kind: 'evidence',
    delivery: source.id,
    page: source.pages[0].id,
    z: 1,
    lock: 0,
    group: null,
    private: false,
    data: {},
    rev: 1,
    author: ids.master,
    by: ids.master,
    at,
    ...place,
  })
  return {
    seq: 1,
    at,
    deliveries: [ticket, register],
    items: [
      card(ticket, {x: -330, y: 40, w: 300, h: 200, rot: -4}),
      card(register, {x: 260, y: -90, w: 270, h: 376, rot: 2}),
    ],
    links: [],
    marks: [],
    comments: [],
    trash: {},
    done: [],
  }
}

const documentIds = mural => ({ticket: mural.deliveries[0].id, register: mural.deliveries[1].id})
export const caseItems = mural => {
  const ids = documentIds(mural)
  return {
    ticket: mural.items.find(item => item.kind === 'evidence' && item.delivery === ids.ticket),
    register: mural.items.find(item => item.kind === 'evidence' && item.delivery === ids.register),
  }
}
const pair = (link, a, b) => (link.from === a && link.to === b) || (link.from === b && link.to === a)
export function caseLink(mural) {
  const {ticket, register} = caseItems(mural)
  return ticket && register ? mural.links.find(link => pair(link, ticket.id, register.id)) : undefined
}
const center = item => ({x: item.x + item.w / 2, y: item.y + item.h / 2})
export function documentsSideBySide(mural) {
  const {ticket, register} = caseItems(mural)
  if (!ticket || !register) return false
  const a = center(ticket),
    b = center(register)
  return Math.abs(a.x - b.x) <= (ticket.w + register.w) / 2 + 140 && Math.abs(a.y - b.y) <= 240
}
// Lugar ao lado do registro, sem cobrir a folha.
export function besideRegister(mural) {
  const {ticket, register} = caseItems(mural)
  return {x: Math.round(register.x - ticket.w - 60), y: Math.round(register.y + (register.h - ticket.h) / 2)}
}

const publicDelivery = ({pages, ...rest}) => ({...rest, pages: pages.map(({body, ...page}) => page)})
const visible = (mural, registerFound) => {
  const {register} = documentIds(mural)
  const known = row => registerFound || row.id !== register
  const deliveries = mural.deliveries.filter(known)
  const items = mural.items.filter(item => !item.delivery || deliveries.some(row => row.id === item.delivery))
  return {deliveries, items}
}

export function muralSync(state) {
  const {mural, ids, clues} = state
  const {deliveries, items} = visible(mural, clues.register)
  return {
    seq: mural.seq,
    at: mural.at,
    role: 'player',
    me: ids.user,
    members: members(ids),
    full: true,
    change: {
      board: {title: 'Último embarque', enabled: true, rights: RIGHTS},
      deliveries: deliveries.map(publicDelivery),
      items,
      links: mural.links,
      marks: mural.marks,
      comments: mural.comments,
      gone: [],
    },
  }
}
const members = ids => [
  {id: ids.user, name: 'Visitante'},
  {id: ids.master, name: 'Mestre simulado', master: true},
]

// O que aparece quando o registro é encontrado com o mural já aberto.
export function registerDelivered(mural) {
  const {register} = caseItems(mural)
  return {deliveries: [publicDelivery(mural.deliveries[1])], items: register ? [register] : []}
}

// Aplica as operações do mural. Devolve a resposta do servidor e o que mudou no caso.
export function muralApply(state, {op, ops, author}, {now}) {
  const {mural, ids} = state
  const me = author ?? ids.user
  if (op && mural.done.includes(op))
    return {reply: {seq: mural.seq, at: mural.at, change: {}, results: ops.map(() => ({})), repeated: true}, facts: []}
  const at = now()
  const touched = new Map(),
    gone = [],
    facts = [],
    results = []
  const keep = (list, row) => {
    touched.set(list + row.id, {list, row})
  }
  for (const entry of ops) results.push(run(entry))
  function run(entry) {
    const list = LIST_OF[entry?.t]
    if (!list || typeof entry.id !== 'string') return {error: 'invalid'}
    const index = mural[list].findIndex(row => row.id === entry.id)
    if (entry.op === 'add') {
      if (index >= 0) return {error: 'exists'}
      if (mural[list].length >= LIMIT) return {error: 'limit'}
      const value = {...entry.v}
      if (list === 'links') {
        if (!mural.items.some(i => i.id === value.from) || !mural.items.some(i => i.id === value.to))
          return {error: 'missing'}
        // A mesma ligação, em qualquer ordem, existe uma vez só.
        if (mural.links.some(link => pair(link, value.from, value.to))) {
          if (isCasePair(value)) facts.push({type: 'mural.linked', repeated: true})
          return {error: 'exists'}
        }
        if (isCasePair(value) && !value.title) value.title = MATCH_TIME
      }
      const view = {[list]: new Map()}
      applyOp(view, {...entry, v: value, at}, me)
      const row = {...view[list].get(entry.id), rev: 1, author: me, by: me, at}
      mural[list].push(row)
      keep(list, row)
      if (list === 'links' && isCasePair(row)) facts.push({type: 'mural.linked'})
      if (list === 'items') noted(row)
      return {}
    }
    if (entry.op === 'undel') {
      const saved = mural.trash[entry.id]
      if (!saved) return {error: 'missing'}
      if (saved.list === 'links' && mural.links.some(link => pair(link, saved.row.from, saved.row.to)))
        return {error: 'exists'}
      delete mural.trash[entry.id]
      const row = {...saved.row, rev: saved.row.rev + 1, by: me}
      mural[saved.list].push(row)
      keep(saved.list, row)
      if (saved.list === 'links' && isCasePair(row)) facts.push({type: 'mural.linked'})
      return {}
    }
    if (index < 0) return {error: 'missing'}
    const row = mural[list][index]
    if (entry.op === 'del') {
      // Os dois documentos do caso ficam na mesa: sem eles não há o que ligar.
      if (list === 'items' && row.delivery) return {error: 'denied'}
      mural[list].splice(index, 1)
      mural.trash[row.id] = {list, row}
      gone.push(row.id)
      touched.delete(list + row.id)
      return {}
    }
    if (entry.op !== 'set') return {error: 'invalid'}
    if (conflicts(row, entry)) return {error: 'conflict'}
    const view = {[list]: new Map([[row.id, row]])}
    applyOp(view, entry, me)
    const next = {...view[list].get(row.id), rev: row.rev + 1, by: me}
    mural[list][index] = next
    keep(list, next)
    if (list === 'items') {
      if (next.delivery && (entry.v?.x !== undefined || entry.v?.y !== undefined)) facts.push({type: 'mural.moved'})
      noted(next)
    }
    return {}
  }
  function isCasePair(link) {
    const {ticket, register} = caseItems(mural)
    return Boolean(ticket && register && pair(link, ticket.id, register.id))
  }
  function noted(row) {
    if (TEXT_KINDS.has(row.kind) && `${row.data?.text ?? ''}${row.data?.title ?? ''}`.trim())
      facts.push({type: 'mural.noted'})
  }
  mural.seq++
  mural.at = at
  if (op) mural.done = [...mural.done, op].slice(-60)
  const trashed = Object.keys(mural.trash)
  for (const id of trashed.slice(0, Math.max(0, trashed.length - 80))) delete mural.trash[id]
  const change = {gone}
  for (const list of LISTS) {
    const rows = [...touched.values()].filter(entry => entry.list === list).map(entry => entry.row)
    if (rows.length) change[list] = rows
  }
  if (facts.some(fact => fact.type === 'mural.moved')) {
    const at = facts.findIndex(fact => fact.type === 'mural.moved')
    facts[at] = {type: documentsSideBySide(mural) ? 'mural.beside' : 'mural.far'}
  }
  return {reply: {seq: mural.seq, at, change, results}, change, facts: facts.filter(f => f.type !== 'mural.moved')}
}
function conflicts(row, entry) {
  for (const [key, before] of Object.entries(entry.was ?? {})) {
    if (key === 'data') {
      for (const [part, value] of Object.entries(before ?? {}))
        if (JSON.stringify(row.data?.[part] ?? null) !== JSON.stringify(value ?? null)) return true
    } else if (JSON.stringify(row[key] ?? null) !== JSON.stringify(before ?? null)) return true
  }
  return false
}

export function muralRead(state, deliveryId) {
  const delivery = visible(state.mural, state.clues.register).deliveries.find(row => row.id === deliveryId)
  if (!delivery) return null
  return Object.fromEntries(delivery.pages.map(page => [page.id, page.body]))
}
export function muralSearch(state, text, fold) {
  const needle = fold(text.trim())
  if (needle.length < 2) return []
  return visible(state.mural, state.clues.register).deliveries.flatMap(delivery =>
    delivery.pages
      .filter(page => fold(page.body).includes(needle))
      .map(page => {
        const from = Math.max(0, fold(page.body).indexOf(needle) - 40)
        return {delivery: delivery.id, page: page.id, excerpt: page.body.slice(from, from + needle.length + 110)}
      })
  )
}
export const muralTitle = (mural, item) => itemTitle(item, new Map(mural.deliveries.map(row => [row.id, row])))
