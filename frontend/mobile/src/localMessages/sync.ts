import { messageTimeMs } from '@/utils/messageTime'
import { shallowRef } from 'vue'
import http, { type ApiResult } from '@/api/http'
import { mapMessage, type BackendMessageVO, type ChatMessage } from '@/api/message'
import { mapItem, type BackendConversationVO } from '@/api/conversation'
import { onWsMessage, onWsConnectionChange, isWsAuthed } from '@/im/ws'
import { applyLocalChanges, applyBurnState, currentLocalUser, localContext, readLocalMeta, rememberLocalConversation, type LocalContext } from './repository'
import { documentRow } from './database'
export const localMessageSyncState = shallowRef({ userId: '', status: 'idle' as 'idle' | 'syncing' | 'ready' | 'error', error: '' })
interface ServerChange { seq: string; kind: string; conversationId: string; msgId?: string; message?: BackendMessageVO; historical: boolean }
interface ServerBatch { cursor: string; hasMore: boolean; changes: ServerChange[]; conversations: BackendConversationVO[]; removedConversations: string[]; readThrough: Record<string, string> }
interface Session { userId: string; abort: AbortController; ctx?: LocalContext; task?: Promise<void>; requested: boolean; lastSync: number; timers: Set<ReturnType<typeof setTimeout>>; scheduled: Map<number, ReturnType<typeof setTimeout>>; stop: (() => void)[] }
let session: Session | undefined
const baselineTasks = new WeakMap<LocalContext, Promise<LocalContext>>()
function current(s: Session) { return session === s && !s.abort.signal.aborted && currentLocalUser() === s.userId }
function later(s: Session, ms: number) {
  if (s.scheduled.has(ms)) return
  const timer = setTimeout(() => { s.timers.delete(timer); s.scheduled.delete(ms); if (current(s)) void pull(s) }, ms)
  s.timers.add(timer); s.scheduled.set(ms, timer)
}
async function ensureBaseline(s: Session): Promise<LocalContext> {
  const ctx = s.ctx || await localContext(s.userId)
  s.ctx = ctx
  const existing = baselineTasks.get(ctx)
  if (existing) return existing
  const task = (async () => {
    if (!await readLocalMeta<string>(ctx, 'since')) {
      if (!current(s)) throw new Error('账号已切换')
      const { data } = await http.post<ApiResult<{ since: string; cursor: string }>>('/v1/local-sync/start', {}, { signal: s.abort.signal })
      if (!current(s)) throw new Error('账号已切换')
      await ctx.db.write([
        { table: 'meta', put: documentRow('since', data.data.since) },
        { table: 'meta', put: documentRow('cursor', data.data.cursor) },
      ])
      window.dispatchEvent(new CustomEvent('pulse:local-sync-ready', { detail: { userId: s.userId } }))
    }
    // Replay the retained journal once to repair caches written before burn events were persisted.
    if (!await readLocalMeta<boolean>(ctx, 'burn-retention-replayed-v1')) {
      await ctx.db.write([{ table: 'meta', put: documentRow('cursor', '0') },
        { table: 'meta', put: documentRow('burn-retention-replayed-v1', true) }])
    }
    if (!await readLocalMeta<boolean>(ctx, 'onboarding-v1')) {
      const { data } = await http.get<ApiResult<{ conversations: BackendConversationVO[]; messages: BackendMessageVO[]; readThrough: Record<string, string> }>>('/v1/local-sync/onboarding', { signal: s.abort.signal })
      if (!current(s)) throw new Error('账号已切换')
      await applyLocalChanges(ctx, data.data.messages.map(raw => {
        const message = mapMessage(raw, s.userId)
        return { kind: 'message', conversationId: message.conversationId, message }
      }), data.data.conversations.map(mapItem), { onboarding: true, readThrough: data.data.readThrough })
    }
    return ctx
  })()
  baselineTasks.set(ctx, task)
  void task.catch(() => { if (baselineTasks.get(ctx) === task) baselineTasks.delete(ctx) })
  return task
}
async function pull(s: Session): Promise<void> {
  if (!current(s) || document.hidden || !navigator.onLine) return
  if (s.task) { s.requested = true; return s.task }
  const run = (async () => {
    localMessageSyncState.value = { userId: s.userId, status: 'syncing', error: '' }
    try {
      const ctx = await ensureBaseline(s)
      const since = await readLocalMeta<string>(ctx, 'since')
      let more = true, pages = 0
      while (more && current(s) && !document.hidden) {
        const cursor = await readLocalMeta<string>(ctx, 'cursor') || '0'
        const { data } = await http.get<ApiResult<ServerBatch>>('/v1/local-sync', { params: { cursor, since, limit: 100 }, signal: s.abort.signal })
        if (!current(s)) return
        const batch = data.data
        const hasChanges = batch.changes.length || batch.conversations.length || batch.removedConversations.length
          || Object.keys(batch.readThrough).length
        if (hasChanges || batch.cursor !== cursor) {
          const changes = batch.changes.map(change => ({
            ...change, message: change.message ? mapMessage(change.message, s.userId) : undefined,
          }))
          await applyLocalChanges(ctx, changes, batch.conversations.map(mapItem), {
            cursor: batch.cursor, removed: batch.removedConversations, readThrough: batch.readThrough,
          })
        }
        more = batch.hasMore
        pages++
        if (more) await new Promise(resolve => setTimeout(resolve, pages % 10 === 0 ? 30 : 0))
      }
      if (current(s)) { s.lastSync = Date.now(); localMessageSyncState.value = { userId: s.userId, status: 'ready', error: '' } }
    } catch (error) {
      if (current(s)) localMessageSyncState.value = { userId: s.userId, status: 'error', error: error instanceof Error ? error.message : '消息同步暂时失败' }
    }
  })()
  s.task = run
  try { await run } finally {
    if (s.task === run) s.task = undefined
    if (s.requested && current(s)) { s.requested = false; later(s, 200) }
  }
}
export function requestLocalSync() { if (session) void pull(session) }
export function startLocalMessageSync(userId: string) {
  if (session?.userId === userId && !session.abort.signal.aborted) { requestLocalSync(); return }
  if (session) {
    session.abort.abort(); session.timers.forEach(clearTimeout); session.stop.forEach(stop => stop())
  }
  session = undefined
  localMessageSyncState.value = { userId, status: 'idle', error: '' }
  if (!userId) return
  const s: Session = { userId, abort: new AbortController(), requested: false, lastSync: 0, timers: new Set(), scheduled: new Map(), stop: [] }
  session = s
  const wake = () => { if (current(s)) void pull(s) }
  let writingPushes = false
  const pendingPushes: ChatMessage[] = []
  async function persistPushes() {
    if (writingPushes) return
    writingPushes = true
    try {
      const ctx = await localContext(s.userId)
      while (pendingPushes.length) {
        const messages = pendingPushes.splice(0, 100)
        await applyLocalChanges(ctx, messages.map(message => ({
          kind: 'message', conversationId: message.conversationId, message,
        })), [], { onlyNewMessages: true })
      }
    } catch {
      pendingPushes.length = 0
      if (current(s)) later(s, 100)
    } finally { writingPushes = false }
  }
  const scheduleSync = () => { if (current(s)) later(s, 250) }
  const changed = (payload: unknown) => {
    if (!current(s) || !payload || typeof payload !== 'object') return
    const raw = payload as Record<string, unknown>
    const cmd = String(raw.cmd || raw.type || '').toUpperCase()
    if (!['PUSH_MSG', 'MSG', 'MESSAGE', 'RECALL_MSG', 'RECALL', 'BURN_STARTED', 'BURN_EXPIRED', 'MESSAGE_DELETED', 'READ_RECEIPT', 'MESSAGE_READ'].includes(cmd)) return
    if (['PUSH_MSG', 'MSG', 'MESSAGE'].includes(cmd) && raw.conversationId && (raw.msgId || raw.id)) {
      const createdAt = new Date(messageTimeMs(raw) || Date.now()).toISOString()
      pendingPushes.push(mapMessage({ ...raw, id: raw.msgId || raw.id, createdAt } as unknown as BackendMessageVO, s.userId))
      void persistPushes()
    }
    if (cmd === 'MESSAGE_DELETED' && raw.conversationId && Array.isArray(raw.msgIds)) {
      const changes = raw.msgIds.map(id => ({ kind: 'delete', conversationId: String(raw.conversationId), msgId: String(id) }))
      void localContext(s.userId).then(ctx => applyLocalChanges(ctx, changes)).catch(() => { if (current(s)) later(s, 100) })
    }
    if (cmd === 'BURN_STARTED' || cmd === 'BURN_EXPIRED') {
      void localContext(s.userId).then(ctx => applyBurnState(String(raw.conversationId || ''), String(raw.msgId || raw.id || ''), {
        burnExpiresAt: raw.burnExpiresAt != null ? String(raw.burnExpiresAt) : undefined, expired: cmd === 'BURN_EXPIRED',
      }, ctx)).catch(() => { if (current(s)) later(s, 100) })
    }
    scheduleSync()
  }
  s.stop.push(onWsMessage(changed), onWsConnectionChange(state => { if (state === 'connected') scheduleSync() }))
  for (const name of ['online', 'pulse:offline-sync', 'pulse:request-local-sync']) { window.addEventListener(name, scheduleSync); s.stop.push(() => window.removeEventListener(name, scheduleSync)) }
  document.addEventListener('visibilitychange', wake); s.stop.push(() => document.removeEventListener('visibilitychange', wake))
  const timer = setInterval(() => { if (Date.now() - s.lastSync >= (isWsAuthed() ? 60_000 : 10_000)) wake() }, 10_000)
  s.stop.push(() => clearInterval(timer))
  void pull(s)
}
export async function rememberConversationFromServer(cid: string, useLocal = false) {
  const s = session
  if (!s || !current(s)) return
  if (useLocal) {
    const ctx = await localContext(s.userId)
    await ctx.tail
    const row = await ctx.db.get('conversation', cid)
    if (!current(s)) return
    // A push can create a minimal placeholder before the journal supplies the member settings.
    if (row) {
      const item = JSON.parse(row.body)
      if (item.visible !== false && typeof item.pinned === 'boolean') return
    }
  }
  const { data } = await http.get<ApiResult<BackendConversationVO[]>>(`/v1/local-sync/conversations/${cid}`, { signal: s.abort.signal })
  if (!current(s)) return
  if (data.data[0]) await rememberLocalConversation(mapItem(data.data[0]), s.userId)
}
export async function restoreOlderServerMessages(cid: string): Promise<{ count: number; hasMore: boolean }> {
  const s = session
  if (!s || !current(s)) throw new Error('请先登录')
  const ctx = await ensureBaseline(s), since = await readLocalMeta<string>(ctx, 'since')
  const state = await readLocalMeta<{ cursor: string; hasMore: boolean }>(ctx, `restore:${cid}`)
  if (state?.hasMore === false) return { count: 0, hasMore: false }
  const { data } = await http.get<ApiResult<{ messages: BackendMessageVO[]; cursor: string; hasMore: boolean }>>(`/v1/local-sync/history/${cid}`, {
    params: { since, before: state?.cursor, limit: 30 }, signal: s.abort.signal,
  })
  if (!current(s)) throw new Error('账号已切换')
  const messages: ChatMessage[] = data.data.messages.map(m => mapMessage(m, s.userId))
  await rememberConversationFromServer(cid)
  await applyLocalChanges(ctx, messages.map(message => ({ kind: 'message', conversationId: cid, message })), [], {
    restored: true, restoreState: { cid, cursor: data.data.cursor, hasMore: data.data.hasMore },
  })
  return { count: messages.length, hasMore: data.data.hasMore }
}
