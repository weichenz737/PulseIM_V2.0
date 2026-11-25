<script setup lang="ts">
import { computed } from 'vue'
import { Icon } from 'vant'
const props = defineProps<{name:string}>()
const names:Record<string,string> = {
  qr_code:'qr', upload:'upgrade', receipt_long:'records-o', description:'description-o',
  lock:'shield-o', arrow_downward:'arrow-down', arrow_upward:'arrow-up', more_horiz:'ellipsis',
  account_balance_wallet:'balance-o', mail:'envelop-o', chat_bubble_outline:'chat-o',
  chevron_right:'arrow', ios_share:'share-o', download:'down', person:'user-o',
  chat:'wechat', credit_card:'credit-pay', add:'plus', info:'info-o',
  database:'balance-list-o', qr_code_scanner:'scan', check_circle:'checked', pending:'clock-o',
}
const name = computed(()=>names[props.name] || props.name)
</script>
<template><Icon :name="name" class="wd-glyph" aria-hidden="true" /></template>
