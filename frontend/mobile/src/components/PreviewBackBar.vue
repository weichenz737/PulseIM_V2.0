<script setup lang="ts">
import { onMounted, onUnmounted, shallowRef } from 'vue'
import IconBack from './IconBack.vue'

defineProps<{ title?: string }>()
defineEmits<{ back: [] }>()

const colors = shallowRef<Record<string, string>>({})
const themeObserver = new MutationObserver(syncColors)

function syncColors() {
  const headers = document.querySelectorAll<HTMLElement>(
    '.route-page .pulse-page-nav, .route-page > :is(.wd-header, .page-header, .header, .top-bar, .moments-header)',
  )
  const header = Array.from(headers).reverse().find((element) => element.getClientRects().length > 0)
  if (!header) {
    colors.value = {}
    return
  }

  const style = getComputedStyle(header)
  const title = header.querySelector('h1, .header-title, .page-title')
  const back = header.querySelector('[aria-label="返回"], .back-btn, .back')
  colors.value = {
    '--preview-header-color': title ? getComputedStyle(title).color : style.color,
    '--preview-header-action': back ? getComputedStyle(back).color : 'var(--pulse-primary)',
    '--preview-header-fill': style.backgroundColor,
    '--preview-header-image': style.backgroundImage,
  }
}

onMounted(() => {
  syncColors()
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
})
onUnmounted(() => themeObserver.disconnect())
</script>

<template>
  <div class="preview-back-bar" :style="colors">
    <button type="button" class="preview-back-button" aria-label="返回" data-native-back-close @click.stop="$emit('back')">
      <IconBack />
    </button>
    <div class="preview-back-title">
      <slot>{{ title }}</slot>
    </div>
    <slot name="actions" />
  </div>
</template>

<style scoped>
.preview-back-bar {
  position: relative;
  z-index: 5;
  flex: none;
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: calc(var(--pulse-safe-top, 0px) + 52px);
  padding: var(--pulse-safe-top, 0px) max(12px, var(--pulse-safe-right, 0px)) 0 max(8px, var(--pulse-safe-left, 0px));
  background-color: var(--pulse-page-bg);
  background-image: var(--preview-header-image, none), linear-gradient(
    var(--preview-header-fill, transparent), var(--preview-header-fill, transparent)
  ), var(--pulse-list-page-bg, none);
  color: var(--preview-header-color, var(--pulse-text));
}

.preview-back-title {
  flex: 1;
  min-width: 0;
  font-weight: 600;
}

.preview-back-button {
  flex: none;
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  border: 0;
  background: transparent;
  color: var(--preview-header-action, var(--pulse-primary));
  cursor: pointer;
}
</style>
