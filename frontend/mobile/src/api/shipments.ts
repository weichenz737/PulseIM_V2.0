import http, { type ApiResult } from './http'

export interface ShipmentMedia { fileId: string; kind: 'image' | 'video' }
export interface ShipmentPost {
  id: string; content: string; publisher: string; publisherAvatarFileId: string; privateComments: boolean; published: boolean
  createdAt: string; updatedAt: string; media: ShipmentMedia[]
  likeCount: number; commentCount: number; likedByMe: boolean
}
export interface ShipmentComment {
  id: string; userId: string; nickname: string; avatarUrl: string; content: string; createdAt: string
}
export interface ShipmentPage<T> { list: T[]; hasMore: boolean; nextCursor: string | null }
export async function fetchShipments(beforeId?: string) {
  const { data } = await http.get<ApiResult<ShipmentPage<ShipmentPost>>>('/v1/shipments', { params: { beforeId, size: 10 } })
  return data.data
}
export async function setShipmentLike(id: string, liked: boolean) {
  const { data } = liked
    ? await http.put<ApiResult<{ likedByMe: boolean; likeCount: number }>>(`/v1/shipments/${id}/like`)
    : await http.delete<ApiResult<{ likedByMe: boolean; likeCount: number }>>(`/v1/shipments/${id}/like`)
  return data.data
}
export async function fetchShipmentComments(id: string, afterId?: string) {
  const { data } = await http.get<ApiResult<ShipmentPage<ShipmentComment> & { privateComments: boolean; commentCount: number }>>(`/v1/shipments/${id}/comments`, { params: { afterId, size: 10 } })
  return data.data
}
export async function addShipmentComment(id: string, content: string) {
  const { data } = await http.post<ApiResult<ShipmentComment>>(`/v1/shipments/${id}/comments`, { content })
  return data.data
}
