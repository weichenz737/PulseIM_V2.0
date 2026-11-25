import http, { type ApiResult } from './http'

export type RechargeChannel = 'ALIPAY' | 'WECHAT' | 'BANK'
export type RechargeStatus = 'PENDING' | 'COMPLETED' | 'REJECTED'
export interface RechargeMethod {
  id: number
  channel: RechargeChannel
  account_name: string
  account_number?: string
  enabled: boolean
  has_image: boolean
  updated_at: string
}
export interface RechargeRequest {
  id: number
  request_no: string
  user_id: string | number
  nickname?: string
  pulse_id?: string
  amount: number
  channel: RechargeChannel
  account_name: string
  account_number?: string
  status: RechargeStatus
  created_at: string
  reviewer_name?: string
  reviewed_at?: string
  rejection_reason?: string
}
const base = '/admin/wallet'
export async function fetchRechargeMethods() {
  const { data } = await http.get<ApiResult<RechargeMethod[]>>(`${base}/recharge-methods`)
  return data.data
}
export async function saveRechargeMethod(channel: RechargeChannel, form: FormData) {
  await http.post(`${base}/recharge-methods/${channel}`, form, { headers: { 'Content-Type': 'multipart/form-data' } })
}
export async function fetchRechargeRequests(params: {
  status?: string; channel?: string; keyword?: string; from?: string; to?: string; page: number; size: number
}) {
  const { data } = await http.get<ApiResult<{ list: RechargeRequest[]; total: number }>>(`${base}/recharges`, { params })
  return data.data
}
export async function fetchRechargeRequest(id: number) {
  const { data } = await http.get<ApiResult<RechargeRequest>>(`${base}/recharges/${id}`)
  return data.data
}
export async function fetchRechargeImage(kind: 'method' | 'proof', id: number) {
  const path = kind === 'method' ? `recharge-methods/${id}/image` : `recharges/${id}/proof`
  const { data } = await http.get<Blob>(`${base}/${path}`, { responseType: 'blob' })
  if (!data.type.startsWith('image/')) throw new Error('图片加载失败')
  return data
}
export async function reviewRecharge(id: number, reason?: string) {
  const action = reason === undefined ? 'approve' : 'reject'
  const { data } = await http.post<ApiResult<RechargeRequest>>(`${base}/recharges/${id}/${action}`, { reason })
  return data.data
}
