import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import test from 'node:test'
import ts from 'typescript'
function load(path) {
  const values = new Map(), writes = [], events = []
  const exports = {}
  vm.runInNewContext(ts.transpile(fs.readFileSync(new URL(path, import.meta.url), 'utf8'), {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
  }), {
    exports, require: () => ({}), CustomEvent: class { constructor(type) { this.type = type } },
    window: { dispatchEvent: e => events.push(e) },
    localStorage: { getItem: k => values.get(k) || null, setItem: (k, v) => { values.set(k, v); writes.push(k) } },
  })
  return { api: exports, writes, events }
}
test('unchanged avatars do not rewrite the entire cache during list refresh', () => {
  const { api, writes } = load('../src/stores/avatarCache.ts')
  for (let i = 0; i < 40; i++) api.setCachedAvatar('owner', 'friend', 'https://example.test/avatar')
  assert.equal(writes.length, 1)
  api.setCachedAvatar('owner', 'friend', 'https://example.test/new-avatar')
  assert.equal(writes.length, 2)
  assert.equal(api.getCachedAvatar('owner', 'friend'), 'https://example.test/new-avatar')
})
test('unchanged unread counts, badges and tokens do not write or notify again', () => {
  const { api, writes, events } = load('../src/stores/accounts.ts')
  api.upsertSavedAccount({ userId: 'me', nickname: 'Me', avatar: '', token: 'token', unreadCount: 2, badgeCount: 3 })
  for (let i = 0; i < 40; i++) {
    api.updateSavedAccountUnreadCount('me', 2)
    api.updateSavedAccountBadgeCount('me', 3)
    api.updateSavedAccountToken('me', 'token')
  }
  assert.equal(writes.length, 1)
  assert.equal(events.length, 0)
  api.updateSavedAccountUnreadCount('me', 4)
  api.updateSavedAccountBadgeCount('me', 5)
  assert.equal(writes.length, 3)
  assert.equal(events.length, 2)
})

test('515 avatar updates use one write and the next identical refresh uses none', () => {
  const { api, writes } = load('../src/stores/avatarCache.ts')
  const entries = Array.from({ length: 515 }, (_, i) => ({ targetId: `peer-${i}`, avatar: `https://example.test/${i}` }))
  api.setCachedAvatarBatch('owner', entries)
  assert.equal(writes.length, 1)
  api.setCachedAvatarBatch('owner', entries)
  assert.equal(writes.length, 1)
  assert.equal(api.getCachedAvatar('owner', 'peer-0'), entries[0].avatar)
  assert.equal(api.getCachedAvatar('owner', 'peer-514'), entries[514].avatar)
})
