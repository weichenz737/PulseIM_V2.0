<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import { loadAdminMediaSource } from '@/utils/adminMedia'
import type { ShipmentMedia } from '@/api/shipments'
const props = defineProps<{ media: ShipmentMedia; localUrl?: string; compact?: boolean }>()
const source = ref(''), video = ref(''), loading = ref(false), error = ref(false)
let generation = 0
async function cover() {
  const request = ++generation
  source.value = props.localUrl || ''; video.value = ''; error.value = false
  if (props.localUrl) return
  try {
    const url = await loadAdminMediaSource('', props.media.fileId, props.media.kind === 'video' ? 'thumb' : 'preview', 'shipments')
    if (request === generation) source.value = url
  } catch { if (request === generation) error.value = true }
}
async function play() {
  if (props.compact || loading.value) return
  if (props.localUrl) { video.value = props.localUrl; return }
  const request = generation
  loading.value = true; error.value = false
  try {
    let url = ''
    try { url = await loadAdminMediaSource('', props.media.fileId, 'preview', 'shipments') }
    catch { url = await loadAdminMediaSource('', props.media.fileId, 'original', 'shipments') }
    if (request === generation) video.value = url
  } catch { if (request === generation) error.value = true }
  finally { loading.value = false }
}
watch(() => [props.media.fileId, props.localUrl], () => { void cover() }, { immediate: true })
onBeforeUnmount(() => generation++)
</script>
<template>
  <div class="shipment-media" :class="{ compact }">
    <video v-if="video || (localUrl && media.kind === 'video' && !compact)" :src="video || localUrl" controls playsinline preload="metadata" />
    <template v-else>
      <el-image v-if="source && media.kind === 'image'" :src="source" fit="cover" :preview-src-list="[source]" preview-teleported />
      <img v-else-if="source" :src="source" alt="视频封面" />
      <button v-if="media.kind === 'video'" type="button" :disabled="compact || loading" :aria-label="compact ? '视频' : '播放视频'" @click="play">{{ loading ? '加载中…' : '▶ 视频' }}</button>
      <span v-else-if="!source">{{ error ? '预览加载失败' : '加载中…' }}</span>
    </template>
  </div>
</template>
<style scoped>
.shipment-media { position: relative; width: 100%; height: 140px; display: grid; place-items: center; background: var(--el-fill-color-light); border-radius: 8px; overflow: hidden; }
.shipment-media.compact { width: 64px; height: 64px; }
.shipment-media :is(img, video, .el-image) { width: 100%; height: 100%; object-fit: cover; }.shipment-media video { object-fit: contain; }
.shipment-media button { position: absolute; border: 0; border-radius: 6px; padding: 8px; background: #0009; color: #fff; cursor: pointer; }.compact button { font-size: 10px; padding: 5px; cursor: default; }
.shipment-media span { padding: 8px; font-size: 12px; color: var(--el-text-color-secondary); }
</style>
