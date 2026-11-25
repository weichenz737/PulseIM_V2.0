<script setup lang="ts">
import { useRoute } from 'vue-router'
import MomentsView from './MomentsView.vue'

const route = useRoute()
</script>

<template>
  <MomentsView :key="String(route.params.userId)" :profile-user-id="String(route.params.userId || '')" />
</template>
