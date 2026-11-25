import { onActivated, onDeactivated, onMounted, onUnmounted } from 'vue'
import { onWsConnectionChange, onWsMessage } from '@/im/ws'
import { WALLET_CHANGED_EVENT } from '@/utils/walletUpdates'

/** Refresh kept-alive wallet pages and revalidate after committed wallet changes. */
export function useWalletRefresh(refresh: () => Promise<void>) {
  let active = false
  let disposed = false
  let running = false
  let dirty = false
  let unsubscribeMessage: (() => void) | undefined
  let unsubscribeConnection: (() => void) | undefined

  async function requestRefresh() {
    if (!active || disposed || document.visibilityState === 'hidden') return
    dirty = true
    if (running) return
    running = true
    try {
      while (dirty && active && !disposed) {
        dirty = false
        try { await refresh() }
        catch (error) { console.warn('[Pulse Wallet] Refresh failed', error) }
      }
    } finally { running = false }
  }

  const onChange = () => { void requestRefresh() }
  const onVisibility = () => { if (document.visibilityState === 'visible') onChange() }
  function activate() {
    if (active || disposed) return
    active = true
    unsubscribeMessage = onWsMessage(raw => {
      if (!raw || typeof raw !== 'object') return
      const message = raw as Record<string, unknown>
      if (message.event === 'wallet_changed' || message.cmd === 'WALLET_CHANGED' || message.event === 'business_status') onChange()
    })
    let initialConnection = true
    unsubscribeConnection = onWsConnectionChange(state => {
      if (initialConnection) { initialConnection = false; return }
      if (state === 'connected') onChange()
    })
    window.addEventListener(WALLET_CHANGED_EVENT, onChange)
    document.addEventListener('visibilitychange', onVisibility)
    onChange()
  }
  function deactivate() {
    active = false
    dirty = false
    unsubscribeMessage?.()
    unsubscribeConnection?.()
    window.removeEventListener(WALLET_CHANGED_EVENT, onChange)
    document.removeEventListener('visibilitychange', onVisibility)
  }
  onMounted(activate)
  onActivated(activate)
  onDeactivated(deactivate)
  onUnmounted(() => { disposed = true; deactivate() })
}
