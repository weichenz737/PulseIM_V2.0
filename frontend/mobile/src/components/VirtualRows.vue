<script setup lang="ts" generic="T">
import { computed, nextTick, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, shallowRef, watch, type ComponentPublicInstance } from 'vue'
import { virtualRowRange } from '@/utils/virtualRange'
const props = withDefaults(defineProps<{
  items: T[]
  itemKey: (item: T) => string
  estimateHeight?: number | ((item: T) => number)
}>(), { estimateHeight: 76 })
const root = ref<HTMLElement | null>(null)
const viewport = shallowRef({ top: 0, height: window.innerHeight })
const heightRevision = ref(0)
const heights = new Map<string, number>()
const rows = new Map<string, HTMLElement>()
let scroller: HTMLElement | Window = window
let observer: ResizeObserver | undefined
let frame = 0
let active = true
const offsets = computed(() => {
  void heightRevision.value
  const result = [0]
  for (const item of props.items) result.push(result[result.length - 1]! + (heights.get(props.itemKey(item)) || (typeof props.estimateHeight === 'function' ? props.estimateHeight(item) : props.estimateHeight)))
  return result
})
const range = computed(() => virtualRowRange(offsets.value, viewport.value.top, viewport.value.height))
const visibleRows = computed(() => props.items.slice(range.value.start, range.value.end))
function readViewport() {
  frame = 0
  if (!active || !root.value) return
  const bounds = root.value.getBoundingClientRect()
  const parentTop = scroller instanceof HTMLElement ? scroller.getBoundingClientRect().top : 0
  const top = parentTop - bounds.top
  const height = scroller instanceof HTMLElement ? scroller.clientHeight : window.innerHeight
  if (Math.abs(viewport.value.top - top) > .25 || viewport.value.height !== height) viewport.value = { top, height }
}
function scheduleViewport() {
  if (active && !frame) frame = requestAnimationFrame(readViewport)
}
function bindRow(key: string, element: Element | ComponentPublicInstance | null) {
  const previous = rows.get(key)
  if (previous === element) return
  if (previous) observer?.unobserve(previous)
  if (element instanceof HTMLElement) {
    rows.set(key, element)
    element.dataset.virtualRowKey = key
    observer?.observe(element)
  } else rows.delete(key)
}
function scrollToKey(key: string) {
  const index = props.items.findIndex(item => props.itemKey(item) === key)
  if (index < 0 || !root.value) return
  const bounds = root.value.getBoundingClientRect()
  const position = offsets.value[index]!
  if (scroller instanceof HTMLElement) scroller.scrollTop += bounds.top - scroller.getBoundingClientRect().top + position
  else window.scrollTo({ top: window.scrollY + bounds.top + position })
  readViewport()
}
defineExpose({ scrollToKey })
onMounted(() => {
  for (let parent = root.value?.parentElement; parent; parent = parent.parentElement) {
    if (/(auto|scroll)/.test(getComputedStyle(parent).overflowY)) { scroller = parent; break }
  }
  if (typeof ResizeObserver !== 'undefined') {
    observer = new ResizeObserver(entries => {
      let changed = false
      for (const entry of entries) {
        const key = (entry.target as HTMLElement).dataset.virtualRowKey
        if (!key) continue
        const height = (entry.target as HTMLElement).getBoundingClientRect().height
        if (height > 0 && Math.abs((heights.get(key) || 0) - height) > .25) { heights.set(key, height); changed = true }
      }
      if (changed) heightRevision.value++
      scheduleViewport()
    })
    rows.forEach(element => observer!.observe(element))
    if (scroller instanceof HTMLElement) observer.observe(scroller)
  }
  scroller.addEventListener('scroll', scheduleViewport, { passive: true })
  window.addEventListener('resize', scheduleViewport, { passive: true })
  readViewport()
})
watch(() => props.items, () => { void nextTick(scheduleViewport) })
onActivated(() => { active = true; void nextTick(scheduleViewport) })
onDeactivated(() => { active = false; cancelAnimationFrame(frame); frame = 0 })
onBeforeUnmount(() => {
  active = false
  cancelAnimationFrame(frame)
  observer?.disconnect()
  scroller.removeEventListener('scroll', scheduleViewport)
  window.removeEventListener('resize', scheduleViewport)
})
</script>
<template>
  <div ref="root" class="virtual-rows">
    <div v-if="range.before" aria-hidden="true" :style="{ height: `${range.before}px` }" />
    <div v-for="(item, index) in visibleRows" :key="itemKey(item)" :ref="element => bindRow(itemKey(item), element)" class="virtual-row">
      <slot :item="item" :index="range.start + index" />
    </div>
    <div v-if="range.after" aria-hidden="true" :style="{ height: `${range.after}px` }" />
  </div>
</template>
<style scoped>
.virtual-rows { overflow-anchor: none; }
</style>
