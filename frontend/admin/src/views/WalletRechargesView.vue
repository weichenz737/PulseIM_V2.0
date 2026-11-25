<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import {
  fetchRechargeImage, fetchRechargeMethods, fetchRechargeRequest, fetchRechargeRequests,
  reviewRecharge, saveRechargeMethod, type RechargeChannel, type RechargeRequest, type RechargeStatus,
} from '@/api/walletRecharge'

const route = useRoute()
const configuring = computed(() => route.name === 'WalletRechargeMethods')
const channels: RechargeChannel[] = ['ALIPAY', 'WECHAT', 'BANK']
const labels = { ALIPAY: '支付宝', WECHAT: '微信', BANK: '银行卡' }
const statuses: Record<RechargeStatus, string> = { PENDING: '待审核', COMPLETED: '已到账', REJECTED: '已拒绝' }
const methods = ref<Awaited<ReturnType<typeof fetchRechargeMethods>>>([])
const methodRows = computed(() => channels.map(channel => ({
  channel, method: methods.value.find(item => item.channel === channel),
})))
const rows = ref<RechargeRequest[]>([])
const selected = ref<RechargeRequest>()
const editing = ref<RechargeChannel>()
const settings = reactive({ name: '', number: '', enabled: true })
const uploaded = ref<File>()
const configImageUrl = ref('')
const proofUrl = ref('')
const imageError = ref('')
const proofLoading = ref(false)
const keyword = ref('')
const status = ref<RechargeStatus | ''>('PENDING')
const channel = ref<RechargeChannel | ''>('')
const dates = ref<[string, string] | null>(null)
const page = ref(1)
const size = 20
const total = ref(0)
const loading = ref(false)
const busy = ref(false)
const reason = ref('')
const showRejection = ref(false)
let listSequence = 0
let detailSequence = 0
let methodSequence = 0

