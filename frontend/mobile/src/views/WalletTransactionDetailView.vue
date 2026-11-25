<script setup lang="ts">
import AppIcon from '@/components/WalletIcon.vue'
import { computed, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { fetchRedPacket, fetchTransfer, fetchWalletTransaction, yuan, type WalletTransaction } from '@/api/wallet'
import WalletPageHeader from '@/components/WalletPageHeader.vue'
import '@/styles/wallet-design.css'

const route = useRoute()
const item = ref<WalletTransaction | null>(null)
const business = ref<Record<string, unknown> | null>(null)
const loading = ref(true)
const error = ref('')

const typeLabel = computed(() => {
  if (item.value?.trade_type === 'RED_PACKET') return '红包'
  if (item.value?.trade_type === 'TRANSFER') return '转账'
  if (item.value?.trade_type === 'WITHDRAWAL') return '提现'
  if (item.value?.trade_type === 'RECHARGE') return '充值'
  return item.value?.direction === 'IN' ? '后台充值' : '后台扣款'
})
const directionLabel = computed(() => item.value?.direction === 'IN' ? '收入' : '支出')
const statusLabel = computed(() => {
  const status = String(business.value?.status || '')
  return ({ ACTIVE: '领取中', FINISHED: '已完成', PENDING: '待收款', RECEIVED: '已收款', EXPIRED: '已过期' } as Record<string, string>)[status] || status
})
const packetTypeLabel = computed(() => {
  const value = String(business.value?.packet_type || '')
  return ({ NORMAL: '普通红包', LUCKY: '拼手气红包', EXCLUSIVE: '专属红包' } as Record<string, string>)[value] || value
})

function formatTime(value?: string) {
  return value ? new Date(value).toLocaleString() : '-'
}

onMounted(async () => {
  try {
    item.value = await fetchWalletTransaction(String(route.params.id))
    if (item.value.trade_type === 'RED_PACKET') {
      business.value = await fetchRedPacket(item.value.trade_no).catch(() => null)
    } else if (item.value.trade_type === 'TRANSFER' && !item.value.trade_no.startsWith('QR')) {
      business.value = await fetchTransfer(item.value.trade_no).catch(() => null)
    }
  } catch (e) {
    error.value = e instanceof Error ? e.message : '收支详情加载失败'
  } finally {
    loading.value = false
  }
})
</script>

<template>
<div class="wallet-design">
  <WalletPageHeader title="账单详情" />
  <main class="wd-main">
    <p v-if="loading" class="wd-empty">加载中…</p><p v-else-if="error || !item" class="wd-empty">{{ error || '账单不存在' }}</p>
    <section v-else class="wd-card wd-detail">
      <div class="wd-detail-hero"><span class="wd-icon" :class="{green:item.direction==='IN'}"><AppIcon :name="item.trade_type==='WITHDRAWAL'?'upload':item.trade_type==='RED_PACKET'?'mail':item.trade_type==='ADMIN_ADJUST'?'account_balance_wallet':'qr_code_scanner'" /></span><h2>{{ typeLabel }}{{ item.trade_type==='TRANSFER'||item.trade_type==='RED_PACKET'?directionLabel:'' }}</h2><strong :class="{'wd-income':item.direction==='IN'}">{{ item.direction==='IN'?'+':'−' }}{{ yuan(item.amount) }}</strong><span class="wd-tag" :class="{pending:business?.status==='PENDING'}">{{ statusLabel || '已完成' }}</span></div>
      <div class="wd-detail-fields"><div><span>交易类型</span><b>{{ typeLabel }}</b></div><div><span>收支类型</span><b>{{ directionLabel }}</b></div><div v-if="item.counterparty_name"><span>交易对象</span><b>{{ item.counterparty_name }}</b></div><div v-if="packetTypeLabel"><span>红包类型</span><b>{{ packetTypeLabel }}</b></div><div v-if="business?.greeting"><span>红包祝福语</span><b>{{ business.greeting }}</b></div><div v-if="item.remark"><span>备注</span><b>{{ item.remark }}</b></div><div><span>交易后可用余额</span><b>{{ yuan(item.balance_after) }}</b></div><div><span>交易时间</span><b>{{ formatTime(item.created_at) }}</b></div><div><span>交易单号</span><b>{{ item.trade_no }}</b></div></div>
    </section>
  </main>
</div>
</template>
