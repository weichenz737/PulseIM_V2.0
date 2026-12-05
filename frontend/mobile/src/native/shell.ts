import type { PluginListenerHandle } from '@capacitor/core'
import type { Router } from 'vue-router'
import { showToast } from 'vant'
import { closeMediaVideoPreview, mediaVideoPreviewState } from '@/composables/useMediaVideoPreview'
import { closeFilePreview, filePreviewState } from '@/composables/useFilePreview'
import { closeImagePreview as closeSharedImagePreview } from '@/utils/imagePreview'
import { smartBack } from '@/utils/navBack'
import { activeRouteRoot } from '@/utils/activeRoute'
import { exitApp, onAppStateChange, setBackButtonHandlerEnabled } from './app'
import {
  hideKeyboard,
  onKeyboardDidHide,
  onKeyboardDidShow,
  onKeyboardWillHide,
  onKeyboardWillShow,
} from './keyboard'
import { clearKeyboardViewport } from '@/utils/keyboardViewport'
import { isAndroid, isIOS, isNativeApp } from './platform'
import { getOrientation, onOrientationChange, unlockOrientation } from './orientation'
import {
  applyNativeStatusBar,
  setStatusBarColor,
  setStatusBarOverlay,
  setStatusBarTheme,
  showStatusBar,
} from './statusBar'

const ROOT_ROUTES = new Set(['/app/messages', '/app/contacts', '/app/discover', '/app/me'])
const handles: PluginListenerHandle[] = []
let themeObserver: MutationObserver | null = null
let removeRouteStatusHook: (() => void) | null = null
let lastRootBackAt = 0
let removeAndroidBack: (() => void) | null = null
let lastStatusBarKey = ''
let desiredStatusBarKey = ''
let statusBarUpdate = Promise.resolve()
let keyboardAppActive = true

function isVisibleModalLayer(element: HTMLElement): boolean {
  const style = window.getComputedStyle(element)
  if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false
  const rect = element.getBoundingClientRect()
  if (rect.width < 2 || rect.height < 2) return false
  if (element.classList.contains('mask')) {
    const coversViewport = rect.width >= window.innerWidth * 0.65 && rect.height >= window.innerHeight * 0.65
    if (!coversViewport || style.position !== 'fixed') return false
  }
  return true
}

function layerZIndex(element: HTMLElement): number {
  const value = Number.parseInt(window.getComputedStyle(element).zIndex || '0', 10)
  return Number.isFinite(value) ? value : 0
}

function visibleLayers(selector: string): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>(selector)).filter(isVisibleModalLayer)
}

/** Android 返回键只关闭最上层弹层；即使业务弹层处于提交中不可关闭，也要消费本次返回。 */
function closeTopmostModalLayer(): boolean {
  const layers = visibleLayers([
    '.van-popup:not(.van-toast):not(.van-notify)',
    '.van-image-preview',
    '.dialog-mask',
    '.sheet-mask',
    '.forced-update-mask',
    '.mask',
  ].join(','))
  if (!layers.length) return false

  const top = layers
    .map((element, index) => ({ element, index, zIndex: layerZIndex(element) }))
    .sort((a, b) => b.zIndex - a.zIndex || b.index - a.index)[0].element

  // 强制更新不允许绕过，但返回键也不能穿透到页面导航。
  if (top.classList.contains('forced-update-mask') || top.closest('.forced-update-mask')) return true

  if (top.classList.contains('van-dialog') || top.querySelector('.van-dialog')) {
    // Settle the dialog Promise as well as hiding it, so leave guards finish.
    top.querySelector<HTMLElement>('.van-dialog__cancel')?.click()
    return true
  }

  const closeControl = top.querySelector<HTMLElement>([
    '.van-image-preview__close-icon',
    '.van-popup__close-icon',
    '.van-action-sheet__cancel',
    '.van-picker__cancel',
    '.van-dialog__cancel',
    '[data-native-back-close]',
    '[aria-label="关闭"]',
    '[aria-label="取消"]',
    '.dialog-cancel',
    '.dialog-btn.ghost',
    '.close-btn',
    '.cancel-btn',
  ].join(','))
  if (closeControl) {
    closeControl.click()
    return true
  }

  if (top.classList.contains('van-popup') || top.classList.contains('van-image-preview')) {
    const topZIndex = layerZIndex(top)
    const overlay = visibleLayers('.van-overlay')
      .filter((element) => layerZIndex(element) <= topZIndex)
      .sort((a, b) => layerZIndex(b) - layerZIndex(a))[0]
    overlay?.click()
    return true
  }

  top.click()
  return true
}

