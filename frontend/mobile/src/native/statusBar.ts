import { registerPlugin } from '@capacitor/core'
import { StatusBar, Style } from '@capacitor/status-bar'
import { isAndroid } from './platform'

export type StatusBarTheme = 'light' | 'dark'

interface PulseSystemBarPlugin {
  apply(options: { color: string; darkIcons: boolean; backgroundColor?: string }): Promise<{
    color: string
    darkIcons: boolean
  }>
  getInsets(): Promise<{ top: number; bottom: number; left: number; right: number }>
}

const PulseSystemBar = registerPlugin<PulseSystemBarPlugin>('PulseSystemBar')

export function showStatusBar() {
  return StatusBar.show()
}

export function hideStatusBar() {
  return StatusBar.hide()
}

export function setStatusBarOverlay(overlay: boolean) {
  return StatusBar.setOverlaysWebView({ overlay })
}

export function setStatusBarColor(color: string) {
  return StatusBar.setBackgroundColor({ color })
}

export function setStatusBarTheme(theme: StatusBarTheme) {
  // Capacitor names the style after the background it will appear on.
  return StatusBar.setStyle({ style: theme === 'light' ? Style.Light : Style.Dark })
}

export function applyNativeStatusBar(
  color: string,
  theme: StatusBarTheme,
  backgroundColor = color,
) {
  if (!isAndroid) return Promise.resolve()
  return PulseSystemBar.apply({
    color,
    darkIcons: theme === 'light',
    backgroundColor,
  }).then(() => undefined)
}

export function getNativeSafeAreaInsets() {
  if (!isAndroid) return Promise.resolve({ top: 0, bottom: 0, left: 0, right: 0 })
  return PulseSystemBar.getInsets()
}
