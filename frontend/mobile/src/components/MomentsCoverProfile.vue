<script setup lang="ts">
import defaultCover from '@/assets/moments-cover.jpg'
import UserAvatar from './UserAvatar.vue'

defineProps<{
  coverUrl?: string
  nickname: string
  avatar?: string
  userId?: string
  coverLabel: string
  avatarLabel?: string
  updating?: boolean
}>()
defineEmits<{ cover: []; avatar: [] }>()
</script>

<template>
  <section class="moments-profile-cover">
    <button type="button" class="moments-profile-background" :aria-label="coverLabel"
      :disabled="updating" :aria-busy="updating"
      :style="{ backgroundImage: `url(${JSON.stringify(coverUrl || defaultCover)})` }"
      @click="$emit('cover')" />
    <div class="moments-profile-identity" @click.stop>
      <div class="moments-profile-text">
        <h2>{{ nickname || 'Pulse 用户' }}</h2>
      </div>
      <button v-if="avatarLabel" type="button" class="moments-profile-avatar-link"
        :aria-label="avatarLabel" @click="$emit('avatar')">
        <UserAvatar class="moments-profile-avatar" :src="avatar" :name="nickname" :user-id="userId" :size="48" />
      </button>
      <UserAvatar v-else class="moments-profile-avatar" :src="avatar" :name="nickname" :user-id="userId" :size="48" />
    </div>
  </section>
</template>

<style scoped>
.moments-profile-cover { position: relative; width: 100%; height: clamp(220px, 63vw, 290px); margin-bottom: 32px; }
.moments-profile-background { position: absolute; inset: 0; width: 100%; height: 100%; padding: 0; margin: 0; border: 0; border-radius: 0; cursor: pointer; background: var(--pulse-page-bg) no-repeat center / cover; }
.moments-profile-background:disabled { opacity: 1; }
.moments-profile-background::after { content: ''; position: absolute; inset: 0; background: linear-gradient(to bottom, transparent 55%, rgba(0,0,0,.32)); pointer-events: none; }
.moments-profile-identity { position: absolute; bottom: -24px; right: 16px; display: flex; align-items: center; gap: 16px; z-index: 2; max-width: calc(100% - 32px); }
.moments-profile-text { align-self: flex-end; margin-bottom: 28px; min-width: 0; text-align: right; }
.moments-profile-text h2 { margin: 0; font-size: var(--pulse-font-heading); font-weight: 600; line-height: calc(25px * var(--pulse-font-scale,1)); color: #fff; text-shadow: 0 1px 3px rgba(0,0,0,.65); overflow-wrap: anywhere; }
.moments-profile-avatar-link { padding: 0; margin: 0; border: 0; background: none; border-radius: 50%; flex: none; cursor: pointer; }
.moments-profile-avatar { box-sizing: border-box; border: 2px solid var(--pulse-bg); box-shadow: none; }
</style>
