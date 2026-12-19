// Estado do mural: funde o que vem do servidor, aplica mudanças locais antes da resposta
// e calcula o desfazer. Sem rede: coberto por tests/mural-domain.test.mjs.

export const TYPES = {item: 'items', link: 'links', mark: 'marks', comment: 'comments'}
const LISTS = ['items', 'links', 'marks', 'comments', 'deliveries']

const defaults = {
  items: {private: false, reserved: false, rot: 0, lock: 0, group: null, page: null, delivery: null},
  links: {private: false, dashed: false, title: '', note: '', width: 2, kind: 'observed', color: 'red'},
  marks: {private: false, note: '', color: 'amber'},
  comments: {resolved: false, parent: null, item: null, mark: null, page: null},
  deliveries: {description: '', download: false, reserved: false, fixed: false, pages: []},
}
function normalize(list, row) {
  const full = {...defaults[list], ...row}
  if (list === 'items') full.data = row.data ?? {}
  if (list === 'links') {
    full.from_at = row.from_at ?? {}
    full.to_at = row.to_at ?? {}
  }
  if (list === 'comments') full.mentions = row.mentions ?? []
  return full
}

export const emptyBase = () => ({
  items: new Map(),
  links: new Map(),
  marks: new Map(),
  comments: new Map(),
  deliveries: new Map(),
})

// Aplica uma mudança do servidor. Revisão antiga nunca volta no tempo.
export function mergeChange(base, change = {}, {full = false} = {}) {
  const next = full ? emptyBase() : base,
    touched = new Set()
  // visibleState entrega este mapa como está: precisa ser outro para a tela notar a mudança.
  if (!full && change.deliveries?.length) next.deliveries = new Map(next.deliveries)
  for (const list of LISTS)
    for (const row of change[list] ?? []) {
      const old = next[list].get(row.id)
      if (old && row.rev !== undefined && old.rev > row.rev) continue
      next[list].set(row.id, normalize(list, row))
      touched.add(row.id)
    }
  for (const id of change.gone ?? []) {
    touched.add(id)
    for (const list of ['items', 'links', 'marks', 'comments']) next[list].delete(id)
  }
  return {base: next, touched}
}

// O cartão some e leva o que dependia dele, sem apagar nada: se voltar, tudo volta.
export function visibleState(base, pending = []) {
  const view = {
    items: new Map(base.items),
    links: new Map(base.links),
    marks: new Map(base.marks),
    comments: new Map(base.comments),
    deliveries: base.deliveries,
  }
  for (const batch of pending) for (const op of batch.ops) applyOp(view, op, batch.me)
  for (const [id, item] of view.items) if (item.delivery && !view.deliveries.has(item.delivery)) view.items.delete(id)
  for (const [id, link] of view.links) if (!view.items.has(link.from) || !view.items.has(link.to)) view.links.delete(id)
  for (const [id, note] of view.comments)
    if ((note.item && !view.items.has(note.item)) || (note.mark && !view.marks.has(note.mark))) view.comments.delete(id)
  return view
}

export function applyOp(view, op, me) {
  const list = TYPES[op.t],
    rows = view[list]
  if (op.op === 'add') {
    if (!rows.has(op.id))
      rows.set(op.id, normalize(list, {id: op.id, author: me, rev: 0, at: op.at ?? new Date().toISOString(), ...op.v}))
  } else if (op.op === 'del') rows.delete(op.id)
  else if (op.op === 'undel') {
    if (!rows.has(op.id) && op.row) rows.set(op.id, op.row)
  } else {
    const row = rows.get(op.id)
    if (!row) return
    const next = {...row, ...op.v}
    if (op.v.data) {
      next.data = {...row.data, ...op.v.data}
      for (const key of Object.keys(op.v.data)) if (next.data[key] === null) delete next.data[key]
    }
    rows.set(op.id, next)
  }
}

