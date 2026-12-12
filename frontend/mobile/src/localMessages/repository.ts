import type { ChatMessage } from '@/api/message'
import type { ConversationItem } from '@/api/conversation'
import { SERVER_ORIGIN, initializeServerOrigin } from '@/config/endpoints'
import { formatCallPreview } from '@/utils/callPreview'
import { formatBusinessPreview } from '@/utils/businessPreview'
import { formatMessageTime } from '@/utils/messageTime'
import { compareConversationOrder } from '@/utils/conversationOrder'
import { isNativeApp } from '@/native/platform'
import { isAppVisible } from '@/native/app'
import { MessageDatabase, type ConversationSummary, documentRow, type MessageQuery, type Operation, type Row } from './database'
export interface LocalContext { userId: string; server: string; db: MessageDatabase; tail: Promise<unknown> }
export interface LocalChange { kind: string; conversationId: string; msgId?: string; message?: ChatMessage; historical?: boolean; burnReadAt?: string; burnExpiresAt?: string }
const contexts = new Map<string, Promise<LocalContext>>()
let readingConversation = ''
let readingOwner: object | undefined
export function currentLocalUser(): string {
  try { return String(JSON.parse(localStorage.getItem('pulse_user_profile') || 'null')?.userId || '') } catch { return '' }
}
export async function localContext(userId = currentLocalUser(), server = SERVER_ORIGIN): Promise<LocalContext> {
  await initializeServerOrigin()
  if (!userId) return Promise.reject(new Error('请先登录'))
  const key = `${server}:${userId}`
  let task = contexts.get(key)
  if (!task) {
    task = MessageDatabase.open(key).then(db => ({ userId, server, db, tail: Promise.resolve() }))
    contexts.set(key, task)
    void task.catch(() => { if (contexts.get(key) === task) contexts.delete(key) })
  }
  return task
}
function serial<T>(ctx: LocalContext, work: () => Promise<T>): Promise<T> {
  const result = ctx.tail.then(work, work)
  ctx.tail = result.catch(() => undefined)
  return result
}
export async function readLocalMeta<T>(ctx: LocalContext, key: string): Promise<T | null> {
  const row = await ctx.db.get('meta', key)
  return row ? JSON.parse(row.body) as T : null
}
export async function writeLocalMeta(ctx: LocalContext, key: string, value: unknown) {
  await serial(ctx, () => ctx.db.write([{ table: 'meta', put: documentRow(key, value) }]))
}
interface CachedSummary { item: ConversationItem; expires: number }
interface SummaryCache { rows: Map<string, CachedSummary>; dirty: Set<string>; nextExpiry: number; unreadTotal: number }
const summariesByAccount = new WeakMap<LocalContext, SummaryCache>()
export interface LocalMessageChangeDetail {
  userId: string
  conversationIds: string[]
  // Omitted for a full invalidation. Empty for a change to unread counts or metadata alone.
  messageConversationIds?: string[]
}
function localChanged(ctx: LocalContext, ids: string[], messageConversationIds?: string[]) {
  try { localStorage.setItem('pulse_local_summary_change', JSON.stringify({ db: ctx.db.name, nonce: Math.random() })) } catch { /* storage unavailable */ }
  const cache = summariesByAccount.get(ctx)
  if (!ids.length) summariesByAccount.delete(ctx)
  else if (cache) for (const id of ids) cache.dirty.add(id)
  if (currentLocalUser() === ctx.userId && SERVER_ORIGIN === ctx.server) window.dispatchEvent(new CustomEvent<LocalMessageChangeDetail>('pulse:local-messages-changed', {
    detail: { userId: ctx.userId, conversationIds: ids, messageConversationIds },
  }))
}
export function setReadingConversation(cid: string) { readingConversation = cid; readingOwner = undefined }
/** Outgoing animated views can unmount after a new chat has started reading. */
export function beginReadingConversation(cid: string): () => void {
  const owner = {}
  readingConversation = cid; readingOwner = owner
  return () => {
    if (readingOwner !== owner) return
    readingConversation = ''; readingOwner = undefined
  }
}

function conversationMetadata(item: ConversationItem, previous: ConversationItem | undefined, visible: boolean) {
  const unpinnedAt = item.pinned ? 0 : previous?.pinned ? Date.now() : previous?.unpinnedAt || 0
  return { ...item, manualUnread: previous?.manualUnread || false, unpinnedAt, preview: '', time: '', lastMsgTimeMs: 0, unread: 0, visible }
}

