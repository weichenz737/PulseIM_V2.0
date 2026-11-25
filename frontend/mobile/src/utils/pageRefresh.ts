/** Keep cached pages ready to paint; coalesce changes while they are hidden. */
export function createPageRefresh(refresh: () => Promise<unknown>) {
  let active = true
  let dirty = false
  let running = false
  let timer: ReturnType<typeof setTimeout> | undefined
  function schedule(delay = 80) {
    if (!active || !dirty || running || timer !== undefined) return
    timer = setTimeout(async () => {
      timer = undefined
      if (!active) return
      dirty = false
      running = true
      try { await refresh() } finally { running = false; schedule() }
    }, delay)
  }
  return {
    request() { dirty = true; schedule() },
    activate() { active = true; schedule(180) },
    deactivate() {
      active = false
      if (timer !== undefined) clearTimeout(timer)
      timer = undefined
    },
  }
}
