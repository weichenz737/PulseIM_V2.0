<script setup lang="ts">
import AppIcon from '@/components/WalletIcon.vue'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useWalletRefresh } from '@/composables/useWalletRefresh'
import { useQrReceipts } from '@/composables/useQrReceipts'
import { onBeforeRouteLeave, useRoute, useRouter } from 'vue-router'
import { showConfirmDialog, showToast } from 'vant'
import { useUserStore } from '@/stores/user'
import { renderQrDataUrl, saveQrImageToDevice } from '@/utils/qrcode'
import { renderQrPoster } from '@/utils/qrPoster'
import { toastForSaveResult } from '@/utils/saveMedia'
import UserAvatar from '@/components/UserAvatar.vue'
import { fetchWallet, fetchWalletOperationsSummary, fetchQrRecipient, fetchWalletTransactions, fetchWithdrawals, fetchWithdrawalAccounts, fetchWithdrawalAccountImage, requestWithdrawalFromAccount, sendQrTransfer, yuan, type WalletTransaction, type WithdrawalRecord, type WithdrawalAccount, type WithdrawalChannel } from '@/api/wallet'
import WalletLedgerList from '@/components/WalletLedgerList.vue'
import WalletPageHeader from '@/components/WalletPageHeader.vue'
import PaymentConfirmDialog from '@/components/PaymentConfirmDialog.vue'
import '@/styles/wallet-design.css'
const route = useRoute(), router = useRouter(), user = useUserStore()
const mode = computed(() => route.path.endsWith('/receive') ? 'receive' : route.path.includes('/pay/') ? 'pay' : route.path.endsWith('/withdraw') ? 'withdraw' : route.path.endsWith('/withdrawals') ? 'withdrawals' : 'bills')
const receiveState = useQrReceipts()
const { receipts, loading: receiptsLoading, error: receiptsError } = receiveState
const savingQr = ref(false)
let receivePoll: ReturnType<typeof setInterval> | undefined
watch(() => `${mode.value}:${user.userId}`, () => { receiveState.reset(); qr.value = '' }, { flush: 'sync' })
onMounted(() => { receivePoll = setInterval(() => { if (mode.value === 'receive' && document.visibilityState === 'visible') void receiveState.refresh() }, 8000) })
onUnmounted(() => { clearInterval(receivePoll); receiveState.reset() })
const stage = ref(1)
const selected = ref<WithdrawalRecord|null>(null)
const title = computed(() => selected.value ? '账单详情' : mode.value === 'withdraw' ? '提现' : mode.value === 'pay' ? (stage.value === 1 ? '向好友转账' : '确认转账') : mode.value === 'receive' ? '我的收款码' : mode.value === 'withdrawals' ? '提现记录' : route.query.type === 'recharge' ? '充值记录' : '账单')
const balance=ref(0), frozen=ref(0), qr=ref(''), amount=ref(String(route.query.amount || '')), remark=ref(''), password=ref('')
const recipient=ref<{id:number;nickname:string;pulse_id:string}|null>(null)
const channel=ref<WithdrawalChannel>(['ALIPAY','WECHAT','BANK'].includes(String(route.query.channel)) ? route.query.channel as WithdrawalChannel : 'ALIPAY')
const accounts=ref<WithdrawalAccount[]>([]), accountImage=ref('')
const activeAccount=computed(()=>accounts.value.find(a=>a.channel===channel.value))
let receiptVersion=0
const rows=ref<WalletTransaction[]>([]), withdrawals=ref<WithdrawalRecord[]>([])
const type=ref(route.query.type==='recharge'?'ADMIN_ADJUST':'')
const dateMode=ref('month'), date=ref(new Date().toLocaleDateString('sv-SE').slice(0,7)), from=ref(''), to=ref('')
const page=ref(1), hasMore=ref(false), busy=ref(false), loading=ref(false), error=ref(''), confirmVisible=ref(false)
let version=0
const cents=computed(()=>/^\d+(\.\d{1,2})?$/.test(amount.value.trim())?Math.round(Number(amount.value)*100):0)
const income=computed(()=>rows.value.filter(r=>r.direction==='IN').reduce((n,r)=>n+r.amount,0))
const expense=computed(()=>rows.value.filter(r=>r.direction==='OUT').reduce((n,r)=>n+r.amount,0))
const channels=[{value:'ALIPAY',label:'支付宝',icon:'alipay'},{value:'WECHAT',label:'微信',icon:'chat'},{value:'BANK',label:'银行卡',icon:'credit_card'}] as const
const channelLabel=(v:string)=>channels.find(c=>c.value===v)?.label||v
const statusLabel=(v:string)=>({PENDING:'待处理',COMPLETED:'已转账',REJECTED:'已驳回'} as Record<string,string>)[v]||v
const time=(v:string)=>new Date(v).toLocaleString('sv-SE').slice(0,16)
const tabs=[{value:'',label:'全部',icon:''},{value:'RECHARGE',label:'充值',icon:'account_balance_wallet'},{value:'ADMIN_ADJUST',label:'后台充值',icon:'database'},{value:'WITHDRAWAL',label:'提现',icon:'upload'},{value:'TRANSFER',label:'转账',icon:'qr_code_scanner'},{value:'RED_PACKET',label:'红包',icon:'mail'}]
const dateLabel=computed(()=>dateMode.value==='month'?date.value.replace('-','年')+'月':dateMode.value==='year'?date.value+'年':dateMode.value==='day'?date.value:'自定义时间')
function billParams(nextPage:number){
  let start=from.value,end=to.value
  if(dateMode.value==='month'){start=date.value+'-01';const [y,m]=date.value.split('-').map(Number);end=date.value+'-'+new Date(y,m,0).getDate()}
  if(dateMode.value==='year'){start=date.value+'-01-01';end=date.value+'-12-31'}
  if(dateMode.value==='day')start=end=date.value
  return {type:type.value||undefined,direction:route.query.type==='recharge'?'IN':undefined,from:start?start+'T00:00:00+08:00':undefined,to:end?end+'T23:59:59.999+08:00':undefined,page:nextPage,size:50}
}
async function loadBills(append=false){const request=++version;loading.value=true;error.value='';try{const nextPage=append?page.value+1:1;const next=await fetchWalletTransactions(billParams(nextPage));if(request!==version)return;rows.value=append?[...rows.value,...next]:next;page.value=nextPage;hasMore.value=next.length===50}catch(e){error.value=e instanceof Error?e.message:'账单加载失败'}finally{if(request===version)loading.value=false}}
async function loadReceiveQr(){
  const owner = user.userId
  if (!owner || qr.value) return
  const image = await renderQrDataUrl(`pulse://wallet/receive/${owner}`, 640)
  if (mode.value === 'receive' && user.userId === owner) qr.value = image
}
async function load(){error.value='';try{if(mode.value==='receive'){await Promise.all([receiveState.refresh(), loadReceiveQr()])}else if(mode.value==='pay'){recipient.value=await fetchQrRecipient(String(route.params.userId));balance.value=(await fetchWallet()).balance}else{const [wallet,summary,requests,savedAccounts]=await Promise.all([fetchWallet(),fetchWalletOperationsSummary(),fetchWithdrawals(),mode.value==='withdraw'?fetchWithdrawalAccounts():Promise.resolve([])]);accounts.value=savedAccounts;balance.value=wallet.balance;frozen.value=summary.frozenBalance;withdrawals.value=requests;if(mode.value==='bills')await loadBills()}}catch(e){error.value=e instanceof Error?e.message:'加载失败'}}
useWalletRefresh(load)
onBeforeRouteLeave((to)=>{
  if(busy.value || to.path!=='/wallet') return true
  if(selected.value){selected.value=null;return false}
  if(stage.value>1){stage.value--;password.value='';return false}
  return true
})
watch(()=>route.fullPath,()=>{stage.value=1;selected.value=null;if(mode.value==='withdraw'){amount.value=String(route.query.amount||amount.value);if(['ALIPAY','WECHAT','BANK'].includes(String(route.query.channel)))channel.value=route.query.channel as WithdrawalChannel}type.value=route.query.type==='recharge'?'ADMIN_ADJUST':'';void load()})
watch([type,date,from,to],()=>{if(mode.value==='bills')void loadBills()})
function changeDateMode(){date.value=new Date().toLocaleDateString('sv-SE').slice(0,dateMode.value==='year'?4:dateMode.value==='month'?7:10);if(mode.value==='bills')void loadBills()}
function back(){if(selected.value){selected.value=null;return}if(stage.value>1){stage.value--;password.value='';return}router.back()}
function next(){if(cents.value<=0)return showToast('请输入正确的金额');if(cents.value>balance.value)return showToast('可用余额不足');stage.value=2}
function prepareQrPayment(){if(busy.value)return;if(!recipient.value)return showToast('收款方尚未加载');if(cents.value<=0)return showToast('请输入正确的金额');if(cents.value>balance.value)return showToast('可用余额不足');confirmVisible.value=true}
async function confirmPayment(code:string){if(mode.value==='pay')confirmVisible.value=false;await submit(code)}
async function manageAccount(){
  await router.replace({path:'/wallet/withdraw',query:{channel:channel.value,amount:amount.value}})
  await router.push({path:'/wallet/security/withdrawal-accounts',query:{channel:channel.value,from:'withdraw'}})
}
async function promptAccount(){
  try{await showConfirmDialog({title:'请先填写提现信息',message:`尚未填写${channelLabel(channel.value)}收款信息，请前往支付安全中维护。`,confirmButtonText:'去填写',cancelButtonText:'取消'});await manageAccount()}catch{/* cancelled */}
}
function chooseChannel(value:WithdrawalChannel){channel.value=value;if(!accounts.value.some(a=>a.channel===value))void promptAccount()}
function prepareWithdrawal(){if(!activeAccount.value)return void promptAccount();if(cents.value<=0)return showToast('请输入正确的金额');if(cents.value>balance.value)return showToast('可用余额不足');confirmVisible.value=true}
watch(activeAccount,async(account)=>{
  const request=++receiptVersion
  if(accountImage.value)URL.revokeObjectURL(accountImage.value)
  accountImage.value=''
  if(account?.has_receipt_image){try{const blob=await fetchWithdrawalAccountImage(account.channel, account.updated_at);if(request===receiptVersion)accountImage.value=URL.createObjectURL(blob)}catch(e){if(request===receiptVersion)showToast(e instanceof Error?e.message:'收款码加载失败')}}
})
onUnmounted(()=>{++receiptVersion;if(accountImage.value)URL.revokeObjectURL(accountImage.value)})
let paymentAttempt: { fingerprint: string; id: string } | null = null
function paymentRequestId() {
  const fingerprint = JSON.stringify([mode.value,recipient.value?.id,cents.value,remark.value,channel.value])
  if (!paymentAttempt || paymentAttempt.fingerprint !== fingerprint) paymentAttempt = { fingerprint, id: crypto.randomUUID() }
  return paymentAttempt.id
}
async function submit(paymentPassword?:string){if(busy.value)return;const code=paymentPassword||password.value;if(!/^\d{6}$/.test(code))return showToast('请输入6位支付密码');busy.value=true;try{if(mode.value==='pay'){if(!recipient.value)return;await sendQrTransfer({clientRequestId:paymentRequestId(),receiverId:recipient.value.id,amount:cents.value,remark:remark.value,paymentPassword:code});paymentAttempt=null;showToast('转账成功');router.replace('/wallet/bills')}else{await requestWithdrawalFromAccount({clientRequestId:paymentRequestId(),amount:cents.value,channel:channel.value,paymentPassword:code});paymentAttempt=null;confirmVisible.value=false;showToast('提现申请已提交');router.replace('/wallet/withdrawals')}}catch(e){showToast(e instanceof Error?e.message:'提交失败')}finally{busy.value=false;password.value=''}}
async function saveQr(){
  if(savingQr.value || !qr.value)return
  savingQr.value=true
  const identity={userId:user.userId,nickname:user.nickname,pulseId:user.pulseId,avatar:user.avatar}
  try{
    const poster=await renderQrPoster(`pulse://wallet/receive/${identity.userId}`,identity,'payment')
    const result=await saveQrImageToDevice(poster,`Pulse收款码-${identity.pulseId}.png`)
    const message=toastForSaveResult(result);if(message)showToast(message)
  }catch(e){showToast(e instanceof Error?e.message:'保存失败')}finally{savingQr.value=false}
}
const receiptTime=(value:string)=>new Date(value).toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false})
const filteredRequests=computed(()=>{if(route.query.type==='recharge'||(type.value&&type.value!=='WITHDRAWAL'))return [];const params=billParams(1);return withdrawals.value.filter(w=>w.status!=='COMPLETED'&&(!params.from||new Date(w.created_at)>=new Date(params.from))&&(!params.to||new Date(w.created_at)<=new Date(params.to)))})
</script>
<template>
<div class="wallet-design" :class="{'wd-collect-page':mode==='receive'}">
  <WalletPageHeader :title="title" :back-action="back"><button v-if="mode==='withdraw'" class="header-btn" aria-label="提现记录" @click="router.push('/wallet/withdrawals')"><AppIcon name="receipt_long" /></button><span v-else class="spacer" /></WalletPageHeader>
  <main class="wd-main">
    <div v-if="error" class="wd-error">{{ error }} <button class="wd-text-button" @click="load">重试</button></div>
    <template v-if="selected">
      <section class="wd-card wd-detail">
        <div class="wd-detail-hero"><span class="wd-icon"><AppIcon name="upload" /></span><h2>提现申请</h2><strong>{{ selected.status==='PENDING'?'冻结 ':selected.status==='REJECTED'?'已退回 ':'−' }}{{ yuan(selected.amount) }}</strong><span class="wd-tag" :class="{pending:selected.status==='PENDING',rejected:selected.status==='REJECTED'}">{{ statusLabel(selected.status) }}</span></div>
        <div class="wd-progress"><span class="active"><AppIcon name="check_circle" />提交申请</span><span class="active"><AppIcon name="pending" />{{ selected.status==='PENDING'?'审核处理中':'处理完成' }}</span><span :class="{active:selected.status!=='PENDING'}"><AppIcon name="check_circle" />{{ selected.status==='REJECTED'?'余额退回':'提现完成' }}</span></div>
        <div class="wd-detail-fields"><div><span>提现方式</span><b>{{ channelLabel(selected.channel) }}</b></div><div><span>收款人</span><b>{{ selected.account_name.slice(0,1) }}**</b></div><div v-if="selected.card_last4"><span>银行卡尾号</span><b>{{ selected.card_last4 }}</b></div><div><span>提交时间</span><b>{{ time(selected.created_at) }}</b></div><div><span>申请编号</span><b>{{ selected.request_no }}</b></div><div><span>资金状态</span><b>{{ selected.status==='PENDING'?'冻结中（待处理）':selected.status==='COMPLETED'?'已扣款':'已退回可用余额' }}</b></div><div v-if="selected.rejection_reason"><span>驳回原因</span><b>{{ selected.rejection_reason }}</b></div></div>
      </section>
    </template>
    <template v-else-if="mode==='receive'">
      <p class="wd-collect-intro">让好友扫一扫，向我转账</p>
      <section class="wd-card wd-receive wd-collect-card">
        <div class="wd-profile"><UserAvatar :src="user.avatar" :name="user.nickname" :user-id="user.userId" :size="54" /><span><b>{{ user.nickname }}</b><small>Pulse ID: {{ user.pulseId || user.userId }}</small></span></div>
        <div class="wd-qr wd-collect-qr" :aria-busy="!qr">
          <img v-if="qr" :src="qr" alt="我的收款码" /><span v-else role="status">正在生成收款码…</span>
        </div>
        <p>使用 Pulse 扫一扫，向我转账</p>
        <div class="wd-receive-actions wd-collect-actions"><button class="wd-collect-wallet" @click="router.push('/wallet')"><AppIcon name="account_balance_wallet" />我的钱包</button><button :disabled="!qr || savingQr" @click="saveQr"><AppIcon name="download" />{{ savingQr?'保存中…':'保存收款码' }}</button></div>
      </section>
      <section class="wd-card wd-collect-receipts" aria-live="polite">
        <div class="wd-section-head"><h2>本次收款</h2><small v-if="receipts.length">{{ receipts.length }}笔</small></div>
        <div v-if="receiptsError" class="wd-error">{{ receiptsError }} <button class="wd-text-button" @click="receiveState.refresh">重试</button></div>
        <p v-if="!receipts.length && receiptsLoading" class="wd-empty">正在连接收款服务…</p>
        <div v-else-if="!receipts.length && !receiptsError" class="wd-collect-empty"><b>等待扫码付款</b><small>支付成功后，将显示付款人、金额和时间</small></div>
        <div v-for="receipt in receipts" :key="receipt.id" class="wd-collect-row">
          <UserAvatar :src="receipt.payer_avatar" :name="receipt.payer_name" :user-id="receipt.payer_id" :size="40" />
          <span class="wd-collect-payer"><b>{{ receipt.payer_name }}</b><small>{{ receiptTime(receipt.created_at) }}</small></span>
          <strong class="wd-income">+{{ yuan(receipt.amount) }}</strong>
        </div>
      </section>
      <p class="wd-collect-footer">本次进入页面后的收款记录，更多记录请前往我的钱包。</p>
    </template>
    <template v-else-if="mode==='withdraw'">
      <section class="wd-balance"><span>可用余额</span><strong>{{ yuan(balance) }}</strong><small v-if="frozen">冻结中 {{ yuan(frozen) }}</small></section>
      <section class="wd-form wd-card">
        <h2 class="wd-form-heading">选择提现方式</h2>
        <div class="wd-channel-grid"><button v-for="c in channels" :key="c.value" :disabled="busy" :class="{active:channel===c.value}" @click="chooseChannel(c.value)"><AppIcon :name="c.icon" /><b>{{ c.label }}</b></button></div>
        <section v-if="activeAccount" class="wd-saved-account">
          <div class="wd-section-head"><h2>{{ channelLabel(channel) }}收款信息</h2><button class="wd-text-button" @click="manageAccount">修改</button></div>
          <div class="wd-detail-fields"><div><span>{{ channel==='BANK'?'持卡人姓名':'收款人姓名' }}</span><b>{{ activeAccount.account_name }}</b></div><div v-if="channel==='BANK'"><span>银行卡号</span><b>{{ activeAccount.card_number?.replace(/\s/g,'').replace(/.(?=.{4})/g,'*') }}</b></div></div>
          <img v-if="accountImage" class="wd-saved-qr" :src="accountImage" :alt="`${channelLabel(channel)}收款码`" />
          <div v-else-if="activeAccount.has_receipt_image" class="wd-saved-qr wallet-image-placeholder" aria-label="收款码图片"></div>
        </section>
        <div v-else class="wd-note"><AppIcon name="info" /><span>尚未填写{{ channelLabel(channel) }}提现信息。<button class="wd-text-button" @click="manageAccount">去填写</button></span></div>
        <label>提现金额<input v-model="amount" class="wd-money-input" inputmode="decimal" placeholder="¥ 0.00" /></label>
        <div class="wd-amount-meta"><span>可提现余额：{{ yuan(balance) }}</span><button class="wd-text-button" @click="amount=(balance/100).toFixed(2)">全部提现</button></div>
        <p class="wd-note"><AppIcon name="info" />提交后金额冻结，预计到账以管理员处理结果为准。</p>
        <button class="wd-primary" :disabled="busy" @click="prepareWithdrawal">提交提现申请</button>
      </section>
    </template>
    <template v-else-if="mode==='pay'">
      <section class="wd-card wd-form"><div v-if="recipient" class="wd-pay-person"><span class="wd-avatar"><AppIcon name="person" /></span><span><b>{{ recipient.nickname }}</b><small>Pulse ID: {{ recipient.pulse_id || recipient.id }}</small></span><span class="wd-tag">收款方</span></div>
      <template v-if="stage===1"><label>转账金额<input v-model="amount" class="wd-money-input" inputmode="decimal" placeholder="¥ 0.00" /></label><label>转账备注（选填）<input v-model="remark" maxlength="128" placeholder="请输入备注，便于双方查看" /></label><label>付款钱包<span class="wd-channel-select"><span class="wd-icon"><AppIcon name="account_balance_wallet" /></span><span>我的钱包<small style="display:block">可用余额 {{ yuan(balance) }}</small></span></span></label><button class="wd-primary" :disabled="!recipient" @click="next">下一步</button></template>
      <template v-else><div class="wd-confirm-amount"><p>转账金额</p><strong>{{ yuan(cents) }}</strong></div><div class="wd-detail-fields"><div><span>付款钱包</span><b>我的钱包</b></div><div><span>可用余额</span><b>{{ yuan(balance) }}</b></div></div><button type="button" class="wd-text-button" :disabled="busy" @click="prepareQrPayment">请输入支付密码</button><button class="wd-primary" :disabled="busy" @click="prepareQrPayment">{{ busy?'转账中…':'确认转账' }}</button></template></section>
    </template>
    <template v-else-if="mode==='withdrawals'"><section class="wd-card wd-ledger"><div class="wd-section-head"><h2>提现记录</h2></div><button v-for="w in withdrawals" :key="w.id" class="wd-history-row" @click="selected=w"><span><b>{{ channelLabel(w.channel) }}提现</b><small>{{ time(w.created_at) }}</small></span><span><b>{{ yuan(w.amount) }}</b><small>{{ statusLabel(w.status) }}</small></span></button><p v-if="!withdrawals.length" class="wd-empty">暂无提现记录</p></section></template>
    <template v-else>
      <section class="wd-balance wd-bill-hero"><span><b>{{ dateLabel }}</b><small>已加载账单收支汇总</small></span><span><small>收入</small><b>{{ yuan(income) }}</b></span><span><small>支出</small><b>{{ yuan(expense) }}</b></span></section>
      <nav v-if="route.query.type!=='recharge'" class="wd-bill-tabs" aria-label="账单类型"><button v-for="tab in tabs" :key="tab.value" :class="{active:type===tab.value}" @click="type=tab.value"><AppIcon v-if="tab.icon" :name="tab.icon" />{{ tab.label }}</button></nav>
      <div class="wd-bill-filter"><span>时间范围</span><select v-model="dateMode" aria-label="时间范围" @change="changeDateMode"><option value="month">月度</option><option value="year">年度</option><option value="day">按日</option><option value="range">自定义</option></select><template v-if="dateMode==='range'"><input v-model="from" type="date" aria-label="开始日期" /><input v-model="to" type="date" aria-label="结束日期" /></template><input v-else v-model="date" :type="dateMode==='year'?'number':dateMode==='month'?'month':'date'" aria-label="日期" /></div>
      <section class="wd-totals wd-card wd-bills-totals"><div><span class="wd-icon green"><AppIcon name="arrow_downward" /></span><span><small>收入</small><b>{{ yuan(income) }}</b></span></div><div><span class="wd-icon red"><AppIcon name="arrow_upward" /></span><span><small>支出</small><b>{{ yuan(expense) }}</b></span></div><div><span class="wd-icon"><AppIcon name="lock" /></span><span><small>冻结中</small><b>{{ yuan(frozen) }}</b></span></div></section>
      <section class="wd-card wd-ledger"><div class="wd-section-head"><h2>账单列表</h2><button class="wd-text-button" @click="router.push('/wallet/withdrawals')">提现记录</button></div><button v-for="w in filteredRequests" :key="w.request_no" class="wd-history-row" @click="selected=w"><span><b>提现申请</b><small>{{ time(w.created_at) }}</small></span><span><b>{{ w.status==='PENDING'?'冻结 ':'退回 ' }}{{ yuan(w.amount) }}</b><small>{{ statusLabel(w.status) }}</small></span></button><WalletLedgerList :rows="rows" :loading="loading && page===1" show-status /><button v-if="hasMore" class="wd-text-button wd-all" :disabled="loading" @click="loadBills(true)">{{ loading?'加载中…':'加载更多' }}</button></section>
    </template>
  </main>
  <PaymentConfirmDialog v-model="confirmVisible" :amount="cents" :description="mode==='pay'?'转账':`提现至${channelLabel(channel)}`" :submitting="busy" @confirm="confirmPayment" @forgot="router.push('/wallet/security/payment-password')" />
