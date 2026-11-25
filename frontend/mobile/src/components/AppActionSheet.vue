<script setup lang="ts">
import { useAttrs } from 'vue'
import { ActionSheet } from 'vant'
import { useOverlayTap } from '@/composables/useOverlayTap'

defineOptions({ inheritAttrs: false })
const show = defineModel<boolean>('show', { default: false })
const attrs = useAttrs()
const overlayProps = useOverlayTap(attrs)
</script>

<template>
  <ActionSheet v-model:show="show" teleport="body" v-bind="$attrs" :overlay-props="overlayProps">
    <template v-for="(_, name) in $slots" #[name]="slotProps">
      <slot :name="name" v-bind="slotProps || {}" />
    </template>
  </ActionSheet>
</template>
