// Operações puras da grade. Cada uma recebe a lista de nós e devolve {ok, nodes, pushed} ou
// {ok: false, reason}. Nenhuma altera a lista recebida, então desfazer é voltar à lista anterior.
//
// Nó: {id, type: 'block', blockId, x, y, w, h} ou {id, type: 'tabs', blockIds, initial, x, y, w, h},
// com pinned, collapsed e fit ('auto' ou 'limited') opcionais.
import {blockTitle, minimumFor} from './blocks.js'

export const MAX_ROWS = 200
const fail = reason => ({ok: false, reason})
const done = (nodes, pushed = []) => ({ok: true, nodes, pushed})

export const nodeBlocks = node => (node.type === 'tabs' ? node.blockIds : [node.blockId])
export const nodeTitle = node => nodeBlocks(node).map(blockTitle).join(' / ')
export const minimum = (node, cols) => minimumFor(nodeBlocks(node), cols)
export const byPosition = (a, b) => a.y - b.y || a.x - b.x || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
export const overlaps = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
export const findNode = (nodes, id) => nodes.find(node => node.id === id)
export const nodeOfBlock = (nodes, blockId) => nodes.find(node => nodeBlocks(node).includes(blockId))
export const placedBlocks = nodes => nodes.flatMap(nodeBlocks)
export const hasOverlap = nodes => nodes.some((a, i) => nodes.some((b, j) => j > i && overlaps(a, b)))
export function nextNodeId(nodes) {
  const used = nodes.map(node => Number(/^n(\d+)$/.exec(node.id)?.[1] ?? 0))
  return 'n' + (Math.max(0, ...used) + 1)
}

const whole = value => Number.isInteger(value)
function badRect(node, cols) {
  const min = minimum(node, cols)
  if (![node.x, node.y, node.w, node.h].every(whole) || node.x < 0 || node.y < 0 || node.x + node.w > cols)
    return 'A posição fica fora da grade.'
  if (node.w < min.w || node.h < min.h)
    return `${nodeTitle(node)} precisa de pelo menos ${min.w} ${min.w === 1 ? 'coluna' : 'colunas'} e ${min.h} ${min.h === 1 ? 'linha' : 'linhas'}.`
  if (node.y + node.h > MAX_ROWS) return 'A grade chegou ao limite de linhas.'
  return ''
}

// Coloca `active` no lugar pedido e empurra para baixo quem estiver no caminho, na ordem estável de
// linha, coluna e id. Quem não foi atingido fica onde estava; bloco fixo nunca sai do lugar.
function settle(nodes, active, cols) {
  const bad = badRect(active, cols)
  if (bad) return fail(bad)
  const pinned = nodes.filter(node => node.pinned && node.id !== active.id)
  const wall = pinned.find(node => overlaps(node, active))
  if (wall) return fail(`${nodeTitle(wall)} está fixo nesse lugar. Libere a posição dele primeiro.`)
  const settled = [active, ...pinned],
    pushed = []
  for (const node of nodes.filter(node => node.id !== active.id && !node.pinned).sort(byPosition)) {
    let next = node,
      hit
    while ((hit = settled.filter(other => overlaps(other, next))).length)
      next = {...next, y: Math.max(...hit.map(other => other.y + other.h))}
    if (next.y + next.h > MAX_ROWS) return fail('Não há espaço abaixo para empurrar os outros blocos.')
    if (next !== node) pushed.push(node.id)
    settled.push(next)
  }
  const placed = new Map(settled.map(node => [node.id, node]))
  const kept = nodes.map(node => placed.get(node.id))
  return done(findNode(nodes, active.id) ? kept : [...kept, active], pushed)
}

// Uma coluna só: a ordem é o que importa, então não sobra buraco entre os blocos.
export function stack(nodes) {
  let y = 0
  return nodes.map(node => {
    const next = {...node, x: 0, w: 1, y}
    y += node.h
    return next
  })
}
const tidy = (nodes, cols) =>
  cols === 1 && !nodes.some(node => node.pinned) ? stack([...nodes].sort(byPosition)) : nodes
const tidied = (result, cols) => (result.ok ? {...result, nodes: tidy(result.nodes, cols)} : result)

