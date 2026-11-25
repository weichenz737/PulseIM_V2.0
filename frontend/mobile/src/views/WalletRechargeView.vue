<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { showConfirmDialog, showToast } from 'vant'
import { showImagePreview } from '@/utils/imagePreview'
import AppIcon from '@/components/WalletIcon.vue'
import WalletPageHeader from '@/components/WalletPageHeader.vue'
import { useWalletRefresh } from '@/composables/useWalletRefresh'
import { nativeClipboard } from '@/native'
import { saveMediaToDevice, toastForSaveResult } from '@/utils/saveMedia'
import { yuan } from '@/api/wallet'
import {
  fetchRecharge, fetchRechargeImage, fetchRechargeMethodImage, fetchRechargeMethods, fetchRecharges, submitRecharge,
  type RechargeMethod, type RechargeRecord, type RechargeStatus,
} from '@/api/walletRecharge'
import '@/styles/wallet-design.css'

const router = useRouter()
const route = useRoute()
const channels = {
  ALIPAY: { label: '支付宝', icon: 'alipay' },
  WECHAT: { label: '微信', icon: 'chat' },
  BANK: { label: '银行卡', icon: 'credit_card' },
}
const statusLabels = { PENDING: '待审核', COMPLETED: '已到账', REJECTED: '已拒绝' }
const filters = [
  { value: '', label: '全部' }, { value: 'PENDING', label: '待审核' },
  { value: 'COMPLETED', label: '已到账' }, { value: 'REJECTED', label: '已拒绝' },
] as const
const mode = computed(() => route.name === 'WalletRechargeDetail' ? 'detail'
  : route.name === 'WalletRechargeRecords' ? 'records' : 'form')
const title = computed(() => ({ form: '充值', records: '充值记录', detail: '充值详情' })[mode.value])
const methods = ref<RechargeMethod[]>([])
const selectedId = ref(0)
const selected = computed(() => methods.value.find(method => method.id === selectedId.value))
const amount = ref(typeof route.query.amount === 'string' ? route.query.amount : '')
const amountCents = computed(() => {
  const value = amount.value.trim()
  if (!/^\d+(?:\.\d{1,2})?$/.test(value)) return 0
  const [whole, decimal = ''] = value.split('.')
  const cents = Number(whole) * 100 + Number(decimal.padEnd(2, '0'))
  return Number.isSafeInteger(cents) ? cents : 0
})
const proof = ref<File | null>(null)
const proofInput = ref<HTMLInputElement>()
const draftProofUrl = ref('')
const methodUrl = ref('')
const proofUrl = ref('')
const methodImageFailed = ref(false)
const records = ref<RechargeRecord[]>([])
const detail = ref<RechargeRecord>()
const status = ref<RechargeStatus | ''>('')
const total = ref(0)
const page = ref(0)
const loading = ref(false)
const submitting = ref(false)
const proofLoading = ref(false)
const saving = ref(false)
const error = ref('')
let loadSequence = 0
let proofSequence = 0
let methodImageSequence = 0
let clientRequestId = crypto.randomUUID()
const canSubmit = computed(() => !!selected.value && amountCents.value > 0 && !!proof.value && !submitting.value)

function replaceImage(target: typeof methodUrl, url = '') {
  if (target.value) URL.revokeObjectURL(target.value)
  target.value = url
}
function failure(cause: unknown, fallback: string) {
  return cause instanceof Error ? cause.message : fallback
}
function time(value?: string) {
  return value ? new Date(value).toLocaleString('zh-CN', { hour12: false }) : '—'
}
function statusClass(value: RechargeStatus) {
  return { pending: value === 'PENDING', rejected: value === 'REJECTED' }
}
async function load(append = false) {
  if (append && loading.value) return
  const sequence = ++loadSequence
  const current = mode.value
  loading.value = true
  error.value = ''
  try {
    if (current === 'form') {
      const result = await fetchRechargeMethods()
      if (sequence !== loadSequence) return
      // Preserve the payment instructions shown while the user was paying.
      if (!selected.value) {
        methods.value = result
        selectedId.value = result.find(item => item.channel === route.query.channel)?.id || result[0]?.id || 0
      }
    } else if (current === 'records') {
      const nextPage = append ? page.value + 1 : 1
      const result = await fetchRecharges(status.value, nextPage)
      if (sequence !== loadSequence) return
      records.value = append ? [...records.value, ...result.list] : result.list
      total.value = result.total
      page.value = nextPage
    } else {
      const result = await fetchRecharge(String(route.params.id))
      if (sequence === loadSequence) detail.value = result
    }
  } catch (cause) {
    if (sequence === loadSequence) error.value = failure(cause, '加载失败，请重试')
  } finally {
    if (sequence === loadSequence) loading.value = false
  }
}

