<script setup lang="ts">
import { computed, nextTick, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref } from 'vue'
import { onBeforeRouteLeave, useRouter } from 'vue-router'
import { showConfirmDialog, showToast } from 'vant'
import { showImagePreview } from '@/utils/imagePreview'
import { useUserStore } from '@/stores/user'
import { fetchUserProfile } from '@/api/contact'
import { userQrPayload } from '@/utils/qrcode'
import { isNativeApp, nativeClipboard } from '@/native'
import QrPreviewModal from '@/components/QrPreviewModal.vue'
import UserAvatar from '@/components/UserAvatar.vue'

const router = useRouter()
const userStore = useUserStore()
const previewVisible = ref(false)
const refreshing = ref(false)
const mePageRef = ref<HTMLElement | null>(null)
let lastMeScrollTop: number | null = null

const region = computed(() => userStore.region)
const signature = computed(() => userStore.signature)

const ME_RETURN_ENTRY_KEY = 'pulse_me_return_entry'
const ME_SCROLL_TOP_KEY = 'pulse_me_scroll_top'

function meScrollStorageKey() {
  return `${ME_SCROLL_TOP_KEY}:${userStore.userId || 'anonymous'}`
}

function meScrollElement() {
  return mePageRef.value
}

function onMePageScroll() {
  const scroller = meScrollElement()
  if (!scroller) return
  rememberMeScroll(scroller.scrollTop)
}

function bindMePageScroll() {
  const scroller = meScrollElement()
  if (!scroller) return
  scroller.removeEventListener('scroll', onMePageScroll)
  scroller.addEventListener('scroll', onMePageScroll, { passive: true })
}

function unbindMePageScroll() {
  meScrollElement()?.removeEventListener('scroll', onMePageScroll)
}

function rememberMeScroll(top?: number) {
  const scroller = meScrollElement()
  const nextTop = top ?? lastMeScrollTop ?? scroller?.scrollTop
  if (!Number.isFinite(nextTop)) return
  lastMeScrollTop = Math.max(0, Number(nextTop))
  try {
    sessionStorage.setItem(meScrollStorageKey(), String(lastMeScrollTop))
  } catch {
    // Ignore storage failures; navigation should still work normally.
  }
}

function hasRememberedMeScroll() {
  try {
    return sessionStorage.getItem(meScrollStorageKey()) !== null
  } catch {
    return false
  }
}

function restoreMeScroll() {
  let raw: string | null = null
  try {
    raw = sessionStorage.getItem(meScrollStorageKey())
  } catch {
    return
  }
  if (raw === null) return
  const top = Number(raw)
  if (!Number.isFinite(top) || top < 0) return
  lastMeScrollTop = top

  void nextTick(() => {
    const restore = () => {
      const scroller = meScrollElement()
      if (scroller) {
        scroller.scrollTop = top
        lastMeScrollTop = scroller.scrollTop === top ? top : lastMeScrollTop
      }
    }
    restore()
    window.requestAnimationFrame(() => {
      restore()
      window.requestAnimationFrame(restore)
    })
  })
}

function rememberMeEntry(entry: string) {
  try {
    sessionStorage.setItem(ME_RETURN_ENTRY_KEY, entry)
  } catch {
    // Ignore storage failures; navigation should still work normally.
  }
}

function settingEntryKey(item: SettingItem): string {
  return `setting:${item.icon}`
}

function openSettingItem(item: SettingItem) {
  rememberMeEntry(settingEntryKey(item))
  item.action()
}

function restoreMeEntry() {
  let entry = ''
  try {
    entry = sessionStorage.getItem(ME_RETURN_ENTRY_KEY) || ''
    sessionStorage.removeItem(ME_RETURN_ENTRY_KEY)
  } catch {
    return
  }
  if (!entry) return

  void nextTick(() => {
    window.requestAnimationFrame(() => {
      const target = mePageRef.value?.querySelector<HTMLElement>(`[data-me-entry="${entry}"]`)
      const scroller = meScrollElement()
      if (target && scroller) {
        const headerHeight = scroller.querySelector('header')?.getBoundingClientRect().height || 0
        scroller.scrollTop += target.getBoundingClientRect().top - scroller.getBoundingClientRect().top
          - headerHeight - Math.max(0, (scroller.clientHeight - headerHeight - target.clientHeight) / 2)
      }
    })
  })
}

