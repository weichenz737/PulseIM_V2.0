import type { ChatMessage } from '@/api/message'
import { SERVER_ORIGIN } from '@/config/endpoints'
import { currentLocalUser } from '@/localMessages/repository'
const cache = new Map<string, ChatMessage[]>()
const key = (cid: string) => `${SERVER_ORIGIN}:${currentLocalUser()}:${cid}`
/** Memory-only first paint; durable history belongs to the local message database. */
export function getCachedChatMessages(cid: string): ChatMessage[] | null { return cache.get(key(cid))?.slice() || null }
export function setCachedChatMessages(cid: string, messages: ChatMessage[]) {
  cache.set(key(cid), messages.slice(-40))
  while (cache.size > 8) cache.delete(cache.keys().next().value!)
}
export function clearChatWarmCache() { cache.clear() }
