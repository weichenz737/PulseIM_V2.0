import { reactive } from 'vue'
import type { ChatMessage, MsgType, SendMessagePayload } from '@/api/message'

export type UploadKind = 'image' | 'video' | 'file'
export interface UploadState {
  file: File
  kind: UploadKind
  ownerId: string
  invalidated?: boolean
  identity?: import('@/im/accountIdentity').AccountIdentity
  message: ChatMessage
  progress: number
  phase: 'uploading' | 'sending' | 'processing' | 'failed'
  previewUrl: string
  original?: boolean
  fromCamera?: boolean
  error?: string
}

// Uploads outlive ChatView. Keep File/object URLs in memory until completion;
// navigation must not revoke them or start a second upload.
export const attachmentUploads = reactive<Record<string, UploadState>>({})
const completed = reactive<Record<string, ChatMessage>>({})
const completedServers = new Map<string, string>()
const suppressed = new Set<string>()
const retentionByIdentity = new Map<string, Partial<ChatMessage>>()
const retentionKey = (server: string | undefined, owner: string, id: string) => JSON.stringify([server || '', owner, id])
function suppress(id: string) {
  suppressed.add(id)
  if (suppressed.size > 1000) suppressed.delete(suppressed.values().next().value!)
}
function expired(message: ChatMessage) {
  return [message.burnExpiresAt, message.autoDeleteExpiresAt].some(at => at && Date.parse(at) <= Date.now())
}
window.addEventListener('pulse:attachment-invalidate', event => {
  const detail = (event as CustomEvent<{ userId: string; server?: string; conversationId?: string; ids?: string[]; persisted?: boolean; retention?: Partial<ChatMessage> }>).detail
  if (!detail) return
  if (detail.retention && detail.ids) {
    for (const id of detail.ids.filter(Boolean)) retentionByIdentity.set(retentionKey(detail.server, detail.userId, id), detail.retention)
    while (retentionByIdentity.size > 1000) retentionByIdentity.delete(retentionByIdentity.keys().next().value!)
    for (const [id, message] of Object.entries(completed)) {
      if (message.fromUserId === detail.userId && (!detail.server || completedServers.get(id) === detail.server)
          && (detail.ids.includes(message.id) || detail.ids.includes(message.clientMsgId || id))) Object.assign(message, detail.retention)
    }
    for (const [id, task] of Object.entries(attachmentUploads)) {
      if (task.ownerId === detail.userId && (!detail.server || task.identity?.server === detail.server)
          && (detail.ids.includes(task.message.id) || detail.ids.includes(id))) Object.assign(task.message, detail.retention)
    }
    return
  }
  for (const [id, message] of Object.entries(completed)) {
    if (message.fromUserId !== detail.userId || (detail.server !== undefined && completedServers.has(id) && completedServers.get(id) !== detail.server)) continue
    if (detail.conversationId && message.conversationId !== detail.conversationId) continue
    if (detail.ids && !detail.ids.includes(message.id) && !detail.ids.includes(message.clientMsgId || id)) continue
    delete completed[id]
    if (!detail.persisted) suppress(id)
  }
  if (!detail.persisted) for (const [id, task] of Object.entries(attachmentUploads)) {
    if ((detail.server !== undefined && task.identity && task.identity.server !== detail.server) || task.ownerId !== detail.userId || (detail.conversationId && task.message.conversationId !== detail.conversationId)) continue
    if (detail.ids && !detail.ids.includes(task.message.id) && !detail.ids.includes(id)) continue
    suppress(id)
    task.invalidated = true
    releaseAttachmentUpload(id)
  }
})