interface SettingItem {
  icon: string
  label: string
  sub?: string
  extra?: string
  action: () => unknown
  /** 仅原生端显示（网页端无系统通知能力） */
  nativeOnly?: boolean
}

const displayPulseId = computed(() => userStore.pulseId?.trim() || '—')
const displayNickname = computed(() => {
  const name = userStore.nickname || 'Pulse 用户'
  const characters = Array.from(name)
  return characters.length > 12 ? `${characters.slice(0, 12).join('')}...` : name
})
const displaySignature = computed(() => {
  const characters = Array.from(signature.value || '')
  return characters.length > 16 ? `${characters.slice(0, 16).join('')}...` : signature.value
})
const idPressed = ref(false)
const idCopied = ref(false)
let copyFeedbackTimer: ReturnType<typeof setTimeout> | undefined

let idPressTimer: ReturnType<typeof setTimeout> | undefined
let idPressOrigin: { x: number; y: number } | undefined
function cancelIdPress() {
  clearTimeout(idPressTimer)
  idPressTimer = undefined
  idPressOrigin = undefined
  idPressed.value = false
}
function beginIdPress(event: PointerEvent) {
  cancelIdPress()
  if (event.button !== 0) return
  idPressed.value = true
  idPressOrigin = { x: event.clientX, y: event.clientY }
  idPressTimer = setTimeout(() => {
    cancelIdPress()
    void copyPulseId()
  }, 500)
}
function moveIdPress(event: PointerEvent) {
  if (idPressOrigin && Math.hypot(event.clientX - idPressOrigin.x, event.clientY - idPressOrigin.y) > 8) cancelIdPress()
}
onBeforeUnmount(cancelIdPress)
onDeactivated(cancelIdPress)
function clearCopyFeedback() {
  clearTimeout(copyFeedbackTimer)
  idCopied.value = false
}
onBeforeUnmount(clearCopyFeedback)
onDeactivated(clearCopyFeedback)

const qrPayload = computed(() =>
  displayPulseId.value !== '—' ? userQrPayload(displayPulseId.value) : '',
)

const settingGroups: { items: SettingItem[] }[] = [
  {
    items: [
      { icon: 'groups_3', label: '我的圈子', action: () => router.push('/communities') },
      { icon: 'account_balance_wallet', label: '我的钱包', action: () => router.push('/wallet') },
      { icon: 'bookmark', label: '我的收藏', action: () => router.push('/favorites') },
      { icon: 'photo', label: '朋友圈', action: () => router.push('/me/moments') },
    ],
  },
  {
    items: [
      { icon: 'tune', label: '通用', action: () => router.push('/settings/general') },
      { icon: 'info', label: '关于 Pulse', action: () => router.push('/about') },
    ],
  },
]

function visibleItems(group: { items: SettingItem[] }): SettingItem[] {
  return group.items.filter((item) =>
    (isNativeApp || !item.nativeOnly) && (isNativeApp || item.icon !== 'storage'),
  )
}

onMounted(() => {
  void loadProfile()
  bindMePageScroll()
  if (!hasRememberedMeScroll()) restoreMeEntry()
})

onActivated(() => {
  bindMePageScroll()
  restoreMeScroll()
})

onDeactivated(() => {
  rememberMeScroll()
  unbindMePageScroll()
})

onBeforeUnmount(() => {
  rememberMeScroll()
  unbindMePageScroll()
})

onBeforeRouteLeave(() => {
  const scroller = meScrollElement()
  rememberMeScroll(scroller?.scrollTop)
})

async function loadProfile() {
  try {
    const p = await fetchUserProfile()
    userStore.setUserInfo({
      userId: p.userId,
      pulseId: p.pulseId,
      nickname: p.nickname,
      avatar: p.avatarUrl,
      region: p.region || '',
      signature: p.signature || '',
    })
  } catch {
    // ignore
  }
}

