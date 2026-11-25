<script setup lang="ts">
defineOptions({ name: 'AddFriendView' })
import { ref, computed } from 'vue'
import { useRouter } from 'vue-router'
import { showToast } from 'vant'
import { searchUserByPhone, type UserSearchResult } from '@/api/contact'
import { useUserStore } from '@/stores/user'
import { smartBack } from '@/utils/navBack'
import { userQrPayload } from '@/utils/qrcode'
import QrPreviewModal from '@/components/QrPreviewModal.vue'
import UserAvatar from '@/components/UserAvatar.vue'

const router = useRouter()
const userStore = useUserStore()
const phone = ref('')
const searching = ref(false)
const result = ref<UserSearchResult | null>(null)
const qrPreviewVisible = ref(false)
const searchedValue = ref('')
const resultIdentifier = computed(() => {
  const value = result.value?.phone || searchedValue.value
  return /^1\d{10}$/.test(value) ? value.slice(0, 3) + '****' + value.slice(-4) : `PulseID: ${value}`
})

const myId = computed(() => {
  if (userStore.pulseId && /^\d{7}$/.test(userStore.pulseId)) return userStore.pulseId
  if (userStore.userId) {
    const n = Number(userStore.userId)
    if (Number.isFinite(n) && n > 0) return String(1_000_000 + n).padStart(7, '0').slice(-7)
  }
  return '—'
})

const qrPayload = computed(() =>
  myId.value !== '—' ? userQrPayload(myId.value) : '',
)

async function handleSearch() {
  if (searching.value) return
  const p = phone.value.trim()
  if (!p) {
    showToast('请输入手机号或 ID')
    return
  }
  const isPulseId = /^\d{7}$/.test(p)
  const isPhone = /^1\d{10}$/.test(p)
  if (!isPulseId && !isPhone && p.length < 11) {
    showToast('请输入有效手机号或 7 位 ID')
    return
  }
  searching.value = true
  result.value = null
  searchedValue.value = p
  try {
    result.value = await searchUserByPhone(p)
    if (!result.value) {
      showToast('未找到该用户，或对方关闭了搜索')
    }
  } catch (e) {
    showToast(e instanceof Error ? e.message : '搜索失败')
  } finally {
    searching.value = false
  }
}

function goBack() {
  smartBack(router)
}

function openProfile(userId: string) {
  const q = searchedValue.value
  const source = /^\d{7}$/.test(q) ? 'pulse_id' : 'phone'
  router.push({ path: `/contacts/${userId}`, query: { source } })
}

async function copyMyId() {
  if (!myId.value || myId.value === '—') return
  try {
    await navigator.clipboard.writeText(myId.value)
    showToast('PulseID 已复制')
  } catch {
    showToast('当前环境不支持复制，请手动记录')
  }
}
</script>