function emit(name: string, detail?: unknown, cancelable = false): boolean {
  return window.dispatchEvent(new CustomEvent(name, { detail, cancelable }))
}

function syncOrientation(type: string) {
  const landscape = type.startsWith('landscape') || window.innerWidth > window.innerHeight
  document.documentElement.dataset.orientation = landscape ? 'landscape' : 'portrait'
  emit('pulse:orientation-change', { type, landscape })
}

async function syncStatusBarTheme() {
  if (!isNativeApp) return
  const lightTheme = document.documentElement.dataset.theme === 'light'
  const page = activeRouteRoot()
  const locationOverlay = Boolean(page.querySelector('.location-page'))
  // 直接读取当前页面顶部导航栏的背景色，让系统状态栏与其保持同色，
  // 渐变背景取顶部第一个色标；半透明背景回退到页面底色。
  // 地图选择页是全屏覆盖层，状态栏必须透明，才能让地图继续绘制到系统图标下方。
  const pageTopColor = resolvePageTopColor(lightTheme, page)
  const color = locationOverlay ? '#00000000' : pageTopColor
  // Android 15/16 ignores opaque status-bar colors and shows whatever is
  // behind the transparent bar. Keep that fallback themed as well, otherwise
  // the launch Window background can appear as a black strip above the page.
  const backgroundColor = resolvePageBackgroundColor(lightTheme)
  const statusBarTheme = locationOverlay ? 'dark' : (lightTheme ? 'light' : 'dark')
  document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')?.setAttribute('content', color)
  document.documentElement.style.backgroundColor = color === '#00000000' ? backgroundColor : color
  const key = JSON.stringify([color, statusBarTheme, backgroundColor])
  desiredStatusBarKey = key
  statusBarUpdate = statusBarUpdate.then(async () => {
    if (key !== desiredStatusBarKey || key === lastStatusBarKey) return
    try {
      if (isAndroid) {
        // Apply color and icon appearance together. Calling Capacitor first
        // briefly applies the opposite icon appearance on older Android skins.
        await applyNativeStatusBar(color, statusBarTheme, backgroundColor)
      } else {
        await setStatusBarTheme(statusBarTheme)
        await setStatusBarColor(color === '#00000000' ? backgroundColor : color)
      }
      lastStatusBarKey = key
    } catch {
      // A failed update must remain retryable on the next route/theme change.
    }
  })
  await statusBarUpdate
}

function rgbToHex(parts: number[]): string {
  return '#' + parts
    .slice(0, 3)
    .map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0'))
    .join('')
}

function resolvePageTopColor(lightTheme: boolean, page: HTMLElement | Document): string {
  const candidates = [
    '.login-page',
    '.search-bar-wrap',
    '.chat-header',
    '.page-header',
    '.header',
    '.top-bar',
    '.topbar',
    '.head-area',
    '.hero-header',
    '.hero-section',
    '.moments-header',
    '.wallet-header',
    '.compose-header',
    '.pay-header',
    '.messages-page',
  ]
  for (const selector of candidates) {
    const header = page.querySelector<HTMLElement>(selector)
    if (!header) continue
    const style = window.getComputedStyle(header)
    const solid = parseSolidColor(style.backgroundColor)
    if (solid) return solid
    const gradientTop = firstGradientColor(style.backgroundImage)
    if (gradientTop) return gradientTop
  }
  // 头部为半透明/无背景时，回退到路由页面根背景
  const pageRoot = page.nodeType === 1 ? page as HTMLElement : null
  if (pageRoot) {
    const style = window.getComputedStyle(pageRoot)
    const solid = parseSolidColor(style.backgroundColor)
    if (solid) return solid
    const gradientTop = firstGradientColor(style.backgroundImage)
    if (gradientTop) return gradientTop
  }
  return resolvePageBackgroundColor(lightTheme)
}