export function moveNode(nodes, id, {x, y}, cols) {
  const node = findNode(nodes, id)
  if (!node) return fail('Bloco não encontrado.')
  if (node.pinned) return fail(`${nodeTitle(node)} está fixo. Libere a posição para mover.`)
  const moved = {...node, x, y}
  if (cols === 1 && !nodes.some(other => other.pinned)) {
    const bad = badRect(moved, cols)
    if (bad) return fail(bad)
    const others = nodes.filter(other => other.id !== id).sort(byPosition)
    // Troca de lugar quando a borda que vai na frente passa do meio do vizinho.
    const edge = y > node.y ? y + node.h : y
    const index = others.filter(other => other.y + other.h / 2 <= edge && (y > node.y || other.y < y)).length
    const ordered = stack([...others.slice(0, index), node, ...others.slice(index)])
    return done(
      ordered,
      ordered.filter(other => other.id !== id && other.y !== findNode(nodes, other.id).y).map(other => other.id)
    )
  }
  return settle(nodes, moved, cols)
}

export function resizeNode(nodes, id, rect, cols) {
  const node = findNode(nodes, id)
  if (!node) return fail('Bloco não encontrado.')
  if (node.pinned) return fail(`${nodeTitle(node)} está fixo. Libere a posição para redimensionar.`)
  return tidied(settle(nodes, {...node, ...rect}, cols), cols)
}

export function firstFree(nodes, size, cols, fromY = 0) {
  for (let y = fromY; y + size.h <= MAX_ROWS; y++)
    for (let x = 0; x + size.w <= cols; x++) if (!nodes.some(node => overlaps(node, {...size, x, y}))) return {x, y}
  return null
}

export const defaultSize = (blockIds, cols) => {
  const min = minimumFor(blockIds, cols)
  return {w: cols === 12 ? Math.max(4, min.w) : cols === 6 ? Math.max(3, min.w) : 1, h: Math.max(3, min.h)}
}

// Sem célula, usa a primeira posição livre; com célula, empurra como uma movimentação comum.
function insert(nodes, node, cell, cols) {
  const place = cell ?? firstFree(nodes, node, cols)
  if (!place) return fail('Não há posição livre na grade.')
  return tidied(settle(nodes, {...node, ...place}, cols), cols)
}

export function addBlock(nodes, blockId, cell, cols) {
  if (nodeOfBlock(nodes, blockId)) return fail(`${blockTitle(blockId)} já está neste layout.`)
  const size = defaultSize([blockId], cols)
  const at = cell && {...cell, x: Math.min(cell.x, cols - size.w)}
  return insert(nodes, {id: nextNodeId(nodes), type: 'block', blockId, ...size}, at, cols)
}

// Tira uma aba. Com uma restante o grupo vira bloco simples; com zero, o contêiner some.
export function withoutBlock(node, blockId) {
  if (node.type !== 'tabs') return node.blockId === blockId ? null : node
  const at = node.blockIds.indexOf(blockId)
  if (at < 0) return node
  const blockIds = node.blockIds.filter(id => id !== blockId)
  const {type: _type, blockIds: _ids, initial, ...frame} = node
  if (!blockIds.length) return null
  if (blockIds.length === 1) return {...frame, type: 'block', blockId: blockIds[0]}
  return {
    ...frame,
    type: 'tabs',
    blockIds,
    initial: initial === blockId ? (blockIds[at] ?? blockIds[at - 1]) : initial,
  }
}
const dropBlock = (nodes, blockId) => nodes.map(node => withoutBlock(node, blockId)).filter(Boolean)

export function hideBlock(nodes, blockId, cols) {
  if (!nodeOfBlock(nodes, blockId)) return fail('Bloco não encontrado.')
  return done(tidy(dropBlock(nodes, blockId), cols))
}

export function extractBlock(nodes, blockId, cell, cols) {
  const node = nodeOfBlock(nodes, blockId)
  if (node?.type !== 'tabs') return fail('Esse bloco não está em um grupo.')
  const rest = dropBlock(nodes, blockId)
  const size = defaultSize([blockId], cols)
  const at = cell && {...cell, x: Math.min(cell.x, cols - size.w)}
  return insert(rest, {id: nextNodeId(nodes), type: 'block', blockId, ...size}, at, cols)
}

export function dissolveGroup(nodes, id, cols) {
  const group = findNode(nodes, id)
  if (group?.type !== 'tabs') return fail('Esse bloco não é um grupo.')
  let result = done(nodes)
  for (const blockId of group.blockIds.slice(1)) {
    result = extractBlock(result.nodes, blockId, null, cols)
    if (!result.ok) return result
  }
  return result
}

