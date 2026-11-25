import { localContext, readLocalMeta } from '@/localMessages/repository'
import { registerPlugin, type PluginListenerHandle } from '@capacitor/core'
import { isIOS } from './platform'
import http, { type ApiResult } from '@/api/http'
import { getNotificationSettings } from '@/stores/notificationSettings'
interface PushPlugin {
  register(): Promise<void>
  addListener(event: 'registration', callback: (token: { value: string; sandbox: boolean }) => void): Promise<PluginListenerHandle>
}
const push = registerPlugin<PushPlugin>('PulseNotifications')
let registration: PluginListenerHandle | undefined
let token: { value: string; sandbox: boolean } | undefined
let allowed = false
let currentUser = ''
let currentActive = true
let heartbeat: number | undefined
export function usesIosRemotePush() { return allowed && !!token }
async function persist() {
  if (!token || !allowed || !currentUser) return
  const user = currentUser
  const since = await localContext(user).then(ctx => readLocalMeta<string>(ctx, 'since')).catch(() => null)
  if (currentUser !== user) return
  await http.put('/v1/push/device', { localMode: true, since, token: token.value, sandbox: token.sandbox, active: currentActive, ...getNotificationSettings() }).catch(() => {})
}
export async function syncIosPush(userId: string, active = true) {
  if (!isIOS) return
  currentUser = userId
  currentActive = active
  if (!userId) return
  if (!active && allowed && token) { await persist(); return }
  try {
    const { data } = await http.get<ApiResult<{ apnsEnabled: boolean }>>('/v1/push/config')
    allowed = data.data.apnsEnabled === true
    if (!allowed) return
    if (!registration) {
      registration = await push.addListener('registration', value => { token = value; void persist() })
    }
    if (!token) await push.register()
    heartbeat ??= window.setInterval(() => { if (currentActive && currentUser) void persist() }, 30_000)
    await persist()
  } catch { /* APNs remains inactive until the server is configured and reachable. */ }
}
