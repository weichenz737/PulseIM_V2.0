<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { smartBack } from '@/utils/navBack'
import { showConfirmDialog, showToast } from 'vant'
import UserAvatar from '@/components/UserAvatar.vue'
import { localConversationMetadata } from '@/localMessages/repository'
import {
  fetchGroupDetail,
  updateConversationSettings,
  fetchBurnSetting,
  updateBurnSetting,
  fetchAutoDeleteSetting,
  updateAutoDeleteSetting,
  deletePrivateConversation,
  clearGroupHistory,
  type ConversationItem,
} from '@/api/conversation'

defineOptions({ name: 'ChatSettingsView' })

const route = useRoute()
const router = useRouter()
const conversationId = computed(() => route.params.id as string)
const title = computed(() => (route.query.title as string) || '聊天设置')
const queryPeerUserId = computed(() => (route.query.peerUserId as string) || '')
const queryAvatar = computed(() => (route.query.avatar as string) || '')

const loading = ref(true)
const item = ref<ConversationItem | null>(null)
const pinned = ref(false)
const muted = ref(false)
const burnEnabled = ref(false)
const BURN_SECONDS_OPTIONS = [5, 15, 30] as const
const burnSeconds = ref(15)
const burnSaving = ref(false)
const showBurnSheet = ref(false)
const burnOptions = BURN_SECONDS_OPTIONS.map((seconds) => ({ name: `${seconds}秒`, seconds }))
const hasLegacyBurnSeconds = computed(() =>
  burnEnabled.value && !BURN_SECONDS_OPTIONS.some((seconds) => seconds === burnSeconds.value),
)
const showDeleteSheet = ref(false)
const autoDeleteEnabled = ref(false)
const autoDeleteSeconds = ref(86400)
const autoDeleteSaving = ref(false)
const showAutoDeleteSheet = ref(false)
const groupOwner = ref(false)

const autoDeleteOptions = [
  { name: '1天', seconds: 86400 },
  { name: '7天', seconds: 604800 },
  { name: '一个月', seconds: 2592000 },
  { name: '自定义（更多时间选项）', seconds: 0 },
]
const moreAutoDeleteOptions = [
  { name: '3天', seconds: 259200 }, { name: '14天', seconds: 1209600 },
  { name: '3个月', seconds: 7776000 }, { name: '6个月', seconds: 15552000 },
  { name: '一年', seconds: 31536000 },
]
const showMoreAutoDeleteSheet = ref(false)

function notifyConversationChanged(patch: Record<string, unknown>) {
  window.dispatchEvent(new CustomEvent('pulse:conversation-settings-updated', {
    detail: { id: conversationId.value, ...patch },
  }))
}
const autoDeleteLabel = computed(() => {
  const hit = [...autoDeleteOptions, ...moreAutoDeleteOptions].find(x => x.seconds === autoDeleteSeconds.value)
  return hit?.name || `${Math.round(autoDeleteSeconds.value / 86400)}天`
})

const burnTimeLabel = computed(() => {
  const seconds = burnSeconds.value
  if (seconds <= 0) return '阅读后立即销毁'
  if (seconds < 60) return `阅读后${seconds}秒`
  const minutes = Math.floor(seconds / 60)
  const remainder = seconds % 60
  return remainder ? `阅读后${minutes}分${remainder}秒` : `阅读后${minutes}分钟`
})

const displayName = computed(() => item.value?.name || title.value)
const displayAvatar = computed(() => item.value?.avatar || queryAvatar.value || '')
const peerUserId = computed(() => item.value?.peerUserId || queryPeerUserId.value || '')
const isGroup = computed(() => item.value?.type === 'group' || route.query.type === 'group')
const isFileTransferAssistant = computed(() =>
  !isGroup.value && (
    route.query.fileTransferAssistant === '1' ||
    !!item.value?.fileTransferAssistant ||
    displayName.value === '文件传输助手'
  ),
)

