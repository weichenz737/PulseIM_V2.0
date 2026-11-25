<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { completeWithdrawalRequest, fetchWithdrawalReceipt, fetchWithdrawalRequest, fetchWithdrawalRequests, rejectWithdrawalRequest, type Withdrawal } from '@/api/wallet'

const rows = ref<Withdrawal[]>([])
const selected = ref<Withdrawal|null>(null)
const status = ref('PENDING')
const keyword = ref('')
const page = ref(1)
const total = ref(0)
const loading = ref(false)
const busy = ref(false)
const reference = ref('')
const reason = ref('')
const imageUrl = ref('')
const yuan = (value:number) => `¥${(Number(value || 0) / 100).toFixed(2)}`
const statusLabel = (value:string) => ({ PENDING:'待处理', COMPLETED:'已转账', REJECTED:'已驳回' } as Record<string,string>)[value] || value
const channelLabel = (value:string) => ({ ALIPAY:'支付宝', WECHAT:'微信', BANK:'银行卡' } as Record<string,string>)[value] || value

async function load() {
  loading.value = true
  try {
    const data = await fetchWithdrawalRequests({ status: status.value || undefined, keyword: keyword.value.trim() || undefined, page: page.value, size: 20 })
    rows.value = data.list; total.value = data.total
  } catch (cause) { ElMessage.error(cause instanceof Error ? cause.message : '加载失败') }
  finally { loading.value = false }
}
async function open(row: Withdrawal) {
  if (imageUrl.value) URL.revokeObjectURL(imageUrl.value)
  imageUrl.value = ''; reference.value = ''; reason.value = ''
  try {
    selected.value = await fetchWithdrawalRequest(Number(row.id))
    if (selected.value?.has_receipt_image) imageUrl.value = URL.createObjectURL(await fetchWithdrawalReceipt(Number(row.id)))
  } catch (cause) { ElMessage.error(cause instanceof Error ? cause.message : '详情加载失败') }
}
async function complete() {
  if (!selected.value || !reference.value.trim()) return ElMessage.warning('请填写线下转账凭证号')
  try {
    await ElMessageBox.confirm('请先确认线下转账已成功，再标记已转账。此操作会完成用户提现账单。', '确认转账结果')
  } catch { return }
  busy.value = true
  try { await completeWithdrawalRequest(Number(selected.value.id), reference.value.trim()); ElMessage.success('已记录转账结果'); selected.value = null; await load() }
  catch (cause) { ElMessage.error(cause instanceof Error ? cause.message : '操作失败') }
  finally { busy.value = false }
}
async function reject() {
  if (!selected.value || !reason.value.trim()) return ElMessage.warning('请填写驳回原因')
  busy.value = true
  try { await rejectWithdrawalRequest(Number(selected.value.id), reason.value.trim()); ElMessage.success('已驳回，冻结金额已退回'); selected.value = null; await load() }
  catch (cause) { ElMessage.error(cause instanceof Error ? cause.message : '操作失败') }
  finally { busy.value = false }
}
onMounted(load)
onUnmounted(() => { if (imageUrl.value) URL.revokeObjectURL(imageUrl.value) })
</script>

<template>
  <div class="withdraw-admin">
    <el-card shadow="never"><div class="toolbar"><h2>提现申请</h2><el-input v-model="keyword" placeholder="申请单号 / 用户昵称 / Pulse ID" clearable style="width:260px" @keyup.enter="page = 1; load()" /><el-select v-model="status" placeholder="全部状态" clearable style="width:150px" @change="page = 1; load()"><el-option label="待处理" value="PENDING" /><el-option label="已转账" value="COMPLETED" /><el-option label="已驳回" value="REJECTED" /></el-select><el-button @click="page = 1; load()">查询</el-button></div></el-card>
    <el-card shadow="never" class="table-card"><el-table v-loading="loading" :data="rows" stripe><el-table-column prop="request_no" label="申请单号" min-width="210" /><el-table-column label="用户" min-width="130"><template #default="{row}">{{ row.nickname }} ({{ row.user_id }})</template></el-table-column><el-table-column label="金额" width="120"><template #default="{row}">{{ yuan(row.amount) }}</template></el-table-column><el-table-column label="方式" width="100"><template #default="{row}">{{ channelLabel(row.channel) }}</template></el-table-column><el-table-column label="状态" width="110"><template #default="{row}">{{ statusLabel(row.status) }}</template></el-table-column><el-table-column prop="created_at" label="申请时间" min-width="170" /><el-table-column label="操作" width="90"><template #default="{row}"><el-button link type="primary" @click="open(row)">查看</el-button></template></el-table-column></el-table><el-pagination v-model:current-page="page" :total="total" :page-size="20" layout="total, prev, pager, next" @current-change="load" /></el-card>
    <el-drawer :model-value="Boolean(selected)" title="提现申请详情" size="480px" @close="selected = null"><template v-if="selected"><el-descriptions :column="1" border><el-descriptions-item label="申请单号">{{ selected.request_no }}</el-descriptions-item><el-descriptions-item label="用户">{{ selected.nickname }} ({{ selected.user_id }})</el-descriptions-item><el-descriptions-item label="提现金额">{{ yuan(selected.amount) }}</el-descriptions-item><el-descriptions-item label="提现方式">{{ channelLabel(selected.channel) }}</el-descriptions-item><el-descriptions-item label="收款人">{{ selected.account_name }}</el-descriptions-item><el-descriptions-item v-if="selected.channel === 'BANK'" label="银行卡号">{{ selected.card_number }}</el-descriptions-item><el-descriptions-item label="状态">{{ statusLabel(selected.status) }}</el-descriptions-item><el-descriptions-item v-if="selected.transfer_reference" label="转账凭证号">{{ selected.transfer_reference }}</el-descriptions-item><el-descriptions-item v-if="selected.rejection_reason" label="驳回原因">{{ selected.rejection_reason }}</el-descriptions-item></el-descriptions><div v-if="imageUrl" class="receipt"><h3>用户上传的收款码</h3><img :src="imageUrl" alt="用户上传的收款码" /></div><div v-if="selected.status === 'PENDING'" class="actions"><el-alert title="请先在线下完成转账，再标记已转账" type="info" :closable="false" /><el-input v-model="reference" placeholder="线下转账凭证号" maxlength="128" /><el-button type="primary" :loading="busy" @click="complete">已完成线下转账</el-button><el-input v-model="reason" placeholder="驳回原因" maxlength="256" /><el-button type="danger" plain :loading="busy" @click="reject">驳回并退回余额</el-button></div></template></el-drawer>
  </div>
</template>
<style scoped>.toolbar{display:flex;align-items:center;gap:12px}.toolbar h2{margin:0 auto 0 0;font-size:20px}.table-card{margin-top:16px}.table-card :deep(.el-pagination){justify-content:flex-end;margin-top:16px}.receipt{margin-top:20px}.receipt img{max-width:240px;max-height:300px;object-fit:contain}.actions{display:grid;gap:12px;margin-top:22px}</style>