</div>
</template>
<style scoped>
.wd-collect-intro{text-align:center;color:var(--pulse-text-secondary);font-size:14px;margin:0 0 8px}
.wd-collect-card{padding:18px 13px 16px}.wd-collect-card .wd-profile{justify-content:center;padding:0;margin:0 0 10px;gap:14px}.wd-collect-card .wd-profile>span{min-width:0;overflow-wrap:anywhere}.wd-collect-card .wd-profile b{font-size:21px}.wd-collect-card .wd-profile small{font-size:13px}
.wd-collect-card .wd-collect-qr{display:grid;place-items:center;aspect-ratio:1;width:248px;max-width:84%;height:auto;margin:0 auto 8px;image-rendering:pixelated}.wd-collect-qr img{display:block;width:100%;height:100%;object-fit:contain}.wd-collect-qr span{color:var(--pulse-text-secondary);font-size:13px}.wd-collect-card>p{font-size:14px;margin:8px 0 16px}.wd-collect-actions{gap:8px}.wd-collect-actions button{min-height:46px;border-radius:12px;font-size:15px;font-weight:600}.wd-collect-actions .wd-collect-wallet{background:#0084ff;color:white;border-color:#0084ff}.wd-collect-wallet :deep(.wd-glyph){color:white}
.wd-collect-receipts{padding:4px 16px 8px}.wd-collect-receipts .wd-section-head{padding:14px 0}.wd-collect-receipts h2{font-size:18px}.wd-collect-receipts small{color:var(--pulse-text-secondary)}.wd-collect-empty{display:grid;gap:8px;text-align:center;padding:20px 0 24px}.wd-collect-empty b{font-size:15px;font-weight:500}.wd-collect-empty small{font-size:12px}
.wd-collect-row{display:flex;align-items:center;gap:12px;padding:16px 0;border-top:1px solid var(--pulse-divider)}.wd-collect-payer{min-width:0;flex:1;display:grid;gap:5px}.wd-collect-payer b{overflow-wrap:anywhere;font-size:16px}.wd-collect-payer small{font-size:12px}.wd-collect-row strong{white-space:nowrap;font-size:18px}.wd-collect-footer{font-size:11px;line-height:1.6;text-align:center;color:var(--pulse-text-secondary);margin:6px 4px}
</style>
