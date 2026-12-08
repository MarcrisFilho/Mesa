const units = 100000
const minimum = 200
const clamp = (value, min, max) => Math.max(min, Math.min(max, value))
const quantize = value => Math.round(value * units)

export function fogPoint(bounds, x, y) {
  return {
    x: clamp(quantize((x - bounds.left) / bounds.width), 0, units),
    y: clamp(quantize((y - bounds.top) / bounds.height), 0, units),
  }
}

function area(left, top, right, bottom, hidden) {
  return {x: left / units, y: top / units, width: (right - left) / units, height: (bottom - top) / units, hidden}
}

export function drawFog(origin, end) {
  const left = Math.min(origin.x, end.x),
    top = Math.min(origin.y, end.y)
  const right = Math.max(origin.x, end.x),
    bottom = Math.max(origin.y, end.y)
  return right - left >= minimum && bottom - top >= minimum ? area(left, top, right, bottom, true) : null
}

export function transformFog(original, origin, end, edge = 'move') {
  let left = quantize(original.x),
    top = quantize(original.y)
  let right = left + quantize(original.width),
    bottom = top + quantize(original.height)
  const dx = end.x - origin.x,
    dy = end.y - origin.y
  if (edge === 'move') {
    const x = clamp(dx, -left, units - right),
      y = clamp(dy, -top, units - bottom)
    left += x
    right += x
    top += y
    bottom += y
  } else {
    if (edge.includes('w')) left = clamp(left + dx, 0, right - minimum)
    if (edge.includes('e')) right = clamp(right + dx, left + minimum, units)
    if (edge.includes('n')) top = clamp(top + dy, 0, bottom - minimum)
    if (edge.includes('s')) bottom = clamp(bottom + dy, top + minimum, units)
  }
  return area(left, top, right, bottom, original.hidden)
}

export function mergeFog(previous, row, sceneId) {
  if (row?.scene_id !== sceneId) return previous
  return previous?.scene_id === sceneId && previous.revision >= row.revision ? previous : row
}

export function fogCovers(areas, {x, y}) {
  return Object.values(areas).some(
    area => area.hidden && x >= area.x && x <= area.x + area.width && y >= area.y && y <= area.y + area.height
  )
}

export function changedFog(before, after) {
  return !before || !after || ['x', 'y', 'width', 'height', 'hidden'].some(key => before[key] !== after[key])
}