async function copyPulseId() {
  const value = displayPulseId.value
  if (!value || value === '—') return
  try {
    if (isNativeApp) {
      await nativeClipboard.writeText(value)
    } else if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value)
    } else {
      throw new Error('clipboard-unavailable')
    }
    clearCopyFeedback()
    idCopied.value = true
    copyFeedbackTimer = setTimeout(() => { idCopied.value = false }, 1200)
    showToast('PulseID 已复制')
  } catch {
    showToast('当前环境不支持复制，请手动记录')
  }
}

async function onPullRefresh() {
  refreshing.value = true
  try {
    await loadProfile()
  } finally {
    refreshing.value = false
  }
}

function previewAvatar(event: MouseEvent) {
  const image = (event.currentTarget as HTMLButtonElement).querySelector('img')
  const source = image?.currentSrc || image?.src
  if (source) showImagePreview({ images: [source], showIndex: false, closeable: true })
}

function goEditProfile() {
  rememberMeEntry('profile')
  router.push('/profile/edit')
}

function goSwitchAccount() {
  router.push('/account/switch')
}

async function handleLogout() {
  try {
    await showConfirmDialog({
      title: '退出登录',
      message: '确定要退出当前账号吗？',
      confirmButtonText: '退出',
      confirmButtonColor: '#ee0a24',
    })
    userStore.logout()
    await router.replace('/login')
  } catch {
    // User cancelled.
  }
}
</script>

<template>
  <div ref="mePageRef" class="me-page">
    <header class="pulse-page-nav page-header tab-home-header home-tab-header">
      <h1 class="page-title">我的</h1>
    </header>

    <main class="main-content">
      <van-pull-refresh
        v-model="refreshing"
        class="list-pull"
        pulling-text="下拉刷新"
        loosing-text="释放刷新"
        loading-text="刷新中..."
        @refresh="onPullRefresh"
      >
      <div class="profile-card" data-me-entry="profile">
        <button type="button" class="profile-avatar-button" aria-label="查看头像" :disabled="!userStore.avatar" @click="previewAvatar">
          <UserAvatar
            :src="userStore.avatar"
            :user-id="userStore.userId"
            :name="userStore.nickname || '用'"
            :size="64"
            class="profile-avatar"
          />
        </button>
        <div class="profile-info">
          <div class="profile-name">{{ displayNickname }}</div>
          <div class="profile-id-row">
            <div class="profile-id" :class="{ 'is-pressed': idPressed, 'is-copied': idCopied }"
              role="button" tabindex="0" aria-label="长按复制 PulseID"
              @pointerdown.stop="beginIdPress" @pointermove="moveIdPress"
              @pointerup="cancelIdPress" @pointercancel="cancelIdPress" @pointerleave="cancelIdPress"
              @contextmenu.prevent @click.stop
              @keydown.enter.prevent.stop="copyPulseId" @keydown.space.prevent.stop="copyPulseId"
            >PulseID: {{ displayPulseId }}</div>
          </div>
          <div class="profile-meta" :class="{ 'is-placeholder': !region }" :aria-hidden="!region">
            {{ region }}
          </div>
          <div class="profile-signature" :class="{ 'is-placeholder': !signature }" :aria-hidden="!signature">
            {{ displaySignature }}
          </div>
        </div>
        <div class="profile-actions">
          <button
            v-if="qrPayload"
            type="button"
            class="profile-action"
            aria-label="展示我的二维码"
            title="我的二维码"
            @click.stop="previewVisible = true"
          >
            <AppIcon class="material-symbols-outlined" aria-hidden="true" name="qr_code_2" />
          </button>
          <button type="button" class="profile-action" aria-label="编辑资料" @click.stop="goEditProfile">
            <AppIcon class="material-symbols-outlined" aria-hidden="true" name="edit" />
          </button>
        </div>
      </div>

      <div class="groups">
        <section v-for="(group, gi) in settingGroups" :key="gi" class="setting-group">
          <div
            v-for="(item, ii) in visibleItems(group)"
            :key="item.label"
            class="setting-item"
            :class="{ 'has-divider': ii < visibleItems(group).length - 1 }"
            :data-me-entry="settingEntryKey(item)"
            role="button"
            tabindex="0"
            @click="openSettingItem(item)"
            @keydown.enter.prevent="openSettingItem(item)"
          >
            <div class="item-left">
              <span class="item-icon" :data-icon="item.icon">
                <AppIcon :name="item.icon" />
              </span>
              <div class="item-text">
                <span class="item-label">{{ item.label }}</span>
                <span v-if="item.sub && item.icon !== 'storage' && item.icon !== 'help'" class="item-sub">{{ item.sub }}</span>
              </div>
            </div>
            <div class="item-right">
              <span v-if="item.extra" class="item-extra">{{ item.extra }}</span>
              <AppIcon name="chevronRight" :size="16" />
            </div>
          </div>
        </section>
      </div>

      <section class="account-actions" aria-label="账号操作">
        <button type="button" class="account-action" @click="goSwitchAccount">
          <span class="account-action-left">
            <AppIcon class="material-symbols-outlined" aria-hidden="true" name="switch_account" />
            <span>切换账号</span>
          </span>
          <AppIcon name="chevronRight" :size="16" />
        </button>
        <button type="button" class="account-action logout-action" @click="handleLogout">
          <span class="account-action-left">
            <AppIcon name="logout" :size="20" />
            <span>退出登录</span>
          </span>
          <AppIcon name="chevronRight" :size="16" />
        </button>
      </section>

      <p class="brand-footer">Pulse Communications</p>
      </van-pull-refresh>
    </main>

    <QrPreviewModal
      :show="previewVisible"
      :payload="qrPayload"
      title="我的二维码"
      :poster-identity="{userId:userStore.userId,nickname:userStore.nickname,pulseId:displayPulseId,avatar:userStore.avatar}"
      :filename="`pulse-${displayPulseId}.png`"
      @close="previewVisible = false"
    />
  </div>