// Junta `sourceId` (ou só uma aba dele) ao destino. O destino mantém lugar, ordem e aba inicial;
// grupos se unem numa lista só, sem grupo dentro de grupo.
export function joinTabs(nodes, sourceId, targetId, cols, blockId = null) {
  const source = findNode(nodes, sourceId),
    target = findNode(nodes, targetId)
  if (!source || !target || source === target) return fail('Escolha outro bloco para agrupar.')
  if (source.pinned) return fail(`${nodeTitle(source)} está fixo. Libere a posição para agrupar.`)
  const incoming = (blockId ? [blockId] : nodeBlocks(source)).filter(id => !nodeBlocks(target).includes(id))
  const rest = incoming.reduce(dropBlock, nodes).filter(node => blockId || node.id !== sourceId)
  const {type: _type, blockId: single, blockIds, initial, ...frame} = target
  const joined = {
    ...frame,
    type: 'tabs',
    blockIds: [...(blockIds ?? [single]), ...incoming],
    initial: initial ?? single,
  }
  const min = minimum(joined, cols)
  joined.w = Math.max(joined.w, min.w)
  joined.h = Math.max(joined.h, min.h)
  joined.x = Math.min(joined.x, cols - joined.w)
  if (target.pinned && (joined.w !== target.w || joined.h !== target.h || joined.x !== target.x))
    return fail(`O grupo precisa de mais espaço do que ${nodeTitle(target)}, que está fixo.`)
  return tidied(
    settle(
      rest.map(node => (node.id === targetId ? joined : node)),
      joined,
      cols
    ),
    cols
  )
}

const patchNode = (nodes, id, change) => {
  const node = findNode(nodes, id)
  if (!node) return fail('Bloco não encontrado.')
  return done(nodes.map(other => (other.id === id ? change(node) : other)))
}
export const setInitialTab = (nodes, id, blockId) =>
  patchNode(nodes, id, node => (nodeBlocks(node).includes(blockId) ? {...node, initial: blockId} : node))
export function moveTab(nodes, id, blockId, step) {
  return patchNode(nodes, id, node => {
    const blockIds = [...node.blockIds],
      from = blockIds.indexOf(blockId),
      to = Math.max(0, Math.min(blockIds.length - 1, from + step))
    blockIds.splice(to, 0, ...blockIds.splice(from, 1))
    return {...node, blockIds}
  })
}
export const setNodeOptions = (nodes, id, options) =>
  patchNode(nodes, id, node => {
    const next = {...node, ...options}
    for (const key of ['pinned', 'collapsed']) if (!next[key]) delete next[key]
    if (next.fit !== 'limited') delete next.fit
    return next
  })

// "Mover antes/depois": troca com o vizinho na ordem de leitura.
export function moveInOrder(nodes, id, step, cols) {
  const order = [...nodes].sort(byPosition),
    index = order.findIndex(node => node.id === id),
    other = order[index + step]
  if (!other) return fail(step < 0 ? 'Este já é o primeiro bloco.' : 'Este já é o último bloco.')
  const [front, back] = step < 0 ? [other, order[index]] : [order[index], other]
  if (order[index].pinned) return fail(`${nodeTitle(order[index])} está fixo. Libere a posição para mover.`)
  if (cols === 1 && !nodes.some(node => node.pinned)) {
    const swapped = [...order]
    swapped[order.indexOf(front)] = back
    swapped[order.indexOf(back)] = front
    return done(stack(swapped), [other.id])
  }
  return moveNode(nodes, back.id, {x: Math.min(front.x, cols - back.w), y: front.y}, cols)
}

// Da grade para pixels. A altura automática nunca fica menor que a da grade; quando o conteúdo passa,
// quem está abaixo desce junto e os espaços vazios escolhidos continuam.
export function pixelLayout(nodes, {cols, width, row, gap, heights = {}}) {
  const colWidth = (width - gap * (cols - 1)) / cols
  const boxes = new Map()
  let height = 0
  for (const node of [...nodes].sort(byPosition)) {
    let top = null
    for (const above of nodes) {
      const box = boxes.get(above.id)
      if (!box || above.y + above.h > node.y || above.x >= node.x + node.w || node.x >= above.x + above.w) continue
      const empty = cols === 1 ? 0 : (node.y - above.y - above.h) * row
      top = Math.max(top ?? 0, box.top + box.height + gap + empty)
    }
    top ??= cols === 1 ? 0 : node.y * row
    const box = {
      left: node.x * (colWidth + gap),
      width: node.w * colWidth + (node.w - 1) * gap,
      top,
      height: heights[node.id] ?? node.h * row - gap,
    }
    boxes.set(node.id, box)
    height = Math.max(height, box.top + box.height)
  }
  return {boxes, height}
}
