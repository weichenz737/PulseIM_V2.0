<script setup lang="ts">
const iconUrl = `${import.meta.env.BASE_URL}pulse-flow-logo.png`
</script>

<template>
  <img class="pulse-logo" :src="iconUrl" alt="PulseIM" width="64" height="64" />
</template>

<style scoped>
.pulse-logo {
  display: block;
  width: 64px;
  height: 64px;
  border-radius: 23%;
}
</style>