</template>

<style scoped>
.me-page {
  /* Keep the scroll owner stable while the route frame animates/caches. */
  height: 100%;
  min-height: 0;
  overflow-x: hidden;
  overflow-y: auto;
  overscroll-behavior-y: contain;
  -webkit-overflow-scrolling: touch;
  background: var(--pulse-page-bg, var(--pulse-bg));
}

.page-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px;
  padding-top: var(--pulse-header-pad-top);
}

.page-title {
  margin: 0;
  text-align: left;
  font-size: calc(var(--pulse-content-font-size, 15px) + 3px);
  font-weight: 600;
  color: var(--pulse-text);
}

.main-content {
  padding: 8px 16px 24px;
}

.profile-card {
  position: relative;
  display: grid;
  grid-template-columns: 64px minmax(0, 1fr) 44px;
  align-items: center;
  column-gap: 8px;
  height: auto;
  min-height: 148px;
  padding: 18px 20px;
  box-sizing: border-box;
  margin-top: 0;
  margin-bottom: 8px;
  background: var(--pulse-surface-container);
  border: 1px solid var(--pulse-border);
  border-radius: 20px;
  overflow: hidden;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.08);
  cursor: pointer;
  transition: background 0.2s;
}

.profile-card:active {
  background: var(--pulse-surface-high);
}

.profile-actions {
  grid-column: 3;
  grid-row: 1;
  display: flex;
  flex-direction: column;
  flex-shrink: 0;
  gap: 4px;
}

.profile-action {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  padding: 0;
  border: 1px solid var(--pulse-border);
  border-radius: 12px;
  color: var(--pulse-text);
  background: var(--pulse-surface-container);
}

.profile-action:active {
  background: var(--pulse-pressed);
}

.profile-action .material-symbols-outlined {
  font-size: 20px;
}

.profile-avatar-button {
  flex: none;
  display: block;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: transparent;
}

.profile-avatar {
  width: 100%;
  height: 100%;
  border-radius: 50%;
  object-fit: cover;
  display: block;
}

.profile-avatar.initials {
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: calc(var(--pulse-content-font-size, 15px) + 5px);
  font-weight: 700;
  color: var(--pulse-primary);
  background: var(--pulse-surface-highest);
}

.profile-info {
  flex: 1;
  min-width: 0;
  height: auto;
  overflow: visible;
}

