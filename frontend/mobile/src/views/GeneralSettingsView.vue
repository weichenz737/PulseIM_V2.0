<script setup lang="ts">
defineOptions({ name: 'GeneralSettingsView' })
import { useRouter } from 'vue-router'
import { smartBack } from '@/utils/navBack'
import { usePreferenceStore } from '@/stores/preference'
import { isNativeApp } from '@/native'

const router = useRouter()
const pref = usePreferenceStore()

function goBack() {
  smartBack(router)
}

function goFontSize() {
  void router.push('/settings/font-size')
}

function goRingtone() {
  void router.push('/settings/ringtone')
}

function goSecurity() {
  void router.push('/settings/security')
}

function goFriendPermissions() {
  void router.push('/settings/friends')
}

</script>

<template>
  <div class="general-page">
    <header class="pulse-page-nav page-header">
      <button type="button" class="back-btn" @click="goBack" aria-label="返回">
        <IconBack />
      </button>
      <h1 class="page-title">通用</h1>
      <span class="spacer" />
    </header>

    <main class="main">
      <section class="menu-card">
        <button v-if="isNativeApp" type="button" class="menu-row" @click="router.push('/settings/notifications')">
          <div class="menu-left"><AppIcon name="bell" class="menu-ico" /><div class="menu-title">消息通知</div></div>
          <div class="menu-right"><AppIcon name="chevron_right" class="chevron" /></div>
        </button>
        <button type="button" class="menu-row" @click="goSecurity">
          <div class="menu-left">
            <AppIcon name="shield" class="menu-ico" />
            <div class="menu-text">
              <div class="menu-title">账号与安全</div>
            </div>
          </div>
          <div class="menu-right">
            <AppIcon name="chevron_right" class="chevron" />
          </div>
        </button>

        <button type="button" class="menu-row" @click="goFriendPermissions">
          <div class="menu-left">
            <AppIcon name="group" class="menu-ico" />
            <div class="menu-text">
              <div class="menu-title">朋友权限</div>
            </div>
          </div>
          <div class="menu-right">
            <AppIcon name="chevron_right" class="chevron" />
          </div>
        </button>

        <button type="button" class="menu-row" @click="goFontSize">
          <div class="menu-left">
            <AppIcon class="material-symbols-outlined menu-ico" name="format_size" />
            <div class="menu-text">
              <div class="menu-title">字体大小</div>
              <div class="menu-desc">调节聊天消息文字大小</div>
            </div>
          </div>
          <div class="menu-right">
            <span class="menu-extra">{{ pref.fontSizeLabel }}px</span>
            <AppIcon name="chevron_right" class="chevron" />
          </div>
        </button>

        <button type="button" class="menu-row" @click="goRingtone">
          <div class="menu-left">
            <AppIcon class="material-symbols-outlined menu-ico" name="ring_volume" />
            <div class="menu-text">
              <div class="menu-title">来电铃声</div>
              <div class="menu-desc">选择语音/视频来电时的铃声</div>
            </div>
          </div>
          <div class="menu-right">
            <AppIcon name="chevron_right" class="chevron" />
          </div>
        </button>

      </section>
    </main>
  </div>
</template>

<style scoped>
.general-page {
  min-height: 100%;
  background: var(--pulse-page-bg, var(--pulse-bg));
  color: var(--pulse-text);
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
  backdrop-filter: blur(16px);
}

.back-btn {
  width: 40px;
  height: 40px;
  border: none;
  background: transparent;
  color: var(--pulse-primary);
  display: grid;
  place-items: center;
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

.main {
  padding: 16px;
}

.menu-card {
  background: var(--pulse-surface-container);
  border-radius: 12px;
  overflow: hidden;
}

.menu-row {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 16px;
  border: none;
  background: transparent;
  color: inherit;
  text-align: left;
  cursor: pointer;
  font: inherit;
}

.menu-row + .menu-row {
  border-top: 1px solid var(--pulse-border, rgba(255, 255, 255, 0.06));
}

.menu-row:active {
  background: var(--pulse-surface-high);
}

.menu-left {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}

.menu-ico {
  font-size: var(--pulse-font-heading);
  color: var(--pulse-primary);
}

.menu-text {
  min-width: 0;
}

.menu-title {
  font-size: var(--pulse-font-body);
  font-weight: 500;
  color: var(--pulse-text);
}

.menu-desc {
  margin-top: 2px;
  font-size: var(--pulse-font-caption);
  color: var(--pulse-text-secondary);
}

.menu-right {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}

.menu-extra {
  font-size: var(--pulse-font-small);
  color: var(--pulse-text-secondary);
}

.chevron {
  font-size: var(--pulse-font-heading);
  color: var(--pulse-outline);
}
</style>
