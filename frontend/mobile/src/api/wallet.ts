import { cachedDisplayImage } from '@/utils/displayImageCache'
import { currentLocalUser } from '@/localMessages/repository'
import http, { getToken, refreshTokenIfNeeded, type ApiResult } from './http'
import { API_BASE_URL, initializeServerOrigin } from '@/config/endpoints'
import { isNativeApp, nativeUploadForm } from '@/native'
import { fetchBinaryResponse } from '../../../shared/resumableDownload'
import { notifyWalletChanged } from '@/utils/walletUpdates'

export type WithdrawalChannel = 'ALIPAY' | 'WECHAT' | 'BANK'
export interface WithdrawalAccount {
  channel: WithdrawalChannel
  account_name: string
  card_number?: string
  has_receipt_image: boolean
  updated_at: string
}
export async function fetchWithdrawalAccounts(): Promise<WithdrawalAccount[]> {
  const { data } = await http.get<ApiResult<WithdrawalAccount[]>>('/v1/wallet/withdrawal-accounts')
  return data.data || []
}
export async function fetchWithdrawalAccountImage(channel: WithdrawalChannel, updatedAt?: string): Promise<Blob> {
  if (!updatedAt) return downloadWithdrawalImage(channel)
  return cachedDisplayImage(currentLocalUser(), 'withdrawal-account:' + channel, updatedAt, async () => ({
    value: await downloadWithdrawalImage(channel),
  }))
}
async function downloadWithdrawalImage(channel: WithdrawalChannel): Promise<Blob> {
  await initializeServerOrigin()
  const token = await refreshTokenIfNeeded() || getToken()
  const response = await fetchBinaryResponse(`${API_BASE_URL}/v1/wallet/withdrawal-accounts/${channel}/receipt-image`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  })
  if (!response.ok) throw new Error('收款码图片加载失败，请重试')
  return response.blob()
}
export async function saveWithdrawalAccount(channel: WithdrawalChannel, payload: {accountName:string;cardNumber:string;receiptImage:File|null}) {
  const form = new FormData()
  form.append('accountName', payload.accountName)
  form.append('cardNumber', payload.cardNumber)
  if (payload.receiptImage) form.append('receiptImage', payload.receiptImage)
  const path = `/v1/wallet/withdrawal-accounts/${channel}`
  if (isNativeApp) {
    await initializeServerOrigin()
    const token = await refreshTokenIfNeeded() || getToken()
    await nativeUploadForm<ApiResult<null>>(`${API_BASE_URL}${path}`, form, token)
  } else await http.post(path, form)
}
export async function requestWithdrawalFromAccount(payload: {clientRequestId:string;amount:number;channel:WithdrawalChannel;paymentPassword:string}) {
  const { data } = await http.post<ApiResult<{requestNo:string}>>('/v1/wallet/withdrawals/from-account', payload)
  return data.data
}

export interface WalletSummary { balance: number; hasPaymentPassword: boolean }
export interface WithdrawalRecord {
  id: number; request_no: string; amount: number; channel: string; account_name: string
  card_last4?: string; status: string; rejection_reason?: string; created_at: string
}
export interface WalletAmountConfig {
  redPacketMaxCents: number
  transferMaxCents: number
}
export interface WalletTransaction {
  id: number; trade_no: string; direction: 'IN'|'OUT'; trade_type: 'RED_PACKET'|'TRANSFER'|'ADMIN_ADJUST'|'WITHDRAWAL'|'RECHARGE'
  amount: number; balance_after: number; counterparty_user_id?: number; counterparty_name?: string
  conversation_id?: number; remark?: string; created_at: string
}
export interface QrReceipt {
  id: string; trade_no: string; amount: number; created_at: string
  payer_id: string; payer_name: string; payer_pulse_id?: string; payer_avatar?: string
}
export async function beginQrReceiveSession() {
  const { data } = await http.get<ApiResult<{ cursor: string }>>('/v1/wallet/receive-session')
  return data.data
}
export async function fetchQrReceipts(afterId: string) {
  const { data } = await http.get<ApiResult<{ items: QrReceipt[]; cursor: string; hasMore: boolean }>>('/v1/wallet/receive-payments', { params: { afterId } })
  return data.data
}
export async function fetchWallet(): Promise<WalletSummary> {
  const { data } = await http.get<ApiResult<WalletSummary>>('/v1/wallet'); return data.data
}
export async function fetchWalletOperationsSummary(): Promise<{frozenBalance:number}> {
  const { data } = await http.get<ApiResult<{frozenBalance:number}>>('/v1/wallet/operations-summary'); return data.data
}
export async function fetchQrRecipient(userId: string) {
  const { data } = await http.get<ApiResult<{id:number;nickname:string;pulse_id:string}>>(`/v1/wallet/receive/${userId}`); return data.data
}
export async function sendQrTransfer(payload: {clientRequestId:string;receiverId:number;amount:number;remark:string;paymentPassword:string}) {
  const { data } = await http.post<ApiResult<{tradeNo:string;amount:number}>>('/v1/wallet/qr-transfers', payload)
  notifyWalletChanged()
  return data.data
}
export async function fetchWithdrawals(): Promise<WithdrawalRecord[]> {
  const { data } = await http.get<ApiResult<WithdrawalRecord[]>>('/v1/wallet/withdrawals'); return data.data || []
}
export async function requestWithdrawal(payload: {clientRequestId:string;amount:number;channel:string;accountName:string;cardNumber:string;receiptImage:File|null;paymentPassword:string}) {
  const form = new FormData()
  form.append('clientRequestId', payload.clientRequestId)
  form.append('amount', String(payload.amount)); form.append('channel', payload.channel)
  form.append('accountName', payload.accountName); form.append('cardNumber', payload.cardNumber)
  form.append('paymentPassword', payload.paymentPassword)
  if (payload.receiptImage) form.append('receiptImage', payload.receiptImage)
  if (isNativeApp) {
    await initializeServerOrigin()
    const token = await refreshTokenIfNeeded()
    const data = await nativeUploadForm<ApiResult<{requestNo:string}>>(
      `${API_BASE_URL}/v1/wallet/withdrawals`, form, token || getToken(),
    )
    return data.data
  }
  const { data } = await http.post<ApiResult<{requestNo:string}>>('/v1/wallet/withdrawals', form)
  return data.data
}

