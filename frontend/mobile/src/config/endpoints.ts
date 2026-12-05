import { isNativeApp } from '@/native/platform'

function normalizeOrigin(value: string): string {
  return value.trim().replace(/\/+$/, '')
}

// EchoIM fork: packaged builds stay on the independent environment by default.
const ONLINE_ORIGIN = normalizeOrigin(import.meta.env.VITE_ECHOIM_SERVER_ORIGIN || 'http://127.0.0.1:28082')
// Only a live development session may follow a local server. Packaged native
// builds always use the online API, regardless of old settings or build overrides.
const liveReloadOrigin = typeof window !== 'undefined' && /^https?:$/.test(window.location.protocol)
  && !['localhost', ''].includes(window.location.hostname)
  ? window.location.origin
  : ''
const configuredOrigin = normalizeOrigin(import.meta.env.VITE_SERVER_ORIGIN || '')
const configuredDeployPrefix = normalizeOrigin(import.meta.env.VITE_DEPLOY_PREFIX || '')
const browserDeployOrigin = configuredDeployPrefix && typeof window !== 'undefined'
  ? `${window.location.origin}${configuredDeployPrefix}`
  : ''

/**
 * Web continues to use the same-origin nginx proxy. The packaged app cannot use
 * relative /api and /ws URLs because its origin is Capacitor's local web server.
 */
export const SERVER_ORIGIN = isNativeApp
  ? (import.meta.env.DEV ? configuredOrigin || liveReloadOrigin || ONLINE_ORIGIN : ONLINE_ORIGIN)
  : configuredOrigin || browserDeployOrigin

export const API_BASE_URL = SERVER_ORIGIN ? `${SERVER_ORIGIN}/api` : '/api'

let legacySettingsCleared = false
/** Retain the initialization API while removing the former user-configurable server. */
export function initializeServerOrigin(_force = false): Promise<string> {
  if (isNativeApp && !legacySettingsCleared) {
    legacySettingsCleared = true
    try {
      localStorage.removeItem('pulse_custom_server_origin')
      localStorage.removeItem('pulse_server_origin')
    } catch {
      // Stored settings are never read, even when storage cleanup is unavailable.
    }
  }
  return Promise.resolve(SERVER_ORIGIN)
}

export function websocketUrl(): string {
  if (SERVER_ORIGIN) {
    const url = new URL(SERVER_ORIGIN)
    const protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
    const basePath = url.pathname.replace(/\/+$/, '')
    return `${protocol}//${url.host}${basePath}/ws`
  }
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
  return `${protocol}//${window.location.host}/ws`
}

export function absoluteApiUrl(path: string): string {
  if (!SERVER_ORIGIN || !path.startsWith('/')) return path
  return `${SERVER_ORIGIN}${path}`
}
