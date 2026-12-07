import http, { type ApiResult } from './http'
export interface ShipmentMedia { fileId: string; kind: 'image' | 'video' }
export interface ShipmentPost {
  id: string; content: string; publisher: string; publisherAvatarFileId: string; privateComments: boolean; published: boolean; media: ShipmentMedia[]
  createdAt: string; updatedAt: string; likeCount: number; commentCount: number
}
export interface ShipmentComment { id: string; userId: string; nickname: string; avatarUrl: string; content: string; createdAt: string }
export interface SaveShipment { content: string; mediaFileIds: string[]; published: boolean; publisher: string; publisherAvatarFileId: string; privateComments: boolean }
export async function fetchShipments(params: { page: number; size: number; keyword?: string; published?: boolean }) {
  const { data } = await http.get<ApiResult<{ list: ShipmentPost[]; total: number }>>('/admin/shipments', { params })
  return data.data
}
export async function saveShipment(id: string | null, body: SaveShipment) {
  const { data } = id ? await http.put<ApiResult<ShipmentPost>>(`/admin/shipments/${id}`, body) : await http.post<ApiResult<ShipmentPost>>('/admin/shipments', body)
  return data.data
}
export async function publishShipment(id: string, published: boolean) { await http.put(`/admin/shipments/${id}/publication`, { published }) }
export async function deleteShipment(id: string) { await http.delete(`/admin/shipments/${id}`) }
export async function uploadShipmentMedia(file: File, progress: (percent: number) => void) {
  const form = new FormData(); form.append('file', file)
  const { data } = await http.post<ApiResult<{ fileId: string; contentType: string }>>('/admin/shipments/media', form, {
    headers: { 'Content-Type': 'multipart/form-data' }, timeout: 10 * 60 * 1000,
    onUploadProgress: event => progress(Math.round(event.loaded / (event.total || file.size || 1) * 100)),
  })
  return data.data
}
export async function fetchShipmentComments(id: string, afterId?: string) {
  const { data } = await http.get<ApiResult<{ list: ShipmentComment[]; hasMore: boolean; nextCursor: string | null }>>(`/admin/shipments/${id}/comments`, { params: { afterId, size: 50 } })
  return data.data
}
export async function deleteShipmentComment(id: string, commentId: string) { await http.delete(`/admin/shipments/${id}/comments/${commentId}`) }
