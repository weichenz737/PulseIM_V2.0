<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { showLoadingToast, showToast } from 'vant'
import { showImagePreview } from '@/utils/imagePreview'
import { useUserStore } from '@/stores/user'
import { useOwnMomentsCover } from '@/composables/useOwnMomentsCover'
import defaultCover from '@/assets/moments-cover.jpg'
import MomentsCoverProfile from './MomentsCoverProfile.vue'

defineProps<{ openAlbum?: boolean }>()
const user = useUserStore(), router = useRouter()
const { coverUrl, updating, refresh, save } = useOwnMomentsCover()
const input = ref<HTMLInputElement | null>(null)
const displayCover = computed(() => coverUrl.value || defaultCover)
const coverActionsVisible = ref(false)
const coverActions = [{ name: '查看封面' }, { name: '更换封面' }]

function onCoverAction(_action: { name: string }, index: number) {
  coverActionsVisible.value = false
  if (index === 0) {
    showImagePreview({ images: [displayCover.value], showIndex: false, closeable: true })
  } else {
    input.value?.click()
  }
}

async function selected(event: Event) {
  const el = event.target as HTMLInputElement, file = el.files?.[0]
  el.value = ''
  if (!file || updating.value) return
  const toast = showLoadingToast({ message: '上传封面…', forbidClick: true, duration: 0 })
  let message = ''
  try { if (await save(file)) message = '封面已更新' }
  catch (e) { message = e instanceof Error ? e.message : '更新失败' }
  finally { toast.close() }
  if (message) showToast(message)
}
defineExpose({ refresh })
</script>

<template>
  <div>
    <MomentsCoverProfile :cover-url="displayCover" :nickname="user.nickname"
      :avatar="user.avatar" :user-id="user.userId" :updating="updating"
      cover-label="查看或更换朋友圈封面" :avatar-label="openAlbum ? '我的朋友圈' : undefined"
      @cover="coverActionsVisible = true" @avatar="router.push('/me/moments')" />
    <van-action-sheet v-model:show="coverActionsVisible" :actions="coverActions" cancel-text="取消" @select="onCoverAction" />
    <input ref="input" class="moments-own-cover-input" type="file" accept="image/*" aria-label="选择朋友圈封面" @change="selected" @click.stop />
  </div>
</template>

<style scoped>
.moments-own-cover-input { display: none; }
</style>