onMounted(async () => {
  try {
    const found = await localConversationMetadata(conversationId.value)
    if (found) {
      item.value = found
      pinned.value = !!found.pinned
      muted.value = !!found.mute
    } else {
      pinned.value = route.query.pinned === 'true'
      muted.value = route.query.mute === 'true'
    }
    if (!isGroup.value && !isFileTransferAssistant.value) {
      await Promise.all([
        (async () => {
          try {
            const setting = await fetchBurnSetting(conversationId.value)
            burnEnabled.value = !!setting.enabled
            burnSeconds.value = Math.min(300, Math.max(0, Number(setting.ttlSeconds) || 0))
          } catch {
            // Keep the safe default when an older server has no setting yet.
          }
        })(),
        (async () => {
          try {
            const setting = await fetchAutoDeleteSetting(conversationId.value)
            autoDeleteEnabled.value = !!setting.enabled
            autoDeleteSeconds.value = Number(setting.ttlSeconds) || 86400
          } catch { /* older server */ }
        })(),
      ])
    } else if (isGroup.value) {
      try {
        const detail = await fetchGroupDetail(conversationId.value)
        groupOwner.value = !!detail.owner
      } catch {
        // If group role lookup fails, keep the safe member behavior: self only.
        groupOwner.value = false
      }
    }
  } catch {
    pinned.value = route.query.pinned === 'true'
    muted.value = route.query.mute === 'true'
  } finally {
    loading.value = false
  }
})

function goBack() {
  smartBack(router)
}

function openPeerProfile() {
  if (isGroup.value) {
    showToast('请从群聊进入群资料')
    return
  }
  if (!peerUserId.value) {
    showToast('无法打开资料')
    return
  }
  router.push(`/contacts/${peerUserId.value}`)
}

function openSearchHistory() {
  router.push({
    path: `/chat/${conversationId.value}/search`,
    query: {
      title: displayName.value,
      type: item.value?.type || (route.query.type as string) || 'personal',
      peerUserId: peerUserId.value,
      avatar: displayAvatar.value,
    },
  })
}

async function onPinnedChange() {
  try {
    await updateConversationSettings(conversationId.value, { pinned: pinned.value })
    notifyConversationChanged({ pinned: pinned.value })
    showToast(pinned.value ? '已置顶' : '已取消置顶')
  } catch (e) {
    pinned.value = !pinned.value
    showToast(e instanceof Error ? e.message : '设置失败')
  }
}

async function onMuteChange() {
  try {
    await updateConversationSettings(conversationId.value, { mute: muted.value })
    notifyConversationChanged({ mute: muted.value })
    showToast(muted.value ? '已开启免打扰' : '已关闭免打扰')
  } catch (e) {
    muted.value = !muted.value
    showToast(e instanceof Error ? e.message : '设置失败')
  }
}

function openImportantMessageSettings() {
  if (!isGroup.value) return
  router.push(`/chat/${conversationId.value}/important-messages`)
}

function onRemove() {
  if (isFileTransferAssistant.value) {
    void deleteFileTransferAssistant()
    return
  }
  if (isGroup.value && !groupOwner.value) {
    void onDeleteScopeSelect({ name: '单向清除' })
    return
  }
  showDeleteSheet.value = true
}

async function deleteFileTransferAssistant() {
  try {
    await showConfirmDialog({
      title: '确认删除聊天？',
      message: '文件传输助手的聊天记录将从你的账号中删除。',
      confirmButtonText: '确认删除',
      confirmButtonColor: '#ee0a24',
      cancelButtonText: '取消',
    })
    await deletePrivateConversation(conversationId.value, 'self')
    notifyConversationChanged({ removed: true })
    showToast('已删除聊天')
    router.replace('/app/messages')
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e || '')
    if (/cancel/i.test(message)) return
    showToast(message || '删除失败')
  }
}

async function saveBurnSetting(nextEnabled: boolean, nextSeconds = burnSeconds.value) {
  if (burnSaving.value) return
  const oldEnabled = burnEnabled.value
  const oldSeconds = burnSeconds.value
  burnEnabled.value = nextEnabled
  burnSeconds.value = nextSeconds
  burnSaving.value = true
  try {
    await updateBurnSetting(conversationId.value, {
      enabled: nextEnabled,
      ttlSeconds: nextSeconds,
    })
    window.dispatchEvent(new CustomEvent('pulse:burn-setting-updated', {
      detail: {
        conversationId: conversationId.value,
        enabled: nextEnabled,
        burnSeconds: nextSeconds,
      },
    }))
    showToast(nextEnabled ? `已开启阅后即焚，新发送的消息将在对方阅读后${nextSeconds}秒销毁` : '已关闭阅后即焚')
  } catch (e) {
    burnEnabled.value = oldEnabled
    burnSeconds.value = oldSeconds
    showToast(e instanceof Error ? e.message : '阅后即焚设置失败')
  } finally {
    burnSaving.value = false
  }
}

