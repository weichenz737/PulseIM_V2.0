import { registerPlugin } from '@capacitor/core'
import { isAndroid, isIOS } from './platform'

interface PulseBadgePlugin {
  setCount(options: { count: number; force?: boolean }): Promise<{ count: number }>
}

const PulseBadge = registerPlugin<PulseBadgePlugin>('PulseBadge')
const iosNotifications = registerPlugin<{ setBadge(options: { count: number }): Promise<void> }>('PulseNotifications')

/**
 * 更新桌面（启动器）图标角标。
 *
 * Android 按主流桌面分别写入角标；iOS 通过通知中心更新 App 角标。
 */
export async function setLauncherBadgeCount(count: number, force = false): Promise<void> {
  if (!isAndroid && !isIOS) return
  const safe = Math.max(0, Math.min(999, Math.floor(Number(count) || 0)))
  try {
    if (isIOS) await iosNotifications.setBadge({ count: safe })
    else await PulseBadge.setCount({ count: safe, force })
  } catch {
    // 角标为尽力而为，失败不阻塞消息链路。
  }
}
