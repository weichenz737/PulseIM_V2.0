import { computed, mergeProps } from 'vue'
import { isIOS } from '@/native/platform'

/** Keep backdrop taps responsive after iOS long-press/scroll cancellation. */
export function useOverlayTap(attrs: Record<string, unknown>) {
  let touch: { x: number; y: number; id: number } | null = null
  return computed(() => mergeProps({
    lockScroll: attrs.lockScroll !== false,
  }, (attrs.overlayProps as Record<string, unknown>) || {}, {
    onTouchstart(event: TouchEvent) {
      const point = event.touches[0]
      touch = isIOS && event.touches.length === 1 && point
        ? { x: point.clientX, y: point.clientY, id: point.identifier } : null
    },
    onTouchend(event: TouchEvent) {
      const start = touch
      touch = null
      if (!start) return
      const point = Array.from(event.changedTouches).find(({ identifier }) => identifier === start.id)
      if (!point || Math.hypot(point.clientX - start.x, point.clientY - start.y) > 12) return
      if (event.cancelable) event.preventDefault()
      // Follow Vant's normal click path, including beforeClose and clickOverlay.
      const overlay = event.currentTarget as HTMLElement
      overlay.click()
    },
    onTouchcancel() { touch = null },
  }))
}
