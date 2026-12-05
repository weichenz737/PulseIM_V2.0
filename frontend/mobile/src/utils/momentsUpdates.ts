export const MOMENTS_CHANGED_EVENT = 'pulse:moments-changed'

export function notifyMomentsChanged() {
  window.dispatchEvent(new Event(MOMENTS_CHANGED_EVENT))
}