function resolvePageBackgroundColor(lightTheme: boolean): string {
  const color = getComputedStyle(document.documentElement).getPropertyValue('--pulse-page-bg').trim()
  return /^#[\da-f]{6}$/i.test(color) ? color : (lightTheme ? '#edf5ff' : '#121317')
}

function parseSolidColor(value: string): string | null {
  const match = value && value.match(/rgba?\(([^)]+)\)/)
  if (!match) return null
  const parts = match[1].split(',').map((s) => parseFloat(s.trim()))
  const alpha = parts.length > 3 ? parts[3] : 1
  if (alpha < 1 || parts.length < 3) return null
  return rgbToHex(parts)
}

function firstGradientColor(value: string): string | null {
  if (!value || !value.includes('gradient')) return null
  const match = value.match(/rgba?\([^)]+\)/)
  if (!match) return null
  const parts = match[0].replace(/^rgba?\(|\)$/g, '').split(',').map((s) => parseFloat(s.trim()))
  if (parts.length < 3) return null
  return rgbToHex(parts)
}

async function bindStatusBar() {
  await showStatusBar().catch(() => {})
  // targetSdk 35+ ignores opaque status-bar colors on recent Android.
  // Overlaying the WebView makes the safe-area header/root background visible
  // behind the system icons instead of exposing the Android theme's white area.
  await setStatusBarOverlay(!isIOS).catch(() => {})
  await syncStatusBarTheme()
  themeObserver = new MutationObserver(() => void syncStatusBarTheme())
  themeObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme'],
  })
}

async function bindKeyboard() {
  handles.push(
    await onAppStateChange(({ isActive }) => {
      keyboardAppActive = isActive
      // Backgrounding can detach the IME without its hide callback. End the
      // input session on both sides of the lifecycle boundary, without
      // changing the draft, so every route can reclaim the full viewport.
      const input = document.activeElement as HTMLElement | null
      if (input && (input.tagName === 'INPUT' || input.tagName === 'TEXTAREA' || input.isContentEditable)) input.blur()
      clearKeyboardViewport(document.documentElement)
      emit('pulse:native-keyboard-settled', { visible: false, keyboardHeight: 0 })
      if (!isActive) void hideKeyboard().catch(() => {})
    }),
    await onKeyboardWillShow(({ keyboardHeight }) => {
      if (!keyboardAppActive || document.hidden) return
      document.documentElement.classList.add('native-keyboard-open')
      document.documentElement.style.setProperty('--pulse-keyboard-height', `${keyboardHeight}px`)
      emit('pulse:native-keyboard', { visible: true, keyboardHeight })
    }),
    await onKeyboardDidShow(({ keyboardHeight }) => {
      if (!keyboardAppActive || document.hidden) return
      document.documentElement.classList.add('native-keyboard-open')
      document.documentElement.style.setProperty('--pulse-keyboard-height', `${keyboardHeight}px`)
      emit('pulse:native-keyboard-settled', { visible: true, keyboardHeight })
    }),
    await onKeyboardWillHide(() => {
      document.documentElement.classList.remove('native-keyboard-open')
      document.documentElement.style.setProperty('--pulse-keyboard-height', '0px')
      emit('pulse:native-keyboard', { visible: false, keyboardHeight: 0 })
    }),
    await onKeyboardDidHide(() => {
      document.documentElement.classList.remove('native-keyboard-open')
      document.documentElement.style.setProperty('--pulse-keyboard-height', '0px')
      emit('pulse:native-keyboard-settled', { visible: false, keyboardHeight: 0 })
    }),
  )
}

