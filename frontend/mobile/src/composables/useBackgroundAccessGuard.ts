import { onScopeDispose, watch } from 'vue'
import type { Router } from 'vue-router'
import { useUserStore } from '@/stores/user'
import { accountIdentity, sameAccount } from '@/im/accountIdentity'
import { isAndroid } from '@/native/platform'
import { onAppStateChange } from '@/native/app'
import { autoStartManuallyConfirmed, openBackgroundSettings, systemNotificationStatus } from '@/native/backgroundMessaging'

/** Check on login/resume; open each missing setting once per app session, never in a live call. */
export function useBackgroundAccessGuard(router: Router, canNavigate: () => boolean) {
  if (!isAndroid) return
  const user = useUserStore()
  let disposed = false, checking = false, requested = false, batteryOpened = false, autoStartOpened = false
  let listener: { remove(): Promise<void> } | undefined
  async function check() {
    if (disposed || !user.isLoggedIn || !canNavigate()) return
    if (checking) { requested = true; return }
    checking = true
    const identity = accountIdentity()
    try {
      await router.isReady()
      const status = await systemNotificationStatus()
      if (disposed || !sameAccount(identity) || !user.isLoggedIn || !canNavigate()) return
      if (status.hasIncomingCall || status.callLaunch) return
      const needsBattery = status.batteryExempt === false || status.backgroundRestricted === true
      const needsAutoStart = status.autoStartState === 'unknown' && !autoStartManuallyConfirmed()
      let kind: 'battery' | 'autostart' | undefined
      if (needsBattery && !batteryOpened) { batteryOpened = true; kind = 'battery' }
      else if (needsAutoStart && !autoStartOpened) { autoStartOpened = true; kind = 'autostart' }
      if (!kind) return
      await router.push({ path: '/settings/notifications', query: { setup: 'background' } })
      if (!disposed && sameAccount(identity) && canNavigate()) await openBackgroundSettings(kind)
    } catch { /* Settings remain available from the notification settings page. */ }
    finally { checking = false; if (requested && !disposed) { requested = false; void check() } }
  }
  const stop = watch(() => user.isLoggedIn ? user.userId : '', () => { void check() }, { immediate: true })
  void onAppStateChange(({ isActive }) => { if (isActive) void check() }).then(handle => {
    if (disposed) void handle.remove(); else listener = handle
  }).catch(() => {})
  onScopeDispose(() => { disposed = true; stop(); void listener?.remove() })
}
