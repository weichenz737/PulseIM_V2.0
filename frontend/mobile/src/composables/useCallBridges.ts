import { watch, onScopeDispose } from 'vue'
import { useUserStore } from '@/stores/user'
import { useVoiceCallStore } from '@/stores/voiceCall'
import { useGroupCallStore } from '@/stores/groupCall'

/** Login after an anonymous/expired session must restore both realtime listeners. */
export function useCallBridges() {
  const user = useUserStore(), voice = useVoiceCallStore(), group = useGroupCallStore()
  const stopBridges = () => { voice.stopBridge(); group.stopBridge() }
  const stop = watch(() => [user.isLoggedIn, user.userId] as const, ([loggedIn]) => {
    stopBridges()
    if (loggedIn) { voice.startBridge(); group.startBridge() }
  }, { immediate: true })
  onScopeDispose(() => { stop(); stopBridges() })
}
