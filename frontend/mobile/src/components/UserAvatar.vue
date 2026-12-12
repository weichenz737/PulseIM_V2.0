<script setup lang="ts">
import { computed, ref, useAttrs, watch } from 'vue'
import { resolveAvatarUrl } from '@/api/file'
import {
  getCachedUserAvatar,
  isCacheableAvatarUrl,
  loadCachedUserAvatar,
} from '@/stores/avatarCache'
import { defaultAvatarUrl, getPreparedDefaultAvatarUrl } from '@/utils/registrationAvatars'
import { useUserStore } from '@/stores/user'

defineOptions({ inheritAttrs: false })

const props = withDefaults(
  defineProps<{
    src?: string
    name?: string
    /** 无头像时使用的稳定昵称，避免好友备注变化导致占位头像变化 */
    initialName?: string
    size?: number | string
    round?: boolean
    userId?: string
    kind?: 'user' | 'group'
  }>(),
  {
    src: '',
    name: '?',
    size: 42,
    round: true,
    userId: '',
    kind: 'user',
  },
)

const attrs = useAttrs()
const userStore = useUserStore()
const broken = ref(false)
const displaySrc = ref('')
let loadSequence = 0

const resolved = computed(() => props.name === '文件传输助手'
  ? new URL('pulse-flow-logo.png', window.location.origin + '/').href
  : resolveAvatarUrl(props.src || ''))
const fallbackSrc = ref('')
const imageSrc = computed(() => !broken.value && displaySrc.value ? displaySrc.value : fallbackSrc.value)
const initial = computed(() => (props.initialName || props.name || '?').trim().slice(0, 1) || '?')
const passthroughAttrs = computed(() => {
  const { class: _class, style: _style, ...rest } = attrs
  return rest
})
const boxStyle = computed(() => {
  const s = typeof props.size === 'number' ? `${props.size}px` : String(props.size)
  return {
    width: s,
    height: s,
    borderRadius: props.round ? '50%' : '8px',
  }
})

async function hydrate() {
  const sequence = ++loadSequence
  const source = resolved.value
  const targetId = String(props.userId || '').trim()
  const ownerId = String(userStore.userId || '').trim()

  broken.value = false
  displaySrc.value = ''
  fallbackSrc.value = props.kind === 'user' ? getPreparedDefaultAvatarUrl(targetId, source) : ''
  // Prepare local artwork in parallel: a fallback must never delay a cached photo.
  if (props.kind === 'user') {
    void defaultAvatarUrl(targetId, source).then(fallback => {
      if (sequence === loadSequence) fallbackSrc.value = fallback
    }).catch(() => {})
  }
  if (!source) {
    displaySrc.value = ''
    return
  }

  // Public API images also use native downloads and stable Blob URLs, so an
  // HTTPS WebView does not need to load an HTTP portrait directly.
  if (!targetId || !isCacheableAvatarUrl(source)) {
    displaySrc.value = source
    return
  }

  const cached = getCachedUserAvatar(ownerId, targetId, source, props.kind)
  if (cached) {
    broken.value = false
    displaySrc.value = cached
    return
  }

  const loaded = await loadCachedUserAvatar(ownerId, targetId, source, props.kind)
  if (sequence !== loadSequence) return
  if (loaded) {
    broken.value = false
    displaySrc.value = loaded
  }
}

watch(
  [resolved, () => props.userId, () => props.kind, () => userStore.userId, () => userStore.token],
  () => {
    void hydrate()
  },
  { immediate: true },
)

function onError() {
  if (!broken.value && displaySrc.value && displaySrc.value !== fallbackSrc.value) {
    broken.value = true
  } else {
    displaySrc.value = ''
    fallbackSrc.value = ''
    broken.value = true
  }
}
</script>

<template>
  <img
    v-if="imageSrc"
    v-bind="passthroughAttrs"
    :src="imageSrc"
    :alt="name"
    :class="['user-avatar', attrs.class]"
    :style="[boxStyle, attrs.style]"
    loading="lazy"
    decoding="async"
    @error="onError"
  />
  <div
    v-else
    v-bind="passthroughAttrs"
    class="user-avatar"
    :class="[attrs.class, { initials: kind === 'group' }]"
    :style="[boxStyle, attrs.style]"
    role="img" :aria-label="name"
  >{{ kind === 'group' ? initial : '' }}</div>
</template>

<style scoped>
.user-avatar {
  display: block;
  object-fit: cover;
  flex-shrink: 0;
  background: transparent;
  border: 0;
}

.user-avatar.initials {
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 15px;
  font-weight: 600;
  color: var(--pulse-primary);
  background: var(--pulse-surface-highest);
}
</style>
