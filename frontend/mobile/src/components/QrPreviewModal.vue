<script setup lang="ts">
import { ref, watch } from 'vue'
import { showToast } from 'vant'
import { renderQrDataUrl, saveQrToDevice, saveQrImageToDevice } from '@/utils/qrcode'
import { renderQrPoster, type QrPosterIdentity } from '@/utils/qrPoster'

const props = defineProps<{
  show: boolean
  payload: string
  title?: string
  filename?: string
  hint?: string
  posterIdentity?: QrPosterIdentity
}>()

const emit = defineEmits<{ close: [] }>()

const dataUrl = ref('')
const saving = ref(false)
const failed = ref(false)
let previewVersion = 0

async function refresh() {
  const version = ++previewVersion
  failed.value = false
  dataUrl.value = ''
  if (!props.payload) {
    dataUrl.value = ''
    return
  }
  try {
    const url = props.posterIdentity
      ? await renderQrPoster(props.payload, { ...props.posterIdentity }, 'profile')
      : await renderQrDataUrl(props.payload, 480)
    if (version === previewVersion && props.show) dataUrl.value = url
  } catch {
    if (version === previewVersion) failed.value = true
  }
}

async function onSave() {
  if (!props.payload || saving.value) return
  saving.value = true
  const payload = props.payload, poster = props.posterIdentity ? dataUrl.value : ''
  const filename = props.filename || 'pulse-qr.png'
  try {
    const result = poster
      ? await saveQrImageToDevice(poster, filename)
      : await saveQrToDevice(payload, filename)
    if (result === 'cancelled') return
    if (result === 'gallery') showToast('已保存到系统相册')
    else if (result === 'shared') showToast('请在分享菜单中选择「存储到照片」')
    else if (result === 'opened') showToast('请长按图片，选择「存储到照片」')
    else showToast('已保存到本地')
  } catch (error) {
    showToast(error instanceof Error ? error.message : '保存失败')
  } finally {
    saving.value = false
  }
}

watch(
  () => [props.show, props.payload, props.posterIdentity?.userId, props.posterIdentity?.nickname, props.posterIdentity?.pulseId, props.posterIdentity?.avatar] as const,
  ([show]) => {
    if (show) void refresh()
    else { previewVersion++; dataUrl.value = '' }
  },
  { immediate: true },
)
</script>

<template>
  <div v-if="show" class="mask" @click.self="emit('close')">
    <div class="sheet" :class="{'poster-sheet':posterIdentity}">
      <h3 class="title">{{ title || '二维码' }}</h3>
      <div class="qr-wrap" :class="{'poster-wrap':posterIdentity}">
        <img v-if="dataUrl" :src="dataUrl" alt="二维码预览" class="qr" />
        <button v-else-if="failed" type="button" class="qr-retry" @click="refresh">重新加载二维码</button>
        <span v-else class="qr-wait" role="status">正在生成二维码…</span>
      </div>
      <slot name="identity" />
      <p class="hint">{{ hint || '扫一扫上面的二维码，加我为好友' }}</p>
      <div class="actions">
        <button type="button" class="btn ghost" @click="emit('close')">关闭</button>
        <AppButton variant="primary" type="button" class="btn primary" :disabled="saving || !dataUrl" @click="onSave">
          {{ saving ? '保存中...' : '保存到手机' }}
        </AppButton>
      </div>
    </div>
  </div>
</template>

<style scoped>
.poster-sheet { max-height: 90dvh; overflow: auto; }
.mask {
  position: fixed;
  inset: 0;
  z-index: 200;
  background: rgba(0, 0, 0, 0.72);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
}

.sheet {
  width: 100%;
  max-width: 340px;
  background: var(--pulse-surface-container);
  border-radius: 18px;
  padding: 24px 20px;
  text-align: center;
}

.title {
  margin: 0 0 16px;
  font-size: var(--pulse-font-title);
  font-weight: 600;
  color: var(--pulse-text);
}

.qr-wrap {
  display: inline-grid;
  place-items: center;
  width: min(100%, 268px);
  aspect-ratio: 1;
  box-sizing: border-box;
  padding: 14px;
  border-radius: 14px;
  overflow: hidden;
  background: #fff;
}
.poster-wrap {
  display: grid;
  width: 100%;
  height: min(56vh, 400px);
  height: min(56dvh, 400px);
  padding: 0;
  aspect-ratio: auto;
  background: var(--pulse-surface-low);
}
.qr { display: block; width: 100%; height: 100%; min-height: 0; object-fit: contain; }
.qr-wait, .qr-retry { color: var(--pulse-text-secondary); font-size: var(--pulse-font-small); }
.qr-retry { padding: 8px; border: 0; background: transparent; color: var(--pulse-primary); }

.hint {
  margin: 14px 0 0;
  font-size: var(--pulse-font-small);
  color: var(--pulse-text-secondary);
}

.actions {
  display: flex;
  gap: 10px;
  margin-top: 18px;
}

.btn {
  flex: 1;
  border: none;
  border-radius: 10px;
  padding: 12px;
  font-size: var(--pulse-font-body);
  font-weight: 600;
  cursor: pointer;
}

.btn.ghost {
  background: var(--pulse-surface-high);
  color: var(--pulse-text-secondary);
}

.btn.primary {
  background: var(--pulse-primary-container);
  color: var(--pulse-on-primary-container);
}

.btn:disabled {
  opacity: 0.6;
}
</style>