async function loadMethodImage() {
  const sequence = ++methodImageSequence
  const method = selected.value
  replaceImage(methodUrl)
  methodImageFailed.value = false
  if (!method?.has_image || mode.value !== 'form') return
  try {
    const blob = await fetchRechargeMethodImage(method)
    if (sequence === methodImageSequence && selected.value === method && mode.value === 'form') replaceImage(methodUrl, URL.createObjectURL(blob))
  } catch {
    if (sequence === methodImageSequence && selected.value === method && mode.value === 'form') methodImageFailed.value = true
  }
}

watch(selectedId, () => { void loadMethodImage() })
watch([amount, proof, selectedId], () => { clientRequestId = crypto.randomUUID() }, { flush: 'sync' })
watch(() => route.fullPath, () => {
  detail.value = undefined
  records.value = []
  page.value = 0
  total.value = 0
  proofSequence += 1
  proofLoading.value = false
  replaceImage(proofUrl)
  if (mode.value === 'form') {
    methods.value = []
    selectedId.value = 0
    amount.value = typeof route.query.amount === 'string' ? route.query.amount : ''
    setProof(null)
  } else {
    replaceImage(methodUrl)
  }
  void load()
})
useWalletRefresh(async () => { await load() })

async function choose(method: RechargeMethod) {
  if (method.id === selectedId.value || submitting.value) return
  if (proof.value) {
    try {
      await showConfirmDialog({ title: '切换充值方式', message: '切换后请上传对应方式的付款凭证。', confirmButtonText: '切换' })
    } catch { return }
    setProof(null)
  }
  selectedId.value = method.id
}
function setProof(file: File | null) {
  proof.value = file
  replaceImage(draftProofUrl, file ? URL.createObjectURL(file) : '')
}
function selectProof(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) {
    showToast('请选择不超过 5 MB 的 JPG、PNG 或 WebP 图片')
    return
  }
  setProof(file)
}
async function copyAccount() {
  if (!selected.value?.account_number) return
  try { await nativeClipboard.writeText(selected.value.account_number); showToast('已复制') }
  catch { showToast('复制失败，请重试') }
}
async function saveMethodImage() {
  if (!methodUrl.value || saving.value) return
  saving.value = true
  try {
    const result = await saveMediaToDevice(methodUrl.value, { filename: 'Pulse-平台收款图片' })
    const message = toastForSaveResult(result)
    if (message) showToast(message)
  } catch (cause) { showToast(failure(cause, '保存失败')) }
  finally { saving.value = false }
}
function preview(url: string) {
  if (url) showImagePreview({ images: [url], showIndex: false })
}
async function viewProof() {
  if (proofUrl.value) return preview(proofUrl.value)
  const id = detail.value?.id
  if (!id || proofLoading.value) return
  const sequence = ++proofSequence
  proofLoading.value = true
  try {
    const blob = await fetchRechargeImage('proof', id)
    if (sequence !== proofSequence) return
    replaceImage(proofUrl, URL.createObjectURL(blob))
    preview(proofUrl.value)
  } catch (cause) {
    if (sequence === proofSequence) showToast(failure(cause, '凭证加载失败'))
  } finally {
    if (sequence === proofSequence) proofLoading.value = false
  }
}
async function submit() {
  if (!canSubmit.value || !selected.value || !proof.value) return
  submitting.value = true
  try {
    const result = await submitRecharge(selected.value.id, amountCents.value, clientRequestId, proof.value)
    showToast('充值申请已提交')
    await router.replace(`/wallet/recharges/${result.id}`)
  } catch (cause) { showToast(failure(cause, '提交失败，请重试')) }
  finally { submitting.value = false }
}
function filter(value: RechargeStatus | '') {
  if (status.value === value) return
  status.value = value
  records.value = []
  void load()
}
onUnmounted(() => {
  loadSequence += 1
  methodImageSequence += 1
  proofSequence += 1
  selectedId.value = 0
  replaceImage(methodUrl)
  replaceImage(draftProofUrl)
  replaceImage(proofUrl)
})
</script>

