<script setup lang="ts">
import { nextTick, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref } from 'vue'
import { PullRefresh } from 'vant'
import { createPullRefreshGuard, isPullRefreshAtTop } from '@/utils/pullRefreshGuard'

defineOptions({ inheritAttrs: false })
defineProps<{ disabled?: boolean }>()
const refreshing = defineModel<boolean>({ default: false })
const eligible = ref(true)
const guard = createPullRefreshGuard()
const refreshRoot = ref<InstanceType<typeof PullRefresh> | null>(null)
let touching = false
function sync(event?: Event) {
  const root = refreshRoot.value?.$el as HTMLElement | undefined
  if (touching || !root?.isConnected) return
  if (event && event.target !== document && !(event.target instanceof Element && event.target.contains(root))) return
  eligible.value = isPullRefreshAtTop(root)
}
function begin(event: TouchEvent) { touching = true; eligible.value = guard.begin(event.currentTarget as HTMLElement) }
function move(event: TouchEvent) { eligible.value = guard.move(event.currentTarget as HTMLElement) }
function end(event: TouchEvent) { touching = false; eligible.value = guard.end(event.currentTarget as HTMLElement) }
onMounted(() => { document.addEventListener('scroll', sync, { capture: true, passive: true }); sync() })
onActivated(() => { void nextTick(() => sync()) })
onDeactivated(() => { touching = false })
onBeforeUnmount(() => document.removeEventListener('scroll', sync, true))
</script>

<template>
  <PullRefresh
    ref="refreshRoot"
    v-model="refreshing"
    v-bind="$attrs"
    :disabled="disabled || !eligible"
    @touchstart.capture.passive="begin"
    @touchmove.capture.passive="move"
    @touchend.capture.passive="end"
    @touchcancel.capture.passive="end"
  >
    <template v-for="(_, name) in $slots" #[name]="slotProps"><slot :name="name" v-bind="slotProps || {}" /></template>
  </PullRefresh>
</template>