// Só o que mudou, com o valor anterior: é isso que o servidor compara.
export function setOp(t, row, patch) {
  const v = {},
    was = {}
  for (const [key, value] of Object.entries(patch)) {
    if (key === 'data') {
      const data = {},
        before = {}
      for (const [part, inner] of Object.entries(value)) {
        if (JSON.stringify(row.data?.[part] ?? null) === JSON.stringify(inner ?? null)) continue
        data[part] = inner ?? null
        before[part] = row.data?.[part] ?? null
      }
      if (Object.keys(data).length) {
        v.data = data
        was.data = before
      }
    } else if (JSON.stringify(row[key] ?? null) !== JSON.stringify(value ?? null)) {
      v[key] = value ?? null
      was[key] = row[key] ?? null
    }
  }
  return Object.keys(v).length ? {t, op: 'set', id: row.id, v, was} : null
}

// O inverso leva "was" com o valor que eu deixei. Se alguém mexeu depois, o servidor recusa
// e o trabalho da outra pessoa fica.
export function invert(view, ops) {
  return ops
    .map(op => {
      if (op.op === 'add') return {t: op.t, op: 'del', id: op.id}
      const row = view[TYPES[op.t]].get(op.id)
      if (op.op === 'del') return row ? {t: op.t, op: 'undel', id: op.id, row} : null
      if (op.op === 'undel') return {t: op.t, op: 'del', id: op.id}
      return {t: op.t, op: 'set', id: op.id, v: op.was, was: op.v}
    })
    .filter(Boolean)
    .reverse()
}
// Refazer uma criação desfeita é trazer de volta, não criar outra vez.
export const redoOps = (view, ops) =>
  ops.map(op => (op.op === 'add' ? {t: op.t, op: 'undel', id: op.id, row: view[TYPES[op.t]].get(op.id) ?? null} : op))

// O que vai para a rede: sem o rascunho local que acompanha o desfazer.
export const wireOps = ops => ops.map(({t, op, id, v, was}) => ({t, op, id, ...(v && {v}), ...(was && {was})}))

// Igual à regra do servidor, só para não oferecer botão que vai falhar.
export function canEdit(state, item, action) {
  const {role, rights = {}, me, deliveries} = state
  if (!item || state.viewing) return false
  const boss = role === 'master',
    own = item.author === me
  if (action === 'move') {
    if (item.lock) return false
    if (boss) return true
    return (own || rights.move) && !deliveries.get(item.delivery)?.fixed
  }
  if (action === 'lock')
    return boss || (item.lock !== 2 && (own || rights.move) && !deliveries.get(item.delivery)?.fixed)
  if (action === 'delete') return boss || (item.lock !== 2 && (own || (rights.delete_others && !item.lock)))
  if (action === 'private') return own
  return !item.lock && (boss || own || Boolean(rights.edit_others))
}

// Texto sem acento e sem caixa, igual ao da busca no banco.
export const fold = text =>
  String(text ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')

export const itemTitle = (item, deliveries) => {
  if (!item) return ''
  const delivery = item.delivery && deliveries.get(item.delivery)
  const text = item.data?.title || item.data?.text || ''
  if (item.kind === 'evidence') return delivery?.title ?? 'Evidência'
  if (item.kind === 'crop') return item.data?.title || 'Recorte de ' + (delivery?.title ?? 'evidência')
  return text.split('\n')[0].slice(0, 80) || KIND_LABEL[item.kind] || 'Item'
}
export const KIND_LABEL = {
  evidence: 'Evidência',
  crop: 'Recorte',
  note: 'Nota',
  text: 'Texto',
  question: 'Pergunta',
  hypothesis: 'Hipótese',
  timeline: 'Linha do tempo',
  region: 'Região',
  view: 'Enquadramento',
  shape: 'Forma',
  stroke: 'Desenho',
}
export const LINK_KIND = {
  observed: 'Observado',
  hypothesis: 'Hipótese',
  doubt: 'Dúvida',
  contradiction: 'Contradição',
}
export const DOC_KIND = {
  photo: 'Fotografia',
  document: 'Documento oficial',
  letter: 'Carta',
  note: 'Bilhete',
  diary: 'Diário',
  medical: 'Relatório médico',
  clipping: 'Recorte de jornal',
  map: 'Mapa',
  floorplan: 'Planta',
  operation: 'Registro de operação',
  ritual: 'Documento de ritual',
  testimony: 'Depoimento',
  digital: 'Evidência digital',
  audio: 'Áudio',
  video: 'Vídeo',
  other: 'Outro',
}
