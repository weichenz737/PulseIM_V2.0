<script setup lang="ts">
import { computed, onUnmounted } from 'vue'
import { ImagePreview, type ImagePreviewOptions } from 'vant'
import PreviewBackBar from './PreviewBackBar.vue'
import { imagePreviewState } from '@/utils/imagePreview'

const session = computed(() => imagePreviewState.session)
const options = computed<Partial<ImagePreviewOptions>>(() => {
  const { onClose: _close, onChange: _change, prefetchAdjacent: _prefetch, ...rest } = session.value?.options || {}
  return rest
})
function onPopstate() {
  if (session.value?.options.closeOnPopstate !== false) session.value?.finish()
}
window.addEventListener('popstate', onPopstate)
onUnmounted(() => {
  window.removeEventListener('popstate', onPopstate)
  session.value?.finish()
})
</script>

<template>
  <ImagePreview v-if="session" v-bind="options"
    :show="true" :images="session.images" :start-position="session.active"
    :closeable="false" :show-index="false" :close-on-popstate="false"
    :class-name="['pulse-image-preview', options.className]" teleport="body"
    :close-on-click-image="options.closeOnClickImage ?? false"
    @update:show="value => { if (!value) session?.finish() }"
    @change="index => session?.change(index)">
    <template #cover>
      <PreviewBackBar title="图片预览" @back="session?.close()">
        <template #actions>
          <span v-if="session.images.length > 1" class="pulse-image-preview-count">
            {{ session.active + 1 }} / {{ session.images.length }}
          </span>
        </template>
      </PreviewBackBar>
    </template>
  </ImagePreview>
</template>

<style>
.pulse-image-preview.van-popup { background: #000 !important; }
.pulse-image-preview .van-image-preview__cover {
  width: 100%;
  z-index: 5;
}
.pulse-image-preview .van-image-preview__swipe {
  top: calc(var(--pulse-safe-top, 0px) + 52px);
  height: calc(100% - var(--pulse-safe-top, 0px) - 52px);
}
.pulse-image-preview-count { padding-right: 8px; font-size: var(--pulse-font-small); }
</style>
