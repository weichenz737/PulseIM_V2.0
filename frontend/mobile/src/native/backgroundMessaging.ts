import { currentLocalUser, localContext, readLocalMeta } from '@/localMessages/repository'
import { registerPlugin } from '@capacitor/core'
import { isAndroid } from './platform'
import { getToken, setToken } from '@/api/http'
import { SERVER_ORIGIN } from '@/config/endpoints'
import { getNotificationSettings } from '@/stores/notificationSettings'
import { incomingRingtoneKey } from '@/utils/callRingtone'
export interface BackgroundAccessStatus {
  enabled: boolean
  batteryExempt?: boolean
  backgroundRestricted?: boolean
  autoStartState?: 'unknown' | 'notRequired'
  autoStartSettingsAvailable?: boolean
  manufacturer?: string
  hasIncomingCall?: boolean
  callLaunch?: boolean
}
interface MessagingPlugin {
  notificationStatus(): Promise<BackgroundAccessStatus>
  openBackgroundSettings(options: { kind: 'battery' | 'autostart' | 'app' }): Promise<void>
  openSettings(): Promise<void>
  configure(options: Record<string, unknown>): Promise<void>
  session(): Promise<{ userId: string; token: string }>
}
const messaging = registerPlugin<MessagingPlugin>('PulseNotifications')
export const systemNotificationStatus = () => messaging.notificationStatus()
export const openBackgroundSettings = (kind: 'battery' | 'autostart' | 'app' = 'app') => messaging.openBackgroundSettings({ kind })
const AUTO_START_CONFIRMED = 'pulse_autostart_manually_confirmed_v1'
export function autoStartManuallyConfirmed() { try { return localStorage.getItem(AUTO_START_CONFIRMED) === '1' } catch { return false } }
export function confirmAutoStartManually() { try { localStorage.setItem(AUTO_START_CONFIRMED, '1') } catch { /* Session-only confirmation remains visible. */ } }
export const openSystemNotificationSettings = () => messaging.openSettings()
export async function configureBackgroundMessaging(userId: string) {
  if (!isAndroid) return
  const since = userId ? await localContext(userId).then(ctx => readLocalMeta<string>(ctx, 'since')).catch(() => null) : null
  if (userId && currentLocalUser() !== userId) return
  const ringtoneKey = userId ? await incomingRingtoneKey().catch(() => '') : ''
  if (userId && currentLocalUser() !== userId) return
  await messaging.configure({ localMode: true, since: since || '', userId, token: userId ? getToken() || '' : '', origin: SERVER_ORIGIN, ringtoneKey, ...getNotificationSettings() }).catch(() => {})
}
function expiry(token: string): number {
  try { return Number(JSON.parse(atob(token.split('.')[1]!.replace(/-/g, '+').replace(/_/g, '/'))).exp) || 0 } catch { return 0 }
}
export async function resumeBackgroundMessaging(userId: string) {
  if (!isAndroid) return
  try {
    const native = await messaging.session()
    if (native.userId === userId && expiry(native.token) > expiry(getToken() || '')) setToken(native.token)
  } catch { /* Continue with the current session if the native bridge is unavailable. */ }
  await configureBackgroundMessaging(userId)
}
