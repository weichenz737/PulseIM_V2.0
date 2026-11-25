import { reactive } from 'vue'
import type { ChatMessage } from '@/api/message'

export type UploadKind = 'image' | 'video' | 'file'
export interface UploadState {
  file: File
  kind: UploadKind
  ownerId: string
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

export function mergeAttachmentMessages(list: ChatMessage[], ownerId: string, conversationId: string): ChatMessage[] {
  const result = list.slice()
  const belongs = (m: ChatMessage) => m.fromUserId === ownerId && m.conversationId === conversationId
  const extras = [...Object.values(completed), ...Object.values(attachmentUploads).map(task => task.message)]
  for (const message of extras) {
    if (!belongs(message)) continue
    const index = result.findIndex(m => m.id === message.id || (m.clientMsgId && m.clientMsgId === message.clientMsgId))
    if (index < 0) result.push(message)
    else if (result[index]!.id.startsWith('upload_')) result[index] = message
  }
  return result
}

export function completeAttachmentUpload(id: string, message: ChatMessage) {
  completed[id] = message
  const task = attachmentUploads[id]
  if (task) task.message = message
  // Bound the completed handoff window; active/failed uploads are retained.
  const ids = Object.keys(completed)
  for (const stale of ids.slice(0, Math.max(0, ids.length - 100))) delete completed[stale]
  window.dispatchEvent(new CustomEvent('pulse:attachment-sent', { detail: { clientMsgId: id, message } }))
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
