<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { showToast } from 'vant'
import WalletPageHeader from '@/components/WalletPageHeader.vue'
import AppIcon from '@/components/WalletIcon.vue'
import PaymentPasswordDialog from '@/components/PaymentPasswordDialog.vue'
import { fetchWallet, fetchWithdrawalAccounts, fetchWithdrawalAccountImage, saveWithdrawalAccount, type WithdrawalAccount, type WithdrawalChannel } from '@/api/wallet'
import '@/styles/wallet-design.css'

const route = useRoute(), router = useRouter()
const mode = computed(() => route.path.endsWith('/withdrawal-accounts') ? 'accounts' : route.path.endsWith('/payment-password') ? 'password' : 'security')
const hasPassword = ref(false), passwordReady = ref(false), passwordVisible = ref(false)
const channels = [{value:'ALIPAY',label:'支付宝',icon:'alipay'}, {value:'WECHAT',label:'微信',icon:'chat'}, {value:'BANK',label:'银行卡',icon:'credit_card'}] as const
const channel = ref<WithdrawalChannel>(channels.some(c=>c.value===route.query.channel) ? route.query.channel as WithdrawalChannel : 'ALIPAY')
const accounts = ref<WithdrawalAccount[]>([])
const accountName = ref(''), cardNumber = ref(''), imagePreview = ref(''), error = ref('')
const image = ref<File|null>(null), loading = ref(false), saving = ref(false)
const current = computed(()=>accounts.value.find(a=>a.channel===channel.value))
const method = computed(()=>channels.find(c=>c.value===channel.value)!)
const title = computed(()=>mode.value==='accounts'?'提现信息':mode.value==='password'?(hasPassword.value?'修改支付密码':'设置支付密码'):'支付安全')
let objectUrl = '', imageVersion = 0
function clearImage(){ if(objectUrl) URL.revokeObjectURL(objectUrl); objectUrl=''; imagePreview.value='' }
async function selectAccount(){
  const version=++imageVersion
  clearImage(); image.value=null
  accountName.value=current.value?.account_name || ''; cardNumber.value=current.value?.card_number || ''
  if(current.value?.has_receipt_image){
    try {const blob=await fetchWithdrawalAccountImage(channel.value, current.value.updated_at);if(version!==imageVersion)return;objectUrl=URL.createObjectURL(blob);imagePreview.value=objectUrl}
    catch(e){if(version===imageVersion)showToast(e instanceof Error?e.message:'收款码加载失败')}
  }
}
async function load(){
  loading.value=true; error.value=''
  try {
    if(mode.value==='accounts'){accounts.value=await fetchWithdrawalAccounts();await selectAccount()}
    else {hasPassword.value=(await fetchWallet()).hasPaymentPassword;passwordReady.value=true;passwordVisible.value=true}
  }catch(e){error.value=e instanceof Error?e.message:'加载失败'}
  finally{loading.value=false}
}
function pickImage(event:Event){
  const file=(event.target as HTMLInputElement).files?.[0]
  if(!file)return
  if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>5_000_000)return showToast('请选择5MB以内的PNG、JPG或WebP图片')
  ++imageVersion;clearImage();image.value=file;objectUrl=URL.createObjectURL(file);imagePreview.value=objectUrl
}
async function save(){
  if(saving.value||loading.value)return
  if(!accountName.value.trim())return showToast('请填写收款人姓名')
  if(channel.value==='BANK'&&!/^[0-9]{12,32}$/.test(cardNumber.value.replace(/\s/g,'')))return showToast('请填写正确的银行卡号')
  if(channel.value!=='BANK'&&!image.value&&!current.value?.has_receipt_image)return showToast('请上传收款码图片')
  saving.value=true
  try {
    await saveWithdrawalAccount(channel.value,{accountName:accountName.value.trim(),cardNumber:cardNumber.value,receiptImage:image.value})
    accounts.value=await fetchWithdrawalAccounts();await selectAccount();showToast('提现信息已保存')
    if(route.query.from==='withdraw')router.back()
  }catch(e){showToast(e instanceof Error?e.message:'保存失败')}
  finally{saving.value=false}
}
onMounted(load)
watch(()=>route.path,()=>{passwordReady.value=false;void load()})
watch(channel,()=>{void selectAccount()})
onUnmounted(()=>{++imageVersion;clearImage()})
</script>

<template>
<div class="wallet-design">
  <WalletPageHeader :title="title" :fallback="mode==='security'?'/wallet':'/wallet/security'" />
  <main class="wd-main">
    <div v-if="error" class="wd-error">{{ error }} <button class="wd-text-button" @click="load">重试</button></div>
    <template v-if="mode==='security'">
      <section class="wd-card wd-security-menu">
        <button class="wd-security" @click="router.push('/wallet/security/withdrawal-accounts')"><span class="wd-icon"><AppIcon name="credit_card" /></span><span><b>提现信息</b><small>维护支付宝、微信和银行卡收款信息</small></span><AppIcon name="chevron_right" /></button>
        <button class="wd-security" @click="router.push('/wallet/security/payment-password')"><span class="wd-icon"><AppIcon name="lock" /></span><span><b>{{ hasPassword?'修改支付密码':'设置支付密码' }}</b><small>{{ hasPassword?'已设置支付密码':'设置6位数字支付密码' }}</small></span><AppIcon name="chevron_right" /></button>
      </section>
    </template>
    <template v-else-if="mode==='accounts'">
      <section class="wd-card wd-form">
        <div class="wd-channel-grid"><button v-for="c in channels" :key="c.value" :disabled="saving||loading" :class="{active:channel===c.value}" @click="channel=c.value"><AppIcon :name="c.icon" /><b>{{ c.label }}</b><small>{{ accounts.some(a=>a.channel===c.value)?'已填写':'未填写' }}</small></button></div>
        <p v-if="loading" class="wd-empty">加载中…</p>
        <template v-else>
          <h2 class="wd-form-heading">{{ method.label }}收款信息</h2>
          <label>{{ channel==='BANK'?'持卡人姓名':'收款人姓名' }}<input v-model="accountName" :disabled="saving" maxlength="100" placeholder="请填写真实姓名" /></label>
          <label v-if="channel==='BANK'">银行卡号<input v-model="cardNumber" :disabled="saving" inputmode="numeric" placeholder="请输入银行卡号" /></label>
          <template v-else><label>收款码图片</label><div class="wd-upload"><img v-if="imagePreview" :src="imagePreview" :alt="`${method.label}收款码`" /><span v-else-if="current?.has_receipt_image" class="wallet-image-placeholder" aria-label="收款码图片"></span><label><AppIcon name="add" />{{ current?.has_receipt_image||image?'重新上传':'上传收款码' }}<input type="file" accept="image/png,image/jpeg,image/webp" :disabled="saving" @change="pickImage" /></label></div><small>请上传{{ method.label }}收款码图片，大小不超过5MB。</small></template>
          <p class="wd-note"><AppIcon name="info" />提现时将使用这里保存的收款信息。修改资料不会改变已提交的提现申请。</p>
          <button class="wd-primary" :disabled="saving" @click="save">{{ saving?'保存中…':'保存提现信息' }}</button>
        </template>
      </section>
    </template>
    <PaymentPasswordDialog v-else-if="passwordReady" v-model="passwordVisible" embedded :has-password="hasPassword" @success="router.back()" />
  </main>
</div>
</template>