async function bindOrientation() {
  await unlockOrientation().catch(() => {})
  const current = await getOrientation().catch(() => null)
  syncOrientation(current?.type || screen.orientation?.type || '')
  handles.push(
    await onOrientationChange(({ type }) => {
      syncOrientation(type)
    }),
  )
}

function handleNativeBack(router: Router): boolean {
  if (closeTopmostModalLayer()) return true
  if (closeSharedImagePreview()) return true
  if (filePreviewState.visible) {
    closeFilePreview()
    return true
  }
  if (!emit('pulse:native-back', undefined, true)) return true
  if (mediaVideoPreviewState.visible) {
    closeMediaVideoPreview()
    return true
  }

  const route = router.currentRoute.value
  if (ROOT_ROUTES.has(route.path) || (isIOS && route.path === '/login')) return false
  if (isIOS && route.meta.guest) {
    if (window.history.state?.back) router.back()
    else void router.replace('/login')
  } else {
    smartBack(router)
  }
  return true
}

function bindIOSEdgeBack(router: Router) {
  if (!isIOS) return
  const listeners = new AbortController()
  const options = { signal: listeners.signal, capture: true }
  let start: { x: number; y: number; id: number; path: string } | undefined
  window.addEventListener('touchstart', (event) => {
    const touch = event.touches[0]
    start = event.touches.length === 1 && touch.clientX <= 24
      ? { x: touch.clientX, y: touch.clientY, id: touch.identifier, path: router.currentRoute.value.fullPath }
      : undefined
  }, { ...options, passive: true })
  window.addEventListener('touchmove', (event) => {
    if (!start) return
    const touch = event.touches[0]
    const dx = touch.clientX - start.x
    const dy = Math.abs(touch.clientY - start.y)
    if (event.touches.length !== 1 || dy > Math.max(12, dx)) start = undefined
    else if (dx > 12 && event.cancelable) event.preventDefault()
  }, { ...options, passive: false })
  window.addEventListener('touchend', (event) => {
    const gesture = start
    start = undefined
    if (!gesture || gesture.path !== router.currentRoute.value.fullPath) return
    const touch = Array.from(event.changedTouches).find(({ identifier }) => identifier === gesture.id)
    if (!touch) return
    const dx = touch.clientX - gesture.x
    const dy = Math.abs(touch.clientY - gesture.y)
    if (dx >= 64 && dx > dy * 1.5 && handleNativeBack(router)) {
      event.stopPropagation()
    }
  }, options)
  window.addEventListener('touchcancel', () => { start = undefined }, options)
  handles.push({ remove: async () => listeners.abort() })
}

async function bindAndroidBack(router: Router) {
  if (!isAndroid) return
  const listener = (event: Event) => {
      event.preventDefault()
      if (handleNativeBack(router)) return

      const now = Date.now()
      if (now - lastRootBackAt < 1800) {
        void exitApp()
        return
      }
      lastRootBackAt = now
      showToast('再按一次退出应用')
  }
  removeAndroidBack?.()
  window.addEventListener('pulse:android-system-back', listener)
  removeAndroidBack = () => window.removeEventListener('pulse:android-system-back', listener)
  await setBackButtonHandlerEnabled(false).catch(() => {})
}

export async function initializeNativeShell(router: Router) {
  document.documentElement.classList.toggle('capacitor-native', isNativeApp)
  syncOrientation(screen.orientation?.type || '')
  if (!isNativeApp) return
  removeRouteStatusHook = router.afterEach(() => {
    requestAnimationFrame(() => void syncStatusBarTheme())
  })
  bindIOSEdgeBack(router)
  await Promise.all([
    bindStatusBar(),
    bindKeyboard(),
    bindOrientation(),
    bindAndroidBack(router),
  ])
}

export async function destroyNativeShell() {
  removeAndroidBack?.()
  removeAndroidBack = null
  themeObserver?.disconnect()
  themeObserver = null
  removeRouteStatusHook?.()
  removeRouteStatusHook = null
  desiredStatusBarKey = ''
  await statusBarUpdate
  lastStatusBarKey = ''
  const current = handles.splice(0)
  await Promise.all(current.map((handle) => handle.remove().catch(() => {})))
}