let cachedWalletAmountConfig: WalletAmountConfig | null = null

export async function fetchWalletAmountConfig(force = false): Promise<WalletAmountConfig> {
  if (!force && cachedWalletAmountConfig) return cachedWalletAmountConfig
  try {
    const { data } = await http.get<ApiResult<WalletAmountConfig>>('/v1/wallet/config')
    const config = {
      redPacketMaxCents: Number(data.data?.redPacketMaxCents || 20000),
      transferMaxCents: Number(data.data?.transferMaxCents || 1000000),
    }
    cachedWalletAmountConfig = config
    return config
  } catch {
    if (cachedWalletAmountConfig) return cachedWalletAmountConfig
    return { redPacketMaxCents: 20000, transferMaxCents: 1000000 }
  }
}
export async function setPaymentPassword(password: string, oldPassword?: string) {
  await http.put('/v1/wallet/payment-password', { password, oldPassword })
}
export async function resetPaymentPassword(code:string,password:string) {
  await http.post('/v1/wallet/payment-password/reset',{code,password})
}
export async function fetchWalletTransactions(params: {type?:string;direction?:string;from?:string;to?:string;page?:number;size?:number} = {}) {
  const { data } = await http.get<ApiResult<WalletTransaction[]>>('/v1/wallet/transactions', { params }); return data.data || []
}
export async function fetchWalletTransaction(id: string | number) {
  const { data } = await http.get<ApiResult<WalletTransaction>>(`/v1/wallet/transactions/${id}`)
  return data.data
}
export async function sendRedPacket(payload: {
  conversationId:string; packetType:string; targetUserId?:string; totalAmount:number
  count:number; greeting?:string; paymentPassword:string
}) {
  const { data } = await http.post<ApiResult<Record<string,unknown>>>('/v1/wallet/red-packets', payload); return data.data
}
export async function receiveRedPacket(no:string) {
  const { data } = await http.post<ApiResult<Record<string,unknown>>>(`/v1/wallet/red-packets/${no}/receive`); return data.data
}
export async function fetchRedPacket(no:string) {
  const { data } = await http.get<ApiResult<Record<string,unknown>>>(`/v1/wallet/red-packets/${no}`); return data.data
}
export async function sendTransfer(payload: {
  conversationId:string; receiverId:string; amount:number; remark?:string; paymentPassword:string
}) {
  const { data } = await http.post<ApiResult<Record<string,unknown>>>('/v1/wallet/transfers', payload); return data.data
}
export async function receiveTransfer(no:string) {
  const { data } = await http.post<ApiResult<Record<string,unknown>>>(`/v1/wallet/transfers/${no}/receive`)
  return data.data
}
export async function fetchTransfer(no:string) {
  const { data } = await http.get<ApiResult<Record<string,unknown>>>(`/v1/wallet/transfers/${no}`)
  return data.data
}
export const yuan = (cents?:number) => `¥${((Number(cents)||0)/100).toFixed(2)}`
