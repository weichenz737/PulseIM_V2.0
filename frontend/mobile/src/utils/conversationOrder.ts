import type { ConversationItem } from '@/api/conversation'

// Unpinning changes placement, while the time displayed beside the chat
// continues to come from the latest message.
function activityTime(item: ConversationItem): number {
  return Math.max(item.lastMsgTimeMs || 0, item.pinned ? 0 : item.unpinnedAt || 0)
}

export function compareConversationOrder(a: ConversationItem, b: ConversationItem): number {
  return Number(!!b.pinned) - Number(!!a.pinned)
    || activityTime(b) - activityTime(a)
    || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
}