<template>
  <div class="wallet-design recharge-page">
    <WalletPageHeader :title="title" :fallback="mode === 'detail' ? '/wallet/recharges' : mode === 'records' ? '/wallet/recharge' : '/wallet'">
      <button v-if="mode !== 'records'" class="wd-text-button recharge-history-link" @click="router.push('/wallet/recharges')">充值记录</button>
    </WalletPageHeader>
    <main class="wd-main">
      <section v-if="error" class="wd-card recharge-card">
        <p>{{ error }}</p><button class="wd-text-button" @click="load()">重试</button>
      </section>
      <template v-else-if="mode === 'form'">
        <p v-if="loading && !selected" class="wd-empty">加载中…</p>
        <p v-else-if="!selected" class="wd-empty">暂无可用的充值方式</p>
        <template v-else>
          <section class="wd-card recharge-card">
            <h2>选择充值方式</h2>
            <div class="recharge-channels">
              <button v-for="method in methods" :key="method.id" :class="{ selected: selectedId === method.id }"
                :aria-pressed="selectedId === method.id" :disabled="submitting" @click="choose(method)">
                <AppIcon :name="channels[method.channel].icon" :class="{ wechat: method.channel === 'WECHAT' }" />
                {{ channels[method.channel].label }}
              </button>
            </div>
          </section>
          <section class="wd-card recharge-card">
            <h2>平台收款信息</h2>
            <div class="recharge-field"><span>收款人</span><b>{{ selected.account_name }}</b></div>
            <div v-if="selected.account_number" class="recharge-field">
              <span>{{ selected.channel === 'BANK' ? '银行卡号' : '收款账号' }}</span><b>{{ selected.account_number }}</b>
              <button class="wd-text-button" @click="copyAccount">复制</button>
            </div>
            <div v-if="selected.has_image" class="recharge-image">
              <div class="recharge-image-frame" :aria-busy="!methodUrl && !methodImageFailed">
                <button v-if="methodUrl" class="image-button" aria-label="放大收款图片" @click="preview(methodUrl)">
                  <img :src="methodUrl" width="132" height="132" alt="平台收款图片">
                </button>
                <button v-else-if="methodImageFailed" class="wd-text-button" @click="loadMethodImage">加载失败，点击重试</button>
                <small v-else role="status">收款图片加载中…</small>
              </div>
              <button class="wd-text-button" :disabled="!methodUrl || saving" @click="saveMethodImage"><AppIcon name="download" /> {{ saving ? '保存中…' : '保存收款图片' }}</button>
            </div>
          </section>
          <section class="wd-card recharge-card recharge-form">
            <label for="recharge-amount">充值金额</label>
            <div class="recharge-money"><span>¥</span><input id="recharge-amount" v-model="amount" inputmode="decimal" placeholder="0.00" :disabled="submitting"></div>
            <h2>充值凭证</h2>
            <input ref="proofInput" type="file" accept="image/jpeg,image/png,image/webp" hidden @change="selectProof">
            <div v-if="proof" class="recharge-field">
              <b>{{ proof.name }}</b>
              <button class="wd-text-button" @click="preview(draftProofUrl)">预览</button>
              <button class="wd-text-button" :disabled="submitting" @click="proofInput?.click()">更换</button>
            </div>
            <button v-else class="recharge-upload" :disabled="submitting" @click="proofInput?.click()"><AppIcon name="add" /> 上传付款成功截图</button>
            <small>请填写实际付款金额。审核通过后计入钱包余额。</small>
          </section>
          <button class="wd-primary" :disabled="!canSubmit" @click="submit">{{ submitting ? '提交中…' : '提交充值申请' }}</button>
        </template>
      </template>
      <section v-else-if="mode === 'records'" class="wd-card recharge-card">
        <nav class="recharge-filters" aria-label="审核状态">
          <button v-for="item in filters" :key="item.value" :class="{ selected: item.value === status }"
            :aria-pressed="item.value === status" @click="filter(item.value)">{{ item.label }}</button>
        </nav>
        <button v-for="record in records" :key="record.id" class="recharge-record" @click="router.push(`/wallet/recharges/${record.id}`)">
          <span class="wd-icon"><AppIcon :name="channels[record.channel].icon" /></span>
          <span><b>{{ channels[record.channel].label }}充值</b><small>{{ time(record.created_at) }}</small></span>
          <span class="recharge-record-end"><b>{{ yuan(record.amount) }}</b><span class="wd-tag" :class="statusClass(record.status)">{{ statusLabels[record.status] }}</span></span>
        </button>
        <p v-if="!records.length" class="wd-empty">{{ loading ? '加载中…' : '暂无充值记录' }}</p>
        <button v-if="records.length < total" class="wd-text-button" :disabled="loading" @click="load(true)">加载更多</button>
      </section>
      <template v-else-if="detail">
        <section class="wd-card recharge-card recharge-hero">
          <p>{{ channels[detail.channel].label }}充值</p><strong>{{ yuan(detail.amount) }}</strong>
          <span class="wd-tag" :class="statusClass(detail.status)">{{ statusLabels[detail.status] }}</span>
        </section>
        <section v-if="detail.status === 'REJECTED'" class="wd-card recharge-card recharge-reason">
          <h2>拒绝原因</h2><p>{{ detail.rejection_reason }}</p>
        </section>
        <section class="wd-card recharge-card">
          <div class="recharge-field"><span>申请单号</span><b>{{ detail.request_no }}</b></div>
          <div class="recharge-field"><span>提交时间</span><b>{{ time(detail.created_at) }}</b></div>
          <div v-if="detail.reviewed_at" class="recharge-field"><span>审核时间</span><b>{{ time(detail.reviewed_at) }}</b></div>
          <div class="recharge-field"><span>充值凭证</span><button class="wd-text-button" :disabled="proofLoading" @click="viewProof">{{ proofLoading ? '加载中…' : '查看图片' }}</button></div>
        </section>
        <button v-if="detail.status === 'REJECTED'" class="wd-primary" @click="router.push({ path: '/wallet/recharge', query: { channel: detail.channel, amount: (detail.amount / 100).toFixed(2) } })">重新申请</button>
      </template>
      <p v-else class="wd-empty">加载中…</p>
    </main>
  </div>
