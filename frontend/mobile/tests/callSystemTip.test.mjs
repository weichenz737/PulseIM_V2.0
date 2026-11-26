import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import test from 'node:test'
import ts from 'typescript'

const events = [], api = {}
class CustomEvent extends Event { constructor(type, init) { super(type); this.detail = init.detail } }
vm.runInNewContext(ts.transpile(fs.readFileSync(new URL('../src/utils/callSystemTip.ts', import.meta.url), 'utf8'), {
  target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
}), { exports: api, window: { dispatchEvent: event => events.push(event) }, CustomEvent })

function tip(media = 'audio', reason = 'rejected') {
  return { conversationId: 'conversation', clientMsgId: `callrec_${media}_${reason}`,
    fromUserId: 'caller', toUserId: 'callee', preview: '通话记录',
    content: JSON.stringify({ kind: media === 'video' ? 'video_call' : 'voice_call', reason }) }
}

for (const reason of ['rejected', 'hangup', 'peer_hangup']) {
  test(`${reason}: audio/video results belong to the caller on both pages from the first frame`, () => {
    for (const media of ['audio', 'video']) {
      for (const viewer of ['caller', 'callee']) {
        const messages = [], result = tip(media, reason)
        assert.equal(api.appendLocalCallSystemTip(messages, result, viewer), true)
        assert.equal(messages[0].fromUserId, 'caller')
        assert.equal(messages[0].toUserId, 'callee')
        assert.equal(messages[0].mine, viewer === 'caller')
      }
    }
  })
}

test('a server result arriving before the local callback is never downgraded or duplicated', () => {
  const result = tip(), saved = { ...result, id: 'server-id', createdAt: '2026-11-27T00:00:00Z', content: 'authoritative', mine: false }
  const messages = [saved]
  assert.equal(api.appendLocalCallSystemTip(messages, result, 'callee'), false)
  assert.equal(messages.length, 1)
  assert.equal(messages[0], saved)
  assert.equal(messages[0].content, 'authoritative')
})

test('repeated terminal callbacks cannot add a second card or change the first sender', () => {
  const messages = [], result = tip()
  api.appendLocalCallSystemTip(messages, result, 'callee')
  const first = messages[0]
  assert.equal(api.appendLocalCallSystemTip(messages, { ...result, fromUserId: 'callee' }, 'callee'), false)
  assert.equal(messages.length, 1)
  assert.equal(messages[0], first)
  assert.equal(first.mine, false)
})

test('group result cards use the member who persists the result, including a replacement host', () => {
  const messages = [], result = { ...tip(), fromUserId: 'new-host', toUserId: '' }
  api.appendLocalCallSystemTip(messages, result, 'member')
  assert.equal(messages[0].fromUserId, 'new-host')
  assert.equal(messages[0].mine, false)
})

test('published local results preserve the actual sender instead of assuming the current user', () => {
  events.length = 0
  api.publishLocalCallSystemTip(tip())
  assert.equal(events[0].detail.fromUserId, 'caller')
  assert.equal(events[0].detail.toUserId, 'callee')
  api.publishLocalCallSystemTip({ ...tip(), fromUserId: '' })
  assert.equal(events.length, 1)
  assert.equal(api.appendLocalCallSystemTip([], { ...tip(), fromUserId: '' }, 'callee'), false)
})