<template>
  <div class="add-friend-page">
    <header class="pulse-page-nav page-header glass-header">
      <div class="header-left">
        <button type="button" class="icon-btn" @click="goBack" aria-label="返回">
          <IconBack />
        </button>
        <h1 class="page-title">添加好友</h1>
      </div>
    </header>

    <main class="page-main">
      <section class="search-section">
        <div class="search-wrap">
          <AppIcon name="search" class="search-icon" />
          <input
            v-model="phone"
            type="tel"
            maxlength="11"
            placeholder="手机号 / ID"
            class="search-input"
            @keyup.enter="handleSearch"
          />
          <button v-if="phone" type="button" class="search-clear-btn" aria-label="清除搜索" @click="phone = ''">
            <AppIcon name="cancel"  />
          </button>
        </div>
        <div class="my-id-row">
          <span class="my-id-label">我的 PulseID:</span>
          <span class="my-id-value">{{ myId }}</span>
          <button type="button" class="copy-btn" @click="copyMyId">
            <AppIcon name="content_copy"  />
          </button>
        </div>
        <button
          type="button"
          class="search-btn"
          :disabled="searching"
          @click="handleSearch"
        >
          {{ searching ? '搜索中...' : '搜索' }}
        </button>
      </section>

      <h2 class="shortcut-heading">快捷添加</h2>
      <section class="shortcut-grid" aria-label="快捷添加好友">
        <button type="button" class="shortcut-card" @click="qrPreviewVisible = true">
            <div class="qr-icon-wrap">
              <AppIcon class="material-symbols-outlined filled" name="qr_code_2" />
            </div>
            <div>
              <h3 class="shortcut-title">我的二维码</h3>
              <p class="shortcut-sub">出示给对方扫一扫</p>
            </div>
        </button>
        <button type="button" class="shortcut-card scan-shortcut" @click="router.push('/scan')">
          <div class="scan-icon-wrap">
            <AppIcon name="center_focus_weak"  />
          </div>
          <div>
            <h3 class="shortcut-title">扫一扫</h3>
            <p class="shortcut-sub">扫描二维码名片</p>
          </div>
        </button>
      </section>

      <section v-if="result" class="result-section" aria-live="polite">
        <div class="result-heading"><h2>搜索结果</h2><span>找到 1 位用户</span></div>
        <div class="search-result">
          <div class="result-top">
            <UserAvatar :src="result.avatarUrl" :user-id="result.userId" :name="result.nickname" :size="57" class="result-avatar" />
            <div class="result-info">
              <div class="result-name">{{ result.nickname }}</div>
              <div class="result-phone">{{ resultIdentifier }}</div>
            </div>
            <span class="result-badge">已找到</span>
          </div>
          <button type="button" class="result-action" @click="openProfile(result.userId)">查看资料并添加<AppIcon name="chevronRight" :size="16" /></button>
        </div>
      </section>

      <section class="info-section">
        <p class="info-text">
          搜索手机号或 PulseID，也可以通过二维码添加好友。
        </p>
      </section>
    </main>

    <QrPreviewModal
      :show="qrPreviewVisible"
      :payload="qrPayload"
      title="我的二维码"
      :poster-identity="{ userId: userStore.userId, nickname: userStore.nickname, pulseId: myId, avatar: userStore.avatar }"
      :filename="`pulse-${myId}.png`"
      @close="qrPreviewVisible = false"
    />
  </div>
</template>

