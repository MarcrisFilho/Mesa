// Geometria do mural. Sem rede e sem DOM: coberto por tests/mural-domain.test.mjs.
// Um item é {x,y,w,h,rot}: x/y é o canto da caixa sem giro, rot em graus em torno do centro.

export const round = value => Math.round(value * 100) / 100
const rad = degrees => (degrees * Math.PI) / 180
export const center = box => ({x: box.x + box.w / 2, y: box.y + box.h / 2})

export function rotatePoint(point, origin, degrees) {
  if (!degrees) return {x: point.x, y: point.y}
  const a = rad(degrees),
    dx = point.x - origin.x,
    dy = point.y - origin.y
  return {x: origin.x + dx * Math.cos(a) - dy * Math.sin(a), y: origin.y + dx * Math.sin(a) + dy * Math.cos(a)}
}

// Âncora normalizada (0..1) no papel vira ponto no mural, já com o giro.
export function anchorPoint(box, at) {
  return rotatePoint({x: box.x + box.w * (at?.x ?? 0.5), y: box.y + box.h * (at?.y ?? 0.06)}, center(box), box.rot)
}
export function toAnchor(box, point) {
  const local = rotatePoint(point, center(box), -(box.rot ?? 0))
  const clamp = v => Math.round(Math.min(1, Math.max(0, v)) * 1000) / 1000
  return {x: clamp((local.x - box.x) / box.w), y: clamp((local.y - box.y) / box.h)}
}

export function outline(box) {
  if (!box.rot) return {x: box.x, y: box.y, w: box.w, h: box.h}
  const c = center(box),
    a = rad(box.rot),
    w = Math.abs(box.w * Math.cos(a)) + Math.abs(box.h * Math.sin(a)),
    h = Math.abs(box.w * Math.sin(a)) + Math.abs(box.h * Math.cos(a))
  return {x: c.x - w / 2, y: c.y - h / 2, w, h}
}
export function bounds(boxes) {
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity
  for (const box of boxes) {
    const o = outline(box)
    left = Math.min(left, o.x)
    top = Math.min(top, o.y)
    right = Math.max(right, o.x + o.w)
    bottom = Math.max(bottom, o.y + o.h)
  }
  return left === Infinity ? null : {x: left, y: top, w: right - left, h: bottom - top}
}
export const intersects = (a, b, pad = 0) =>
  a.x < b.x + b.w + pad && a.x + a.w > b.x - pad && a.y < b.y + b.h + pad && a.y + a.h > b.y - pad

// Vaga mais próxima do ponto (centro do papel) que não cubra o que já está no mural.
const LOOSE = new Set(['region', 'view', 'stroke'])
export function freePlace(items, {w, h}, near, pad = 22) {
  const taken = []
  for (const item of items) if (!LOOSE.has(item.kind)) taken.push(bounds([item]))
  const step = Math.max(40, Math.min(w, h) / 3)
  for (let ring = 0; ring < 40; ring++) {
    const count = ring ? ring * 8 : 1
    for (let n = 0; n < count; n++) {
      const turn = (n / count) * Math.PI * 2,
        spot = {
          x: round(near.x - w / 2 + Math.cos(turn) * ring * step),
          y: round(near.y - h / 2 + Math.sin(turn) * ring * step),
          w,
          h,
        }
      if (!taken.some(box => intersects(box, spot, pad))) return {x: spot.x, y: spot.y}
    }
  }
  return {x: round(near.x - w / 2), y: round(near.y - h / 2)}
}

// Puxa um canto de um papel girado mantendo o canto oposto parado.
export function resizeBox(box, corner, point, {ratio = false, min = 40, max = 4000} = {}) {
  const sx = corner.includes('e') ? 1 : corner.includes('w') ? -1 : 0,
    sy = corner.includes('s') ? 1 : corner.includes('n') ? -1 : 0
  const c = center(box),
    fixedLocal = {x: c.x - (sx * box.w) / 2, y: c.y - (sy * box.h) / 2},
    fixed = rotatePoint(fixedLocal, c, box.rot)
  const local = rotatePoint(point, fixed, -(box.rot ?? 0))
  const limit = v => Math.min(max, Math.max(min, v))
  let w = sx ? limit((local.x - fixed.x) * sx) : box.w,
    h = sy ? limit((local.y - fixed.y) * sy) : box.h
  if (ratio && sx && sy) {
    const scale = Math.max(w / box.w, h / box.h, min / Math.min(box.w, box.h))
    w = box.w * scale
    h = box.h * scale
  }
  const nextCenter = rotatePoint({x: fixed.x + (sx * w) / 2, y: fixed.y + (sy * h) / 2}, fixed, box.rot)
  return {x: round(nextCenter.x - w / 2), y: round(nextCenter.y - h / 2), w: round(w), h: round(h), rot: box.rot ?? 0}
}

// Giro relativo: o papel gira o quanto o ponteiro girou em volta do centro desde que foi pego.
// Assim a alça pode ficar em qualquer lado sem o papel saltar no primeiro clique.
export function angleTo(box, point, snap = false, from = null) {
  const c = center(box)
  const at = p => (Math.atan2(p.y - c.y, p.x - c.x) * 180) / Math.PI
  let degrees = from ? (box.rot ?? 0) + at(point) - at(from) : at(point) + 90
  degrees = ((((degrees + 180) % 360) + 360) % 360) - 180
  if (snap) degrees = Math.round(degrees / 15) * 15
  else if (Math.abs(degrees) < 1.5) degrees = 0
  return round(degrees)
}

