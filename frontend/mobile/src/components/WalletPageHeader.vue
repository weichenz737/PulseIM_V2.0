<script setup lang="ts">
import { useRouter } from 'vue-router'
import { smartBack } from '@/utils/navBack'
const props = withDefaults(defineProps<{title:string;backAction?:()=>void;fallback?:string}>(), {fallback:'/wallet'})
const router = useRouter()
function back() { if (props.backAction) props.backAction(); else smartBack(router, props.fallback) }
</script>
<template>
  <header class="pulse-page-nav page-header wd-header">
    <button type="button" class="back-btn" aria-label="返回" @click="back"><IconBack /></button>
    <h1 class="page-title">{{ title }}</h1>
    <slot><span class="spacer" /></slot>
  </header>
</template>
