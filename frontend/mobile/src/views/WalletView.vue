<script setup lang="ts">
import AppIcon from '@/components/WalletIcon.vue'
defineOptions({ name: 'WalletView' })
import { computed, ref } from 'vue'
import { useWalletRefresh } from '@/composables/useWalletRefresh'
import { useRouter } from 'vue-router'
import { showToast } from 'vant'
import { fetchWallet, fetchWalletTransactions, fetchWalletOperationsSummary, yuan, type WalletSummary, type WalletTransaction } from '@/api/wallet'
import WalletPageHeader from '@/components/WalletPageHeader.vue'
import WalletLedgerList from '@/components/WalletLedgerList.vue'
import '@/styles/wallet-design.css'
const router = useRouter()
const wallet = ref<WalletSummary>({ balance: 0, hasPaymentPassword: false })
const rows = ref<WalletTransaction[]>([])
const frozen = ref(0)
const loading = ref(true)
let hasLoaded = false
const direction = ref('')
const visibleRows = computed(() => rows.value.filter(r => !direction.value || r.direction === direction.value).slice(0, 5))
const income = computed(() => rows.value.filter(r => r.direction === 'IN').reduce((n,r) => n + r.amount, 0))
const expense = computed(() => rows.value.filter(r => r.direction === 'OUT').reduce((n,r) => n + r.amount, 0))
async function load() {
  if (!hasLoaded) loading.value = true
  try {
    const [summary, transactions, operations] = await Promise.all([fetchWallet(), fetchWalletTransactions(), fetchWalletOperationsSummary()])
    wallet.value = summary
    rows.value = transactions
    frozen.value = operations.frozenBalance
    hasLoaded = true
  } catch (e) { showToast(e instanceof Error ? e.message : '钱包加载失败') }
  finally { loading.value = false }
}
useWalletRefresh(load)
</script>
<template>
  <div class="wallet-design">
    <WalletPageHeader title="我的钱包" fallback="/app/me" />
    <main class="wd-main">
      <section class="wd-balance"><span>可用余额</span><strong>{{ loading ? '—' : yuan(wallet.balance) }}</strong><small v-if="frozen">冻结中 {{ yuan(frozen) }}</small></section>
      <nav class="wd-shortcuts" aria-label="钱包功能"><button class="selected" @click="router.push('/wallet/receive')"><AppIcon name="qr_code" /><b>收款码</b></button><button @click="router.push('/wallet/withdraw')"><AppIcon name="upload" /><b>提现</b></button><button @click="router.push('/wallet/recharge')"><AppIcon name="account_balance_wallet" /><b>充值</b></button><button @click="router.push('/wallet/bills')"><AppIcon name="description" /><b>查账单</b></button></nav>
      <button class="wd-security wd-card" @click="router.push('/wallet/security')"><span class="wd-icon"><AppIcon name="lock" /></span><span><b>支付安全</b><small>提现信息与支付密码管理</small></span><AppIcon name="chevron_right" /></button>
      <section class="wd-totals wd-card"><div><span class="wd-icon green"><AppIcon name="arrow_downward" /></span><span><small>收入</small><b>{{ loading ? '—' : yuan(income) }}</b></span></div><div><span class="wd-icon red"><AppIcon name="arrow_upward" /></span><span><small>支出</small><b>{{ loading ? '—' : yuan(expense) }}</b></span></div></section>
      <section class="wd-card wd-ledger"><div class="wd-section-head"><h2>收支明细</h2><select v-model="direction" aria-label="收支类型"><option value="">全部</option><option value="IN">收入</option><option value="OUT">支出</option></select></div><WalletLedgerList :rows="visibleRows" :loading="loading" /><button v-if="rows.length > 5" class="wd-text-button wd-all" @click="router.push('/wallet/bills')">查看全部账单 <AppIcon name="chevron_right" /></button></section>
    </main>
  </div>
</template>
