import { App, type BackButtonListenerEvent } from '@capacitor/app'

export const getAppInfo = () => App.getInfo()
let activityActive = true
let activityRevision = 0
function rememberActivity(isActive: boolean) {
  activityRevision += 1
  if (activityActive === isActive) return
  activityActive = isActive
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('pulse:app-visibility', { detail: { isActive } }))
  }
}
/** WebView visibility can remain "visible" after Home or screen locking. */
export function isAppVisible(): boolean {
  return activityActive && (typeof document === 'undefined' || !document.hidden)
}
export const getAppState = async () => {
  const revision = activityRevision
  const state = await App.getState()
  if (revision === activityRevision) rememberActivity(state.isActive)
  return { ...state, isActive: activityActive }
}
export const getLaunchUrl = () => App.getLaunchUrl()
export const exitApp = () => App.exitApp()
export const minimizeApp = () => App.minimizeApp()
export const setBackButtonHandlerEnabled = (enabled: boolean) =>
  App.toggleBackButtonHandler({ enabled })

export const onBackButton = (listener: (event: BackButtonListenerEvent) => void) =>
  App.addListener('backButton', listener)
export const onAppStateChange = (
  listener: (state: { isActive: boolean }) => void,
) => App.addListener('appStateChange', state => {
  rememberActivity(state.isActive)
  listener(state)
})
export const onAppUrlOpen = (
  listener: (event: { url: string }) => void,
) => App.addListener('appUrlOpen', listener)
