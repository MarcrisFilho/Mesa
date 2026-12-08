export function median(values) {
  if (!values.length) return 0
  const ordered = [...values].sort((a, b) => a - b),
    middle = Math.floor(ordered.length / 2)
  return ordered.length % 2 ? ordered[middle] : (ordered[middle - 1] + ordered[middle]) / 2
}