function onBurnToggle() {
  if (burnEnabled.value) void saveBurnSetting(false)
  else showBurnSheet.value = true
}

function chooseBurnTime(action: { seconds?: number }) {
  showBurnSheet.value = false
  if (action.seconds && (!burnEnabled.value || burnSeconds.value !== action.seconds)) {
    void saveBurnSetting(true, action.seconds)
  }
}

async function saveAutoDelete(enabled: boolean, seconds = autoDeleteSeconds.value) {
  if (autoDeleteSaving.value) return
  const oldEnabled = autoDeleteEnabled.value
  const oldSeconds = autoDeleteSeconds.value
  autoDeleteEnabled.value = enabled
  autoDeleteSeconds.value = seconds
  autoDeleteSaving.value = true
  try {
    await updateAutoDeleteSetting(conversationId.value, { enabled, ttlSeconds: seconds })
    window.dispatchEvent(new CustomEvent('pulse:auto-delete-setting-updated', {
      detail: { conversationId: conversationId.value },
    }))
    showToast(enabled ? `已开启自动删除记录，双方发送的新消息，都会在${autoDeleteLabel.value}后从双方的聊天记录中删除` : '已关闭自动删除记录')
  } catch (e) {
    autoDeleteEnabled.value = oldEnabled; autoDeleteSeconds.value = oldSeconds
    showToast(e instanceof Error ? e.message : '自动删除设置失败')
  } finally { autoDeleteSaving.value = false }
}

function chooseAutoDelete(action: { name?: string; seconds?: number }) {
  showAutoDeleteSheet.value = false
  if (!action.seconds) { showMoreAutoDeleteSheet.value = true; return }
  void saveAutoDelete(true, action.seconds)
}

function chooseMoreAutoDelete(action: { seconds?: number }) {
  showMoreAutoDeleteSheet.value = false
  if (action.seconds) void saveAutoDelete(true, action.seconds)
}

function onAutoDeleteToggle() {
  if (autoDeleteEnabled.value) void saveAutoDelete(false)
  else showAutoDeleteSheet.value = true
}

async function onDeleteScopeSelect(action: { name?: string }) {
  showDeleteSheet.value = false
  const both = action.name === '双向删除' || action.name === '双向清除'
  const scope = both ? 'both' : 'self'
  try {
    await showConfirmDialog({
      title: scope === 'both' ? (isGroup.value ? '确认双向清除？' : '确认双向删除？') : (isGroup.value ? '确认清除聊天记录？' : '确认单向删除？'),
      message:
        scope === 'both'
          ? (isGroup.value ? '所有群成员当前可见的聊天记录都将被清除，此操作无法撤销。' : '双方的聊天记录都将被删除，此操作无法撤销。')
          : (isGroup.value ? '聊天记录将仅从你的账号中清除，其他成员仍可查看。' : '聊天记录将仅从你的账号中删除，此操作无法撤销。'),
      confirmButtonText: isGroup.value ? '确认清除' : '确认删除',
      confirmButtonColor: '#ee0a24',
    })
    if (isGroup.value) await clearGroupHistory(conversationId.value, scope)
    else await deletePrivateConversation(conversationId.value, scope)
    notifyConversationChanged({ removed: true })
    showToast(isGroup.value
      ? (scope === 'both' ? '已双向清除群聊记录' : '已单向清除群聊记录')
      : (scope === 'both' ? '已双向删除聊天' : '已单向删除聊天'))
    router.replace('/app/messages')
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e || '')
    if (/cancel/i.test(message)) return
    showToast(message || '删除失败')
  }
}
</script>

