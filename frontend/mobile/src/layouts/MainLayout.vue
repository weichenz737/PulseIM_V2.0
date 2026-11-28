<script setup lang="ts">
import { ref, watch, computed, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { storeToRefs } from 'pinia'
import { useFriendRequestStore } from '@/stores/friendRequest'
import { useConversationInboxStore } from '@/stores/conversationInbox'
import { useDiscoverStore } from '@/stores/discover'
import { useUserStore } from '@/stores/user'
import { updateSavedAccountBadgeCount } from '@/stores/accounts'
import { routeFrameFor, enableRouteInput, blockRouteInput } from '@/router/frames'

defineOptions({ name: 'MainLayout' })

const route = useRoute()
const router = useRouter()
const friendRequest = useFriendRequestStore()
const inbox = useConversationInboxStore()
const discover = useDiscoverStore()
const userStore = useUserStore()
const { pendingCount } = storeToRefs(friendRequest)
const { unreadTotal } = storeToRefs(inbox)
const { interactionUnread } = storeToRefs(discover)

const tabs = [
  { path: '/app/messages', label: '消息', key: 'chat' },
  { path: '/app/contacts', label: '联系人', key: 'group' },
  { path: '/app/discover', label: '发现', key: 'explore' },
  { path: '/app/me', label: '我的', key: 'person' },
] as const

const activeIndex = ref(0)

function syncFromRoute(path: string) {
  const idx = tabs.findIndex((t) => path.startsWith(t.path))
  activeIndex.value = idx >= 0 ? idx : 0
}

syncFromRoute(route.path)
watch(
  () => route.path,
  (path) => {
    syncFromRoute(path)
  },
)

function goTab(index: number) {
  const target = tabs[index]
  if (target && route.path !== target.path) {
    router.push(target.path)
  }
}

const safeBottom = computed(() => 'var(--pulse-safe-bottom, env(safe-area-inset-bottom, 0px))')

function formatBadge(n: number) {
  if (n <= 0) return ''
  return n > 99 ? '99+' : String(n)
}

const messagesBadge = computed(() => formatBadge(unreadTotal.value))
const contactsBadge = computed(() => formatBadge(pendingCount.value))
const discoverBadge = computed(() =>
  formatBadge(interactionUnread.value),
)
const totalBadgeCount = computed(() =>
  Math.max(
    0,
    Number(unreadTotal.value || 0) +
      Number(pendingCount.value || 0) +
      Number(interactionUnread.value || 0),
  ),
)

watch(
  () => [userStore.userId, totalBadgeCount.value] as const,
  ([userId, count]) => {
    if (userId) updateSavedAccountBadgeCount(userId, count)
  },
  { immediate: true },
)

onMounted(() => {
  discover.startPolling()
  void friendRequest.refresh()
})
</script>

<template>
  <div class="main-layout">
    <div class="page-slot">
      <router-view v-slot="{ Component, route: r }">
        <transition name="tab-page" @before-enter="enableRouteInput" @before-leave="blockRouteInput" @leave-cancelled="enableRouteInput">
          <keep-alive>
            <component v-if="Component" :is="routeFrameFor(Component)" :view="Component" :route="r" :key="`${String(r.name)}:${userStore.userId}`" class="tab-page" />
          </keep-alive>
        </transition>
      </router-view>
    </div>

    <div class="tabbar-space" aria-hidden="true" />
      <nav class="pulse-tabbar">
        <div class="tabbar-row">
        <button
          v-for="(tab, index) in tabs"
          :key="tab.key"
          type="button"
          class="tab-item"
          :class="{ active: activeIndex === index }"
          :aria-current="activeIndex === index ? 'page' : undefined"
          @click="goTab(index)"
        >
          <!-- 消息 -->
          <span v-if="tab.key === 'chat'" class="tab-icon-wrap">
            <svg class="tab-icon" viewBox="0 0 24 24" aria-hidden="true">
              <path
                v-if="activeIndex === index"
                d="M4 4h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H8.4L4 20.5V6a2 2 0 0 1 2-2zm3.5 5.25h9a.75.75 0 0 0 0-1.5h-9a.75.75 0 0 0 0 1.5zm0 3.5h7a.75.75 0 0 0 0-1.5h-7a.75.75 0 0 0 0 1.5z"
                fill="currentColor"
              />
              <path
                v-else
                d="M4 4h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H8.4L4 20.5V6a2 2 0 0 1 2-2z"
                fill="none"
                stroke="currentColor"
                stroke-width="1.7"
                stroke-linejoin="round"
              />
              <path
                v-if="activeIndex !== index"
                d="M7.5 9h9M7.5 12.5h7"
                fill="none"
                stroke="currentColor"
                stroke-width="1.7"
                stroke-linecap="round"
              />
            </svg>
            <span v-if="messagesBadge" class="tab-badge pulse-unread-badge">{{ messagesBadge }}</span>
          </span>

          <!-- 联系人 -->
          <span v-else-if="tab.key === 'group'" class="tab-icon-wrap">
            <AppIcon name="group" class="tab-icon contacts-tab-icon" />
            <span v-if="contactsBadge" class="tab-badge pulse-unread-badge">{{ contactsBadge }}</span>
          </span>

          <!-- 发现 -->
          <span v-else-if="tab.key === 'explore'" class="tab-icon-wrap">
            <svg class="tab-icon" viewBox="0 0 24 24" aria-hidden="true">
              <path
                v-if="activeIndex === index"
                d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm4.1 5.2-1.6 5.1-5.1 1.6 1.6-5.1 5.1-1.6z"
                fill="currentColor"
              />
              <g v-else fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round">
                <circle cx="12" cy="12" r="9" />
                <path d="m15.8 8.2-1.5 4.8-4.8 1.5 1.5-4.8 4.8-1.5z" />
              </g>
            </svg>
            <span v-if="discoverBadge" class="tab-badge pulse-unread-badge">{{ discoverBadge }}</span>
          </span>

          <!-- 我的 -->
          <span v-else class="tab-icon-wrap">
            <svg class="tab-icon" viewBox="0 0 24 24" aria-hidden="true">
              <path
                v-if="activeIndex === index"
                d="M12 12a4.25 4.25 0 1 0 0-8.5A4.25 4.25 0 0 0 12 12zm0 1.75c-3.85 0-7 2.15-7 4.75V20h14v-1.5c0-2.6-3.15-4.75-7-4.75z"
                fill="currentColor"
              />
              <g v-else fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
                <circle cx="12" cy="8" r="3.4" />
                <path d="M5.5 19c.55-2.55 3.15-4.25 6.5-4.25S18 16.45 18.5 19" />
              </g>
            </svg>
          </span>

          <span class="tab-label">{{ tab.label }}</span>
        </button>
        </div>
        <div class="tabbar-safe" :style="{ height: safeBottom }" />
      </nav>
  </div>
</template>

<style scoped>
.main-layout {
  position: relative;
  display: flex;
  flex-direction: column;
  height: 100%;
  max-height: 100%;
  overflow: hidden;
  background: var(--pulse-page-bg, var(--pulse-bg));
}

.page-slot {
  position: relative;
  flex: 1;
  min-height: 0;
  overflow-x: hidden;
  overflow-y: hidden;
  -webkit-overflow-scrolling: touch;
  overscroll-behavior-y: contain;
  padding-bottom: 0;
}

.tab-page { width: 100%; min-height: 100%; height: 100%; overflow-x: hidden; overflow-y: auto; -webkit-overflow-scrolling: touch; overscroll-behavior-y: contain; background: var(--pulse-page-bg, var(--pulse-bg)); }
.tab-page-enter-active,
.tab-page-leave-active { position: absolute; inset: 0; overflow: hidden; transition: opacity var(--pulse-tab-duration) ease-out; }
.tab-page-enter-active { z-index: 1; }
.tab-page-leave-active { z-index: 0; pointer-events: none; }
.tab-page-enter-from,
.tab-page-leave-to { opacity: 0; }
@media (prefers-reduced-motion: reduce) {
  .tab-page-enter-active,
  .tab-page-leave-active { transition-duration: 1ms; }
}
.tabbar-space {
  flex: 0 0 calc(var(--pulse-tabbar-row-height) + min(24px, var(--pulse-safe-bottom, 0px)) + 8px);
}

:global(:root[data-theme='light'] .tabbar-space) {
  flex-basis: calc(var(--pulse-tabbar-row-height) + min(24px, var(--pulse-safe-bottom, 0px)) + 1px);
}

.pulse-tabbar {
  /* The full-height route frame owns the bar, so it leaves with its page.
     Tab-only fades are confined to page-slot and never move this bar. */
  position: fixed;
  right: max(14px, var(--pulse-safe-right, 0px));
  bottom: 6px;
  left: max(14px, var(--pulse-safe-left, 0px));
  z-index: 50;
  display: flex;
  flex-direction: column;
  margin: 0;
  overflow: hidden;
  border: 1px solid var(--pulse-tabbar-border);
  border-radius: 26px;
  background: var(--pulse-tabbar-bg);
  box-shadow:
    0 8px 24px var(--pulse-tabbar-shadow),
    0 2px 6px rgba(0, 0, 0, 0.08),
    inset 0 1px 0 rgba(255, 255, 255, 0.08);
  backdrop-filter: blur(24px) saturate(150%);
  -webkit-backdrop-filter: blur(24px) saturate(150%);
}

.tabbar-row {
  display: flex;
  align-items: center;
  gap: 2px;
  min-height: var(--pulse-tabbar-row-height);
  height: var(--pulse-tabbar-row-height);
  padding: 3px 4px;
  box-sizing: border-box;
}

.tabbar-safe {
  flex-shrink: 0;
  width: 100%;
  max-height: 24px;
  min-height: 0;
  pointer-events: none;
}

.tab-item {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  height: 100%;
  min-height: 0;
  padding: 2px;
  border: none;
  border-radius: 19px;
  background: transparent;
  color: var(--pulse-text-secondary);
  cursor: pointer;
  transition:
    color 0.2s ease,
    background-color 0.2s ease,
    box-shadow 0.2s ease,
    transform 0.12s ease;
  -webkit-tap-highlight-color: transparent;
}

.tab-item:active {
  transform: scale(0.95);
}

.tab-item.active {
  color: var(--pulse-primary);
  background: var(--pulse-tabbar-active-bg);
  box-shadow: inset 0 0 0 1px var(--pulse-tabbar-active-ring);
}

.tab-item.active .tab-label {
  font-weight: 700;
}

.tab-icon {
  width: 27px;
  height: 27px;
  display: block;
}

.tab-icon-wrap {
  position: relative;
  width: 28px;
  height: 28px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.tab-badge {
  --pulse-unread-badge-font-size: var(--pulse-tab-badge-font-size);
  --pulse-unread-badge-size: var(--pulse-tab-badge-size);
  position: absolute;
  top: 0;
  right: 0;
  transform: translate(50%, -25%);
}

.tab-label {
  font-size: var(--pulse-font-caption);
  line-height: calc(15px * var(--pulse-font-scale, 1));
  font-weight: 600;
  letter-spacing: 0.01em;
  white-space: nowrap;
}

:global(:root[data-theme='light']) .pulse-tabbar {
  box-shadow:
    0 8px 22px var(--pulse-tabbar-shadow),
    0 2px 5px rgba(39, 72, 102, 0.08),
    inset 0 1px 0 #fff;
}

:global(:root[data-theme='light']) .tab-item {
  color: #435666;
}

:global(:root[data-theme='light']) .tab-item.active {
  color: #087ed7;
}

@media (max-width: 340px) {
  .pulse-tabbar {
    right: max(8px, var(--pulse-safe-right, 0px));
    left: max(8px, var(--pulse-safe-left, 0px));
  }

  .tab-label {
    font-size: var(--pulse-font-caption);
  }
}
</style>
