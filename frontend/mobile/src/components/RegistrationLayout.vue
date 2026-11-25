<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'

defineProps<{ title: string; step: number }>()
defineEmits<{ back: [] }>()

const scroller = ref<HTMLElement>()
let frame = 0

function revealFocusedField() {
  cancelAnimationFrame(frame)
  frame = requestAnimationFrame(() => {
    const container = scroller.value
    const field = document.activeElement
    if (!container || !(field instanceof HTMLInputElement) || !container.contains(field)) return
    const bounds = container.getBoundingClientRect()
    const viewport = window.visualViewport
    const viewportBottom = viewport ? viewport.offsetTop + viewport.height : window.innerHeight
    const visibleHeight = Number.parseFloat(
      getComputedStyle(document.documentElement).getPropertyValue('--pulse-viewport-height'),
    )
    const top = Math.max(bounds.top, viewport?.offsetTop || 0) + 20
    const bottom = Math.min(bounds.bottom, viewportBottom, visibleHeight || viewportBottom) - 24
    const rect = field.getBoundingClientRect()
    if (rect.bottom > bottom) container.scrollTop += rect.bottom - bottom
    else if (rect.top < top) container.scrollTop += rect.top - top
  })
}

const observer = new ResizeObserver(revealFocusedField)
onMounted(() => {
  if (scroller.value) observer.observe(scroller.value)
  window.visualViewport?.addEventListener('resize', revealFocusedField)
  window.addEventListener('pulse:native-keyboard', revealFocusedField)
  window.addEventListener('pulse:native-keyboard-settled', revealFocusedField)
})
onBeforeUnmount(() => {
  cancelAnimationFrame(frame)
  observer.disconnect()
  window.visualViewport?.removeEventListener('resize', revealFocusedField)
  window.removeEventListener('pulse:native-keyboard', revealFocusedField)
  window.removeEventListener('pulse:native-keyboard-settled', revealFocusedField)
})
</script>

<template>
  <div class="registration-page">
    <div ref="scroller" class="registration-scroll" @focusin="revealFocusedField">
      <div class="registration-content">
        <nav class="registration-nav" aria-label="注册导航">
          <button type="button" class="registration-back" aria-label="返回" @click="$emit('back')">
            <IconBack />
          </button>
          <span>注册账号</span>
          <span class="registration-step">{{ step }} / 3</span>
        </nav>
        <main class="registration-card">
          <header class="registration-heading">
            <h1>{{ title }}</h1>
            <div class="registration-progress" role="progressbar" :aria-valuenow="step" :aria-valuemax="3" aria-label="注册进度">
              <span v-for="index in 3" :key="index" :class="{ complete: index <= step }" />
            </div>
          </header>
          <slot />
        </main>
      </div>
    </div>
  </div>
</template>

<style>
.registration-page {
  height: 100%;
  min-height: 0;
  overflow: hidden;
  color: var(--pulse-text);
  background: var(--pulse-page-bg);
}
.registration-scroll {
  height: var(--pulse-viewport-height, 100%);
  max-height: 100%;
  box-sizing: border-box;
  overflow-y: auto;
  overscroll-behavior-y: contain;
  padding: calc(var(--pulse-safe-top, env(safe-area-inset-top, 0px)) + 12px) 20px calc(var(--pulse-safe-bottom, env(safe-area-inset-bottom, 0px)) + 24px);
  scroll-padding-block: 24px;
}
.registration-content {
  width: 100%;
  max-width: 420px;
  margin-inline: auto;
  padding-bottom: 20px;
}
.registration-nav {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 24px;
  font-size: var(--pulse-font-body);
  font-weight: 600;
}
.registration-back {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  margin-left: -10px;
  border: 0;
  background: transparent;
  color: var(--pulse-text);
}
.registration-step {
  margin-left: auto;
  color: var(--pulse-primary);
}
.registration-card {
  padding: 24px 20px;
  border: 1px solid var(--pulse-outline-variant);
  border-radius: 24px;
  background: var(--pulse-surface-container);
}
.registration-heading { margin-bottom: 26px; }
.registration-heading h1 {
  margin: 0 0 16px;
  font-size: calc(28px * var(--pulse-font-scale, 1));
  line-height: 1.35;
  font-weight: 700;
}
.registration-progress { display: flex; gap: 6px; }
.registration-progress span {
  flex: 1;
  height: 4px;
  border-radius: 4px;
  background: var(--pulse-surface-high);
}
.registration-progress .complete { background: var(--pulse-primary); }
.registration-form { display: flex; flex-direction: column; gap: 20px; }
.registration-field { display: flex; flex-direction: column; gap: 8px; }
.registration-field > label { font-size: var(--pulse-font-body); font-weight: 600; }
.registration-control { position: relative; }
.registration-control .registration-input {
  width: 100%;
  height: 52px;
  box-sizing: border-box;
  padding: 0 14px;
  border: 1px solid var(--pulse-outline-variant);
  border-radius: 12px;
  background: var(--pulse-surface-low);
  color: var(--pulse-text);
  font: inherit;
  font-size: var(--pulse-font-body);
  outline: none;
  scroll-margin-block: 24px;
}
.registration-input::placeholder { color: var(--pulse-text-secondary); }
.registration-control .registration-input:focus {
  border-color: var(--pulse-primary);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--pulse-primary) 12%, transparent);
}
.registration-control:has(.registration-password-toggle) .registration-input { padding-right: 52px; }
.registration-password-toggle {
  position: absolute;
  inset: 4px 4px 4px auto;
  display: grid;
  place-items: center;
  width: 44px;
  border: 0;
  border-radius: 8px;
  color: var(--pulse-text-secondary);
  background: transparent;
}
.registration-page .registration-submit {
  width: 100%;
  min-height: 50px;
  border-radius: 12px;
  font-size: var(--pulse-font-heading);
}
@media (max-height: 500px) {
  .registration-nav { margin-bottom: 12px; }
  .registration-card { padding-top: 20px; }
}
</style>
