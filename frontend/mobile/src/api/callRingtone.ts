import http, { type ApiResult } from './http'
import { resolveFileUrl } from './file'

export interface CallRingtoneItem {
  id: number
  name: string
  url: string
  isDefault?: boolean
}

export interface MyRingtoneState {
  enabled: boolean
  configured: boolean
  id: number | null
  url: string
  name: string
  selectedId: number | null
  list: CallRingtoneItem[]
}

function normalizeItem(raw: Partial<CallRingtoneItem>): CallRingtoneItem {
  return {
    id: Number(raw.id || 0),
    name: String(raw.name || ''),
    url: resolveFileUrl(raw.url || ''),
    isDefault: !!raw.isDefault,
  }
}

function normalizeState(raw: MyRingtoneState): MyRingtoneState {
  return {
    enabled: raw.enabled !== false,
    configured: !!raw.configured,
    id: raw.id == null ? null : Number(raw.id),
    url: resolveFileUrl(raw.url || ''),
    name: raw.name || '',
    selectedId: raw.selectedId == null ? null : Number(raw.selectedId),
    list: Array.isArray(raw.list) ? raw.list.map(normalizeItem) : [],
  }
}

export async function fetchMyRingtone() {
  const { data } = await http.get<ApiResult<MyRingtoneState>>('/v1/user/ringtone')
  return normalizeState(data.data)
}

export async function setMyRingtone(ringtoneId: number | null) {
  const { data } = await http.put<ApiResult<MyRingtoneState>>('/v1/user/ringtone', { ringtoneId })
  return normalizeState(data.data)
}

export async function fetchPeerRingtone(userId: string | number) {
  const { data } = await http.get<
    ApiResult<{ enabled: boolean; configured: boolean; url: string; name: string; id?: number }>
  >(`/v1/users/${userId}/ringtone`)
  const raw = data.data || { enabled: false, configured: false, url: '', name: '' }
  return {
    enabled: raw.enabled !== false,
    configured: !!raw.configured,
    url: resolveFileUrl(raw.url || ''),
    name: raw.name || '',
    id: raw.id == null ? null : Number(raw.id),
  }
}