<style scoped>
.add-friend-page { min-height: 100%; position: relative; background: var(--pulse-page-bg); overflow-x: hidden; }
.page-header { position: sticky; top: 0; z-index: 20; display: flex; align-items: center; min-height: 56px; padding: var(--pulse-header-pad-top) 16px 12px; }
.header-left { display: flex; align-items: center; width: 100%; position: relative; }
.icon-btn { display: grid; place-items: center; width: 40px; height: 40px; padding: 0; border: 0; background: transparent; color: var(--pulse-primary); cursor: pointer; }
.page-title { position: absolute; left: 50%; transform: translateX(-50%); margin: 0; font-size: 18px; font-weight: 700; color: var(--pulse-primary); white-space: nowrap; }
.page-main { position: relative; padding: 22px 16px 40px; max-width: 520px; margin: 0 auto; }
.search-wrap { position: relative; }
.search-icon { position: absolute; top: 50%; left: 16px; transform: translateY(-50%); font-size: 22px; color: var(--pulse-text-secondary); pointer-events: none; }
.search-input { width: 100%; height: 52px; padding: 0 45px 0 49px; box-sizing: border-box; border: 1px solid var(--pulse-border); border-radius: 15px; background: var(--pulse-surface-high); color: var(--pulse-text); font: inherit; font-size: var(--pulse-font-body); outline: none; }
.search-input::placeholder { color: var(--pulse-outline); }
.search-input:focus { border-color: var(--pulse-primary); }
.search-clear-btn { position: absolute; top: 50%; right: 12px; transform: translateY(-50%); display: grid; place-items: center; width: 28px; height: 28px; padding: 0; border: 0; background: transparent; color: var(--pulse-outline); }
.search-clear-btn .material-symbols-outlined { font-size: 17px; }
.my-id-row { display: flex; justify-content: center; align-items: center; gap: 5px; margin: 13px 0 14px; font-size: var(--pulse-font-small); color: var(--pulse-text-secondary); }
.my-id-value { color: var(--pulse-primary); font-weight: 700; }
.copy-btn { display: grid; place-items: center; padding: 2px; border: 0; background: transparent; color: var(--pulse-primary); cursor: pointer; }
.copy-btn .material-symbols-outlined { font-size: 16px; }
.search-btn { width: 100%; min-height: 49px; padding: 12px; border: 0; border-radius: 14px; background: var(--pulse-primary-gradient); color: #fff; font: inherit; font-size: var(--pulse-font-body); font-weight: 700; box-shadow: 0 7px 16px rgba(0,122,255,.15); cursor: pointer; }
.search-btn:disabled { opacity: .6; }
.shortcut-heading { margin: 25px 2px 11px; color: var(--pulse-text-secondary); font-size: var(--pulse-font-caption); font-weight: 700; }
.shortcut-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 11px; }
.shortcut-card { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; min-height: 137px; padding: 16px 8px; border: 1px solid var(--pulse-border); border-radius: 18px; background: var(--pulse-surface-container); box-shadow: 0 8px 20px rgba(52,83,111,.07); color: var(--pulse-text); font: inherit; text-align: center; cursor: pointer; }
.qr-icon-wrap, .scan-icon-wrap { display: grid; place-items: center; width: 47px; height: 47px; border-radius: 15px; background: #e9f4ff; color: var(--pulse-primary); }
.scan-icon-wrap { background: #e7f8f3; color: var(--pulse-secondary); }
.qr-icon-wrap .material-symbols-outlined, .scan-icon-wrap .material-symbols-outlined { font-size: 26px; }
.shortcut-title { margin: 0; font-size: calc(var(--pulse-font-body) + 1px); font-weight: 600; }
.shortcut-sub { margin: 3px 0 0; color: var(--pulse-outline); font-size: var(--pulse-font-caption); }
.result-section { margin-top: 26px; }
.result-heading { display: flex; align-items: center; justify-content: space-between; margin: 0 2px 10px; gap: 12px; }
.result-heading h2 { margin: 0; color: var(--pulse-text); font-size: calc(var(--pulse-font-body) + 1px); font-weight: 700; }
.result-heading > span { color: var(--pulse-outline); font-size: var(--pulse-font-caption); }
.search-result { padding: 14px; border: 1.5px solid #78bbef; border-radius: 19px; background: linear-gradient(135deg, #fff, #f0f9ff); box-shadow: 0 10px 26px rgba(8,126,215,.11); }
.result-top { display: flex; align-items: center; gap: 12px; }
.result-avatar { flex: 0 0 57px; border-radius: 17px; }
.result-info { flex: 1; min-width: 0; }
.result-name { overflow: hidden; color: var(--pulse-text); font-size: 18px; font-weight: 700; white-space: nowrap; text-overflow: ellipsis; }
.result-phone { margin-top: 3px; color: var(--pulse-text-secondary); font-size: var(--pulse-font-caption); overflow-wrap: anywhere; }
.result-badge { flex-shrink: 0; align-self: flex-start; padding: 5px 8px; border-radius: 999px; background: #e4f4ff; color: var(--pulse-primary); font-size: var(--pulse-font-caption); font-weight: 700; }
.result-action { display: flex; align-items: center; justify-content: center; gap: 5px; width: 100%; min-height: 41px; margin-top: 14px; padding: 8px; border: 0; border-radius: 11px; background: var(--pulse-primary); color: #fff; font: inherit; font-size: var(--pulse-font-small); font-weight: 700; cursor: pointer; }
.info-text { margin: 21px 10px 0; color: var(--pulse-outline); font-size: var(--pulse-font-caption); line-height: 1.5; text-align: center; }
.shortcut-card:active, .search-btn:active, .result-action:active { opacity: .8; }
</style>
