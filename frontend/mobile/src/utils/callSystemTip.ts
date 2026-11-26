/** 通话结束系统 tip：先本地插入，再异步落库，避免聊天页等 HTTP/WS 才出现 */

import type { ChatMessage } from '@/api/message'

export interface LocalCallSystemTip {
  conversationId: string
  clientMsgId: string
  fromUserId: string
  toUserId: string
  /** msgType=9 的 JSON 内容 */
  content: string
  /** 会话列表预览文案 */
  preview: string
}

export function publishLocalCallSystemTip(tip: LocalCallSystemTip) {
  const conversationId = String(tip.conversationId || '')
  const clientMsgId = String(tip.clientMsgId || '')
  const fromUserId = String(tip.fromUserId || '')
  if (!conversationId || !clientMsgId || !fromUserId || !tip.content) return
  try {
    window.dispatchEvent(
      new CustomEvent<LocalCallSystemTip>('pulse:call-system-tip', {
        detail: {
          conversationId,
          clientMsgId,
          fromUserId,
          toUserId: String(tip.toUserId || ''),
          content: tip.content,
          preview: tip.preview || '',
        },
      }),
    )
  } catch {
    /* ignore */
  }
}

/** A late local result must never replace an already confirmed server message. */
export function appendLocalCallSystemTip(messages: ChatMessage[], tip: LocalCallSystemTip, viewerUserId: string): boolean {
  if (!tip.clientMsgId || !tip.fromUserId || !tip.conversationId || !tip.content) return false
  if (messages.some(message => message.clientMsgId === tip.clientMsgId || message.id === tip.clientMsgId)) return false
  messages.push({
    id: tip.clientMsgId,
    clientMsgId: tip.clientMsgId,
    conversationId: tip.conversationId,
    fromUserId: tip.fromUserId,
    toUserId: tip.toUserId,
    content: tip.content,
    msgType: 9,
    createdAt: new Date().toISOString(),
    mine: tip.fromUserId === viewerUserId,
  })
  return true
}
