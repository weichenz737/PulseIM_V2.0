import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import test from 'node:test'
import ts from 'typescript'
const source = fs.readFileSync(new URL('../src/native/unreadBadge.ts', import.meta.url), 'utf8')
function environment({ platform = 'ios', active = false, remote = false, banner = false, path = '/app/messages' } = {}) {
  const exports = {}, scheduled = [], badges = [], removed = [], cancelled = []
  vm.runInNewContext(ts.transpile(source, { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS }), {
    exports, window: { location: { pathname: path }, clearTimeout() {} }, document: { visibilityState: 'visible' },
    require(name) {
      if (name.endsWith('/app')) return { getAppState: async () => ({ isActive: active }), isAppVisible: () => active }
      if (name === './callNotification') return { isCallNotification: () => false }
      if (name === './platform') return { isAndroid: platform === 'android', isIOS: platform === 'ios', isNativeApp: platform !== 'web' }
      if (name === './iosPush') return { usesIosRemotePush: () => remote }
      if (name === './badge') return { setLauncherBadgeCount: async count => badges.push(count) }
      if (name.endsWith('notificationSettings')) return { getNotificationSettings: () => ({ preview: true, vibrate: true, sound: true, inAppBanner: banner }) }
      if (name === './localNotifications') return {
        getDeliveredNotifications: async () => [{ id: 300000123 }], removeDeliveredNotifications: async entries => removed.push(...entries), createChannel: async () => {}, cancelNotifications: async entries => cancelled.push(...entries), removeAllDeliveredNotifications: async () => {},
        scheduleNotifications: async entries => { scheduled.push(...entries) },
      }
      throw Error(name)
    },
  })
  return { ...exports, scheduled, badges, removed, cancelled }
}
test('background iOS may notify when WebView still reports visible and in-app banner is off', async () => {
  const env = environment({ path: '/chat/12' })
  await env.notifyIncomingMessage({ conversationId: '12', messageId: 'new', body: 'hello' })
  assert.equal(env.scheduled.length, 1)
  assert.equal(env.scheduled[0].extra.conversationId, '12')
})
test('visible chat suppresses local notifications', async () => {
  const env = environment({ active: true, banner: true, path: '/chat/12' })
  await env.notifyIncomingMessage({ conversationId: '12' })
  assert.equal(env.scheduled.length, 0)
})
test('Android native polling and iOS APNs each own background alerts without duplicate JS notifications', async () => {
  for (const options of [{ platform: 'android' }, { platform: 'ios', remote: true }]) {
    const env = environment(options)
    await env.notifyIncomingMessage({ conversationId: '12' })
    assert.equal(env.scheduled.length, 0)
  }
})
test('badge counts and logout reset apply to iOS', async () => {
  const env = environment()
  await env.syncUnreadNotifications(7)
  await env.resetUnreadNotifications()
  assert.deepEqual(env.badges, [7, 0])
})
test('Android updates one card per conversation and always supplies visible text', async () => {
  const env = environment({ platform: 'android', active: true, banner: true })
  const cid = '3123456789'
  await env.notifyIncomingMessage({ conversationId: cid, messageId: '1', title: ' ', body: '' })
  await env.notifyIncomingMessage({ conversationId: cid, messageId: '2', title: 'name', body: 'new' })
  assert.equal(env.scheduled[0].id, env.scheduled[1].id)
  assert.ok(env.scheduled[0].id >= 300000000 && env.scheduled[0].id < 310000000)
  assert.equal(env.scheduled[0].title, 'Pulse')
  assert.ok(env.scheduled[0].body.trim())
})

test('a stale background WebView zero cannot clear native message cards or the Xiaomi group badge', async () => {
  const env = environment({ platform: 'android', active: false })
  await env.syncUnreadNotifications(0)
  assert.deepEqual(env.badges, [])
  assert.deepEqual(env.removed, [])
  assert.deepEqual(env.cancelled, [])
})
test('visible Android chat can clear read notifications', async () => {
  const env = environment({ platform: 'android', active: true })
  await env.syncUnreadNotifications(0)
  assert.deepEqual(env.badges, [0])
  assert.equal(env.removed.length, 1)
})
