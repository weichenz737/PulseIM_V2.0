<script setup lang="ts">
import AppIcon from '@/components/WalletIcon.vue'
import { useRouter } from 'vue-router'
import { yuan, type WalletTransaction } from '@/api/wallet'
defineProps<{ rows: WalletTransaction[]; loading?: boolean; showStatus?: boolean }>()
const router = useRouter()
function typeLabel(row: WalletTransaction) {
  if (row.trade_type === 'ADMIN_ADJUST') return row.direction === 'IN' ? '后台充值' : '后台扣款'
  if (row.trade_type === 'WITHDRAWAL') return '提现'
  if (row.trade_type === 'RECHARGE') return '充值'
  if (row.trade_type === 'RED_PACKET') return row.direction === 'IN' ? '红包收款' : '红包发送'
  return row.direction === 'IN' ? '转账收款' : '转账付款'
}
function label(row: WalletTransaction) {
  const name = row.counterparty_name?.trim()
  return name ? `${name}-${typeLabel(row)}` : typeLabel(row)
}
const icon = (row: WalletTransaction) => row.trade_type === 'RED_PACKET' ? 'mail'
  : ['ADMIN_ADJUST', 'RECHARGE'].includes(row.trade_type) ? 'account_balance_wallet'
  : row.trade_type === 'WITHDRAWAL' ? 'upload' : 'chat_bubble_outline'
const time = (value: string) => new Date(value).toLocaleString('sv-SE').slice(0,16)
</script>
<style scoped>
.wd-row-copy b { overflow-wrap: anywhere; }
.wd-ledger-row > .wd-icon { flex-shrink: 0; }
</style>
<template><div class="wd-ledger-rows"><p v-if="loading" class="wd-empty">加载中…</p><template v-else><button v-for="row in rows" :key="row.id" class="wd-ledger-row" @click="router.push(`/wallet/transactions/${row.id}`)"><span class="wd-icon" :class="{ green: row.trade_type === 'ADMIN_ADJUST', red: row.trade_type === 'RED_PACKET' }"><AppIcon :name="icon(row)" /></span><span class="wd-row-copy"><b>{{ label(row) }}</b><small>{{ time(row.created_at) }}</small></span><strong :class="{ 'wd-income': row.direction === 'IN' }">{{ row.direction === 'IN' ? '+' : '−' }}{{ yuan(row.amount) }}</strong><small v-if="showStatus" class="wd-tag wd-posted">已入账</small></button><p v-if="!rows.length" class="wd-empty">暂无收支记录</p></template></div></template>
