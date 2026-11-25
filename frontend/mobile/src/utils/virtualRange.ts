/** End is exclusive. Heights are measured rows, with estimates for unseen rows. */
export function virtualRowRange(offsets: number[], scrollTop: number, viewportHeight: number, overscan = 5) {
  const count = Math.max(0, offsets.length - 1)
  const total = offsets[count] || 0
  if (!count) return { start: 0, end: 0, before: 0, after: 0 }
  if (scrollTop + viewportHeight < 0) return { start: 0, end: 0, before: 0, after: total }
  if (scrollTop > total) return { start: count, end: count, before: total, after: 0 }
  const top = Math.max(0, Math.min(scrollTop, total))
  const bottom = top + Math.max(1, viewportHeight)
  function rowAt(position: number) {
    let low = 0, high = count
    while (low < high) {
      const middle = (low + high) >>> 1
      if (offsets[middle + 1]! <= position) low = middle + 1
      else high = middle
    }
    return Math.min(low, count - 1)
  }
  const start = Math.max(0, rowAt(top) - overscan)
  const end = Math.min(count, rowAt(bottom) + overscan + 1)
  return { start, end, before: offsets[start]!, after: total - offsets[end]! }
}

/** Preserve row identities when a polling response contains unchanged data. */
export function reconcileRows<T extends object>(previous: T[], incoming: T[], key: (item: T) => string = item => (item as { id: string }).id): T[] {
  const byId = new Map(previous.map(item => [key(item), item]))
  const next = incoming.map(item => {
    const old = byId.get(key(item))
    if (!old) return item
    const keys = Object.keys(item) as (keyof T)[]
    return keys.length === Object.keys(old).length && keys.every(key => old[key] === item[key]) ? old : item
  })
  return next.length === previous.length && next.every((item, index) => item === previous[index]) ? previous : next
}