function resetImage(target: typeof proofUrl, next = '') {
  if (target.value) URL.revokeObjectURL(target.value)
  target.value = next
}
function message(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback
}
function money(cents: number) {
  return `¥${(cents / 100).toFixed(2)}`
}
function time(value?: string) {
  return value ? new Date(value).toLocaleString('zh-CN', { hour12: false, timeZone: 'Asia/Shanghai' }) : '—'
}
function statusType(value: RechargeStatus) {
  return value === 'COMPLETED' ? 'success' : value === 'REJECTED' ? 'danger' : 'warning'
}
function dayAfter(day: string) {
  const date = new Date(`${day}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + 1)
  return date.toISOString().slice(0, 10)
}
async function load() {
  const sequence = ++listSequence
  loading.value = true
  try {
    if (configuring.value) {
      const result = await fetchRechargeMethods()
      if (sequence === listSequence) methods.value = result
    } else {
      const result = await fetchRechargeRequests({
        keyword: keyword.value.trim() || undefined, status: status.value || undefined,
        channel: channel.value || undefined, page: page.value, size,
        from: dates.value ? `${dates.value[0]}T00:00:00+08:00` : undefined,
        to: dates.value ? `${dayAfter(dates.value[1])}T00:00:00+08:00` : undefined,
      })
      if (sequence === listSequence) {
        rows.value = result.list
        total.value = result.total
      }
    }
  } catch (error) {
    if (sequence === listSequence) ElMessage.error(message(error, '加载失败'))
  } finally {
    if (sequence === listSequence) loading.value = false
  }
}
function search() { page.value = 1; void load() }
function closeEditor() {
  methodSequence += 1
  editing.value = undefined
  uploaded.value = undefined
  resetImage(configImageUrl)
}
async function edit(value: RechargeChannel) {
  closeEditor()
  const sequence = methodSequence
  const method = methods.value.find(item => item.channel === value)
  editing.value = value
  settings.name = method?.account_name || ''
  settings.number = method?.account_number || ''
  settings.enabled = method?.enabled ?? true
  if (!method?.has_image) return
  try {
    const blob = await fetchRechargeImage('method', method.id)
    if (sequence === methodSequence && !uploaded.value) resetImage(configImageUrl, URL.createObjectURL(blob))
  } catch (error) {
    if (sequence === methodSequence) ElMessage.error(message(error, '收款图片加载失败'))
  }
}
function pickImage(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) {
    return ElMessage.warning('请选择不超过 5 MB 的 JPG、PNG 或 WebP 图片')
  }
  uploaded.value = file
  resetImage(configImageUrl, URL.createObjectURL(file))
}
async function save() {
  if (!editing.value || busy.value) return
  const method = methods.value.find(item => item.channel === editing.value)
  if (!settings.name.trim()) return ElMessage.warning('请填写收款人姓名')
  if (editing.value === 'BANK' && !settings.number.trim()) return ElMessage.warning('请填写银行卡号')
  if (editing.value !== 'BANK' && !uploaded.value && !method?.has_image) return ElMessage.warning('请上传收款图片')
  const form = new FormData()
  form.append('accountName', settings.name)
  form.append('accountNumber', settings.number)
  form.append('enabled', String(settings.enabled))
  if (uploaded.value) form.append('receiptImage', uploaded.value)
  busy.value = true
  try {
    await saveRechargeMethod(editing.value, form)
    ElMessage.success('已保存')
    closeEditor()
    await load()
  } catch (error) { ElMessage.error(message(error, '保存失败')) }
  finally { busy.value = false }
}
function closeDetail() {
  detailSequence += 1
  selected.value = undefined
  proofLoading.value = false
  showRejection.value = false
  reason.value = ''
  imageError.value = ''
  resetImage(proofUrl)
}
async function openDetail(row: RechargeRequest) {
  closeDetail()
  selected.value = row
  const sequence = detailSequence
  proofLoading.value = true
  const [detail, proof] = await Promise.allSettled([
    fetchRechargeRequest(row.id), fetchRechargeImage('proof', row.id),
  ])
  if (sequence !== detailSequence) return
  if (detail.status === 'fulfilled') selected.value = detail.value
  else ElMessage.error(message(detail.reason, '申请详情加载失败'))
  if (proof.status === 'fulfilled') resetImage(proofUrl, URL.createObjectURL(proof.value))
  else imageError.value = '付款凭证加载失败'
  proofLoading.value = false
}
async function review(approve: boolean) {
  if (!selected.value || selected.value.status !== 'PENDING' || busy.value) return
  const id = selected.value.id
  const rejection = reason.value.trim()
  if (approve) {
    if (!proofUrl.value) return
    try {
      await ElMessageBox.confirm(`请确认平台实际收到 ${money(selected.value.amount)}。通过后将立即计入用户钱包。`,
        '通过并入账', { confirmButtonText: '确认入账', cancelButtonText: '取消', type: 'warning' })
    } catch { return }
  } else if (!rejection) return ElMessage.warning('请填写拒绝原因')
  if (selected.value?.id !== id || busy.value) return
  busy.value = true
  try {
    const result = await reviewRecharge(id, approve ? undefined : rejection)
    if (selected.value?.id === id) selected.value = result
    showRejection.value = false
    ElMessage.success(approve ? '充值已入账' : '已拒绝申请')
    await load()
  } catch (error) {
    ElMessage.error(message(error, '审核失败'))
    await load()
    if (selected.value?.id === id) await openDetail(selected.value)
  } finally { busy.value = false }
}
watch(() => route.name, () => {
  closeEditor()
  closeDetail()
  search()
}, { immediate: true })
onBeforeUnmount(() => { listSequence += 1; closeEditor(); closeDetail() })
</script>

<template>
  <div class="recharge-admin">
    <el-card v-if="configuring" shadow="never">
      <template #header><strong>平台收款方式</strong></template>
      <el-table v-loading="loading" :data="methodRows">
        <el-table-column label="方式" width="100"><template #default="{ row }">{{ labels[row.channel as RechargeChannel] }}</template></el-table-column>
        <el-table-column label="收款人"><template #default="{ row }">{{ row.method?.account_name || '—' }}</template></el-table-column>
        <el-table-column label="收款账号"><template #default="{ row }">{{ row.method?.account_number || '—' }}</template></el-table-column>
        <el-table-column label="状态" width="100"><template #default="{ row }"><el-tag :type="row.method?.enabled ? 'success' : 'info'">{{ !row.method ? '未配置' : row.method.enabled ? '已启用' : '已停用' }}</el-tag></template></el-table-column>
        <el-table-column label="操作" width="100"><template #default="{ row }"><el-button link type="primary" @click="edit(row.channel)">{{ row.method ? '编辑' : '添加' }}</el-button></template></el-table-column>
      </el-table>
    </el-card>
    <el-card v-else shadow="never">
      <template #header><strong>充值审核</strong></template>
      <div class="toolbar">
        <el-input v-model="keyword" clearable placeholder="申请单号 / 用户昵称 / Pulse ID" @keyup.enter="search" />
        <el-select v-model="status" clearable placeholder="全部状态" @change="search">
          <el-option v-for="(label, key) in statuses" :key="key" :label="label" :value="key" />
        </el-select>
        <el-select v-model="channel" clearable placeholder="全部方式" @change="search">
          <el-option v-for="value in channels" :key="value" :label="labels[value]" :value="value" />
        </el-select>
        <el-date-picker v-model="dates" type="daterange" value-format="YYYY-MM-DD" start-placeholder="提交开始日期" end-placeholder="提交结束日期" />
        <el-button type="primary" @click="search">查询</el-button>
      </div>
      <el-table v-loading="loading" :data="rows" row-key="id">
        <el-table-column prop="request_no" label="申请单号" min-width="175" show-overflow-tooltip />
        <el-table-column label="用户" min-width="120"><template #default="{ row }">{{ row.nickname || row.user_id }}<br><small>{{ row.pulse_id || row.user_id }}</small></template></el-table-column>
        <el-table-column label="方式" width="85"><template #default="{ row }">{{ labels[row.channel as RechargeChannel] }}</template></el-table-column>
        <el-table-column label="金额" width="115"><template #default="{ row }">{{ money(row.amount) }}</template></el-table-column>
        <el-table-column label="状态" width="90"><template #default="{ row }"><el-tag :type="statusType(row.status)">{{ statuses[row.status as RechargeStatus] }}</el-tag></template></el-table-column>
        <el-table-column label="提交时间" min-width="160"><template #default="{ row }">{{ time(row.created_at) }}</template></el-table-column>
        <el-table-column label="审核人" min-width="100"><template #default="{ row }">{{ row.reviewer_name || '—' }}</template></el-table-column>
        <el-table-column label="审核时间" min-width="160"><template #default="{ row }">{{ time(row.reviewed_at) }}</template></el-table-column>
        <el-table-column label="操作" width="85" fixed="right"><template #default="{ row }"><el-button link type="primary" @click="openDetail(row)">{{ row.status === 'PENDING' ? '审核' : '查看' }}</el-button></template></el-table-column>
      </el-table>
      <el-pagination v-model:current-page="page" layout="total, prev, pager, next" :page-size="size" :total="total" @current-change="load" />
    </el-card>

    <el-drawer :model-value="!!editing" :title="editing ? `编辑${labels[editing]}` : ''" size="min(460px, 100vw)" :before-close="closeEditor">
      <el-form v-if="editing" label-position="top" @submit.prevent="save">
        <el-form-item label="收款人姓名" required><el-input v-model="settings.name" maxlength="100" /></el-form-item>
        <el-form-item :label="editing === 'BANK' ? '银行卡号' : '收款账号（选填）'" :required="editing === 'BANK'">
          <el-input v-model="settings.number" :maxlength="editing === 'BANK' ? 40 : 128" />
        </el-form-item>
        <el-form-item v-if="editing !== 'BANK'" label="收款图片" required>
          <div class="image-field">
            <el-image v-if="configImageUrl" :src="configImageUrl" :preview-src-list="[configImageUrl]" preview-teleported fit="contain" />
            <input type="file" accept="image/jpeg,image/png,image/webp" aria-label="上传收款图片" @change="pickImage">
          </div>
        </el-form-item>
        <el-form-item label="启用"><el-switch v-model="settings.enabled" /></el-form-item>
        <el-button type="primary" native-type="submit" :loading="busy">保存</el-button>
        <el-button :disabled="busy" @click="closeEditor">取消</el-button>
      </el-form>
    </el-drawer>

    <el-drawer :model-value="!!selected" title="充值申请详情" size="min(760px, 100vw)" :before-close="closeDetail">
      <template v-if="selected">
        <div class="review-layout">
          <section v-loading="proofLoading" class="proof">
            <h3>付款凭证</h3>
            <el-image v-if="proofUrl" :src="proofUrl" :preview-src-list="[proofUrl]" preview-teleported fit="contain" />
            <el-button v-else-if="imageError" link type="primary" @click="openDetail(selected)">{{ imageError }}，重试</el-button>
          </section>
          <el-descriptions :column="1" border>
            <el-descriptions-item label="申请单号">{{ selected.request_no }}</el-descriptions-item>
            <el-descriptions-item label="申请人">{{ selected.nickname || selected.user_id }}（{{ selected.pulse_id || selected.user_id }}）</el-descriptions-item>
            <el-descriptions-item label="申请金额">{{ money(selected.amount) }}</el-descriptions-item>
            <el-descriptions-item label="充值方式">{{ labels[selected.channel] }}</el-descriptions-item>
            <el-descriptions-item label="提交时收款人">{{ selected.account_name }}</el-descriptions-item>
            <el-descriptions-item label="提交时收款账号">{{ selected.account_number || '—' }}</el-descriptions-item>
            <el-descriptions-item label="状态"><el-tag :type="statusType(selected.status)">{{ statuses[selected.status] }}</el-tag></el-descriptions-item>
            <el-descriptions-item label="提交时间">{{ time(selected.created_at) }}</el-descriptions-item>
            <el-descriptions-item label="审核人">{{ selected.reviewer_name || '—' }}</el-descriptions-item>
            <el-descriptions-item label="审核时间">{{ time(selected.reviewed_at) }}</el-descriptions-item>
            <el-descriptions-item v-if="selected.rejection_reason" label="拒绝原因">{{ selected.rejection_reason }}</el-descriptions-item>
          </el-descriptions>
        </div>
        <div v-if="selected.status === 'PENDING'" class="review-actions">
          <el-alert title="核对平台实际到账和凭证金额后再通过。" type="info" :closable="false" />
          <div>
            <el-button type="primary" :disabled="!proofUrl" :loading="busy" @click="review(true)">通过并入账</el-button>
            <el-button type="danger" plain :disabled="busy" @click="showRejection = true">拒绝</el-button>
          </div>
        </div>
      </template>
    </el-drawer>
    <el-dialog v-model="showRejection" title="拒绝充值申请" width="min(440px, 94vw)" append-to-body>
      <el-input v-model="reason" type="textarea" :rows="4" maxlength="256" show-word-limit placeholder="填写用户可以看到的拒绝原因" />
      <template #footer><el-button @click="showRejection = false">取消</el-button><el-button type="danger" :loading="busy" @click="review(false)">确认拒绝</el-button></template>
    </el-dialog>
  </div>
</template>

<style scoped>
.toolbar { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 12px; }
.toolbar > .el-input { width: 235px; }
.toolbar > .el-select { width: 118px; }
.toolbar > .el-date-editor { flex: none; width: 265px; }
.el-pagination { justify-content: flex-end; margin-top: 14px; }
.review-layout { display: grid; grid-template-columns: minmax(0, .8fr) minmax(0, 1.2fr); gap: 14px; }
.proof { min-height: 140px; padding: 12px; border: 1px solid var(--el-border-color-light); border-radius: 8px; }
.proof h3 { margin: 0 0 8px; font-size: 15px; }
.proof .el-image { width: 100%; height: 245px; cursor: zoom-in; }
.review-layout :deep(.el-descriptions__table) { table-layout: fixed; }
.review-layout :deep(.el-descriptions__label) { width: 108px; }
.review-layout :deep(.el-descriptions__content) { overflow-wrap: anywhere; }
.image-field { display: grid; gap: 10px; }
.image-field .el-image { width: 145px; height: 145px; cursor: zoom-in; }
.review-actions { display: grid; gap: 12px; margin-top: 16px; }
@media (max-width: 620px) { .review-layout { grid-template-columns: 1fr; } }
</style>
