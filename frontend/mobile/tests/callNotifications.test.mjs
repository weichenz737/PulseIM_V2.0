import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import ts from 'typescript'

const code = ts.transpile(readFileSync(new URL('../src/native/callNotification.ts', import.meta.url), 'utf8'), {
  target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
})
function setup(permission = async () => true, post = null, nativeClear = true) {
  const posted = [], cleared = [], channels = [], nativeCleared = []
  let now = 0
  const settings = { callNotify: true, callQuick: true }
  const context = { exports: {}, Date: class extends Date { static now() { return now } }, require(name) {
    if (name === '@/im/accountIdentity') return { accountIdentity: () => ({ userId: 'user-a', server: 'https://a.example' }), sameAccount: () => true }
    if (name === '@capacitor/core') return { registerPlugin: () => ({ postCall: async alert => { posted.push(alert); if (post) await post(alert) }, ...(nativeClear ? { clearCall: async options => nativeCleared.push(options.id) } : {}) }) }
    if (name === '@/utils/callRingtone') return { incomingRingtoneKey: async () => 'receiver-tone' }
    if (name === './platform') return { isAndroid: true, isNativeApp: true }
    if (name === '@/stores/notificationSettings') return { getNotificationSettings: () => settings }
    if (name === './localNotifications') return {
      ensureNotificationPermission: permission,
      createChannel: async channel => channels.push(channel.id),
      cancelNotifications: async () => {},
      removeDeliveredNotifications: async entries => cleared.push(entries[0].id),
    }
    throw new Error(name)
  } }
  vm.runInNewContext(code, context)
  return { api: context.exports, posted, cleared, channels, settings, nativeCleared, advance: ms => { now += ms } }
}
test('hanging up while awaiting permission suppresses the delayed incoming alert', async () => {
  let grant
  const s = setup(() => new Promise(resolve => { grant = resolve }))
  const ringing = s.api.notifyIncomingCall({ callId: 'first' })
  await Promise.resolve()
  const cleared = s.api.clearCallNotification('first')
  grant(true)
  await Promise.all([ringing, cleared])
  assert.equal(s.posted.length, 0)
  assert.equal(s.cleared.length, 1)
})
test('incoming and missed group calls share one notification, with actions only for incoming calls', async () => {
  const s = setup()
  const call = { callId: 'second', group: true, mediaType: 'video' }
  await s.api.notifyIncomingCall(call)
  await s.api.notifyMissedCall(call)
  await s.api.clearCallNotification(call.callId, true)
  assert.deepEqual(s.channels, ['pulse_calls'])
  assert.equal(s.posted.length, 2)
  assert.deepEqual(s.posted.map(n => n.incoming), [true, false])
  assert.equal(s.posted[0].extra.userId, 'user-a')
  assert.equal(s.posted[0].extra.server, 'https://a.example')
  assert.equal(s.posted[0].ringtoneKey, 'receiver-tone')
  assert.equal(s.posted[1].ringtoneKey, undefined)
  assert.equal(s.posted[0].actionTypeId, s.api.CALL_QUICK_ACTION_TYPE)
  assert.equal(s.posted[1].actionTypeId, undefined)
  assert.equal(s.posted[1].id, s.posted[0].id)
  assert.deepEqual(s.cleared, [s.posted[0].id])
  assert.ok(s.api.isCallNotification(s.posted[0].id))
  s.settings.callNotify = false
  await s.api.notifyIncomingCall({ callId: 'muted' })
  assert.equal(s.posted.length, 2)
})


test('a recovered notification uses only the remaining server invitation time',async()=>{
  const s=setup()
  await s.api.notifyIncomingCall({callId:'remaining',timeoutMs:3200})
  assert.equal(s.posted[0].timeoutMs,3200)
  await s.api.notifyIncomingCall({callId:'clamped',timeoutMs:90000})
  assert.equal(s.posted[1].timeoutMs,45000)
})
test('permission delays cannot create an alert for an invitation that has already expired',async()=>{
  let grant
  const s=setup(()=>new Promise(resolve=>{grant=resolve}))
  const pending=s.api.notifyIncomingCall({callId:'expired',timeoutMs:1000})
  await Promise.resolve();s.advance(1100);grant(true);await pending
  assert.equal(s.posted.length,0)
})
test('native stop is immediate even when an earlier post has not resolved',async()=>{
  let finish
  const s=setup(async()=>true,()=>new Promise(resolve=>{finish=resolve}))
  const posting=s.api.notifyIncomingCall({callId:'pending-post'})
  await new Promise(resolve=>setImmediate(resolve))
  const clearing=s.api.clearCallNotification('pending-post')
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(s.nativeCleared.length,1)
  assert.equal(s.cleared.length,0)
  finish();await Promise.all([posting,clearing]);assert.equal(s.cleared.length,1)
})
test('older installed shells still cancel via the standard notification bridge',async()=>{
  const s=setup(async()=>true,null,false)
  await s.api.notifyIncomingCall({callId:'legacy-shell'})
  await s.api.clearCallNotification('legacy-shell')
  assert.equal(s.cleared.length,1)
})
