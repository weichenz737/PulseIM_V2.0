<script setup lang="ts">
import { onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, watch } from 'vue'
import { createMomentMediaCacheGuard, getStableMomentMedia, loadMomentMediaWithRetry } from '@/utils/momentMedia'
import { queueMediaLoad } from '@/utils/mediaLoadQueue'
import { saveMediaToDevice, toastForSaveResult } from '@/utils/saveMedia'
import { showToast } from 'vant'
import type { ShipmentMedia } from '@/api/shipments'

const props = defineProps<{ media: ShipmentMedia; single?: boolean }>()
const emit = defineEmits<{ preview: [] }>()
const tile = ref<HTMLElement | null>(null), player = ref<HTMLVideoElement | null>(null)
const cover = ref(''), video = ref(''), error = ref(false), playing = ref(false), loading = ref(false)
const saving = ref(false)
const guard = createMomentMediaCacheGuard()
let generation = 0, active = true, mounted = false, coverLoading = false, observer: IntersectionObserver | undefined
const coverVariant = () => props.media.kind === 'video' || !props.single ? 'thumb' as const : 'preview' as const

function restoreCover(): boolean {
  const cached = getStableMomentMedia(props.media.fileId, props.media.kind, coverVariant())
  if (!cached) return false
  cover.value = cached.url
  guard.onLoaded(props.media.fileId, cached.variant)
  return true
}
async function loadCover() {
  if (!active || coverLoading || cover.value) return
  const current = generation, { fileId, kind } = props.media, preferred = coverVariant()
  coverLoading = true; error.value = false
  try {
    const url = await queueMediaLoad(() => {
      if (!active || current !== generation) return Promise.resolve('')
      return loadMomentMediaWithRetry(fileId, kind, preferred, undefined, kind === 'video' ? 3 : 1,
        variant => { if (current === generation) guard.onLoaded(fileId, variant) })
    })
    if (!active || current !== generation) return
    cover.value = url; error.value = !url
  } finally { if (current === generation) coverLoading = false }
}
function observeCover() {
  observer?.disconnect()
  if (!mounted || !active || cover.value || !tile.value) return
  if (typeof IntersectionObserver === 'undefined') { void loadCover(); return }
  observer = new IntersectionObserver(entries => {
    if (entries.some(entry => entry.isIntersecting)) {
      observer?.disconnect()
      void loadCover()
    }
  }, { rootMargin: '180px 0px' })
  observer.observe(tile.value)
}
async function play() {
  if (loading.value) return
  const current = generation, fileId = props.media.fileId
  loading.value = true; error.value = false
  try {
    const url = await loadMomentMediaWithRetry(fileId, 'video', 'preview', undefined, 1, variant => {
      if (current === generation) guard.onLoaded(fileId, variant)
    }) || await loadMomentMediaWithRetry(fileId, 'video', 'original', undefined, 1, variant => {
      if (current === generation) guard.onLoaded(fileId, variant)
    })
    if (!active || current !== generation) return
    video.value = url; playing.value = !!url; error.value = !url
  } finally { if (current === generation) loading.value = false }
}
function coverFailed() { cover.value = ''; error.value = true }
async function save() {
  if (saving.value) return
  saving.value = true
  const { fileId, kind } = props.media
  try {
    const source = await loadMomentMediaWithRetry(fileId, kind, 'original', undefined, 1)
    if (!source) throw new Error('媒体下载失败，请重试')
    const result = await saveMediaToDevice(source, { filename: `Echo-出货-${fileId}` })
    const message = toastForSaveResult(result)
    if (message) showToast(message)
  } catch (e) { showToast(e instanceof Error ? e.message : '保存失败，请重试') }
  finally { saving.value = false }
}
watch(() => [props.media.fileId, props.single], () => {
  generation++; coverLoading = false; guard.reset()
  cover.value = ''; video.value = ''; error.value = false; playing.value = false; loading.value = false
  restoreCover(); observeCover()
}, { immediate: true })
onMounted(() => { mounted = true; observeCover() })
onActivated(() => {
  active = true; guard.activate()
  if (!restoreCover()) cover.value = ''
  observeCover()
})
onDeactivated(() => {
  active = false; generation++; coverLoading = false; loading.value = false
  player.value?.pause(); observer?.disconnect(); guard.deactivate()
})
onBeforeUnmount(() => { active = false; generation++; observer?.disconnect(); guard.dispose() })
</script>

<template>
  <div ref="tile" class="shipment-media" :class="{ video: media.kind === 'video', single }">
    <video v-if="playing" ref="player" :src="video" controls playsinline autoplay preload="metadata" @error="error = true" />
    <button v-else type="button" :aria-label="media.kind === 'video' ? '播放出货视频' : '查看出货图片'" @click="media.kind === 'video' ? play() : emit('preview')">
      <img v-if="cover" :src="cover" alt="出货内容" width="320" height="320" decoding="async" @error="coverFailed" />
      <span v-if="media.kind === 'video'" class="play"><AppIcon :name="loading ? 'hourglass_empty' : 'play_arrow'" :size="32" /></span>
      <span v-if="!cover" class="placeholder">{{ error ? media.kind === 'video' ? '点击播放' : '点击查看' : media.kind === 'video' ? '视频' : '图片' }}</span>
    </button>
    <button v-if="playing && error" type="button" class="retry" @click="play">视频加载失败，点击重试</button>
    <button type="button" class="save-media" :aria-label="media.kind === 'video' ? '保存视频' : '保存图片'" :disabled="saving" @click.stop="save"><AppIcon :name="saving ? 'hourglass_empty' : 'download'" :size="16" /><span>{{ saving ? '保存中' : '保存' }}</span></button>
  </div>
</template>

<style scoped>
/* Padding reserves the box even in older WebViews without aspect-ratio support. */
.shipment-media { position: relative; height: 0; padding-top: 100%; border-radius: 10px; overflow: hidden; background: var(--pulse-surface-high); }
.shipment-media.single { padding-top: 75%; }
.shipment-media > button, .shipment-media > video { position: absolute; inset: 0; width: 100%; height: 100%; }
.shipment-media > button { display: grid; place-items: center; padding: 0; border: 0; background: transparent; color: var(--pulse-text-secondary); }
.shipment-media img, .shipment-media video { width: 100%; height: 100%; object-fit: cover; display: block; }
.shipment-media video { object-fit: contain; background: #111; }
.play { position: absolute; display: grid; place-items: center; width: 46px; height: 46px; border-radius: 50%; background: #0008; color: white; }
.placeholder { font-size: 12px; padding: 8px; }
.video .placeholder { position: absolute; bottom: 10px; }
.shipment-media .retry { position: absolute; inset: auto 0 0; height: 48px; color: white; background: #000b; }
.shipment-media > .save-media { inset: 5px 5px auto auto; width: auto; height: 34px; display: flex; gap: 3px; align-items: center; padding: 0 7px; border-radius: 8px; background: #0009; color: #fff; font-size: 11px; z-index: 3; }
.save-media:disabled { opacity: .7; }
</style>