export async function setLocalConversationPin(cid: string, pinned: boolean, unpinnedAt: number, owner: string) {
  const ctx = await localContext(owner)
  await serial(ctx, async () => {
    const row = await ctx.db.get('conversation', cid)
    if (!row) return
    const item = { ...JSON.parse(row.body), pinned, unpinnedAt }
    await ctx.db.write([{ table: 'conversation', put: { ...row, body: JSON.stringify(item) } }])
    localChanged(ctx, [cid], [])
  })
}
// Retention only moves towards destruction. Late ACKs and stale history must not erase a countdown.
function mergeRetention(...values: Array<Partial<ChatMessage> | undefined>): Partial<ChatMessage> {
  const earliest = (key: 'burnReadAt' | 'burnExpiresAt' | 'autoDeleteExpiresAt') => values.map(v => v?.[key]).filter((v): v is string => !!v && Number.isFinite(Date.parse(v))).sort((a, b) => Date.parse(a) - Date.parse(b))[0]
  return { burnAfterRead: values.some(v => v?.burnAfterRead), burnSeconds: values.find(v => v?.burnSeconds != null)?.burnSeconds,
    burnReadAt: earliest('burnReadAt'), burnExpiresAt: earliest('burnExpiresAt'), autoDeleteExpiresAt: earliest('autoDeleteExpiresAt') }
}
export async function applyBurnState(conversationId: string, msgId: string, state: { burnReadAt?: string; burnExpiresAt?: string; expired?: boolean }, boundContext?: LocalContext) {
  if (!conversationId || !msgId) return
  const ctx = boundContext || await localContext()
  await applyLocalChanges(ctx, [{ kind: state.expired ? 'delete' : 'burn', conversationId, msgId, ...state }])
}
function messageRow(message: ChatMessage, unread: number): Row {
  const deadlines = [message.burnExpiresAt, message.autoDeleteExpiresAt].map(x => x ? Date.parse(x) : 0).filter(x => x > 0)
  return { ...documentRow(message.id, message, message.conversationId, Date.parse(message.createdAt || '') || Date.now()),
    unread: message.recalled ? 0 : unread, expires: deadlines.length ? Math.min(...deadlines) : 0,
    client: message.clientMsgId || '', sender: message.fromUserId }
}
export async function applyLocalChanges(ctx: LocalContext, changes: LocalChange[], metadata: ConversationItem[] = [],
  options: { onboarding?: boolean; onlyNewMessages?: boolean; cursor?: string; readThrough?: Record<string, string>; removed?: string[]; restored?: boolean; restoreState?: { cid: string; cursor: string; hasMore: boolean } } = {}) {
  return serial(ctx, async () => {
    const messageIds = changes.map(x => x.message?.id || x.msgId || '').filter(Boolean)
    const existing = new Map((await ctx.db.getMany('message', [...new Set(messageIds)])).map(row => [row.key, row]))
    const ids = [...new Set([...changes.map(x => x.conversationId), ...metadata.map(x => x.id), ...(options.removed || [])])]
    const tombstoneKeys = changes.flatMap(change => {
      const id = change.message?.id || change.msgId || ''
      return [`burn:${id}`, `deleted:${id}`, ...(change.message ? [`deleted-client:${change.message.fromUserId}:${change.message.clientMsgId || ''}`, `cleared:${change.conversationId}`] : [])]
    })
    const tombstones = new Map((await ctx.db.getMany('meta', [...new Set(tombstoneKeys)])).map(row => [row.key, row]))
    const conversations = new Map((await ctx.db.getMany('conversation', ids)).map(row => [row.key, JSON.parse(row.body) as ConversationItem & { visible?: boolean }]))
    const operations: Operation[] = []
    const activate = new Set<string>()
    const messageChanges = new Set<string>()
    for (const change of changes) {
      if (options.onboarding && conversations.get(change.conversationId)?.visible === false) continue
      if (change.kind === 'purge') {
        attachmentInvalidation(ctx, { conversationId: change.conversationId })
        messageChanges.add(change.conversationId)
        operations.push({ table: 'message', removeConversation: change.conversationId }, { table: 'conversation', remove: change.conversationId })
        conversations.delete(change.conversationId)
      } else if (change.kind === 'delete' && change.msgId) {
        const deleted = existing.get(change.msgId)
        const marker = documentRow(`deleted:${change.msgId}`, true)
        tombstones.set(marker.key, marker)
        operations.push({ table: 'meta', put: marker })
        if (deleted?.client) operations.push({ table: 'meta', put: documentRow(`deleted-client:${deleted.sender}:${deleted.client}`, true) })
        attachmentInvalidation(ctx, { ids: [change.msgId, deleted?.client || ''] })
        messageChanges.add(change.conversationId)
        operations.push({ table: 'message', remove: change.msgId }); existing.delete(change.msgId)
      } else if (change.kind === 'burn' && change.msgId && change.burnExpiresAt) {
        const key = `burn:${change.msgId}`
        const previous = tombstones.get(key)
        const state = mergeRetention({ burnAfterRead: true, burnReadAt: change.burnReadAt, burnExpiresAt: change.burnExpiresAt }, previous && JSON.parse(previous.body))
        const marker = documentRow(key, state)
        tombstones.set(key, marker); operations.push({ table: 'meta', put: marker })
        const old = existing.get(change.msgId)
        if (old && old.cid === change.conversationId) {
          const saved = JSON.parse(old.body) as ChatMessage
          const message = { ...saved, ...mergeRetention(saved, state) }
          operations.push({ table: 'message', put: messageRow(message, old.unread) })
          existing.set(message.id, messageRow(message, old.unread))
          messageChanges.add(change.conversationId)
          attachmentInvalidation(ctx, { ids: [message.id, message.clientMsgId || ''], persisted: true, retention: mergeRetention(message) })
        }
      } else if (change.message) {
        const old = existing.get(change.message.id)
        const burn = tombstones.get(`burn:${change.message.id}`)
        const message = { ...change.message, ...mergeRetention(change.message, old && JSON.parse(old.body), burn && JSON.parse(burn.body)) }
        const cleared = tombstones.get(`cleared:${change.conversationId}`)
        if (tombstones.has(`deleted:${message.id}`) || (message.clientMsgId && tombstones.has(`deleted-client:${message.fromUserId}:${message.clientMsgId}`)) ||
            (cleared && Date.parse(message.createdAt || '') <= cleared.at)) continue
        if (options.onlyNewMessages && old) {
          const confirmed = JSON.parse(old.body) as ChatMessage
          const retention = mergeRetention(message, confirmed)
          if (JSON.stringify(retention) === JSON.stringify(mergeRetention(confirmed))) continue
          Object.assign(message, confirmed, retention)
        }
        if (change.historical && !old && !options.restored) continue
        const readThrough = Date.parse(options.readThrough?.[message.conversationId] || '') || 0
        const at = Date.parse(message.createdAt || '') || Date.now()
        const read = options.restored || message.fromUserId === ctx.userId || (readingConversation === message.conversationId && isAppVisible()) || at <= readThrough
        const row = messageRow(message, old ? old.unread : read ? 0 : 1)
        if (read) row.unread = 0
        const contentChanged = !old || old.body !== row.body || old.expires !== row.expires
        if (contentChanged) messageChanges.add(message.conversationId)
        if (contentChanged || old?.unread !== row.unread) operations.push({ table: 'message', put: row })
        existing.set(message.id, row)
        if (message.burnExpiresAt || message.autoDeleteExpiresAt) attachmentInvalidation(ctx, { ids: [message.id, message.clientMsgId || ''], persisted: true, retention: mergeRetention(message) })
        activate.add(message.conversationId)
      } else if (change.kind === 'join') activate.add(change.conversationId)
    }
    const supplied = new Set(metadata.map(item => item.id))
    for (const id of activate) {
      if (supplied.has(id)) continue
      const previous = conversations.get(id)
      const message = changes.find(change => change.conversationId === id && change.message)?.message
      const value = previous ? { ...previous, visible: true } : message ? {
        id, name: message.fromUserId === ctx.userId ? '新会话' : message.fromNickname || '新会话',
        avatar: message.fromAvatarUrl || '', type: 'personal' as const, peerUserId: message.fromUserId === ctx.userId ? message.toUserId : message.fromUserId,
        preview: '', unread: 0, time: '', online: false, visible: true,
      } : undefined
      if (value && JSON.stringify(value) !== JSON.stringify(previous)) {
        operations.push({ table: 'conversation', put: documentRow(id, value, id) })
        conversations.set(id, value)
      }
    }
    for (const item of metadata) {
      const previous = conversations.get(item.id)
      if (!previous && !activate.has(item.id) && !options.onboarding) continue
      const value = conversationMetadata(item, previous, options.onboarding && previous?.visible === false ? false : !options.removed?.includes(item.id))
      if (JSON.stringify(previous) !== JSON.stringify(value)) operations.push({ table: 'conversation', put: documentRow(item.id, value, item.id) })
      conversations.set(item.id, value)
    }
    for (const id of options.removed || []) {
      const item = conversations.get(id)
      if (item) operations.push({ table: 'conversation', put: documentRow(id, { ...item, visible: false }, id) })
    }
    const changedIds = new Set(messageChanges)
    for (const op of operations) if ('put' in op) changedIds.add(op.put.cid)
    for (const [id, at] of Object.entries(options.readThrough || {})) {
      const through = Date.parse(at)
      if (!Number.isFinite(through)) continue
      operations.push({ table: 'message', readConversation: id, through })
      changedIds.add(id)
    }
    if (options.cursor != null) operations.push({ table: 'meta', put: documentRow('cursor', options.cursor) })
    if (options.onboarding) operations.push({ table: 'meta', put: documentRow('onboarding-v1', true) })
    if (options.restoreState) operations.push({ table: 'meta', put: documentRow(`restore:${options.restoreState.cid}`, options.restoreState) })
    await ctx.db.write(operations)
    if (changedIds.size) localChanged(ctx, [...changedIds], [...messageChanges])
  })
}
function attachmentInvalidation(ctx: LocalContext, detail: { conversationId?: string; ids?: string[]; persisted?: boolean; retention?: Partial<ChatMessage> }) {
  window.dispatchEvent(new CustomEvent('pulse:attachment-invalidate', { detail: { userId: ctx.userId, server: ctx.server, ...detail } }))
  if (!detail.persisted && detail.ids) window.dispatchEvent(new CustomEvent('pulse:outbox-cancel', { detail: { userId: ctx.userId, server: ctx.server, ids: detail.ids } }))
}
export async function saveLocalMessage(message: ChatMessage, userId = currentLocalUser(), boundContext?: LocalContext) {
  if (!message.id || !message.conversationId || !userId) return
  const ctx = boundContext || await localContext(userId)
  await applyLocalChanges(ctx, [{ kind: 'message', conversationId: message.conversationId, message }])
  attachmentInvalidation(ctx, { ids: [message.id, message.clientMsgId || ''], persisted: true })
}
/** Navigation only needs metadata; avoid unread/history aggregation and the sync write queue. */
export async function localConversationMetadata(id: string, userId = currentLocalUser()): Promise<ConversationItem | null> {
  const ctx = await localContext(userId)
  const row = await ctx.db.get('conversation', id)
  return row ? JSON.parse(row.body) as ConversationItem : null
}
export async function findLocalPrivateConversation(peerUserId: string, userId = currentLocalUser()): Promise<ConversationItem | null> {
  const ctx = await localContext(userId)
  const rows = await ctx.db.all('conversation')
  for (const row of rows) {
    const item = JSON.parse(row.body) as ConversationItem & { visible?: boolean }
    if (item.visible !== false && item.type === 'personal' && item.peerUserId === peerUserId) return item
  }
  return null
}
export async function rememberLocalConversation(item: ConversationItem, userId = currentLocalUser()) {
  if (!userId || !item.id) return
  const ctx = await localContext(userId)
  await serial(ctx, async () => {
    const row = await ctx.db.get('conversation', item.id)
    const value = conversationMetadata(item, row && JSON.parse(row.body), true)
    if (row?.body === JSON.stringify(value)) return
    await ctx.db.write([{ table: 'conversation', put: documentRow(item.id, value, item.id) }])
    localChanged(ctx, [item.id], [])
  })
}
export async function localMessages(cid: string, options: MessageQuery = {}, userId = currentLocalUser()): Promise<ChatMessage[]> {
  const ctx = await localContext(userId)
  await ctx.tail
  return (await ctx.db.messages(cid, options)).map(row => JSON.parse(row.body) as ChatMessage)
}
export async function localMessage(cid: string, id: string, userId = currentLocalUser()): Promise<ChatMessage | null> {
  const ctx = await localContext(userId)
  await ctx.tail
  const row = await ctx.db.get('message', id)
  return row && row.cid === cid && (!row.expires || row.expires > Date.now()) ? JSON.parse(row.body) as ChatMessage : null
}
export async function localMessageMap(ids: string[], userId = currentLocalUser()): Promise<Map<string, ChatMessage>> {
  const ctx = await localContext(userId)
  await ctx.tail
  const rows = await ctx.db.getMany('message', ids)
  return new Map(rows.filter(row => !row.expires || row.expires > Date.now()).map(row => [row.key, JSON.parse(row.body) as ChatMessage]))
}
export async function markLocalRead(cid: string, through = Date.now(), boundContext?: LocalContext) {
  const ctx = boundContext || await localContext()
  await serial(ctx, async () => {
    const row = await ctx.db.get('conversation', cid)
    if (row) await ctx.db.write([{ table: 'conversation', put: { ...row, body: JSON.stringify({ ...JSON.parse(row.body), manualUnread: false }) } }])
    await ctx.db.markRead(cid, through)
    localChanged(ctx, [cid], [])
  })
}
export function messagePreview(message: ChatMessage): string {
  if (message.recalled) return '撤回了一条消息'
  if (message.burnAfterRead) return '[阅后即焚消息]'
  if (message.msgType === 9) {
    const formatted = formatCallPreview(message.content) || formatBusinessPreview(message.content)
    return formatted && formatted !== message.content ? formatted : message.content.trim().startsWith('{') ? '[系统消息]' : message.content
  }
  if (message.msgType === 7 || message.msgType === 8) return formatBusinessPreview(message.content)
  if (message.msgType === 2) {
    try { if (String(JSON.parse(message.content).contentType || '').startsWith('video/')) return '[视频]' } catch { /* regular file */ }
  }
  return ({ 1: '[图片]', 2: '[文件]', 3: '[语音]', 4: '[聊天记录]', 5: '[名片]', 6: '[位置]' } as Record<number, string>)[message.msgType] || message.content.slice(0, 80)
}
function readSummary(row: ConversationSummary, userId: string): CachedSummary | undefined {
  const item = JSON.parse(row.body) as ConversationItem & { visible?: boolean }
  if (item.visible === false) return
  const latest = row.latest_body ? JSON.parse(row.latest_body) as ChatMessage : null
  const at = latest ? Date.parse(latest.createdAt || '') || 0 : 0
  const preview = latest ? messagePreview(latest) : ''
  const expires = Math.min(row.latest_expires || Infinity, row.unread_expires || Infinity)
  return { expires, item: { ...item, unread: Math.max(Number(row.unread_count || 0), item.manualUnread ? 1 : 0), mentionUnread: !!latest?.mentionedMe && row.unread_count > 0,
    preview: latest && latest.fromUserId === userId ? '我: ' + preview : latest && item.type === 'group' && latest.fromNickname ? latest.fromNickname + ': ' + preview : preview,
    time: formatMessageTime(at, new Date(), 'list'), lastMsgTimeMs: at } }
}
async function localSummaryCache(userId: string): Promise<SummaryCache> {
  const ctx = await localContext(userId)
  return serial(ctx, async () => {
    // Browser tabs may write independently. Native list, badges and chat share one writer.
    const existing = isNativeApp ? summariesByAccount.get(ctx) : undefined
    const cache: SummaryCache = existing || { rows: new Map(), dirty: new Set(), nextExpiry: Infinity, unreadTotal: 0 }
    const now = Date.now()
    if (cache.nextExpiry <= now) {
      for (const [id, row] of cache.rows) if (row.expires <= now) cache.dirty.add(id)
    }
    if (!existing || cache.dirty.size) {
      const ids = existing ? [...cache.dirty] : undefined
      const rows = await ctx.db.summaries(ids)
      for (const id of cache.dirty) cache.rows.delete(id)
      for (const row of rows) {
        const summary = readSummary(row, userId)
        if (summary) cache.rows.set(summary.item.id, summary)
      }
      cache.dirty.clear()
      cache.nextExpiry = Infinity
      cache.unreadTotal = 0
      for (const row of cache.rows.values()) {
        cache.nextExpiry = Math.min(cache.nextExpiry, row.expires)
        if (!row.item.mute) cache.unreadTotal += row.item.unread
      }
      if (isNativeApp) summariesByAccount.set(ctx, cache)
    }
    return cache
  })
}
export async function localConversations(userId = currentLocalUser()): Promise<ConversationItem[]> {
  const cache = await localSummaryCache(userId)
  return Array.from(cache.rows.values(), row => ({ ...row.item })).sort(compareConversationOrder)
}
export async function localUnreadTotal(userId = currentLocalUser()): Promise<number> {
  return (await localSummaryCache(userId)).unreadTotal
}
export async function hideLocalConversation(cid: string, boundContext?: LocalContext) {
  const ctx = boundContext || await localContext()
  await serial(ctx, async () => {
    const row = await ctx.db.get('conversation', cid)
    if (row) await ctx.db.write([{ table: 'conversation', put: { ...row, body: JSON.stringify({ ...JSON.parse(row.body), visible: false }) } }])
    localChanged(ctx, [cid], [])
  })
}
export async function deleteLocalMessages(ids: string[], boundContext?: LocalContext) {
  const ctx = boundContext || await localContext()
  await serial(ctx, async () => {
    const rows = await ctx.db.getMany('message', ids)
    attachmentInvalidation(ctx, { ids: [...ids, ...rows.map(row => row.client)] })
    await ctx.db.write([...rows.map(row => ({ table: 'message' as const, remove: row.key })),
      ...ids.map(id => ({ table: 'meta' as const, put: documentRow(`deleted:${id}`, true) })),
      ...rows.filter(row => row.client).map(row => ({ table: 'meta' as const, put: documentRow(`deleted-client:${row.sender}:${row.client}`, true) }))])
    localChanged(ctx, [...new Set(rows.map(row => row.cid))])
  })
}
export async function clearLocalConversation(cid: string, boundContext?: LocalContext) {
  const ctx = boundContext || await localContext()
  await serial(ctx, async () => {
    const rows = await ctx.db.messages(cid, { limit: 500 })
    attachmentInvalidation(ctx, { conversationId: cid })
    window.dispatchEvent(new CustomEvent('pulse:outbox-cancel', { detail: { userId: ctx.userId, server: ctx.server, conversationId: cid, ids: rows.map(row => row.client).filter(Boolean) } }))
    await ctx.db.write([{ table: 'meta', put: documentRow(`cleared:${cid}`, true, cid, Date.now()) }, { table: 'message', removeConversation: cid }])
    localChanged(ctx, [cid])
  })
}