</template>

<style scoped>
.recharge-card { padding: 14px 16px; }
.recharge-page .wd-header > .recharge-history-link { width: auto; white-space: nowrap; font-size: 13px; }
.recharge-card h2, .recharge-form label { margin: 0 0 10px; font-size: 16px; font-weight: 650; }
.recharge-channels, .recharge-filters { display: flex; gap: 8px; }
.recharge-channels button, .recharge-filters button { flex: 1; padding: 8px 3px; color: inherit; background: var(--pulse-input-bg); border: 1px solid var(--pulse-outline-variant); border-radius: 10px; }
.recharge-channels button { display: grid; min-height: 66px; place-content: center; justify-items: center; gap: 6px; font-size: 14px; }
.recharge-channels :deep(.wd-glyph) { font-size: 24px; color: var(--pulse-primary); }
.recharge-channels :deep(.wechat) { color: #079b54; }
.recharge-channels .selected, .recharge-filters .selected { border-color: var(--pulse-primary); background: var(--pulse-primary-soft, #e5f2ff); }
.recharge-filters button { font-size: 13px; }
.recharge-field { display: flex; gap: 9px; justify-content: space-between; align-items: center; padding: 9px 0; font-size: 14px; }
.recharge-field + .recharge-field, .recharge-record + .recharge-record { border-top: 1px solid var(--pulse-divider); }
.recharge-field > span:first-child { flex-shrink: 0; color: var(--pulse-text-secondary); }
.recharge-field b { min-width: 0; overflow-wrap: anywhere; }
.recharge-field button { flex-shrink: 0; }
.recharge-image { display: grid; justify-items: center; gap: 7px; padding: 6px 0 0; }
.recharge-image-frame { display: grid; place-items: center; width: 132px; height: 132px; background: var(--pulse-input-bg); border-radius: 8px; }
.image-button { border: 0; padding: 0; background: transparent; }
.image-button img { display: block; width: 132px; height: 132px; object-fit: contain; }
.recharge-money { display: flex; align-items: center; gap: 8px; padding: 9px 12px; margin: 0 0 12px; background: var(--pulse-input-bg); border: 1px solid var(--pulse-outline-variant); border-radius: 10px; font-size: 25px; font-weight: 650; }
.recharge-money input { min-width: 0; width: 100%; padding: 0; background: transparent; border: 0; color: inherit; font: inherit; }
.recharge-form small, .recharge-record small { display: block; color: var(--pulse-text-secondary); font-size: 12px; }
.recharge-form small { margin-top: 8px; }
.recharge-upload { width: 100%; padding: 11px; text-align: left; color: var(--pulse-primary); background: var(--pulse-input-bg); border: 1px dashed var(--pulse-outline-variant); border-radius: 9px; }
.recharge-record { display: flex; align-items: center; gap: 10px; width: 100%; padding: 12px 0; text-align: left; background: transparent; border: 0; color: inherit; }
.recharge-record-end { display: grid; justify-items: end; gap: 4px; margin-left: auto; }
.recharge-hero { display: grid; justify-items: center; gap: 6px; padding: 20px; }
.recharge-hero strong { font-size: 32px; }
.recharge-reason { color: #a42b45; background: #fff2f5; border-color: #f5cdd7; }
.recharge-page .wd-primary:disabled { opacity: .55; }
</style>
