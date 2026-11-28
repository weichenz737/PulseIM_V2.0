import { cloneVNode, defineComponent, h, onActivated, provide, ref, shallowReactive, shallowRef, watch, type Component, type PropType, type VNode } from 'vue'
import { START_LOCATION, onBeforeRouteLeave, routeLocationKey, routerViewLocationKey, type RouteLocationNormalizedLoaded } from 'vue-router'

const frames = new WeakMap<object, Component>()
export const routeFrameName = (name: string) => `PulseRoute_${name}`

/** Give every routed view one real animation surface, including fragment views.
 * The location belongs to this frame: a departing/cached page must not render
 * the incoming page's params or nested outlet while it is still on screen. */
export function routeFrameFor(view: VNode): Component {
  const type = view.type as Component & { name?: string; __name?: string }
  let frame = frames.get(type)
  if (frame) return frame
  frame = defineComponent({
    name: routeFrameName(type.name || type.__name || 'Page'),
    inheritAttrs: false,
    props: {
      view: { type: Object as PropType<VNode>, required: true },
      route: { type: Object as PropType<RouteLocationNormalizedLoaded>, required: true },
    },
    setup(props, { attrs }) {
      const surface = ref<HTMLElement | null>(null)
      let cached = false
      let scroll: Array<{ element: HTMLElement; top: number; left: number }> = []
      onBeforeRouteLeave(() => {
        if (!cached || !surface.value) return
        // Capture before transition styles/cache detachment change layout.
        scroll = [surface.value, ...Array.from(surface.value.querySelectorAll?.<HTMLElement>('*') || [])]
          .filter(element => element.scrollTop || element.scrollLeft)
          .map(element => ({ element, top: element.scrollTop || 0, left: element.scrollLeft || 0 }))
      })
      onActivated(() => {
        cached = true
        const root = surface.value
        if (!root) return
        for (const position of scroll) {
          if (position.element === root || root.contains?.(position.element)) {
            position.element.scrollTop = position.top
            position.element.scrollLeft = position.left
          }
        }
      })
      const location = shallowRef(props.route)
      watch(() => props.route, route => { location.value = route }, { flush: 'sync' })
      // Like useRoute itself, expose stable reactive getters over an atomic
      // location ref. Nested RouterViews must receive a new location identity.
      const exposed = {} as RouteLocationNormalizedLoaded
      for (const key of Object.keys({ ...START_LOCATION, ...props.route })) {
        Object.defineProperty(exposed, key, { enumerable: true, get: () => location.value[key as keyof RouteLocationNormalizedLoaded] })
      }
      provide(routeLocationKey, shallowReactive(exposed))
      provide(routerViewLocationKey, location)
      return () => h('div', { ...attrs, ref: surface, class: ['route-frame', attrs.class] }, [cloneVNode(props.view)])
    },
  })
  frames.set(type, frame)
  return frame
}

export function enableRouteInput(element: Element) {
  (element as HTMLElement).inert = false
  element.toggleAttribute?.('inert', false)
}
export function blockRouteInput(element: Element) {
  (element as HTMLElement).inert = true
  element.toggleAttribute?.('inert', true)
}