export async function searchLocalMessages(cid: string, keyword: string, options?: { filter?: string; from?: string; to?: string }, userId = currentLocalUser()): Promise<ChatMessage[]> {
  const ctx = await localContext(userId)
  await ctx.tail
  const from = options?.from ? Date.parse(options.from.includes('T') ? options.from : options.from + 'T00:00:00') : 0
  const to = options?.to ? Date.parse(options.to.includes('T') ? options.to : options.to + 'T23:59:59.999') : Number.MAX_SAFE_INTEGER
  const rows = await ctx.db.search(cid, keyword, options?.filter, from, to)
  return rows.map(row => JSON.parse(row.body) as ChatMessage)
}

export async function searchAllLocalMessages(keyword: string): Promise<ChatMessage[]> {
  const ctx = await localContext()
  await ctx.tail
  return (await ctx.db.searchAll(keyword)).map(row => JSON.parse(row.body) as ChatMessage)
}

export async function markLocalUnread(cid: string, ctx: LocalContext) {
  await serial(ctx, async () => {
    const row = await ctx.db.get('conversation', cid)
    if (row) await ctx.db.write([{ table: 'conversation', put: { ...row, body: JSON.stringify({ ...JSON.parse(row.body), manualUnread: true }) } }])
    localChanged(ctx, [cid], [])
  })
}

if (typeof window.addEventListener === 'function') window.addEventListener('storage', event => {
  if (event.key !== 'pulse_local_summary_change' || !event.newValue) return
  let name = ''
  try { name = JSON.parse(event.newValue).db } catch { return }
  for (const task of contexts.values()) void task.then(ctx => {
    if (ctx.db.name !== name) return
    summariesByAccount.delete(ctx)
    if (ctx.userId === currentLocalUser()) window.dispatchEvent(new CustomEvent('pulse:local-messages-changed', { detail: { userId: ctx.userId, conversationIds: [] } }))
  })
})