<template>
  <div class="settings-page">
    <header class="pulse-page-nav page-header">
      <button type="button" class="icon-btn" @click="goBack" aria-label="返回">
        <IconBack />
      </button>
      <h1 class="page-title">聊天设置</h1>
      <span class="spacer" />
    </header>

    <div v-if="loading" class="loading-state">加载中...</div>

    <template v-else>
      <section v-if="!isFileTransferAssistant" class="card hero">
        <button type="button" class="hero-user" @click="openPeerProfile">
          <UserAvatar
            :src="displayAvatar"
            :name="displayName"
            :initial-name="item?.avatarName || displayName"
            :user-id="isGroup ? conversationId : peerUserId"
            :kind="isGroup ? 'group' : 'user'"
            :size="56"
            class="hero-avatar"
          />
          <div class="hero-text">
            <div class="hero-name">{{ displayName }}</div>
            <div class="hero-sub">{{ isGroup ? '群聊' : '查看好友资料' }}</div>
          </div>
          <AppIcon name="chevron_right" v-if="!isGroup" class="hero-chevron" />
        </button>
      </section>

      <section class="card">
        <button type="button" class="menu-row" @click="openSearchHistory">
          <span class="menu-label">查找聊天记录</span>
          <AppIcon name="chevron_right" class="chevron" />
        </button>
        <div class="menu-row">
          <span class="menu-label">置顶聊天</span>
          <label class="switch">
            <input v-model="pinned" type="checkbox" @change="onPinnedChange" />
            <span class="slider" />
          </label>
        </div>
        <div v-if="!isFileTransferAssistant" class="menu-row">
          <span class="menu-label">消息免打扰</span>
          <label class="switch">
            <input v-model="muted" type="checkbox" @change="onMuteChange" />
            <span class="slider" />
          </label>
        </div>
        <button v-if="isGroup" type="button" class="menu-row" @click="openImportantMessageSettings">
          <span class="menu-label">重要消息仍然通知</span>
          <AppIcon name="chevron_right" class="chevron" />
        </button>
      </section>

      <section v-if="!isGroup && !isFileTransferAssistant" class="card">
        <div class="menu-row">
          <div class="burn-heading">
            <span class="menu-label">阅后即焚</span>
            <span class="burn-current">{{ burnEnabled ? burnTimeLabel : '已关闭' }}</span>
          </div>
          <button
            type="button"
            class="switch switch-button"
            :class="{ active: burnEnabled }"
            :aria-pressed="burnEnabled"
            :disabled="burnSaving"
            @click.stop="onBurnToggle"
          >
            <span class="slider" />
          </button>
        </div>
        <button v-if="burnEnabled" type="button" class="menu-row" :disabled="burnSaving" @click="showBurnSheet = true">
          <span class="menu-label">销毁时间</span>
          <span class="menu-value">{{ burnTimeLabel }}</span>
          <AppIcon name="chevron_right" class="chevron" />
        </button>
        <small v-if="hasLegacyBurnSeconds" class="burn-legacy">当前为旧设置，请选择 5、15 或 30 秒</small>
      </section>

      <section v-if="!isGroup && !isFileTransferAssistant" class="card">
        <div class="menu-row">
          <div class="burn-heading">
            <span class="menu-label">自动删除记录</span>
            <span class="burn-current">{{ autoDeleteEnabled ? autoDeleteLabel : '已关闭' }}</span>
          </div>
          <button
            type="button"
            class="switch switch-button"
            :class="{ active: autoDeleteEnabled }"
            :aria-pressed="autoDeleteEnabled"
            :disabled="autoDeleteSaving"
            @click.stop="onAutoDeleteToggle"
          >
            <span class="slider" />
          </button>
        </div>
        <button v-if="autoDeleteEnabled" type="button" class="menu-row" :disabled="autoDeleteSaving" @click="showAutoDeleteSheet = true">
          <span class="menu-label">删除时间</span>
          <span class="menu-value">{{ autoDeleteLabel }}</span>
          <AppIcon name="chevron_right" class="chevron" />
        </button>
      </section>

      <section v-if="!isFileTransferAssistant" class="card">
        <button type="button" class="menu-row danger" @click="onRemove">
          <span class="menu-label">删除聊天</span>
        </button>
      </section>

      <section v-else class="card">
        <button type="button" class="menu-row danger" @click="onRemove">
          <span class="menu-label">删除聊天</span>
        </button>
      </section>
    </template>
    <van-action-sheet
      v-if="!isFileTransferAssistant"
      v-model:show="showDeleteSheet"
      :title="isGroup ? '清除聊天记录' : '删除聊天'"
      :actions="isGroup
        ? [
          { name: '单向清除', subname: '仅从我的账号清除群聊记录' },
          { name: '双向清除', subname: '同时清除所有成员可见记录', color: '#ee0a24' },
        ]
        : [
          { name: '单向删除', subname: '仅从我的账号删除聊天记录' },
          { name: '双向删除', subname: '同时删除我和对方的聊天记录', color: '#ee0a24' },
        ]"
      cancel-text="取消"
      close-on-click-action
      @select="onDeleteScopeSelect"
    />
    <van-action-sheet v-if="!isFileTransferAssistant" v-model:show="showAutoDeleteSheet" title="自动删除时间"
      :actions="autoDeleteOptions" cancel-text="取消" @select="chooseAutoDelete" />
    <van-action-sheet v-if="!isFileTransferAssistant" v-model:show="showBurnSheet" title="阅后即焚时间"
      :actions="burnOptions" cancel-text="取消" @select="chooseBurnTime" />
    <van-action-sheet v-if="!isFileTransferAssistant" v-model:show="showMoreAutoDeleteSheet" title="更多时间选项"
      :actions="moreAutoDeleteOptions" cancel-text="取消" @select="chooseMoreAutoDelete" />
  </div>
