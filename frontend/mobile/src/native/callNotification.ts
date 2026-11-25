import { accountIdentity, sameAccount } from '@/im/accountIdentity'
import { registerPlugin, type PluginListenerHandle } from '@capacitor/core'
import type { Channel } from '@capacitor/local-notifications'
import {
  cancelNotifications,
  createChannel,
  ensureNotificationPermission, removeDeliveredNotifications,
} from './localNotifications'
import { isAndroid, isNativeApp } from './platform'
import { getNotificationSettings } from '@/stores/notificationSettings'

import { incomingRingtoneKey } from '@/utils/callRingtone'

const CALL_CHANNEL_ID = 'pulse_calls'
const CALL_NOTIFICATION_BASE = 320_000_000
const CALL_NOTIFICATION_SPAN = 1_000_000
/** 快捷接听/拒绝的动作类型 id（与 App.vue 中的监听对应）。 */
export const CALL_QUICK_ACTION_TYPE = 'pulse_call_actions'
export const CALL_ACTION_ANSWER = 'answer'
export const CALL_ACTION_REJECT = 'reject'

let channelReady: Promise<void> | null = null

function stableHash(input: string): number {
  let hash = 0
  for (let i = 0; i < input.length; i += 1) {
    hash = (hash * 31 + input.charCodeAt(i)) | 0
  }
  return Math.abs(hash)
}

function callNotificationId(callId: string, group = false): number {
  return CALL_NOTIFICATION_BASE + (stableHash((group ? 'g:' : '') + callId) % CALL_NOTIFICATION_SPAN)
}

function ensureChannel(): Promise<void> {
  if (!isAndroid) return Promise.resolve()
  channelReady ??= createChannel({
    id: CALL_CHANNEL_ID,
    name: '通话通知',
    description: '来电与未接来电提醒',
    importance: 4,
    vibration: true,
    lights: true,
  } as Channel).catch(error => { channelReady = null; throw error })
  return channelReady
}

interface CallNotice {
  callId: string
  nickname?: string
  mediaType?: 'audio' | 'video'
  group?: boolean
  title?: string
  timeoutMs?: number
}
const alerts = registerPlugin<{ postCall(options: {
  id: number; title: string; body: string; incoming: boolean; ringtoneKey?: string; actionTypeId?: string; extra: object; timeoutMs?: number
}): Promise<void>
  clearCall(options: { id: number }): Promise<void>
  addListener(event: 'callAlertEnded', listener: (event: { callId: string }) => void): Promise<PluginListenerHandle> }>('PulseNotifications')

const pending = new Map<number, Promise<void>>()
function replaceNotice(id: number, work: (current: () => boolean) => Promise<void>): Promise<void> {
  const prior = pending.get(id)
  const task: Promise<void> = Promise.resolve(prior).then(() => work(() => pending.get(id) === task))
    .catch(() => {}).finally(() => { if (pending.get(id) === task) pending.delete(id) })
  pending.set(id, task)
  return task
}

async function post(options: CallNotice, incoming: boolean) {
  if (!isNativeApp) return
  const requestedAt = Date.now()
  const identity = accountIdentity()
  const group = !!options.group
  const id = callNotificationId(options.callId, group)
  return replaceNotice(id, async current => {
    const settings = getNotificationSettings()
    if (!settings.callNotify || !await ensureNotificationPermission()) return
    const [, ringtoneKey] = await Promise.all([ensureChannel(), incoming ? incomingRingtoneKey() : undefined])
    if (!current() || !sameAccount(identity)) return
    const timeoutMs = Math.max(0, Math.min(45_000, options.timeoutMs ?? 45_000) - (Date.now() - requestedAt))
    if (incoming && timeoutMs <= 0) return
    const kind = (group ? '群' : '') + (options.mediaType === 'video' ? '视频' : '语音')
    const body = incoming ? group ? `${options.nickname || '群成员'}邀请你加入${kind}` : `邀请你${kind}通话`
      : `未接${kind}通话`
    await alerts.postCall({
      timeoutMs, id, title: options.title || options.nickname || 'Pulse', body, incoming, ringtoneKey,
      actionTypeId: incoming && settings.callQuick ? CALL_QUICK_ACTION_TYPE : undefined,
      extra: { userId: identity.userId, server: identity.server, callId: options.callId, mediaType: options.mediaType || 'audio', group },
    })
  })
}
export function notifyIncomingCall(options: CallNotice) { return post(options, true) }
export function notifyMissedCall(options: CallNotice) { return post(options, false) }
export async function clearCallNotification(callId: string, group = false) {
  if (!isNativeApp) return
  const id = callNotificationId(callId, group)
  // Stop a native alert immediately even if an earlier notification bridge call is still pending.
  const nativeClear = Promise.resolve().then(() => alerts.clearCall({ id })).catch(() => {})
  return replaceNotice(id, async () => {
    await nativeClear
    await cancelNotifications([{ id }])
    await removeDeliveredNotifications([{ id, title: '', body: '' }])
  })
}
export function isCallNotification(id: number) {
  return id >= CALL_NOTIFICATION_BASE && id < CALL_NOTIFICATION_BASE + CALL_NOTIFICATION_SPAN
}

export const onNativeCallAlertEnded = (listener: (event: { callId: string }) => void) => alerts.addListener('callAlertEnded', listener)