// Alinha e distribui pela caixa visível, que é o que a pessoa enxerga de um papel torto.
export function alignBoxes(entries, mode) {
  const all = bounds(entries)
  return entries.map(box => {
    const o = outline(box)
    let dx = 0,
      dy = 0
    if (mode === 'left') dx = all.x - o.x
    if (mode === 'right') dx = all.x + all.w - (o.x + o.w)
    if (mode === 'center') dx = all.x + all.w / 2 - (o.x + o.w / 2)
    if (mode === 'top') dy = all.y - o.y
    if (mode === 'bottom') dy = all.y + all.h - (o.y + o.h)
    if (mode === 'middle') dy = all.y + all.h / 2 - (o.y + o.h / 2)
    return {id: box.id, x: round(box.x + dx), y: round(box.y + dy)}
  })
}
export function distributeBoxes(entries, axis) {
  if (entries.length < 3) return entries.map(({id, x, y}) => ({id, x, y}))
  const [pos, size] = axis === 'x' ? ['x', 'w'] : ['y', 'h']
  const sorted = entries.map(box => ({box, o: outline(box)})).sort((a, b) => a.o[pos] - b.o[pos])
  const first = sorted[0].o,
    last = sorted.at(-1).o
  const used = sorted.reduce((sum, entry) => sum + entry.o[size], 0)
  const gap = (last[pos] + last[size] - first[pos] - used) / (sorted.length - 1)
  let cursor = first[pos]
  return sorted.map(({box, o}) => {
    const delta = cursor - o[pos]
    cursor += o[size] + gap
    return {
      id: box.id,
      x: round(box.x + (axis === 'x' ? delta : 0)),
      y: round(box.y + (axis === 'y' ? delta : 0)),
    }
  })
}

// Barbante: uma curva que cede um pouco com o próprio peso.
export function threadCurve(a, b) {
  const distance = Math.hypot(b.x - a.x, b.y - a.y),
    sag = Math.min(46, distance * 0.07),
    mid = {x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 + sag}
  return {
    path: `M${round(a.x)} ${round(a.y)}Q${round(mid.x)} ${round(mid.y)} ${round(b.x)} ${round(b.y)}`,
    middle: {x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 + sag / 2},
    box: {
      x: Math.min(a.x, b.x),
      y: Math.min(a.y, b.y),
      w: Math.abs(a.x - b.x),
      h: Math.abs(a.y - b.y) + sag,
    },
  }
}

// Traço à mão: Ramer-Douglas-Peucker e normalização dentro da própria caixa.
export function simplify(points, tolerance = 1.2) {
  if (points.length < 3) return points
  const keep = new Uint8Array(points.length),
    stack = [[0, points.length - 1]]
  keep[0] = keep[points.length - 1] = 1
  while (stack.length) {
    const [from, to] = stack.pop()
    const a = points[from],
      b = points[to],
      length = Math.hypot(b[0] - a[0], b[1] - a[1])
    let best = 0,
      index = 0
    for (let i = from + 1; i < to; i++) {
      const p = points[i]
      const d = length
        ? Math.abs((b[1] - a[1]) * p[0] - (b[0] - a[0]) * p[1] + b[0] * a[1] - b[1] * a[0]) / length
        : Math.hypot(p[0] - a[0], p[1] - a[1])
      if (d > best) {
        best = d
        index = i
      }
    }
    if (best > tolerance) {
      keep[index] = 1
      stack.push([from, index], [index, to])
    }
  }
  return points.filter((_, i) => keep[i])
}
export function strokeItem(points, pad = 6, tolerance = 1.2) {
  let lean = simplify(points, tolerance)
  for (let t = tolerance * 2; lean.length > 600; t *= 2) lean = simplify(points, t)
  const xs = lean.map(p => p[0]),
    ys = lean.map(p => p[1])
  const x = Math.min(...xs) - pad,
    y = Math.min(...ys) - pad,
    w = Math.max(...xs) + pad - x,
    h = Math.max(...ys) + pad - y
  const unit = v => Math.round(v * 10000) / 10000
  return {
    x: round(x),
    y: round(y),
    w: round(Math.max(8, w)),
    h: round(Math.max(8, h)),
    points: lean.map(p => [unit((p[0] - x) / Math.max(8, w)), unit((p[1] - y) / Math.max(8, h))]),
  }
}
export function strokePath(points, w, h) {
  if (!points?.length) return ''
  const at = p => [round(p[0] * w), round(p[1] * h)]
  const [sx, sy] = at(points[0])
  if (points.length < 3)
    return (
      `M${sx} ${sy}` +
      points
        .slice(1)
        .map(p => 'L' + at(p).join(' '))
        .join('') +
      'h.01'
    )
  let d = `M${sx} ${sy}`
  for (let i = 1; i < points.length - 1; i++) {
    const [cx, cy] = at(points[i]),
      [nx, ny] = at(points[i + 1])
    d += `Q${cx} ${cy} ${round((cx + nx) / 2)} ${round((cy + ny) / 2)}`
  }
  return d + 'L' + at(points.at(-1)).join(' ')
}

// Retângulo {x,y,w,h} normalizado de dois cantos.
export function normalRect(a, b) {
  const unit = v => Math.min(1, Math.max(0, v))
  const x = unit(Math.min(a.x, b.x)),
    y = unit(Math.min(a.y, b.y))
  const four = v => Math.round(v * 10000) / 10000
  return [four(x), four(y), four(unit(Math.max(a.x, b.x)) - x), four(unit(Math.max(a.y, b.y)) - y)]
}

// Câmera que enquadra a caixa na janela.
export function frameView(box, width, height, {pad = 80, min = 0.08, max = 1.6} = {}) {
  const zoom = Math.min(max, Math.max(min, Math.min((width - pad * 2) / box.w, (height - pad * 2) / box.h)))
  return {
    x: width / 2 - (box.x + box.w / 2) * zoom,
    y: height / 2 - (box.y + box.h / 2) * zoom,
    zoom,
  }
}
