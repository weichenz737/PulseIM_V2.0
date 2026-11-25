import { cachedDisplayImage } from '@/utils/displayImageCache'
import { currentLocalUser } from '@/localMessages/repository'
import http, { getToken, refreshTokenIfNeeded, type ApiResult } from './http'
import { API_BASE_URL, initializeServerOrigin } from '@/config/endpoints'
import { isNativeApp, nativeUploadForm } from '@/native'
import { fetchBinaryResponse } from '../../../shared/resumableDownload'

export type RechargeChannel = 'ALIPAY' | 'WECHAT' | 'BANK'
export type RechargeStatus = 'PENDING' | 'COMPLETED' | 'REJECTED'
export interface RechargeMethod {
  id: number
  channel: RechargeChannel
  account_name: string
  account_number?: string
  has_image: boolean
  updated_at?: string
}
export interface RechargeRecord {
  id: number
  request_no: string
  channel: RechargeChannel
  amount: number
  status: RechargeStatus
  created_at: string
  reviewed_at?: string
  rejection_reason?: string
}

export async function fetchRechargeMethods() {
  const { data } = await http.get<ApiResult<RechargeMethod[]>>('/v1/wallet/recharge-methods')
  return data.data
}

export async function fetchRecharges(status: RechargeStatus | '', page: number) {
  const { data } = await http.get<ApiResult<{ list: RechargeRecord[]; total: number }>>('/v1/wallet/recharges', {
    params: { status: status || undefined, page },
  })
  return data.data
}

export async function fetchRecharge(id: string) {
  const { data } = await http.get<ApiResult<RechargeRecord>>(`/v1/wallet/recharges/${id}`)
  return data.data
}

export async function fetchRechargeImage(resource: 'method' | 'proof', id: number) {
  await initializeServerOrigin()
  const token = await refreshTokenIfNeeded() || getToken()
  const path = resource === 'method' ? `recharge-methods/${id}/image` : `recharges/${id}/proof`
  const response = await fetchBinaryResponse(`${API_BASE_URL}/v1/wallet/${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  })
  if (!response.ok || !response.headers.get('content-type')?.startsWith('image/')) throw new Error('图片加载失败，请重试')
  return response.blob()
}

// The server creates a new method ID whenever the payment configuration is saved.
export async function fetchRechargeMethodImage(method: RechargeMethod) {
  const owner = currentLocalUser()
  await initializeServerOrigin()
  const version = JSON.stringify([method.id, method.updated_at])
  return cachedDisplayImage(owner, 'recharge-method:' + method.channel, version, async () => ({
    value: await fetchRechargeImage('method', method.id),
  }))
}

export async function submitRecharge(methodId: number, amount: number, clientRequestId: string, proof: File) {
  const form = new FormData()
  form.append('methodId', String(methodId))
  form.append('amount', String(amount))
  form.append('clientRequestId', clientRequestId)
  form.append('proof', proof)
  const path = '/v1/wallet/recharges'
  if (isNativeApp) {
    await initializeServerOrigin()
    const token = await refreshTokenIfNeeded() || getToken()
    const result = await nativeUploadForm<ApiResult<{ id: number }>>(`${API_BASE_URL}${path}`, form, token)
    return result.data
  }
  const { data } = await http.post<ApiResult<{ id: number }>>(path, form, { headers: { 'Content-Type': 'multipart/form-data' } })
  return data.data
}
