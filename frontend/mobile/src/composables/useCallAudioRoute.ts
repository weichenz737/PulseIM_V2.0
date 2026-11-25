import { onScopeDispose, watch } from 'vue'
import { showToast } from 'vant'
import { useVoiceCallStore } from '@/stores/voiceCall'
import { useGroupCallStore } from '@/stores/groupCall'
import { callAudio } from '@/native/callAudio'
import { isAndroid, isIOS } from '@/native/platform'

/** Keep routing independent of overlays, including minimized/background calls. */
export function useCallAudioRoute() {
  if (!isAndroid && !isIOS) return
  const voice = useVoiceCallStore()
  const group = useGroupCallStore()
  let revision = 0
  let ownsRoute = false
  let pending = Promise.resolve()

  const update = (speaker: boolean | null) => {
    const current = ++revision
    pending = pending.then(async () => {
      if (current !== revision) return
      if (speaker === null) {
        if (ownsRoute) await callAudio.endCall()
        ownsRoute = false
      } else {
        ownsRoute = true
        await callAudio.setRoute({ speaker })
      }
    }).catch(error => {
      console.warn('[Pulse Call] Audio routing failed', error)
      if (current === revision && speaker !== null) showToast('无法切换声音输出，请重试')
    })
  }

  const stop = watch(() => {
    if (['outgoing', 'connecting', 'connected'].includes(voice.uiState)) {
      return [voice.uiState, voice.isVideo || voice.speakerOn] as const
    }
    if (['connecting', 'connected'].includes(group.state)) {
      return [group.state, !group.waitingForAnswer || group.isVideo] as const
    }
    return ['idle', null] as const
  }, ([, speaker]) => update(speaker), { immediate: true })

  const onPageHide = () => { void callAudio.endCall().catch(() => {}) }
  window.addEventListener('pagehide', onPageHide)
  onScopeDispose(() => {
    stop()
    update(null)
    window.removeEventListener('pagehide', onPageHide)
  })
}
