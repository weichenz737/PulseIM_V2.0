import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import test from 'node:test'
import ts from 'typescript'

const source = fs.readFileSync(new URL('../src/config/endpoints.ts', import.meta.url), 'utf8')
  .replaceAll('import.meta.env', 'buildEnv')
const code = ts.transpile(source, { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS })

function load({ native = true, env = {}, origin = 'https://localhost', blockedStorage = false } = {}) {
  const stored = new Map([
    ['pulse_custom_server_origin', 'http://192.168.1.97:5173'],
    ['pulse_server_origin', 'http://127.0.0.1:5173'],
    ['pulse_remember_login', 'preserve-login-data'],
  ])
  const context = {
    exports: {}, URL, buildEnv: { DEV: false, ...env },
    require(name) { assert.equal(name, '@/native/platform'); return { isNativeApp: native } },
    window: { location: new URL(origin) },
    localStorage: {
      getItem() { assert.fail('retired server settings must never be read') },
      removeItem(key) { if (blockedStorage) throw new Error('Storage blocked'); stored.delete(key) },
    },
  }
  vm.runInNewContext(code, context)
  return { ...context.exports, stored }
}

test('packaged native apps use online HTTP, files and WebSocket even with old saved settings', async () => {
  const api = load()
  assert.equal(api.SERVER_ORIGIN, 'https://117.72.220.127')
  assert.equal(api.API_BASE_URL, 'https://117.72.220.127/api')
  assert.equal(api.absoluteApiUrl('/api/v1/files/1'), 'https://117.72.220.127/api/v1/files/1')
  assert.equal(api.websocketUrl(), 'wss://117.72.220.127/ws')
  assert.equal(await api.initializeServerOrigin(), 'https://117.72.220.127')
  assert.equal(await api.initializeServerOrigin(true), 'https://117.72.220.127')
  assert.equal(api.stored.has('pulse_custom_server_origin'), false)
  assert.equal(api.stored.has('pulse_server_origin'), false)
  assert.equal(api.stored.get('pulse_remember_login'), 'preserve-login-data')
  assert.equal('setServerOrigin' in api, false)
})

test('packaged native apps ignore development build overrides and a nonlocal page origin', () => {
  const api = load({ origin: 'http://192.168.1.97:5173', env: { VITE_SERVER_ORIGIN: 'http://127.0.0.1:5173', VITE_DEPLOY_PREFIX: '/test' } })
  assert.equal(api.SERVER_ORIGIN, 'https://117.72.220.127')
  assert.equal(api.websocketUrl(), 'wss://117.72.220.127/ws')
})

test('unavailable local storage cannot prevent native startup or override the online server', async () => {
  const api = load({ blockedStorage: true })
  assert.equal(await api.initializeServerOrigin(), 'https://117.72.220.127')
  assert.equal(api.API_BASE_URL, 'https://117.72.220.127/api')
})

test('explicit live development sessions can still follow their development server', () => {
  const api = load({ env: { DEV: true }, origin: 'http://192.168.1.97:5173' })
  assert.equal(api.SERVER_ORIGIN, 'http://192.168.1.97:5173')
  assert.equal(api.websocketUrl(), 'ws://192.168.1.97:5173/ws')
})

test('browser deployments keep same-origin requests when no deployment prefix is configured', () => {
  const api = load({ native: false, origin: 'https://example.test' })
  assert.equal(api.API_BASE_URL, '/api')
  assert.equal(api.websocketUrl(), 'wss://example.test/ws')
})

test('browser deployments retain their API and WebSocket deployment prefix', () => {
  const api = load({ native: false, origin: 'https://example.test', env: { VITE_DEPLOY_PREFIX: '/pulseim/' } })
  assert.equal(api.API_BASE_URL, 'https://example.test/pulseim/api')
  assert.equal(api.websocketUrl(), 'wss://example.test/pulseim/ws')
})
