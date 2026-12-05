interface ScrollPort {
  scrollTop: number
  readonly scrollHeight: number
  readonly clientHeight: number
}

/** Preserve a visible bubble when a refreshed window removes rows above it. */
export function captureChatScrollAnchor(list: HTMLElement, retainedIds: Set<string>): (() => void) | undefined {
  const viewport = list.getBoundingClientRect()
  const rows = [...list.querySelectorAll<HTMLElement>('[data-msg-id]')]
  const anchor = rows.find(row => {
    const bounds = row.getBoundingClientRect()
    return retainedIds.has(row.dataset.msgId || '') && bounds.bottom > viewport.top && bounds.top < viewport.bottom
  })
  if (!anchor) return
  const id = anchor.dataset.msgId
  const top = anchor.getBoundingClientRect().top
  return () => {
    const current = [...list.querySelectorAll<HTMLElement>('[data-msg-id]')].find(row => row.dataset.msgId === id)
    if (!current) return
    list.scrollTop += current.getBoundingClientRect().top - top
  }
}

/** One cancellable animation shared by message, media and layout updates. */
export function createChatBottomScroll(options: {
  element: () => ScrollPort | null
  enabled: () => boolean
  reducedMotion: () => boolean
  requestFrame?: (callback: FrameRequestCallback) => number
  cancelFrame?: (id: number) => void
  now?: () => number
}) {
  const requestFrame = options.requestFrame || requestAnimationFrame
  const cancelFrame = options.cancelFrame || cancelAnimationFrame
  const now = options.now || (() => performance.now())
  let frame = 0
  let element: ScrollPort | null = null
  let start = 0
  let target = 0
  let startedAt = 0
  let duration = 0
  let lastPosition = 0

  function cancel() {
    if (frame) cancelFrame(frame)
    frame = 0
    element = null
  }

  function retarget(port: ScrollPort, bottom: number, time: number) {
    start = port.scrollTop
    lastPosition = start
    target = bottom
    startedAt = time
    duration = Math.min(300, Math.max(180, Math.abs(target - start) * 0.5))
  }

  function step(time: number) {
    const port = options.element()
    if (!port || port !== element || !options.enabled()) { cancel(); return }
    const bottom = Math.max(0, port.scrollHeight - port.clientHeight)
    // New messages/media can change the destination mid-animation. Continue
    // from the painted position rather than snapping or stacking animations.
    if (Math.abs(bottom - target) > 1 || Math.abs(port.scrollTop - lastPosition) > 1) retarget(port, bottom, time)
    const progress = options.reducedMotion() ? 1 : Math.min(1, Math.max(0, (time - startedAt) / duration))
    const eased = 1 - (1 - progress) ** 3
    port.scrollTop = start + (target - start) * eased
    lastPosition = port.scrollTop
    if (progress < 1) frame = requestFrame(step)
    else { frame = 0; element = null }
  }

  function scroll(smooth = true) {
    const port = options.element()
    if (!port || !options.enabled()) return
    // Layout compensation must not overwrite an in-flight message animation.
    if (frame && port === element) return
    cancel()
    const bottom = Math.max(0, port.scrollHeight - port.clientHeight)
    if (!smooth || options.reducedMotion() || Math.abs(bottom - port.scrollTop) <= 1) {
      port.scrollTop = bottom
      return
    }
    element = port
    retarget(port, bottom, now())
    frame = requestFrame(step)
  }

  return { scroll, cancel, get active() { return !!frame } }
}