</template>

<style scoped>
.settings-page {
  min-height: 100%;
  background: var(--pulse-page-bg, var(--pulse-bg));
  color: var(--pulse-text);
  padding-bottom: 48px;
}

.page-header {
  position: sticky;
  top: 0;
  z-index: 20;
  display: flex;
  align-items: center;
  height: 56px;
  padding: 0 12px;
  padding-top: var(--pulse-header-pad-top);
  background: var(--pulse-page-bg, var(--pulse-bg));
}

.icon-btn {
  border: none;
  background: transparent;
  color: var(--pulse-primary);
  width: 40px;
  height: 40px;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.page-title {
  flex: 1;
  margin: 0;
  text-align: center;
  font-size: var(--pulse-font-title);
  font-weight: 600;
  color: var(--pulse-primary);
}

.spacer {
  width: 40px;
}

.card {
  margin: 16px;
  background: var(--pulse-surface-container);
  border-radius: 12px;
  overflow: hidden;
}

.hero {
  padding: 0;
}

.hero-user {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 16px;
  border: none;
  background: transparent;
  color: inherit;
  text-align: left;
  cursor: pointer;
}

.hero-avatar {
  width: 56px;
  height: 56px;
  border-radius: 50%;
  object-fit: cover;
  flex-shrink: 0;
  background: var(--pulse-surface-highest);
}

.hero-avatar.initials {
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 22px;
  font-weight: 700;
  color: var(--pulse-primary);
}

.hero-text {
  flex: 1;
  min-width: 0;
}

.hero-name {
  font-size: var(--pulse-font-title);
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.hero-sub {
  margin-top: 4px;
  font-size: var(--pulse-font-small);
  color: var(--pulse-text-secondary);
}

.hero-chevron {
  color: var(--pulse-outline);
  font-size: var(--pulse-font-heading);
  flex-shrink: 0;
}

.menu-row {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 16px;
  border: none;
  border-bottom: 1px solid rgba(255, 255, 255, 0.05);
  background: transparent;
  color: inherit;
  text-align: left;
  cursor: pointer;
}

.menu-row:last-child {
  border-bottom: none;
}

.menu-row.danger .menu-label {
  color: var(--pulse-error);
}

.menu-label {
  font-size: var(--pulse-font-body);
}

.burn-heading {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.burn-current {
  color: var(--pulse-text-secondary);
  font-size: var(--pulse-font-caption);
}

.burn-legacy {
  display: block;
  padding: 0 16px 12px;
  color: var(--pulse-text-secondary);
  font-size: var(--pulse-font-caption);
}

.chevron {
  color: var(--pulse-outline);
  font-size: var(--pulse-font-heading);
}

.switch {
  position: relative;
  width: 46px;
  height: 26px;
  flex-shrink: 0;
}

.switch-button {
  padding: 0;
  border: 0;
  background: transparent;
}

.switch input {
  opacity: 0;
  width: 0;
  height: 0;
}

.slider {
  position: absolute;
  inset: 0;
  border-radius: 999px;
  background: var(--pulse-outline-variant, #c8d5e3);
  transition: 0.2s;
  cursor: pointer;
}

.slider::before {
  content: '';
  position: absolute;
  width: 20px;
  height: 20px;
  left: 3px;
  top: 3px;
  border-radius: 50%;
  background: #fff;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.25);
  transition: 0.2s;
}

.switch input:checked + .slider {
  background: var(--pulse-primary-container);
}

.switch.active .slider {
  background: var(--pulse-primary-container);
}

.switch input:checked + .slider::before {
  transform: translateX(20px);
}

.switch.active .slider::before {
  transform: translateX(20px);
}

.loading-state {
  text-align: center;
  padding: 48px 16px;
  color: var(--pulse-text-secondary);
}
</style>