export function mergeAttachmentMessages(list: ChatMessage[], ownerId: string, conversationId: string, server?: string): ChatMessage[] {
  const result = list.slice()
  for (const [id, message] of Object.entries(completed)) {
    if (expired(message) || list.some(row => row.id === message.id || (!!row.clientMsgId && row.clientMsgId === message.clientMsgId))) delete completed[id]
  }
  const belongs = (m: ChatMessage) => m.fromUserId === ownerId && m.conversationId === conversationId
  const extras = [...Object.entries(completed).filter(([id]) => server === undefined || !completedServers.has(id) || completedServers.get(id) === server).map(([, message]) => message), ...Object.values(attachmentUploads).filter(task => server === undefined || !task.identity || task.identity.server === server).map(task => task.message)]
  for (const message of extras) {
    if (!belongs(message) || expired(message) || suppressed.has(message.clientMsgId || message.id)) continue
    const index = result.findIndex(m => m.id === message.id || (m.clientMsgId && m.clientMsgId === message.clientMsgId))
    if (index < 0) result.push(message)
    else if (result[index]!.id.startsWith('upload_')) result[index] = message
  }
  return result
}

export function completeAttachmentUpload(id: string, message: ChatMessage) {
  const server = attachmentUploads[id]?.identity?.server || completedServers.get(id)
  const retention = retentionByIdentity.get(retentionKey(server, message.fromUserId, message.id))
    || retentionByIdentity.get(retentionKey(server, message.fromUserId, id))
  if (retention) message = { ...message, ...retention }
  if (suppressed.has(id) || expired(message)) return false
  completed[id] = message
  const task = attachmentUploads[id]
  if (task?.identity) completedServers.set(id, task.identity.server)
  if (task) task.message = message
  // Bound the completed handoff window; active/failed uploads are retained.
  const ids = Object.keys(completed)
  for (const stale of ids.slice(0, Math.max(0, ids.length - 100))) delete completed[stale]
  window.dispatchEvent(new CustomEvent('pulse:attachment-sent', { detail: { clientMsgId: id, message } }))
  return true
}

export function releaseAttachmentUpload(id: string) {
  const task = attachmentUploads[id]
  if (task?.previewUrl) URL.revokeObjectURL(task.previewUrl)
  delete attachmentUploads[id]
}

// Reliable outbox delivery can finish while no conversation page is mounted.
window.addEventListener('pulse:message-sent', event => {
  const detail = (event as CustomEvent<{ clientMsgId?: string; message?: ChatMessage }>).detail
  if (!detail?.clientMsgId || !detail.message || !attachmentUploads[detail.clientMsgId]) return
  completeAttachmentUpload(detail.clientMsgId, { ...detail.message, clientMsgId: detail.clientMsgId, deliveryState: 'sent', mine: true })
  releaseAttachmentUpload(detail.clientMsgId)
})

/** Upload delivery outlives the chat page and always uses its original destination and identity. */
export async function deliverAttachmentUpload(id: string, ownerId: string,
  payload: { content: string; msgType: MsgType; fileId?: string },
  send: (payload: SendMessagePayload) => Promise<ChatMessage>,
  retention: (saved: ChatMessage, original: ChatMessage) => Partial<ChatMessage>) {
  const task = attachmentUploads[id]
  if (!task || task.invalidated || task.ownerId !== ownerId) throw new Error('发送账号已切换，请回到原账号重试')
  const original = task.message
  task.message = { ...original, ...payload, deliveryState: 'queued' }
  const saved = await send({ ...payload, conversationId: original.conversationId, toUserId: original.toUserId || undefined,
    fromUserId: task.ownerId, identity: task.identity, clientMsgId: id })
  if (task.invalidated || suppressed.has(id)) return null
  if (saved.deliveryState === 'queued') {
    task.message = { ...task.message, ...saved, clientMsgId: id, deliveryState: 'queued', mine: true }
    return null
  }
  const message: ChatMessage = { ...saved, ...retention(saved, original), fromUserId: task.ownerId,
    fromNickname: saved.fromNickname || original.fromNickname, fromAvatarUrl: saved.fromAvatarUrl || original.fromAvatarUrl,
    clientMsgId: id, mine: true, deliveryState: 'sent' }
  if (!completeAttachmentUpload(id, message)) return null
  return { task, original, message }
}