.profile-name {
  min-height: 22px;
  line-height: calc(22px * var(--pulse-font-scale, 1));
  font-size: calc(var(--pulse-content-font-size, 15px) + 3px);
  font-weight: 600;
  color: var(--pulse-text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.profile-id {
  flex: 1;
  min-width: 0;
  font-size: var(--pulse-font-small);
  font-weight: 500;
  color: var(--pulse-text-secondary);
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.04em;
  white-space: nowrap;
  overflow-x: auto;
  scrollbar-width: none;
  user-select: none;
  -webkit-touch-callout: none;
  touch-action: pan-x pan-y;
  border-radius: 5px;
  cursor: pointer;
  transition: background-color .15s, color .15s, box-shadow .15s;
}

.profile-id.is-pressed,
.profile-id:active,
.profile-id:focus-visible,
.profile-id.is-copied {
  color: var(--pulse-primary);
  background: var(--pulse-primary-soft, #dcefff);
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--pulse-primary) 35%, transparent);
}

.profile-id::-webkit-scrollbar { display: none; }

.profile-id-row {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  min-height: 20px;
  height: auto;
  margin-top: 4px;
}

.profile-meta {
  flex-shrink: 0;
  height: 18px;
  line-height: calc(18px * var(--pulse-font-scale, 1));
  margin-top: 6px;
  font-size: var(--pulse-font-small);
  color: var(--pulse-text-secondary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.profile-signature {
  flex-shrink: 0;
  min-height: 18px;
  line-height: calc(18px * var(--pulse-font-scale, 1));
  margin-top: 4px;
  font-size: var(--pulse-font-small);
  color: var(--pulse-outline);
  white-space: normal;
  overflow-wrap: anywhere;
  overflow: hidden;
}

.profile-meta.is-placeholder,
.profile-signature.is-placeholder {
  display: none;
}


.groups {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 16px;
}

.setting-group {
  background: var(--pulse-surface-container);
  border: 1px solid var(--pulse-border);
  border-radius: var(--pulse-radius-lg, 16px);
  overflow: hidden;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.08);
}

.setting-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px 24px;
  cursor: pointer;
  transition: background 0.2s, transform 0.1s;
}

.setting-item:active {
  background: var(--pulse-pressed);
  transform: scale(0.98);
}

.setting-item.has-divider {
  border-bottom: 0.5px solid var(--pulse-divider);
}

.item-left {
  display: flex;
  align-items: center;
  gap: 16px;
}

.item-icon {
  color: var(--pulse-primary);
  display: flex;
}

.item-text {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.item-label {
  font-size: calc(var(--pulse-content-font-size, 15px) + 1px);
  line-height: 1.35;
  color: var(--pulse-text);
}

.item-sub {
  color: var(--pulse-text-secondary);
  font-size: var(--pulse-font-caption);
  line-height: 1.35;
}

.item-right {
  display: flex;
  align-items: center;
  gap: 4px;
  color: var(--pulse-text-secondary);
}

.item-extra {
  font-size: var(--pulse-font-small);
  font-weight: 500;
}

.account-actions {
  margin-top: 32px;
  overflow: hidden;
  border: 1px solid var(--pulse-border);
  border-radius: var(--pulse-radius-lg, 16px);
  background: var(--pulse-surface-container);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.08);
}

.account-action {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  padding: 16px 24px;
  border: 0;
  background: transparent;
  color: var(--pulse-text);
  font: inherit;
  font-size: calc(var(--pulse-content-font-size, 15px) + 1px);
  text-align: left;
  cursor: pointer;
}

.account-action + .account-action {
  border-top: 0.5px solid var(--pulse-divider);
}

.account-action:active {
  background: var(--pulse-pressed);
}

.account-action-left {
  display: flex;
  align-items: center;
  gap: 16px;
}

.account-action-left > .material-symbols-outlined {
  font-size: 20px;
}

.account-action-left > :first-child {
  color: var(--pulse-primary);
}

.logout-action .account-action-left > :first-child {
  color: var(--pulse-error);
}

.brand-footer {
  margin: 32px 0 0;
  text-align: center;
  font-size: var(--pulse-font-caption);
  font-weight: 600;
  letter-spacing: 0.15em;
  text-transform: uppercase;
  color: var(--pulse-outline);
  opacity: 0.4;
}
</style>
