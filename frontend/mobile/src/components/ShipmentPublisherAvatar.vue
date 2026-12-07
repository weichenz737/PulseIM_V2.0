<script setup lang="ts">
import { onActivated, onBeforeUnmount, onDeactivated, ref, watch } from 'vue'
import { createMomentMediaCacheGuard, getStableMomentMedia, loadMomentMediaWithRetry } from '@/utils/momentMedia'
import { queueMediaLoad } from '@/utils/mediaLoadQueue'
const props = defineProps<{ fileId: string; name: string }>()
const source = ref(''), guard = createMomentMediaCacheGuard()
let generation = 0, active = true
async function hydrate() {
  const request = ++generation, id = props.fileId
  guard.reset(); source.value = ''
  if (!id || !active) return
  const cached = getStableMomentMedia(id, 'image', 'thumb')
  if (cached) { source.value = cached.url; guard.onLoaded(id, cached.variant); return }
  const url = await queueMediaLoad(() => active && request === generation
    ? loadMomentMediaWithRetry(id, 'image', 'thumb', undefined, 1, variant => { if (request === generation) guard.onLoaded(id, variant) })
    : Promise.resolve(''))
  if (request === generation && active) source.value = url
}
watch(() => props.fileId, () => { void hydrate() }, { immediate: true })
onActivated(() => { active = true; guard.activate(); void hydrate() })
onDeactivated(() => { active = false; generation++; guard.deactivate() })
onBeforeUnmount(() => { generation++; guard.dispose() })
</script>
<template>
  <span class="shipment-publisher-avatar"><img v-if="source" :src="source" :alt="name" width="42" height="42" @error="source = ''" /><AppIcon v-else name="inventory_2" :size="24" /></span>
</template>
<style scoped>
.shipment-publisher-avatar { display: grid; place-items: center; width: 42px; height: 42px; flex: 0 0 42px; border-radius: 13px; overflow: hidden; background: var(--pulse-surface-high); color: var(--pulse-primary); }
.shipment-publisher-avatar img { width: 100%; height: 100%; object-fit: cover; }
</style>
